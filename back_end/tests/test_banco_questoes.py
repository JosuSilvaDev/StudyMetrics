import sys
import json
import re
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
import app
from auth_fixture import cliente_autenticado


class BancoQuestoesTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.anterior = database.DATABASE
        database.DATABASE = Path(self.temp.name) / 'teste.db'
        database.init_db()
        self.client = cliente_autenticado(app.app)

    def tearDown(self):
        database.DATABASE = self.anterior
        self.temp.cleanup()

    def test_pagina_banco_preserva_questoes_e_controles(self):
        resposta = self.client.get('/banco-de-questoes')
        self.assertEqual(resposta.status_code, 200)
        html = resposta.get_data(as_text=True)
        self.assertIn('aria-current="page"', html)
        for elemento in ('fonte', 'materia', 'tipo', 'respostas', 'arquivo', 'salvar-erro', 'painel-comentarios', 'ir-questao-form', 'numero-questao', 'abrir-historico', 'historico-lista'):
            self.assertIn(f'id="{elemento}"', html)
        dados = re.search(r'<script type="application/json" id="questoes">(.*?)</script>', html, re.S)
        self.assertIsNotNone(dados)
        questoes = json.loads(dados.group(1))
        self.assertGreater(len(questoes), 100)
        self.assertIn('resposta_correta', questoes[0])
        with self.client.get('/static/banco-de-questoes.html') as legado:
            self.assertIn('url=/banco-de-questoes', legado.get_data(as_text=True))

    def test_pagina_desempenho_usa_mesma_base_de_questoes(self):
        pagina = self.client.get('/banco-de-questoes/desempenho')
        self.assertEqual(pagina.status_code, 200)
        self.assertIn('id="desempenho-historico"', pagina.get_data(as_text=True))
        with self.client.get('/api/banco/questoes') as resposta:
            self.assertEqual(resposta.status_code, 200)
            self.assertGreater(len(resposta.get_json()), 100)

    def test_notificacao_de_erro_e_guardada_e_validada(self):
        dados = {'fonte': 'Prova', 'materia': 'Direito', 'questao': 'Qual?', 'descricao': 'O gabarito parece incorreto.'}
        self.assertEqual(self.client.post('/api/banco/notificacoes', json={**dados, 'descricao': '  '}).status_code, 400)
        self.assertEqual(self.client.post('/api/banco/notificacoes', json={**dados, 'descricao': 'x' * 2001}).status_code, 400)
        resposta = self.client.post('/api/banco/notificacoes', json=dados)
        self.assertEqual(resposta.status_code, 201)
        salvos = self.client.get('/api/banco/notificacoes').get_json()
        self.assertEqual(len(salvos), 1)
        self.assertEqual(salvos[0]['questao'], dados['questao'])
        self.assertEqual(salvos[0]['descricao'], dados['descricao'])

    def test_caderno_salva_gabarito_d_e_recarrega_alternativas(self):
        for letras in ('ABCD', 'ABCDE'):
            alternativas = {letra: f'Texto {letra}\ncontinuação' for letra in letras}
            resposta = self.client.post('/api/erros', json={
                'questao': f'Questão {letras}', 'materia': 'Direito', 'assunto': 'Tema',
                'motivo': 'nao_sabia', 'tipo': 'mc', 'alternativas': alternativas,
                'resposta_correta': 'D', 'para_revisar': True,
            })
            self.assertEqual(resposta.status_code, 201)
        historico = self.client.get('/api/erros').get_json()
        self.assertEqual(len(historico), 2)
        for registro in historico:
            self.assertEqual(registro['resposta_correta'], 'D')
            self.assertEqual(json.loads(registro['alternativas'])['D'], 'Texto D\ncontinuação')

    def test_dois_tipos_exigem_gabarito_e_aparecem_em_revisoes(self):
        base = {'questao': 'Enunciado', 'materia': 'Direito', 'assunto': 'Tema',
                'motivo': 'nao_sabia', 'para_revisar': True}
        tipos = [({'tipo': 'mc', 'alternativas': {'A': 'Um', 'B': 'Dois'}}, 'B'),
                 ({'tipo': 'ce'}, 'Errado')]
        for dados, gabarito in tipos:
            self.assertEqual(self.client.post('/api/erros', json={**base, **dados}).status_code, 400)
            self.assertEqual(self.client.post('/api/erros', json={**base, **dados, 'resposta_correta': gabarito}).status_code, 201)
        historico = self.client.get('/api/erros').get_json()
        self.assertEqual({item['tipo']: item['resposta_correta'] for item in historico}, {'mc': 'B', 'ce': 'Errado'})
        with closing(database.get_db()) as conn, conn:
            conn.execute("UPDATE erros SET criado_em = datetime('now', '-2 days')")
        revisoes = self.client.get('/api/revisoes/questoes?materia=Direito&assunto=Tema').get_json()
        self.assertEqual({item['tipo']: item['resposta_correta'] for item in revisoes}, {'mc': 'B', 'ce': 'Errado'})
        grupo = self.client.get('/api/revisoes/resumo').get_json()['grupos'][0]
        self.assertEqual(grupo['pendentes'], 2)
        self.assertEqual({q['id'] for q in grupo['questoes']}, {q['id'] for q in revisoes})
        self.assertEqual((grupo['etapa'], grupo['intervalo']), (1, 1))
        self.client.post('/api/revisoes', json={'materia': 'Direito', 'assunto': 'Tema', 'itens': [{'erro_id': revisoes[0]['id'], 'acertou': True}]})
        grupo = self.client.get('/api/revisoes/resumo').get_json()['grupos'][0]
        self.assertEqual((grupo['pendentes'], len(grupo['questoes'])), (2, 2))
        self.assertEqual(sorted(q['etapa'] for q in grupo['questoes']), [1, 2])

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
        self.assertEqual(self.client.get('/api/revisoes/questoes?materia=Direito').get_json()[0]['etapa'], 2)
        for _ in range(2):
            self.assertEqual(self.client.post('/api/revisoes', json={'materia': 'Direito', 'itens': [{'erro_id': questao['id'], 'acertou': True}]}).status_code, 201)
        self.assertEqual(self.client.get('/api/revisoes/questoes?materia=Direito').get_json(), [])

    def test_agrupamento_materia_e_ciclo_individual(self):
        nomes = ['Português', 'Portugues', 'Língua Portuguesa', 'LÍNGUA PORTUGUESA']
        for i, nome in enumerate(nomes):
            resposta = self.client.post('/api/erros', json={'questao': f'Enunciado {i}', 'materia': nome,
                'assunto': f'Tema {i}', 'motivo': 'nao_sabia', 'para_revisar': True,
                'tipo': 'ce', 'resposta_correta': 'Certo'})
            self.assertEqual(resposta.status_code, 201)
        grupos = self.client.get('/api/revisoes/resumo').get_json()['grupos']
        self.assertEqual(len(grupos), 1)
        self.assertEqual((grupos[0]['materia'], grupos[0]['materia_id'], grupos[0]['pendentes']), ('Português', 'portugues', 4))
        questoes = self.client.get('/api/revisoes/questoes?materia_id=portugues&limite=10').get_json()
        self.assertEqual(len({q['id'] for q in questoes}), 4)
        self.assertEqual(len({q['assunto'] for q in questoes}), 4)
        item = {'erro_id': questoes[0]['id'], 'acertou': True}
        self.client.post('/api/revisoes', json={'itens': [item, item]})
        grupos = self.client.get('/api/revisoes/resumo').get_json()['grupos']
        self.assertEqual(sorted(q['etapa'] for q in grupos[0]['questoes']), [1, 1, 1, 2])
        self.client.post('/api/revisoes', json={'itens': [{**item, 'acertou': False}]})
        grupos = self.client.get('/api/revisoes/resumo').get_json()['grupos']
        self.assertEqual([q['etapa'] for q in grupos[0]['questoes']], [1, 1, 1, 1])

    def test_revisao_geral_prioriza_atrasadas(self):
        for materia in ('Direito', 'Matemática'):
            self.client.post('/api/erros', json={'questao': materia, 'materia': materia,
                'assunto': 'Tema', 'motivo': 'nao_sabia', 'para_revisar': True,
                'tipo': 'ce', 'resposta_correta': 'Certo'})
        with closing(database.get_db()) as conn, conn:
            conn.execute("UPDATE erros SET criado_em = datetime('now', '-10 days') WHERE materia = 'Direito'")
        questoes = self.client.get('/api/revisoes/questoes?limite=1').get_json()
        self.assertEqual(questoes[0]['materia'], 'Direito')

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
        self.client = cliente_autenticado(app.app)
        with closing(database.get_db()) as conn, conn:
            usuario_id = conn.execute("SELECT id FROM usuarios WHERE email='teste@example.test'").fetchone()['id']
            conn.execute('UPDATE usuarios SET acesso_dados=0 WHERE id=?', (usuario_id,))
            database.vincular_dados_originais(conn, usuario_id)
        self.assertEqual(self.client.get('/api/erros').get_json()[0]['questao'], 'Antiga')
        invalida = {'fonte': 'F', 'materia': 'M', 'questao': 'Q', 'tipo': 'mc', 'alternativas': {'A': 'Um', 'B': 'Dois'}, 'resposta_correta': 'C'}
        self.assertEqual(self.client.post('/api/banco/caderno', json=invalida).status_code, 400)
        self.assertEqual(len(self.client.get('/api/erros').get_json()), 1)
