from contextlib import closing
import database


def cliente_autenticado(app):
    # Os testes legados exercitam as APIs, enquanto test_auth cobre a proteção CSRF.
    app.config['WTF_CSRF_ENABLED'] = False
    with closing(database.get_db()) as conn, conn:
        conn.execute("INSERT INTO usuarios (nome, email, senha_hash, acesso_dados) VALUES ('Teste', 'teste@example.test', 'teste', 1)")
        usuario_id = conn.execute('SELECT id FROM usuarios WHERE email = ?', ('teste@example.test',)).fetchone()['id']
    cliente = app.test_client()
    with cliente.session_transaction() as sessao:
        sessao['_user_id'] = str(usuario_id)
        sessao['_fresh'] = True
    return cliente
