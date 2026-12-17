import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
import app
from auth_fixture import cliente_autenticado


class CatalogoConcursosTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'estudos.db'
        database.init_db()
        self.client = cliente_autenticado(app.app)

    def tearDown(self):
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def test_busca_importacao_repetida_e_cadastro_manual(self):
        self.assertEqual(self.client.get('/api/concursos?q=inexistente').get_json(), [])
        itens = self.client.get('/api/concursos?q=inss').get_json()
        self.assertEqual(len(itens), 1)
        item = itens[0]
        self.assertEqual(self.client.get('/api/concursos?q=Instituto%20Nacional').get_json(), itens)
        self.assertEqual(item['ano'], 2022)
        self.assertEqual(len(item['materias']), 7)
        informatica = next(m for m in item['materias'] if m['nome'] == 'Noções de Informática')
        self.assertTrue(any('Microsoft Office' in a for a in informatica['assuntos']))
        self.assertFalse(any('LibreOffice' in a for a in informatica['assuntos']))
        primeira = item['materias'][0]
        manual = self.client.post('/api/materias', json={'nome': primeira['nome'].upper(), 'assunto': primeira['assuntos'][0], 'material':'Meu livro', 'observacao':'Preservar'})
        self.assertEqual(manual.status_code, 201)
        escolhidas = item['materias'][:-1]
        pedido = {'orgao_id':item['orgao_id'], 'edital_id':item['edital_id'], 'cargo_id':item['cargo_id'], 'materias':[m['id'] for m in escolhidas]}
        resposta = self.client.post('/api/concursos/importar', json=pedido)
        self.assertEqual(resposta.status_code, 200)
        self.assertEqual(resposta.get_json()['adicionadas'], len(escolhidas))
        lista = self.client.get('/api/materias').get_json()
        self.assertEqual(len(lista), sum(len(m['assuntos']) for m in escolhidas))
        self.assertFalse(any(m['nome'] == item['materias'][-1]['nome'] for m in lista))
        registro = next(m for m in lista if m['id'] == manual.get_json()['id'])
        self.assertEqual((registro['material'], registro['observacao']), ('Meu livro', 'Preservar'))
        self.assertTrue(all(m['nome'] == primeira['nome'].upper() for m in lista if m['assunto'] in primeira['assuntos']))
        repeticao = self.client.post('/api/concursos/importar', json=pedido).get_json()
        self.assertEqual((repeticao['adicionadas'], repeticao['ja_existiam'], repeticao['assuntos_adicionados']), (0, len(escolhidas), 0))
        self.assertEqual(len(self.client.get('/api/materias').get_json()), len(lista))
        self.assertEqual(self.client.get('/materias.html').status_code, 200)
        self.assertEqual(self.client.get('/sessao.html').status_code, 200)
        database.init_db()
        self.assertEqual(len(self.client.get('/api/materias').get_json()), len(lista))

    def test_entrada_invalida_e_rollback(self):
        item = self.client.get('/api/concursos?q=inss').get_json()[0]
        pedido = {'orgao_id':item['orgao_id'], 'edital_id':item['edital_id'], 'cargo_id':item['cargo_id'], 'materias':[m['id'] for m in item['materias'][:2]]}
        self.assertEqual(self.client.post('/api/concursos/importar', json={**pedido, 'materias': []}).status_code, 400)
        self.assertEqual(self.client.post('/api/concursos/importar', json={**pedido, 'materias':['invalida']}).status_code, 400)
        with closing(database.get_db()) as conn, conn:
            conn.execute("CREATE TRIGGER falha_catalogo BEFORE INSERT ON materias WHEN NEW.nome = 'Ética no Serviço Público' BEGIN SELECT RAISE(ABORT, 'teste'); END")
        self.client.post('/api/concursos/importar', json=pedido)
        self.assertEqual(self.client.get('/api/materias').get_json(), [])

if __name__ == '__main__':
    unittest.main()
