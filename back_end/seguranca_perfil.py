import smtplib
import time
from contextlib import closing
from email.message import EmailMessage
from hashlib import sha256

from flask import flash, make_response, redirect, render_template, request, url_for
from flask_login import current_user, logout_user
from itsdangerous import BadData, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

from database import get_db
from recuperacao import _smtp_disponivel, configurar_smtp, enviar_email


def instalar_seguranca_perfil(app):
    configurar_smtp(app)
    tokens = URLSafeTimedSerializer(app.secret_key, salt='confirmacao-email-perfil')

    def conta():
        with closing(get_db()) as conn:
            return conn.execute('SELECT * FROM usuarios WHERE id=?', (current_user.id,)).fetchone()

    def dados_token(usuario):
        email_hash = sha256(usuario['email'].encode()).hexdigest()
        return [usuario['id'], email_hash, usuario['versao_sessao']]

    def pagina(usuario, *, token=None, erro=None, status=200):
        resposta = make_response(render_template(
            'seguranca_perfil.html', usuario=usuario, token=token, erro=erro,
            smtp_disponivel=_smtp_disponivel(app.config)
        ), status)
        resposta.headers['Cache-Control'] = 'no-store'
        resposta.headers['Referrer-Policy'] = 'no-referrer'
        return resposta

    @app.get('/perfil/seguranca')
    def seguranca_perfil():
        return pagina(conta())

    @app.post('/perfil/seguranca/senha')
    def alterar_senha_perfil():
        usuario = conta()
        atual = request.form.get('senha_atual', '')
        nova = request.form.get('nova_senha', '')
        if not 8 <= len(nova) <= 128 or not nova.strip() or nova != request.form.get('confirmacao'):
            return pagina(usuario, erro='Use de 8 a 128 caracteres e confirme a mesma senha.', status=400)
        if len(atual) > 128 or not check_password_hash(usuario['senha_hash'], atual):
            return pagina(usuario, erro='A senha atual está incorreta.', status=400)
        if nova == atual:
            return pagina(usuario, erro='Escolha uma senha diferente da atual.', status=400)
        senha_hash = generate_password_hash(nova)
        with closing(get_db()) as conn, conn:
            atualizado = conn.execute("""
                UPDATE usuarios SET senha_hash=?, atualizado_em=CURRENT_TIMESTAMP,
                    versao_sessao=versao_sessao+1
                WHERE id=? AND ativo=1 AND versao_sessao=? AND senha_hash=?
            """, (senha_hash, current_user.id, current_user.versao_sessao, usuario['senha_hash']))
            if not atualizado.rowcount:
                return pagina(usuario, erro='A sessão mudou. Entre novamente.', status=409)
        logout_user()
        flash('Senha alterada. Entre novamente com a nova senha.', 'sucesso')
        return redirect(url_for('login'))

    @app.post('/perfil/seguranca/enviar-confirmacao')
    def enviar_confirmacao_perfil():
        usuario = conta()
        if usuario['email_confirmado_em']:
            return redirect(url_for('seguranca_perfil'))
        if not _smtp_disponivel(app.config):
            return pagina(usuario, erro='O envio de e-mail está indisponível.', status=503)
        agora = int(time.time())
        with closing(get_db()) as conn, conn:
            reservado = conn.execute("""
                UPDATE usuarios SET confirmacao_enviada_em=?
                WHERE id=? AND versao_sessao=? AND email_confirmado_em IS NULL
                  AND confirmacao_enviada_em<=?
            """, (agora, usuario['id'], usuario['versao_sessao'], agora - 60))
            if not reservado.rowcount:
                return pagina(usuario, erro='Aguarde um minuto antes de pedir outro link.', status=429)
        token = tokens.dumps(dados_token(usuario))
        link = app.config['STUDYMETRICS_PUBLIC_URL'].rstrip('/') + url_for('confirmar_email_perfil', token=token)
        mensagem = EmailMessage()
        mensagem['From'] = app.config['STUDYMETRICS_SMTP_FROM']
        mensagem['To'] = usuario['email']
        mensagem['Subject'] = 'Confirme seu e-mail no StudyMetrics'
        mensagem.set_content(f'Abra o link em até 30 minutos e confirme seu e-mail no StudyMetrics.\n\n{link}')
        try:
            enviar_email(app.config, mensagem)
        except (OSError, ValueError, smtplib.SMTPException):
            app.logger.error('Falha no envio da confirmação de e-mail. Verifique o SMTP.')
            return pagina(usuario, erro='Não foi possível enviar o e-mail. Tente novamente em um minuto.', status=502)
        flash('Link enviado. Confira sua caixa de entrada.', 'sucesso')
        return redirect(url_for('seguranca_perfil'))

    @app.route('/perfil/seguranca/confirmar-email', methods=['GET', 'POST'])
    def confirmar_email_perfil():
        usuario = conta()
        token = (request.form if request.method == 'POST' else request.args).get('token', '')
        try:
            dados = tokens.loads(token, max_age=1800)
        except BadData:
            dados = None
        if dados != dados_token(usuario):
            return pagina(usuario, erro='Link inválido ou expirado. Solicite um novo na conta correspondente.', status=400)
        if request.method == 'GET' and not usuario['email_confirmado_em']:
            return pagina(usuario, token=token)
        if request.method == 'POST':
            with closing(get_db()) as conn, conn:
                atualizado = conn.execute("""
                    UPDATE usuarios SET email_confirmado_em=CURRENT_TIMESTAMP
                    WHERE id=? AND email=? AND versao_sessao=? AND ativo=1 AND email_confirmado_em IS NULL
                """, (usuario['id'], usuario['email'], usuario['versao_sessao']))
            if atualizado.rowcount:
                flash('E-mail da conta confirmado.', 'sucesso')
        return redirect(url_for('seguranca_perfil'))
