import re
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
import app


class AuthTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'auth.db'
        database.init_db()
        self.app = app.app
        self.instance_path = self.app.instance_path
        self.app.instance_path = self.temp.name
        self.config = dict(self.app.config)
        self.app.config.update(TESTING=True, WTF_CSRF_ENABLED=True, STUDYMETRICS_OWNER_EMAIL='original@example.test')
        self.cliente = self.app.test_client()

    def tearDown(self):
        self.app.config.clear()
        self.app.config.update(self.config)
        self.app.instance_path = self.instance_path
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def token(self, path):
        html = self.cliente.get(path).get_data(as_text=True)
        return re.search(r'name="csrf_token" value="([^"]+)', html).group(1)

    def cadastro(self, email):
        return self.cliente.post('/cadastro', data={'csrf_token': self.token('/cadastro'), 'nome':'Ana Silva', 'email':email,
            'senha':'segredo123', 'confirmacao':'segredo123'})

    def entrar(self, email):
        return self.cliente.post('/login', data={'csrf_token':self.token('/login'), 'email':email, 'senha':'segredo123'})

    def test_protecao_cadastro_login_logout_e_csrf(self):
        self.assertEqual(self.cliente.get('/api/dashboard').status_code, 401)
        self.assertEqual(self.cliente.get('/cadastro').status_code, 503)
        self.assertEqual(self.cliente.post('/cadastro', data={}).status_code, 400)
        runner = self.app.test_cli_runner()
        resultado = runner.invoke(args=['criar-conta-original', '--nome', 'Ana Silva', '--email', 'original@example.test'], input='segredo123\nsegredo123\n')
        self.assertEqual(resultado.exit_code, 0, resultado.output)
        invalido = self.cliente.post('/cadastro', data={'csrf_token':self.token('/cadastro'), 'nome':'Ana Silva', 'email':'x', 'senha':'abc', 'confirmacao':'xyz'})
        self.assertEqual(invalido.status_code, 200)
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM usuarios').fetchone()[0], 1)
        self.assertEqual(self.cadastro('ORIGINAL@example.test').status_code, 200)
        incorreto = self.cliente.post('/login', data={'csrf_token':self.token('/login'), 'email':'original@example.test', 'senha':'senha-errada'})
        self.assertEqual(incorreto.status_code, 200)
        self.assertEqual(self.cliente.get('/api/dashboard').status_code, 401)
        with closing(database.get_db()) as conn:
            usuario = conn.execute('SELECT * FROM usuarios').fetchone()
            self.assertNotEqual(usuario['senha_hash'], 'segredo123')
            self.assertEqual((usuario['permissao'], usuario['acesso_dados']), ('estudante', 1))
        self.assertEqual(self.entrar('original@example.test').status_code, 302)
        self.assertEqual(self.cliente.get('/admin').status_code, 403)
        self.assertEqual(self.cliente.get('/api/dashboard').status_code, 200)
        self.assertEqual(self.cliente.get('/api/dashboard', headers={'X-StudyMetrics-User': '999999'}).status_code, 409)
        self.assertEqual(self.cliente.put('/api/perfil', json={}).status_code, 400)
        token = self.token('/')
        self.assertEqual(self.cliente.post('/logout', data={'csrf_token':token}).status_code, 302)
        self.assertEqual(self.cliente.get('/api/dashboard').status_code, 401)
        self.assertEqual(self.cadastro('nova@example.test').status_code, 302)
        self.assertEqual(self.entrar('nova@example.test').status_code, 302)
        self.assertEqual(self.cliente.get('/api/dashboard').status_code, 200)
        self.assertEqual(self.cliente.get('/').status_code, 200)

    def test_criar_conta_original_vincula_dados_e_nao_substitui_vinculo(self):
        with closing(database.get_db()) as conn, conn:
            conn.execute("INSERT INTO materias (nome, assunto) VALUES ('Português', 'Sintaxe')")
        runner = self.app.test_cli_runner()
        args = ['criar-conta-original', '--nome', 'Ana Silva', '--email', 'original@example.test']
        resultado = runner.invoke(args=args, input='segredo123\nsegredo123\n')
        self.assertEqual(resultado.exit_code, 0, resultado.output)
        with closing(database.get_db()) as conn:
            usuario = conn.execute('SELECT id, acesso_dados FROM usuarios').fetchone()
            materia = conn.execute('SELECT nome, assunto, usuario_id FROM materias').fetchone()
            self.assertEqual((materia['nome'], materia['assunto'], materia['usuario_id']), ('Português', 'Sintaxe', usuario['id']))
            self.assertEqual(usuario['acesso_dados'], 1)
        resultado = runner.invoke(args=['criar-conta-original', '--nome', 'Outra Pessoa', '--email', 'outra@example.test'], input='segredo123\nsegredo123\n')
        self.assertNotEqual(resultado.exit_code, 0)
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM usuarios').fetchone()[0], 1)
            self.assertEqual(conn.execute('SELECT usuario_id FROM materias').fetchone()[0], usuario['id'])

    def test_falha_na_vinculacao_reverte_usuario_e_dados(self):
        with closing(database.get_db()) as conn, conn:
            conn.execute("INSERT INTO materias (nome, assunto) VALUES ('Português', 'Sintaxe')")

        def falhar_apos_atualizar(conn, usuario_id):
            conn.execute('UPDATE materias SET usuario_id=?', (usuario_id,))
            raise ValueError('Falha de teste')

        with patch('auth.vincular_registros_originais', side_effect=falhar_apos_atualizar):
            resultado = self.app.test_cli_runner().invoke(
                args=['criar-conta-original', '--nome', 'Ana Silva', '--email', 'original@example.test'],
                input='segredo123\nsegredo123\n')
        self.assertNotEqual(resultado.exit_code, 0)
        self.assertIn('Falha de teste', resultado.output)
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM usuarios').fetchone()[0], 0)
            self.assertIsNone(conn.execute('SELECT usuario_id FROM materias').fetchone()[0])
        self.assertEqual(self.cliente.get('/cadastro').status_code, 503)

    def test_concorrencia_nao_cria_conta_incompleta(self):
        def conexao_sem_espera():
            conn = sqlite3.connect(database.DATABASE, timeout=0)
            conn.row_factory = sqlite3.Row
            return conn

        with closing(database.get_db()) as bloqueio:
            bloqueio.execute('BEGIN IMMEDIATE')
            with patch('auth.get_db', side_effect=conexao_sem_espera):
                resultado = self.app.test_cli_runner().invoke(
                    args=['criar-conta-original', '--nome', 'Ana Silva', '--email', 'original@example.test'],
                    input='segredo123\nsegredo123\n')
            self.assertNotEqual(resultado.exit_code, 0)
            bloqueio.rollback()
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM usuarios').fetchone()[0], 0)
        self.assertEqual(self.cliente.get('/cadastro').status_code, 503)

    def test_limite_de_tentativas_e_recuperacao_indisponivel(self):
        for _ in range(5):
            resposta = self.cliente.post('/login', data={'csrf_token': self.token('/login'), 'email':'x@example.test', 'senha':'senha-errada'})
            self.assertEqual(resposta.status_code, 200)
        resposta = self.cliente.post('/login', data={'csrf_token': self.token('/login'), 'email':'x@example.test', 'senha':'senha-errada'})
        self.assertEqual(resposta.status_code, 429)
        self.assertEqual(self.cliente.get('/recuperar-senha').status_code, 503)

    def test_comandos_administrativos_e_vinculacao(self):
        runner = self.app.test_cli_runner()
        resultado = runner.invoke(args=['criar-administrador', '--nome', 'Admin Original', '--email', 'admin@example.test'], input='senha-forte-123\nsenha-forte-123\n')
        self.assertEqual(resultado.exit_code, 0, resultado.output)
        self.assertNotEqual(runner.invoke(args=['criar-administrador', '--nome', 'Outro Admin', '--email', 'outro@example.test'], input='senha-forte-123\nsenha-forte-123\n').exit_code, 0)
        resultado = runner.invoke(args=['vincular-dados-originais', '--email', 'admin@example.test'], input='y\n')
        self.assertEqual(resultado.exit_code, 0, resultado.output)
        with closing(database.get_db()) as conn:
            usuario = conn.execute('SELECT * FROM usuarios WHERE email=?', ('admin@example.test',)).fetchone()
            self.assertEqual((usuario['permissao'], usuario['acesso_dados']), ('administrador', 1))
        self.assertNotEqual(runner.invoke(args=['vincular-dados-originais', '--email', 'admin@example.test'], input='y\n').exit_code, 0)
        login = self.cliente.post('/login', data={
            'csrf_token': self.token('/login'), 'email': 'admin@example.test', 'senha': 'senha-forte-123'
        })
        self.assertEqual(login.status_code, 302)
        painel = self.cliente.get('/admin')
        self.assertEqual(painel.status_code, 200)
        self.assertEqual(painel.headers['Cache-Control'], 'no-store')
        self.assertIn('admin@example.test', self.cliente.get('/admin/usuarios').get_data(as_text=True))
