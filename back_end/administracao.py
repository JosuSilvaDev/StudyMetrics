import hashlib
import json
import smtplib
import sqlite3
import uuid
from contextlib import closing, contextmanager
from email.message import EmailMessage
from urllib.parse import urlsplit

import click
from flask import Blueprint, abort, current_app, flash, redirect, render_template, request, url_for
from flask_login import current_user
from itsdangerous import BadData, URLSafeTimedSerializer

from database import backup_banco, get_db
from recuperacao import _smtp_disponivel, cancelar_recuperacao, enviar_email, enviar_recuperacao, reservar_recuperacao
from catalogo_compartilhado import chave_questao, normalizar


admin = Blueprint('admin', __name__, url_prefix='/admin', cli_group=None)


@admin.before_request
def acesso_administrativo():
    if not current_user.is_authenticated:
        return redirect(url_for('login'))
    if current_user.permissao != 'administrador':
        abort(403)


@admin.after_request
def resposta_privada(resposta):
    resposta.headers['Cache-Control'] = 'no-store'
    return resposta


@contextmanager
def escrita():
    with closing(get_db()) as conn, conn:
        conn.execute('PRAGMA foreign_keys=ON')
        conn.execute('BEGIN IMMEDIATE')
        if not conn.execute("""
            SELECT 1 FROM usuarios WHERE id=? AND ativo=1 AND permissao='administrador' AND versao_sessao=?
        """, (current_user.id, current_user.versao_sessao)).fetchone():
            abort(403)
        yield conn


def auditar(conn, acao, recurso, recurso_id=None, *, ator=None):
    conn.execute('INSERT INTO admin_auditoria(ator_id,acao,recurso,recurso_id) VALUES (?,?,?,?)',
                 (ator, acao, recurso, recurso_id))


def registrar(conn, acao, recurso, recurso_id=None):
    auditar(conn, acao, recurso, recurso_id, ator=current_user.id)


def confirmar():
    if request.form.get('confirmar') != '1':
        raise ValueError('Marque a confirmação para concluir esta ação.')


def texto(dados, chave, limite, *, obrigatorio=False):
    valor = dados.get(chave, '')
    if not isinstance(valor, str) or len(valor.strip()) > limite or (obrigatorio and not valor.strip()):
        raise ValueError(f'Confira o campo {chave.replace("_", " ")} (até {limite} caracteres).')
    return valor.strip()


