import hashlib
import os
import re
import secrets
import sqlite3
import time
from contextlib import closing
from pathlib import Path

from flask import jsonify, redirect, render_template, request, session, url_for
from flask_login import LoginManager, UserMixin, current_user, login_user, logout_user
from flask_wtf.csrf import CSRFProtect, generate_csrf
from werkzeug.security import check_password_hash, generate_password_hash
import click

from database import get_db, vincular_dados_originais as vincular_registros_originais
from seguranca_perfil import instalar_seguranca_perfil
from recuperacao import instalar_recuperacao


class Usuario(UserMixin):
    def __init__(self, row):
        self.id = str(row['id'])
        self.nome = row['nome']
        self.permissao = row['permissao']
        self.ativo = bool(row['ativo'])
        self.acesso_dados = bool(row['acesso_dados'])
        self.versao_sessao = row['versao_sessao']

    def get_id(self):
        return f'{self.id}:{self.versao_sessao}' if self.versao_sessao else self.id

    @property
    def is_active(self):
        return self.ativo


def chave_local(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as arquivo:
            arquivo.write(secrets.token_urlsafe(48))
    except FileExistsError:
        pass
    return path.read_text(encoding='utf-8').strip()


def instalar_auth(app):
    pasta = Path(app.instance_path)
    producao = os.environ.get('STUDYMETRICS_ENV', 'development').lower() == 'production'
    segredo = os.environ.get('STUDYMETRICS_SECRET_KEY')
    if producao and (not segredo or len(segredo) < 32):
        raise RuntimeError('Defina STUDYMETRICS_SECRET_KEY com pelo menos 32 caracteres em produção.')
    app.config.update(SECRET_KEY=segredo or chave_local(pasta / 'session.key'),
                      SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Lax',
                      SESSION_COOKIE_SECURE=producao or os.environ.get('STUDYMETRICS_HTTPS') == '1',
                      REMEMBER_COOKIE_HTTPONLY=True, REMEMBER_COOKIE_SAMESITE='Lax',
                      REMEMBER_COOKIE_SECURE=producao or os.environ.get('STUDYMETRICS_HTTPS') == '1')
    login = LoginManager(app)
    login.login_view = 'login'

    @login.user_loader
    def carregar_usuario(user_id):
        with closing(get_db()) as conn:
            row = conn.execute('SELECT * FROM usuarios WHERE id = ?', (user_id.split(':', 1)[0],)).fetchone()
        if row and row['ativo']:
            usuario = Usuario(row)
            if usuario.get_id() == user_id:
                return usuario
        return None

    @app.before_request
    def proteger():
        if request.endpoint in ('login', 'cadastro', 'recuperar_senha', 'redefinir_senha', 'static') or request.endpoint is None:
            return None
        if not current_user.is_authenticated:
            if request.path.startswith('/api/'):
                return jsonify(erro='Autenticação necessária.'), 401
            if request.endpoint == 'confirmar_email_perfil' and request.method == 'GET':
                token = request.args.get('token', '')
                if 0 < len(token) <= 1024:
                    session['confirmacao_email_pendente'] = token
            return redirect(url_for('login'))
        usuario_pagina = request.headers.get('X-StudyMetrics-User')
        if usuario_pagina is not None and usuario_pagina != current_user.id:
            return jsonify(erro='A conta da sessão mudou. Atualize a página.'), 409
        if request.endpoint == 'admin.importar_questoes':
            request.max_content_length = 2_300_000
            request.max_form_memory_size = 1_100_000

    csrf = CSRFProtect(app)
    instalar_seguranca_perfil(app)
    instalar_recuperacao(app)

    @app.after_request
    def fornecer_csrf(response):
        if request.method == 'GET' and request.endpoint != 'static':
            response.set_cookie('studymetrics_csrf', generate_csrf(), secure=app.config['SESSION_COOKIE_SECURE'],
                                httponly=False, samesite='Strict')
        return response

    @app.route('/login', methods=['GET', 'POST'])
    def login():
        if current_user.is_authenticated:
            return redirect(url_for('index'))
        erro = None
        if request.method == 'POST':
            email = request.form.get('email', '').strip().casefold()
            senha = request.form.get('senha', '')
            chave = hashlib.sha256((email + '|' + (request.remote_addr or '')).encode()).hexdigest()
            agora = int(time.time())
            with closing(get_db()) as conn, conn:
                tentativa = conn.execute('SELECT * FROM tentativas_login WHERE chave = ?', (chave,)).fetchone()
                if tentativa and tentativa['bloqueado_ate'] > agora and tentativa['tentativas'] >= 5:
                    return render_template('auth.html', modo='login', erro='Muitas tentativas. Aguarde 15 minutos e tente novamente.'), 429
                row = conn.execute('SELECT * FROM usuarios WHERE email = ?', (email,)).fetchone()
                valido = bool(row and row['ativo'] and check_password_hash(row['senha_hash'], senha))
                if valido:
                    conn.execute('DELETE FROM tentativas_login WHERE chave = ?', (chave,))
                    conn.execute('UPDATE usuarios SET ultimo_acesso=CURRENT_TIMESTAMP WHERE id=?', (row['id'],))
                else:
                    contagem = (tentativa['tentativas'] if tentativa and tentativa['bloqueado_ate'] > agora else 0) + 1
                    conn.execute('INSERT INTO tentativas_login VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET tentativas=excluded.tentativas, bloqueado_ate=excluded.bloqueado_ate', (chave, contagem, agora + 900))
            if valido:
                token_pendente = session.get('confirmacao_email_pendente')
                session.clear()
                login_user(Usuario(row), remember=request.form.get('lembrar') == '1', fresh=True)
                if token_pendente:
                    return redirect(url_for('confirmar_email_perfil', token=token_pendente))
                return redirect(url_for('index'))
            erro = 'E-mail ou senha inválidos.'
        return render_template('auth.html', modo='login', erro=erro)

    @app.route('/cadastro', methods=['GET', 'POST'])
    def cadastro():
        if current_user.is_authenticated:
            return redirect(url_for('index'))
        erro = None
        with closing(get_db()) as conn:
            original_configurada = conn.execute('SELECT 1 FROM usuarios WHERE acesso_dados=1').fetchone()
        if not original_configurada:
            return render_template('auth.html', modo='cadastro', erro='O cadastro ficará disponível após configurar a conta original.'), 503
        if request.method == 'POST':
            nome = request.form.get('nome', '').strip()
            email = request.form.get('email', '').strip().casefold()
            senha = request.form.get('senha', '')
            confirmacao = request.form.get('confirmacao', '')
            if not 2 <= len(nome) <= 200 or len(nome.split()) < 2 or len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
                erro = 'Informe seu nome completo e um e-mail válido.'
            elif not 8 <= len(senha) <= 128 or senha != confirmacao:
                erro = 'A senha deve ter de 8 a 128 caracteres e coincidir com a confirmação.'
            else:
                try:
                    with closing(get_db()) as conn, conn:
                        conn.execute('BEGIN IMMEDIATE')
                        if not conn.execute('SELECT 1 FROM usuarios WHERE acesso_dados=1').fetchone():
                            return render_template('auth.html', modo='cadastro', erro='O cadastro ficará disponível após configurar a conta original.'), 503
                        conn.execute('INSERT INTO usuarios (nome,email,senha_hash,permissao,acesso_dados) VALUES (?,?,?,?,0)',
                                     (nome, email, generate_password_hash(senha), 'estudante'))
                    return redirect(url_for('login', cadastrado=1))
                except sqlite3.IntegrityError:
                    erro = 'Não foi possível criar a conta com este e-mail.'
        return render_template('auth.html', modo='cadastro', erro=erro)

    @app.route('/acesso-limitado')
    def acesso_limitado():
        return render_template('acesso_limitado.html')

    @app.cli.command('criar-administrador')
    @click.option('--nome', prompt=True)
    @click.option('--email', prompt=True)
    @click.password_option(prompt='Senha', confirmation_prompt=True)
    def criar_administrador(nome, email, password):
        email = email.strip().casefold()
        if len(nome.strip().split()) < 2 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or not 8 <= len(password) <= 128:
            raise click.ClickException('Nome completo, e-mail e senha válida são obrigatórios.')
        with closing(get_db()) as conn, conn:
            conn.execute('BEGIN IMMEDIATE')
            if conn.execute("SELECT 1 FROM usuarios WHERE permissao='administrador' LIMIT 1").fetchone():
                raise click.ClickException('Já existe um administrador.')
            if conn.execute('SELECT 1 FROM usuarios WHERE email=?', (email,)).fetchone():
                raise click.ClickException('Já existe uma conta com esse e-mail; não foi alterada.')
            conn.execute("INSERT INTO usuarios (nome,email,senha_hash,permissao) VALUES (?,?,?,'administrador')", (nome.strip(), email, generate_password_hash(password)))
        click.echo('Administrador criado; os dados anteriores não foram vinculados.')

    @app.cli.command('vincular-dados-originais')
    @click.option('--email', required=True)
    @click.confirmation_option(prompt='Vincular os dados antigos a esta conta?')
    def vincular_dados_originais(email):
        with closing(get_db()) as conn, conn:
            conn.execute('BEGIN IMMEDIATE')
            destino = conn.execute('SELECT id FROM usuarios WHERE email=? AND ativo=1', (email.strip().casefold(),)).fetchone()
            if not destino:
                raise click.ClickException('Conta não encontrada.')
            if conn.execute('SELECT 1 FROM usuarios WHERE acesso_dados=1').fetchone():
                raise click.ClickException('Os dados já estão vinculados; nenhuma alteração foi feita.')
            try:
                vincular_registros_originais(conn, destino['id'])
            except ValueError as exc:
                raise click.ClickException(str(exc)) from exc
        click.echo('Dados antigos vinculados à conta selecionada.')

    @app.cli.command('criar-conta-original')
    @click.option('--nome', prompt=True)
    @click.option('--email', prompt=True)
    @click.password_option(prompt='Senha', confirmation_prompt=True)
    def criar_conta_original(nome, email, password):
        """Cria a conta original e vincula os dados antigos em uma transação."""
        email = email.strip().casefold()
        nome = nome.strip()
        if not 2 <= len(nome) <= 200 or len(nome.split()) < 2 or len(email) > 254 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email) or not 8 <= len(password) <= 128:
            raise click.ClickException('Nome completo, e-mail e senha válida são obrigatórios.')
        senha_hash = generate_password_hash(password)
        with closing(get_db()) as conn, conn:
            conn.execute('BEGIN IMMEDIATE')
            if conn.execute('SELECT 1 FROM usuarios WHERE acesso_dados=1').fetchone():
                raise click.ClickException('Os dados já estão vinculados; nenhuma alteração foi feita.')
            if conn.execute('SELECT 1 FROM usuarios WHERE email=?', (email,)).fetchone():
                raise click.ClickException('Já existe uma conta com esse e-mail; use vincular-dados-originais para uma conta existente.')
            usuario_id = conn.execute(
                "INSERT INTO usuarios (nome,email,senha_hash,permissao,acesso_dados) VALUES (?,?,?,'estudante',0)",
                (nome, email, senha_hash)).lastrowid
            try:
                vincular_registros_originais(conn, usuario_id)
            except ValueError as exc:
                raise click.ClickException(str(exc)) from exc
        click.echo('Conta original criada e dados antigos vinculados. O cadastro de outras contas está disponível.')

    @app.route('/logout', methods=['POST'])
    def logout():
        logout_user()
        session.clear()
        return redirect(url_for('login'))
