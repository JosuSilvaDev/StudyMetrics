import sys
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
import app


class BancoQuestoesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'teste.db'
        database.init_db()
        self.client = app.app.test_client()

    def tearDown(self):
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def test_salvar_recarregar_e_revisar(self):
        q = {'fonte': 'Prova', 'materia': 'Direito', 'questao': 'Qual?',
             'tipo': 'mc', 'alternativas': {'A': 'Uma', 'B': 'Duas'},
             'resposta_correta': 'B', 'observacao': 'Explicação'}
        primeira = self.client.post('/api/banco/caderno', json=q)
        self.assertEqual(primeira.status_code, 200)
        q['resposta_marcada'] = 'A'
        self.assertEqual(self.client.post('/api/banco/caderno', json=q).get_json()['id'], primeira.get_json()['id'])
        erros = self.client.get('/api/erros').get_json()
        self.assertEqual(len(erros), 1)
        self.assertEqual(erros[0]['resposta_marcada'], 'A')
        with closing(database.get_db()) as conn, conn:
            conn.execute("UPDATE erros SET criado_em = datetime('now', '-2 days')")
        resumo = self.client.get('/api/revisoes/resumo').get_json()
        self.assertLessEqual(resumo['grupos'][0]['dias'], 0)
        questao = self.client.get('/api/revisoes/questoes?materia=Direito&assunto=Prova').get_json()[0]
        self.assertEqual(questao['tipo'], 'mc')
        self.assertIn('Duas', questao['alternativas'])
        resultado = self.client.post('/api/revisoes', json={'materia': 'Direito', 'assunto': 'Prova', 'itens': [{'erro_id': questao['id'], 'acertou': True}]})
        self.assertEqual(resultado.status_code, 201)
        self.assertEqual(self.client.get('/api/revisoes/questoes?materia=Direito').get_json(), [])

    def test_migracao_preserva_erros_e_rejeita_gabarito_invalido(self):
        database.DATABASE.unlink()
        with closing(sqlite3.connect(database.DATABASE)) as conn, conn:
            conn.execute("""CREATE TABLE erros (id INTEGER PRIMARY KEY, questao TEXT NOT NULL,
                materia TEXT NOT NULL, assunto TEXT NOT NULL, motivo TEXT NOT NULL,
                resposta_correta TEXT NOT NULL, observacao TEXT, para_revisar INTEGER DEFAULT 0,
                criado_em TEXT DEFAULT CURRENT_TIMESTAMP)""")
            conn.execute("INSERT INTO erros (questao, materia, assunto, motivo, resposta_correta) VALUES ('Antiga', 'M', 'A', 'chute', 'Certo')")
        database.init_db()
        database.init_db()
        self.assertEqual(self.client.get('/api/erros').get_json()[0]['questao'], 'Antiga')
        invalida = {'fonte': 'F', 'materia': 'M', 'questao': 'Q', 'tipo': 'mc', 'alternativas': {'A': 'Um', 'B': 'Dois'}, 'resposta_correta': 'C'}
        self.assertEqual(self.client.post('/api/banco/caderno', json=invalida).status_code, 400)
        self.assertEqual(len(self.client.get('/api/erros').get_json()), 1)