def paginas(conn, sql, parametros=()):
    pagina = max(1, request.args.get('pagina', 1, type=int))
    total = conn.execute(f'SELECT COUNT(*) FROM ({sql})', parametros).fetchone()[0]
    ultima = max(1, (total + 19) // 20)
    pagina = min(pagina, ultima)
    linhas = conn.execute(sql + ' LIMIT 20 OFFSET ?', (*parametros, (pagina - 1) * 20)).fetchall()
    return {'linhas': linhas, 'pagina': pagina, 'ultima': ultima, 'total': total}


def pagina_url(pagina):
    parametros = request.args.to_dict()
    parametros['pagina'] = pagina
    return url_for(request.endpoint, **parametros)


@admin.context_processor
def navegacao():
    return {'pagina_url': pagina_url}


def auditoria_sql():
    return """SELECT a.*, u.nome AS ator FROM admin_auditoria a
              LEFT JOIN usuarios u ON u.id=a.ator_id ORDER BY a.id DESC"""


@admin.get('/')
@admin.get('')
def visao():
    dias = request.args.get('dias', 30, type=int)
    dias = dias if dias in (7, 30, 90, 365) else 30
    periodo = f'-{dias} days'
    with closing(get_db()) as conn:
        contas = conn.execute("""
            SELECT COUNT(*) total, COUNT(CASE WHEN ativo=1 THEN 1 END) ativas,
              COUNT(CASE WHEN ativo=0 AND arquivado_em IS NULL THEN 1 END) bloqueadas,
              COUNT(email_confirmado_em) confirmadas,
              COUNT(CASE WHEN criado_em >= datetime('now',?) THEN 1 END) novas
            FROM usuarios WHERE arquivado_em IS NULL
        """, (periodo,)).fetchone()
        contagens = [
            ('Usuários cadastrados', contas['total']), ('Novos no período', contas['novas']),
            ('Contas ativas', contas['ativas']), ('Contas bloqueadas', contas['bloqueadas']),
            ('E-mails confirmados', contas['confirmadas']),
        ]
        for rotulo, tabela, filtro in (
            ('Questões compartilhadas', 'questoes_compartilhadas', 'WHERE excluida_em IS NULL'),
            ('Matérias compartilhadas', 'materias_compartilhadas', ''),
            ('Concursos e cargos cadastrados', 'concursos_compartilhados', ''),
        ):
            contagens.append((rotulo, conn.execute(f'SELECT COUNT(*) FROM {tabela} {filtro}').fetchone()[0]))
        sessoes, questoes = conn.execute("""
            SELECT COUNT(*), COALESCE(SUM(questoes_realizadas),0)
            FROM sessoes WHERE criado_em>=datetime('now',?)
        """, (periodo,)).fetchone()
        respostas = conn.execute("SELECT COUNT(*) FROM respostas_banco WHERE criado_em>=datetime('now',?)",
                                 (periodo,)).fetchone()[0]
        contagens.extend([('Sessões no período', sessoes), ('Questões respondidas no período', questoes + respostas)])
        atividade = conn.execute("""
            SELECT tipo, criado_em FROM (
                SELECT 'Cadastro de conta' tipo, criado_em FROM usuarios
                UNION ALL SELECT 'Sessão de estudo', criado_em FROM sessoes
                UNION ALL SELECT 'Resposta no banco', criado_em FROM respostas_banco
            ) WHERE criado_em>=datetime('now',?) ORDER BY criado_em DESC LIMIT 10
        """, (periodo,)).fetchall()
        registros = conn.execute(auditoria_sql() + ' LIMIT 8').fetchall()
    return render_template('admin.html', dias=dias, contagens=contagens, atividade=atividade, registros=registros)


CAMPOS_CONTA = 'id,nome,email,permissao,ativo,email_confirmado_em,criado_em,ultimo_acesso,acesso_dados,arquivado_em'


@admin.get('/usuarios')
def usuarios():
    busca = request.args.get('q', '').strip()[:200]
    filtros, argumentos = [], []
    if busca:
        filtros.append('instr(lower(nome || char(10) || email), lower(?))>0')
        argumentos.append(busca)
    estados = {'ativas': 'ativo=1', 'bloqueadas': 'ativo=0 AND arquivado_em IS NULL',
               'arquivadas': 'arquivado_em IS NOT NULL'}
    estado = request.args.get('estado')
    if estado in estados:
        filtros.append(estados[estado])
    papel = request.args.get('papel')
    if papel in ('estudante', 'administrador'):
        filtros.append('permissao=?')
        argumentos.append(papel)
    ordenacao = {'nome': 'nome COLLATE NOCASE, id', 'antigas': 'id', 'recentes': 'id DESC'}
    sql = 'SELECT ' + CAMPOS_CONTA + ' FROM usuarios'
    if filtros:
        sql += ' WHERE ' + ' AND '.join(filtros)
    sql += ' ORDER BY ' + ordenacao.get(request.args.get('ordem'), ordenacao['recentes'])
    with closing(get_db()) as conn:
        dados = paginas(conn, sql, argumentos)
    return render_template('admin_usuarios.html', **dados)


def buscar_usuario(conn, id):
    row = conn.execute(f'SELECT {CAMPOS_CONTA} FROM usuarios WHERE id=?', (id,)).fetchone()
    if row is None:
        abort(404)
    return row


@admin.route('/usuarios/<int:id>', methods=['GET', 'POST'])
def usuario(id):
    with closing(get_db()) as conn:
        conta = buscar_usuario(conn, id)
    if request.method == 'POST':
        try:
            confirmar()
            acao = request.form.get('acao')
            with escrita() as conn:
                conta = buscar_usuario(conn, id)
                if conta['arquivado_em'] or str(id) == current_user.id:
                    raise ValueError('Esta conta não pode ser alterada por este painel.')
                if acao in ('bloquear', 'arquivar', 'rebaixar') and conta['ativo'] and conta['permissao'] == 'administrador':
                    if not conn.execute("SELECT 1 FROM usuarios WHERE id<>? AND ativo=1 AND permissao='administrador'", (id,)).fetchone():
                        raise ValueError('Mantenha pelo menos um administrador ativo.')
                if acao == 'arquivar' and conta['acesso_dados']:
                    raise ValueError('A conta original não pode ser arquivada.')
                mudancas = {
                    'bloquear': 'ativo=0', 'desbloquear': 'ativo=1', 'promover': "permissao='administrador'",
                    'rebaixar': "permissao='estudante'", 'arquivar': "ativo=0, arquivado_em=CURRENT_TIMESTAMP",
                }
                if acao not in mudancas:
                    raise ValueError('Selecione uma ação válida.')
                backup_banco()
                conn.execute(f"""UPDATE usuarios SET {mudancas[acao]}, atualizado_em=CURRENT_TIMESTAMP,
                             versao_sessao=versao_sessao+1 WHERE id=?""", (id,))
                registrar(conn, acao, 'Usuário', id)
        except ValueError as erro:
            return render_template('admin_usuario.html', conta=conta, erro=str(erro), smtp=_smtp_disponivel(current_app.config)), 400
        flash('Conta atualizada.', 'sucesso')
        return redirect(url_for('admin.usuario', id=id))
    return render_template('admin_usuario.html', conta=conta, smtp=_smtp_disponivel(current_app.config))


@admin.post('/usuarios/<int:id>/redefinir-senha')
def redefinir_usuario(id):
    try:
        confirmar()
        if not _smtp_disponivel(current_app.config):
            raise ValueError('O serviço de e-mail está indisponível.')
        with escrita() as conn:
            buscar_usuario(conn, id)
            destinatario, token = reservar_recuperacao(conn, id)
            registrar(conn, 'Solicitar redefinição', 'Usuário', id)
    except ValueError as erro:
        flash(str(erro), 'erro')
        return redirect(url_for('admin.usuario', id=id))
    try:
        enviar_recuperacao(current_app.config, destinatario, token)
    except (OSError, ValueError, smtplib.SMTPException):
        with closing(get_db()) as conn, conn:
            cancelar_recuperacao(conn, token)
            registrar(conn, 'Falha no envio da redefinição', 'Usuário', id)
        flash('O envio falhou. Verifique o serviço de e-mail.', 'erro')
    else:
        with closing(get_db()) as conn, conn:
            registrar(conn, 'SMTP aceitou o link de redefinição', 'Usuário', id)
        flash('O servidor SMTP aceitou o envio do link de redefinição.', 'sucesso')
    return redirect(url_for('admin.usuario', id=id))


@admin.cli.command('conceder-administrador')
@click.option('--email', required=True)
@click.confirmation_option(prompt='Conceder acesso de administrador a esta conta?')
def conceder_administrador(email):
    """Concede administração a uma conta existente e ativa, por e-mail exato."""
    with closing(get_db()) as conn, conn:
        conn.execute('BEGIN IMMEDIATE')
        conta = conn.execute('SELECT id,permissao FROM usuarios WHERE email=? AND ativo=1 AND arquivado_em IS NULL',
                             (email.strip().casefold(),)).fetchone()
        if not conta:
            raise click.ClickException('Conta ativa não encontrada.')
        if conta['permissao'] == 'administrador':
            click.echo('Esta conta já é administradora.')
            return
        caminho = backup_banco()
        conn.execute("""UPDATE usuarios SET permissao='administrador', versao_sessao=versao_sessao+1,
                     atualizado_em=CURRENT_TIMESTAMP WHERE id=?""", (conta['id'],))
        auditar(conn, 'conceder-administrador', 'Usuário', conta['id'])
    click.echo(f'Permissão concedida. Backup: {caminho}')


@admin.get('/atividades')
def atividades():
    with closing(get_db()) as conn:
        dados = paginas(conn, auditoria_sql())
    return render_template('admin_atividades.html', **dados)


@admin.app_template_global()
def nome_sistema():
    with closing(get_db()) as conn:
        row = conn.execute("SELECT valor FROM sistema_config WHERE chave='nome'").fetchone()
    return row['valor'] if row else 'StudyMetrics'


@admin.route('/configuracoes', methods=['GET', 'POST'])
def configuracoes():
    smtp = _smtp_disponivel(current_app.config)
    if request.method == 'POST':
        try:
            acao = request.form.get('acao')
            if acao == 'salvar':
                nome = texto(request.form, 'nome', 60, obrigatorio=True)
                with escrita() as conn:
                    backup_banco()
                    conn.execute("INSERT INTO sistema_config VALUES ('nome',?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor",
                                 (nome,))
                    registrar(conn, 'Atualizar nome', 'Configurações')
                flash('Nome do sistema atualizado.', 'sucesso')
            elif acao == 'testar' and smtp:
                testar_smtp()
            else:
                raise ValueError('Esta ação está indisponível.')
        except ValueError as erro:
            return render_template('admin_config.html', smtp=smtp, erro=str(erro)), 400
        return redirect(url_for('admin.configuracoes'))
    return render_template('admin_config.html', smtp=smtp)


def testar_smtp():
    with escrita() as conn:
        if conn.execute("""SELECT 1 FROM admin_auditoria WHERE ator_id=? AND acao='Solicitar teste SMTP'
                           AND criado_em>datetime('now','-1 minute')""", (current_user.id,)).fetchone():
            raise ValueError('Aguarde um minuto antes de enviar outro teste.')
        email = conn.execute('SELECT email FROM usuarios WHERE id=?', (current_user.id,)).fetchone()['email']
        registrar(conn, 'Solicitar teste SMTP', 'Configurações')
    msg = EmailMessage()
    sucesso = False
    try:
        msg['From'] = current_app.config['STUDYMETRICS_SMTP_FROM']
        msg['To'] = email
        msg['Subject'] = 'Teste de envio do StudyMetrics'
        msg.set_content('O StudyMetrics enviou este e-mail de teste.')
        enviar_email(current_app.config, msg)
        sucesso = True
    except (ValueError, OSError, smtplib.SMTPException):
        pass
    with closing(get_db()) as conn, conn:
        registrar(conn, 'SMTP aceitou o envio' if sucesso else 'Falha no envio SMTP', 'Configurações')
    flash('O servidor SMTP aceitou o envio. Confira a caixa de entrada.' if sucesso
          else 'O envio falhou. Verifique a configuração do serviço de e-mail.', 'sucesso' if sucesso else 'erro')


def opcoes_catalogo(conn):
    materias = conn.execute('SELECT id,nome FROM materias_compartilhadas ORDER BY nome').fetchall()
    concursos = conn.execute('SELECT id,sigla,cargo,ano FROM concursos_compartilhados ORDER BY ano DESC,sigla').fetchall()
    return {'materias': materias, 'concursos': concursos}


def registro(conn, tabela, id):
    row = conn.execute(f'SELECT * FROM {tabela} WHERE id=?', (id,)).fetchone()
    if row is None:
        abort(404)
    return row


@admin.get('/materias')
def materias():
    with closing(get_db()) as conn:
        dados = paginas(conn, """SELECT m.*,
            (SELECT COUNT(*) FROM questoes_compartilhadas q WHERE q.materia_id=m.id AND q.excluida_em IS NULL) questoes
            FROM materias_compartilhadas m ORDER BY nome COLLATE NOCASE,id""")
    return render_template('admin_catalogo.html', tipo='materias', **dados)


@admin.route('/materias/nova', defaults={'id': None}, methods=['GET', 'POST'])
@admin.route('/materias/<int:id>', methods=['GET', 'POST'])
def materia(id):
    with closing(get_db()) as conn:
        item = registro(conn, 'materias_compartilhadas', id) if id else {}
    if request.method == 'GET':
        return render_template('admin_recurso.html', tipo='materia', item=item)
    try:
        acao = request.form.get('acao')
        with escrita() as conn:
            if acao == 'excluir' and id:
                confirmar()
                if conn.execute("""SELECT 1 FROM questoes_compartilhadas WHERE materia_id=?
                                 UNION ALL SELECT 1 FROM concurso_materias WHERE materia_id=?""", (id, id)).fetchone():
                    raise ValueError('A matéria tem questões ou editais vinculados. Desative-a para ocultá-la preservando os vínculos.')
                backup_banco()
                conn.execute('DELETE FROM materias_compartilhadas WHERE id=?', (id,))
                registrar(conn, 'Excluir', 'Matéria', id)
            elif acao == 'salvar':
                nome = texto(request.form, 'nome', 200, obrigatorio=True)
                valores = (nome, normalizar(nome), int(request.form.get('ativa') == '1'))
                backup_banco()
                if id:
                    conn.execute('UPDATE materias_compartilhadas SET nome=?,chave=?,ativa=? WHERE id=?', (*valores, id))
                else:
                    id = conn.execute('INSERT INTO materias_compartilhadas(nome,chave,ativa) VALUES (?,?,?)', valores).lastrowid
                registrar(conn, 'Salvar', 'Matéria', id)
            else:
                raise ValueError('Ação inválida.')
    except (ValueError, sqlite3.IntegrityError) as erro:
        mensagem = str(erro) if isinstance(erro, ValueError) else 'Já existe uma matéria com esse nome.'
        return render_template('admin_recurso.html', tipo='materia', item=item, erro=mensagem), 400
    flash('Matéria atualizada.', 'sucesso')
    return redirect(url_for('admin.materias'))


def ano_valido(valor, *, obrigatorio=False):
    if not valor and not obrigatorio:
        return None
    if isinstance(valor, (str, int)) and str(valor).isascii() and str(valor).isdigit() and 1900 <= int(valor) <= 2100:
        return int(valor)
    raise ValueError('Informe um ano entre 1900 e 2100.')


@admin.get('/concursos')
def concursos():
    with closing(get_db()) as conn:
        dados = paginas(conn, """SELECT c.*,
            (SELECT COUNT(*) FROM questoes_compartilhadas q WHERE q.concurso_id=c.id AND q.excluida_em IS NULL) questoes
            FROM concursos_compartilhados c ORDER BY ano DESC,sigla,id""")
    return render_template('admin_catalogo.html', tipo='concursos', **dados)


def materias_edital(conn, id):
    return conn.execute("""SELECT cm.materia_id,m.nome,cm.assuntos FROM concurso_materias cm
        JOIN materias_compartilhadas m ON m.id=cm.materia_id WHERE cm.concurso_id=? ORDER BY m.nome""", (id,)).fetchall()


@admin.app_template_filter()
def lista_assuntos(assuntos):
    return json.loads(assuntos)


@admin.route('/concursos/novo', defaults={'id': None}, methods=['GET', 'POST'])
@admin.route('/concursos/<int:id>', methods=['GET', 'POST'])
def concurso(id):
    with closing(get_db()) as conn:
        item = registro(conn, 'concursos_compartilhados', id) if id else {}
        dados = {'tipo': 'concurso', 'item': item, 'vinculos': materias_edital(conn, id), **opcoes_catalogo(conn)}
    if request.method == 'GET':
        return render_template('admin_recurso.html', **dados)
    try:
        with escrita() as conn:
            acao = request.form.get('acao')
            if acao == 'salvar':
                campos = ('orgao', 'sigla', 'cargo', 'banca', 'numero', 'url', 'base')
                valores = [texto(request.form, campo, 1000 if campo == 'url' else 200,
                                 obrigatorio=campo in ('orgao', 'sigla', 'cargo', 'url')) for campo in campos]
                link = urlsplit(valores[5])
                if link.scheme not in ('https', 'http') or not link.hostname or link.username or link.password:
                    raise ValueError('Informe um link HTTP ou HTTPS válido para o edital.')
                ano = ano_valido(request.form.get('ano'), obrigatorio=True)
                situacao = request.form.get('situacao')
                if situacao not in ('disponivel', 'arquivado'):
                    raise ValueError('Selecione uma situação válida.')
                backup_banco()
                if id:
                    conn.execute("""UPDATE concursos_compartilhados SET orgao=?,sigla=?,cargo=?,banca=?,numero=?,url=?,base=?,
                                 ano=?,situacao=?,atualizado_em=CURRENT_TIMESTAMP WHERE id=?""", (*valores, ano, situacao, id))
                else:
                    ids = [uuid.uuid4().hex for _ in range(3)]
                    id = conn.execute("""INSERT INTO concursos_compartilhados
                        (orgao_id,edital_id,cargo_id,orgao,sigla,cargo,banca,numero,url,base,ano,situacao)
                        VALUES (?,?,?,?,?,?,?,?,?,?,?,?)""", (*ids, *valores, ano, situacao)).lastrowid
                registrar(conn, 'Salvar', 'Concurso', id)
            elif acao in ('vincular', 'desvincular') and id:
                materia_id = request.form.get('materia_id', type=int)
                if not materia_id:
                    raise ValueError('Selecione uma matéria.')
                registro(conn, 'materias_compartilhadas', materia_id)
                if acao == 'desvincular':
                    confirmar()
                    if conn.execute("""SELECT 1 FROM questoes_compartilhadas WHERE concurso_id=? AND materia_id=?
                                     AND excluida_em IS NULL""", (id, materia_id)).fetchone():
                        raise ValueError('Há questões vinculadas a esta matéria no concurso.')
                    backup_banco()
                    conn.execute('DELETE FROM concurso_materias WHERE concurso_id=? AND materia_id=?', (id, materia_id))
                else:
                    assuntos = list(dict.fromkeys(linha.strip() for linha in
                        texto(request.form, 'assuntos', 12000, obrigatorio=True).splitlines() if linha.strip()))
                    backup_banco()
                    conn.execute("""INSERT INTO concurso_materias VALUES (?,?,?,?)
                        ON CONFLICT(concurso_id,materia_id) DO UPDATE SET assuntos=excluded.assuntos""",
                        (id, materia_id, uuid.uuid4().hex, json.dumps(assuntos, ensure_ascii=False)))
                conn.execute('UPDATE concursos_compartilhados SET atualizado_em=CURRENT_TIMESTAMP WHERE id=?', (id,))
                registrar(conn, acao, 'Concurso', id)
            else:
                raise ValueError('Ação inválida.')
    except (ValueError, sqlite3.IntegrityError) as erro:
        return render_template('admin_recurso.html', **dados, erro=str(erro) if isinstance(erro, ValueError) else 'Não foi possível salvar o vínculo.'), 400
    flash('Concurso atualizado.', 'sucesso')
    return redirect(url_for('admin.concurso', id=id))


@admin.get('/questoes')
def questoes():
    sql = """SELECT q.*,m.nome AS materia,c.sigla FROM questoes_compartilhadas q
             JOIN materias_compartilhadas m ON m.id=q.materia_id
             LEFT JOIN concursos_compartilhados c ON c.id=q.concurso_id WHERE q.excluida_em IS NULL"""
    argumentos = []
    for campo in ('materia_id', 'concurso_id', 'ano'):
        valor = request.args.get(campo, type=int)
        if valor:
            sql += f' AND q.{campo}=?'
            argumentos.append(valor)
    for campo in ('questao', 'assunto', 'banca'):
        valor = request.args.get(campo, '').strip()[:200]
        if valor:
            sql += f' AND instr(lower(q.{campo}),lower(?))>0'
            argumentos.append(valor)
    tipo = request.args.get('tipo')
    if tipo in ('mc', 'ce'):
        sql += ' AND q.tipo=?'
        argumentos.append(tipo)
    with closing(get_db()) as conn:
        dados = paginas(conn, sql + ' ORDER BY q.id DESC', argumentos)
        opcoes = opcoes_catalogo(conn)
    return render_template('admin_questoes.html', **dados, **opcoes)


def validar_questao(dados):
    if not isinstance(dados, dict):
        raise ValueError('A questão deve ser um objeto JSON.')
    q = {campo: texto(dados, campo, limite, obrigatorio=campo in ('questao', 'fonte', 'resposta_correta'))
         for campo, limite in (('questao', 20000), ('assunto', 300), ('fonte', 300), ('banca', 200),
                               ('resposta_correta', 10), ('observacao', 10000))}
    q['ano'] = ano_valido(dados.get('ano'))
    q['tipo'] = dados.get('tipo') or 'ce'
    q['alternativas'] = {}
    if q['tipo'] == 'ce' and q['resposta_correta'] in ('Certo', 'Errado'):
        return q
    if q['tipo'] == 'mc':
        opcoes = dados.get('alternativas')
        if (isinstance(opcoes, dict) and set(opcoes) in (set('ABCD'), set('ABCDE'))
                and all(isinstance(v, str) and 0 < len(v.strip()) <= 5000 for v in opcoes.values())
                and q['resposta_correta'] in opcoes):
            q['alternativas'] = {k: v.strip() for k, v in opcoes.items()}
            return q
    raise ValueError('Confira o gabarito e as alternativas. Use Certo ou Errado, ou quatro a cinco alternativas de A a E.')


def gravar_questao(conn, q, materia_id, concurso_id=None, id=None, publicada=0):
    nome = registro(conn, 'materias_compartilhadas', materia_id)['nome']
    if concurso_id and not conn.execute('SELECT 1 FROM concurso_materias WHERE concurso_id=? AND materia_id=?',
                                        (concurso_id, materia_id)).fetchone():
        raise ValueError('Vincule a matéria ao concurso antes de associar a questão.')
    anterior = registro(conn, 'questoes_compartilhadas', id) if id else None
    if anterior and anterior['materia_id'] == materia_id:
        nome = anterior['materia_nome']
    chave = chave_questao(dict(q, materia=nome))
    if anterior and all(anterior[k] == v for k, v in (
        ('materia_nome', nome), ('fonte', q['fonte']), ('questao', q['questao'])
    )):
        chave = anterior['chave']
    colunas = ('chave', 'materia_id', 'concurso_id', 'materia_nome', 'questao', 'assunto', 'fonte', 'banca',
               'ano', 'tipo', 'alternativas', 'resposta_correta', 'observacao', 'publicada')
    valores = dict(q, chave=chave, materia_id=materia_id, concurso_id=concurso_id, materia_nome=nome,
                   alternativas=json.dumps(q['alternativas'], ensure_ascii=False), publicada=publicada)
    parametros = tuple(valores[campo] for campo in colunas)
    if id:
        atribuicoes = ','.join(campo + '=?' for campo in colunas)
        conn.execute(f'UPDATE questoes_compartilhadas SET {atribuicoes} WHERE id=?', (*parametros, id))
        return id
    marcadores = ','.join('?' for _ in colunas)
    return conn.execute(f"INSERT INTO questoes_compartilhadas ({','.join(colunas)}) VALUES ({marcadores})", parametros).lastrowid


@admin.route('/questoes/nova', defaults={'id': None}, methods=['GET', 'POST'])
@admin.route('/questoes/<int:id>', methods=['GET', 'POST'])
def questao(id):
    with closing(get_db()) as conn:
        item = dict(registro(conn, 'questoes_compartilhadas', id)) if id else {}
        if item.get('excluida_em'):
            abort(404)
        dados = {'tipo': 'questao', 'item': item, 'alternativas': json.loads(item.get('alternativas', '{}')),
                 **opcoes_catalogo(conn)}
    if request.method == 'GET':
        return render_template('admin_recurso.html', **dados)
    try:
        acao = request.form.get('acao')
        with escrita() as conn:
            if id and registro(conn, 'questoes_compartilhadas', id)['excluida_em']:
                abort(404)
            if acao == 'salvar':
                campos = request.form.to_dict()
                campos['alternativas'] = {letra: campos[letra] for letra in 'ABCDE' if campos.get(letra, '').strip()}
                q = validar_questao(campos)
                materia_id = request.form.get('materia_id', type=int)
                if not materia_id:
                    raise ValueError('Selecione uma matéria compartilhada.')
                backup_banco()
                id = gravar_questao(conn, q, materia_id, request.form.get('concurso_id', type=int), id,
                                    int(request.form.get('publicada') == '1'))
            elif acao == 'excluir' and id:
                confirmar()
                backup_banco()
                # Retira do catálogo sem apagar a questão ou qualquer resposta particular.
                conn.execute('UPDATE questoes_compartilhadas SET publicada=0,excluida_em=CURRENT_TIMESTAMP WHERE id=?', (id,))
            else:
                raise ValueError('Ação inválida.')
            registrar(conn, 'Excluir' if acao == 'excluir' else 'Salvar', 'Questão', id)
    except (ValueError, sqlite3.IntegrityError) as erro:
        return render_template('admin_recurso.html', **dados, erro=str(erro) if isinstance(erro, ValueError) else 'Já existe uma questão com essa fonte, matéria e enunciado.'), 400
    flash('Catálogo atualizado.', 'sucesso')
    return redirect(url_for('admin.questoes'))


def analisar_importacao(conn, conteudo):
    try:
        itens = json.loads(conteudo)
    except (ValueError, RecursionError) as erro:
        raise ValueError('O conteúdo não é um JSON válido.') from erro
    if not isinstance(itens, list) or not 1 <= len(itens) <= 1000:
        raise ValueError('Envie uma lista com 1 a 1.000 questões.')
    materias = {row['chave']: row for row in conn.execute('SELECT * FROM materias_compartilhadas')}
    chaves = {row[0] for row in conn.execute('SELECT chave FROM questoes_compartilhadas')}
    validas, invalidas, duplicadas = [], [], []
    for posicao, item in enumerate(itens, 1):
        try:
            q = validar_questao(item)
            nome = texto(item, 'materia', 200, obrigatorio=True)
            materia = materias.get(normalizar(nome))
            if not materia:
                raise ValueError('Cadastre a matéria compartilhada antes de importar.')
            chave = chave_questao(dict(q, materia=materia['nome']))
            if chave in chaves:
                duplicadas.append(posicao)
            else:
                chaves.add(chave)
                validas.append((q, materia['id']))
        except ValueError as erro:
            invalidas.append((posicao, str(erro)))
    return validas, invalidas, duplicadas


@admin.route('/questoes/importar', methods=['GET', 'POST'])
def importar_questoes():
    if request.method == 'GET':
        return render_template('admin_importar.html')
    conteudo = request.form.get('conteudo', '')
    arquivo = request.files.get('arquivo')
    try:
        if arquivo and arquivo.filename:
            conteudo = arquivo.stream.read(1_000_001).decode('utf-8-sig')
        if len(conteudo.encode('utf-8')) > 1_000_000:
            raise ValueError('Use um arquivo de até 1 MB.')
        conteudo = conteudo.replace('\r\n', '\n').replace('\r', '\n').strip()
        assinatura = URLSafeTimedSerializer(current_app.secret_key, salt='admin-previa-importacao')
        identidade = [current_user.id, current_user.versao_sessao, hashlib.sha256(conteudo.encode()).hexdigest()]
        if request.form.get('acao') == 'importar':
            confirmar()
            if assinatura.loads(request.form.get('previa', ''), max_age=900) != identidade:
                raise ValueError('Gere uma prévia para o conteúdo atual.')
            with escrita() as conn:
                validas, invalidas, duplicadas = analisar_importacao(conn, conteudo)
                if validas:
                    backup_banco()
                for q, materia_id in validas:
                    gravar_questao(conn, q, materia_id)
                registrar(conn, f'Importar JSON: {len(validas)} novas, {len(invalidas)} inválidas, {len(duplicadas)} duplicadas', 'Questão')
            flash(f'{len(validas)} questões importadas como rascunho. {len(invalidas)} inválidas e {len(duplicadas)} duplicadas foram ignoradas.', 'sucesso')
            return redirect(url_for('admin.questoes'))
        with closing(get_db()) as conn:
            validas, invalidas, duplicadas = analisar_importacao(conn, conteudo)
        return render_template('admin_importar.html', conteudo=conteudo, previa=assinatura.dumps(identidade),
                               total=len(validas), invalidas=invalidas, duplicadas=duplicadas)
    except (BadData, UnicodeError):
        return render_template('admin_importar.html', erro='Arquivo inválido ou prévia expirada. Gere outra prévia.'), 400
    except ValueError as erro:
        return render_template('admin_importar.html', erro=str(erro), conteudo=conteudo), 400
