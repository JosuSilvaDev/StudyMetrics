import json
import sys
import tempfile
import unittest
from contextlib import closing
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
import app
from auth_fixture import cliente_autenticado


class RespostasBancoAutomaticasTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'teste.db'
        database.init_db()
        self.client = cliente_autenticado(app.app)
        self.questao = {'fonte': 'Prova', 'materia': 'Direito', 'assunto': 'Civil', 'questao': 'Enunciado?', 'tipo': 'ce', 'resposta_correta': 'Certo'}
        self.tentativa = {'id': 'teste', 'questao_chave': json.dumps(['Prova', 'Direito', 'Enunciado?'], ensure_ascii=False, separators=(',', ':')), 'resposta': 'Errado', 'criado_em': datetime.now(timezone.utc).isoformat(), 'questao': self.questao}

    def tearDown(self):
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def test_erro_automatico_idempotente_e_reativacao(self):
        self.assertEqual(self.client.post('/api/banco/respostas', json=self.tentativa).status_code, 201)
        self.assertEqual(self.client.post('/api/banco/respostas', json=self.tentativa).status_code, 200)
        with closing(database.get_db()) as conn, conn:
            erros = conn.execute('SELECT * FROM erros').fetchall()
            self.assertEqual(len(erros), 1)
            self.assertEqual((erros[0]['assunto'], erros[0]['para_revisar']), ('Civil', 1))
            conn.execute('INSERT INTO revisoes_itens (usuario_id, revisao_id, erro_id, acertou) VALUES (?, 1, ?, 1)', (erros[0]['usuario_id'], erros[0]['id']))
            conn.execute('UPDATE erros SET para_revisar=0 WHERE id=?', (erros[0]['id'],))
        self.assertEqual(self.client.post('/api/banco/respostas', json={**self.tentativa, 'id':'nova', 'criado_em':datetime.now(timezone.utc).isoformat()}).status_code, 201)
        with closing(database.get_db()) as conn:
            erro = conn.execute('SELECT * FROM erros').fetchone()
            self.assertEqual(erro['para_revisar'], 1)
            self.assertEqual(erro['reinicio_item_id'], 1)
            self.assertEqual(conn.execute('SELECT count(*) FROM erros').fetchone()[0], 1)
            self.assertEqual(conn.execute('SELECT count(*) FROM revisoes_itens').fetchone()[0], 1)
            self.assertEqual(conn.execute('SELECT count(*) FROM respostas_banco').fetchone()[0], 2)
        antiga = (datetime.now(timezone.utc) - timedelta(days=1)).isoformat()
        self.client.post('/api/banco/respostas', json={**self.tentativa, 'id':'atrasada', 'criado_em':antiga})
        with closing(database.get_db()) as conn:
            erro = conn.execute('SELECT * FROM erros').fetchone()
            self.assertEqual(erro['reinicio_item_id'], 1)
            self.assertNotEqual(erro['ultima_falha_banco'][:10], antiga[:10])
        self.client.post('/api/banco/respostas', json={**self.tentativa, 'id':'certa', 'resposta':'Certo'})
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM erros').fetchone()[0], 1)

    def test_dados_invalidos_nao_geram_registros(self):
        resposta = self.client.post('/api/banco/respostas', json={**self.tentativa, 'questao_chave': '["outra"]'})
        self.assertEqual(resposta.status_code, 400)
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute('SELECT count(*) FROM respostas_banco').fetchone()[0], 0)
            self.assertEqual(conn.execute('SELECT count(*) FROM erros').fetchone()[0], 0)
