"""Recuperação por e-mail com links temporários e senha alterada em transação."""
import hashlib
import os
import re
import secrets
import smtplib
import ssl
import time
from contextlib import closing
from email.message import EmailMessage
from urllib.parse import urlsplit

from flask import flash, make_response, redirect, render_template, request, url_for
from flask_login import current_user, logout_user
from werkzeug.security import generate_password_hash

from database import backup_banco, get_db


def _smtp_disponivel(config):
    try:
        base = urlsplit(config['STUDYMETRICS_PUBLIC_URL'])
        porta = int(config['STUDYMETRICS_SMTP_PORT'])
    except (ValueError, TypeError):
        return False
    return bool(
        base.hostname and not base.username and not base.password and not base.query and not base.fragment
        and (base.scheme == 'https' or (
            base.scheme == 'http' and not config['SESSION_COOKIE_SECURE']
            and base.hostname in ('localhost', '127.0.0.1', '::1')
        ))
        and config['STUDYMETRICS_SMTP_HOST'] and config['STUDYMETRICS_SMTP_FROM']
        and 0 < porta <= 65535
        and bool(config['STUDYMETRICS_SMTP_USER']) == bool(config['STUDYMETRICS_SMTP_PASSWORD'])
    )


def enviar_recuperacao(config, destinatario, token):
    # A origem do link vem da instalação e nunca do cabeçalho Host da requisição.
    link = config['STUDYMETRICS_PUBLIC_URL'].rstrip('/') + url_for('redefinir_senha') + '#' + token
    mensagem = EmailMessage()
    mensagem['From'] = config['STUDYMETRICS_SMTP_FROM']
    mensagem['To'] = destinatario
    mensagem['Subject'] = 'Redefina sua senha do StudyMetrics'
    mensagem.set_content(
        f'Para escolher uma nova senha, abra o link abaixo em até 30 minutos.\n\n{link}\n\n'
        'Se você não solicitou a troca, ignore esta mensagem.'
    )
    enviar_email(config, mensagem)


def enviar_email(config, mensagem):
    with smtplib.SMTP(config['STUDYMETRICS_SMTP_HOST'], int(config['STUDYMETRICS_SMTP_PORT']), timeout=10) as servidor:
        servidor.starttls(context=ssl.create_default_context())
        if config['STUDYMETRICS_SMTP_USER']:
            servidor.login(config['STUDYMETRICS_SMTP_USER'], config['STUDYMETRICS_SMTP_PASSWORD'])
        servidor.send_message(mensagem)


def reservar_recuperacao(conn, usuario_id):
    """Registra um link ligado à versão atual da conta e limita reenvios."""
    agora = int(time.time())
    token = secrets.token_urlsafe(32)
    resumo = hashlib.sha256(token.encode()).hexdigest()
    usuario = conn.execute("""SELECT email,versao_sessao FROM usuarios
        WHERE id=? AND ativo=1 AND arquivado_em IS NULL AND email_confirmado_em IS NOT NULL""", (usuario_id,)).fetchone()
    if not usuario:
        raise ValueError('A conta deve estar ativa e ter e-mail confirmado.')
    insercao = conn.execute("""
        INSERT INTO recuperacao_senha (usuario_id, token_hash, versao_sessao, expira_em, criado_em)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(usuario_id) DO UPDATE SET token_hash=excluded.token_hash,
            versao_sessao=excluded.versao_sessao, expira_em=excluded.expira_em, criado_em=excluded.criado_em
        WHERE recuperacao_senha.criado_em <= excluded.criado_em - 60
    """, (usuario_id, resumo, usuario['versao_sessao'], agora + 1800, agora))
    if not insercao.rowcount:
        raise ValueError('Aguarde um minuto antes de solicitar outro link para esta conta.')
    return usuario['email'], token


def cancelar_recuperacao(conn, token):
    conn.execute('DELETE FROM recuperacao_senha WHERE token_hash=?', (hashlib.sha256(token.encode()).hexdigest(),))


def _pagina(**dados):
    resposta = make_response(render_template('recuperar_senha.html', **dados))
    resposta.headers['Cache-Control'] = 'no-store'
    resposta.headers['Referrer-Policy'] = 'no-referrer'
    return resposta


def configurar_smtp(app):
    for chave in ('PUBLIC_URL', 'SMTP_HOST', 'SMTP_FROM', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_PORT'):
        nome = 'STUDYMETRICS_' + chave
        app.config.setdefault(nome, os.environ.get(nome, '587' if chave == 'SMTP_PORT' else ''))


def instalar_recuperacao(app):
    configurar_smtp(app)

    @app.get('/recuperar-senha')
    def recuperar_senha():
        if not _smtp_disponivel(app.config):
            return _pagina(indisponivel=True), 503
        return _pagina(solicitar_operador=True)

    @app.route('/redefinir-senha', methods=['GET', 'POST'])
    def redefinir_senha():
        if request.method == 'GET':
            return _pagina(redefinindo=True)
        token = request.form.get('token', '')
        if not re.fullmatch(r'[A-Za-z0-9_-]{43}', token):
            return _pagina(invalido=True), 400
        resumo = hashlib.sha256(token.encode()).hexdigest()
        senha = request.form.get('senha', '')
        if not 8 <= len(senha) <= 128 or not senha.strip() or senha != request.form.get('confirmacao'):
            return _pagina(redefinindo=True, token=token, erro='Use de 8 a 128 caracteres e confirme a mesma senha.'), 400
        with closing(get_db()) as conn, conn:
            conn.execute('BEGIN IMMEDIATE')
            usuario = conn.execute("""
                SELECT u.id FROM recuperacao_senha r JOIN usuarios u ON u.id=r.usuario_id
                WHERE r.token_hash=? AND r.expira_em>? AND r.versao_sessao=u.versao_sessao
                    AND u.ativo=1 AND u.arquivado_em IS NULL AND u.email_confirmado_em IS NOT NULL
            """, (resumo, int(time.time()))).fetchone()
            if not usuario:
                return _pagina(invalido=True), 400
            backup_banco()
            senha_hash = generate_password_hash(senha)
            conn.execute('DELETE FROM recuperacao_senha WHERE usuario_id=?', (usuario['id'],))
            conn.execute("""
                UPDATE usuarios SET senha_hash=?, atualizado_em=CURRENT_TIMESTAMP,
                    versao_sessao=versao_sessao+1 WHERE id=?
            """, (senha_hash, usuario['id']))
        if current_user.is_authenticated:
            logout_user()
        flash('Senha redefinida. Entre com a nova senha.', 'sucesso')
        return redirect(url_for('login'))
