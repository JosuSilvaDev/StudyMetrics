import json
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database

# A importação de app inicializa o banco. Nunca use o banco real neste teste.
_import_temp = tempfile.TemporaryDirectory()
_anterior = database.DATABASE
database.DATABASE = Path(_import_temp.name) / 'import.db'
import app
database.DATABASE = _anterior


class IsolamentoContasTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'teste.db'
        database.init_db()
        self.config = dict(app.app.config)
        app.app.config.update(TESTING=True, WTF_CSRF_ENABLED=False)
        with closing(database.get_db()) as conn, conn:
            conn.execute("INSERT INTO usuarios (nome,email,senha_hash,acesso_dados) VALUES ('Original','a@example.test','x',1)")
            conn.execute("INSERT INTO usuarios (nome,email,senha_hash,acesso_dados) VALUES ('Outra','b@example.test','x',0)")
            ids = [r['id'] for r in conn.execute('SELECT id FROM usuarios ORDER BY id')]
        self.a, self.b = [app.app.test_client(), app.app.test_client()]
        for cliente, usuario_id in zip((self.a, self.b), ids):
            with cliente.session_transaction() as sessao:
                sessao['_user_id'] = str(usuario_id)
                sessao['_fresh'] = True

    def tearDown(self):
        app.app.config.clear()
        app.app.config.update(self.config)
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def test_separacao_de_todos_os_dados_e_ids(self):
        materia = {'nome': 'Matéria privada A', 'assunto': 'Assunto A'}
        r = self.a.post('/api/materias', json=materia)
        self.assertEqual(r.status_code, 201)
        materia_id = r.json['id']
        sessao = {'materia': materia['nome'], 'assunto': materia['assunto'], 'tempo_segundos': 500, 'questoes_realizadas': 2, 'acertos': 1}
        r = self.a.post('/api/sessoes', json=sessao)
        self.assertEqual(r.status_code, 201)
        sessao_id = r.json['id']
        erro = {'questao': 'Enunciado privado A', 'materia': materia['nome'], 'assunto': materia['assunto'],
                'motivo': 'esqueci', 'resposta_correta': 'Certo', 'para_revisar': True, 'tipo': 'ce'}
        r = self.a.post('/api/erros', json=erro)
        self.assertEqual(r.status_code, 201)
        erro_id = r.json['id']
        self.assertEqual(self.a.post('/api/revisoes', json={'itens': [{'erro_id': erro_id, 'acertou': True}]}).status_code, 201)
        self.assertEqual(self.a.put('/api/perfil', json={'nome': 'Perfil A'}).status_code, 200)
        self.assertEqual(self.a.put('/api/calendario-anotacoes/2026-12-10', json={'texto': 'Anotação A'}).status_code, 200)
        self.assertEqual(self.a.put('/api/metas-semanais', json={'segundos': 1200, 'questoes': 12}).status_code, 200)
        evento = {'id': 'mesmo-id', 'questao_chave': 'uma-chave', 'resposta': 'Certo', 'criado_em': datetime.now(timezone.utc).isoformat()}
        self.assertEqual(self.a.post('/api/banco/respostas', json=evento).status_code, 201)

        for rota in ('/api/materias', '/api/sessoes', '/api/erros', '/api/revisoes/questoes'):
            self.assertEqual(self.b.get(rota).json, [], rota)
        self.assertEqual(self.b.get('/api/perfil').json['nome'], '')
        self.assertEqual(self.b.get('/api/calendario-anotacoes').json, {})
        self.assertEqual(self.b.get('/api/metas-semanais').json['meta_segundos'], 10800)
        self.assertEqual(self.b.get('/api/dashboard').json['total_questoes'], 0)
        self.assertEqual(self.b.get('/api/dashboard').json['total_erros'], 0)
        self.assertEqual(self.b.put(f'/api/materias/{materia_id}', json=materia).status_code, 404)
        self.assertEqual(self.b.delete(f'/api/materias/{materia_id}').status_code, 404)
        self.assertEqual(self.b.delete(f'/api/sessoes/{sessao_id}').status_code, 404)
        self.assertEqual(self.b.post('/api/revisoes', json={'itens': [{'erro_id': erro_id, 'acertou': True}]}).status_code, 400)

        # Valores e identificadores iguais em contas diferentes não se sobrescrevem.
        self.assertEqual(self.b.post('/api/banco/respostas', json={**evento, 'resposta': 'Errado'}).status_code, 201)
        self.assertEqual(self.b.put('/api/calendario-anotacoes/2026-12-10', json={'texto': 'Anotação B'}).status_code, 200)
        self.assertEqual(self.b.put('/api/metas-semanais', json={'segundos': 2400, 'questoes': 24}).status_code, 200)
        self.assertEqual(self.b.put('/api/perfil', json={'nome': 'Perfil B'}).status_code, 200)
        self.assertEqual(self.b.post('/api/materias', json=materia).status_code, 201)
        self.assertEqual(self.a.get('/api/perfil').json['nome'], 'Perfil A')
        self.assertEqual(self.a.get('/api/calendario-anotacoes').json['2026-12-10'], 'Anotação A')
        self.assertEqual(self.a.get('/api/metas-semanais').json['meta_segundos'], 1200)
        self.assertEqual(self.a.get('/api/dashboard').json['total_questoes'], 2)
        self.assertEqual(len(self.a.get('/api/materias').json), 1)
        self.assertEqual(len(self.a.get('/api/sessoes').json), 1)
        self.assertEqual(len(self.a.get('/api/erros').json), 1)

    def test_mesma_questao_no_caderno_e_respostas_independentes(self):
        questao = {'fonte': 'Fonte', 'materia': 'Direito', 'questao': 'Enunciado', 'resposta_correta': 'Certo', 'tipo': 'ce'}
        evento = {'id': 'identico', 'questao_chave': json.dumps(['Fonte', 'Direito', 'Enunciado']),
                  'resposta': 'Errado', 'criado_em': datetime.now(timezone.utc).isoformat(), 'questao': questao}
        for cliente in (self.a, self.b):
            self.assertEqual(cliente.post('/api/banco/respostas', json=evento).status_code, 201)
            self.assertEqual(cliente.post('/api/banco/respostas', json=evento).status_code, 200)
            self.assertEqual(cliente.post('/api/banco/caderno', json=questao).status_code, 200)
            self.assertEqual(len(cliente.get('/api/erros').json), 1)
        self.assertNotEqual(self.a.get('/api/erros').json[0]['id'], self.b.get('/api/erros').json[0]['id'])


if __name__ == '__main__':
    unittest.main()
