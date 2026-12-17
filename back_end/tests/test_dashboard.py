import sys
import tempfile
import unittest
import re
from contextlib import closing
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database

# Importar o app inicializa apenas este banco temporário.
TEMP_DIR = tempfile.TemporaryDirectory()
database.DATABASE = Path(TEMP_DIR.name) / "dashboard.db"
import app
from auth_fixture import cliente_autenticado


class DashboardTest(unittest.TestCase):
    def setUp(self):
        database.DATABASE.unlink(missing_ok=True)
        database.init_db()
        self.client = cliente_autenticado(app.app)

    def registrar_sessao(self, dia, segundos, questoes, acertos):
        # Meio-dia local evita ambiguidade na mudança de data ao converter para UTC.
        momento = datetime.combine(dia, datetime.min.time()).replace(hour=12).astimezone(timezone.utc)
        with closing(database.get_db()) as conn, conn:
            conn.execute("""INSERT INTO sessoes
                (usuario_id, materia, assunto, tempo_segundos, questoes_realizadas, acertos, criado_em)
                VALUES ((SELECT id FROM usuarios WHERE email='teste@example.test'), ?, ?, ?, ?, ?, ?)""",
                ("Direito", "Lei", segundos, questoes, acertos, momento.strftime("%Y-%m-%d %H:%M:%S")))

    def test_dashboard_vazio(self):
        dados = self.client.get("/api/dashboard").get_json()
        self.assertEqual(dados["total_questoes"], 0)
        self.assertEqual(dados["perfil"]["data_aprovacao"], "")
        self.assertEqual(len(dados["grafico_horas"]), 30)
        self.assertEqual(dados["proximas_revisoes"], [])

    def test_metas_semanais_contagem_e_historico(self):
        hoje = datetime.now(app.FUSO_ESTUDOS).date()
        inicio = hoje - timedelta(days=hoje.weekday())
        anterior = inicio - timedelta(days=7)
        self.registrar_sessao(hoje, 10800, 49, 40)
        evento = {"id": "tentativa-1", "questao_chave": "questao", "resposta": "Certo",
                  "criado_em": datetime.now(timezone.utc).isoformat()}
        self.assertEqual(self.client.post('/api/banco/respostas', json=evento).status_code, 201)
        self.assertEqual(self.client.post('/api/banco/respostas', json=evento).status_code, 200)
        dados = self.client.get('/api/metas-semanais').get_json()
        dia = next(d for d in dados['dias'] if d['hoje'])
        self.assertEqual((dia['segundos'], dia['questoes'], dia['concluido']), (10800, 50, True))
        self.assertEqual(dia['estado'], 'concluido')
        self.assertEqual(dados['concluidos'], 1)
        self.assertEqual(self.client.get('/api/dashboard').get_json()['questoes_semana'], 50)
        self.assertEqual(self.client.put('/api/metas-semanais', json={'segundos': 7200, 'questoes': 70}).status_code, 200)
        atual = self.client.get('/api/metas-semanais').get_json()
        self.assertEqual(next(d for d in atual['dias'] if d['hoje'])['estado'], 'em_andamento')
        for d in atual['dias']:
            if d['data'] < hoje.isoformat():
                self.assertEqual(d['estado'], 'nao_concluido')
            elif d['data'] > hoje.isoformat():
                self.assertEqual(d['estado'], 'futuro')
        passado = self.client.get('/api/metas-semanais?inicio=' + anterior.isoformat()).get_json()
        self.assertEqual((passado['meta_segundos'], passado['meta_questoes']), (10800, 50))
        self.assertEqual(self.client.put('/api/metas-semanais', json={'segundos': 0, 'questoes': True}).status_code, 400)
        self.assertEqual(self.client.get('/api/metas-semanais?inicio=2026-12-15').status_code, 400)
        self.assertEqual(self.client.post('/api/banco/respostas', json={**evento, 'resposta': 'Errado'}).status_code, 409)
        with closing(database.get_db()) as conn, conn:
            sessao_id = conn.execute('SELECT id FROM sessoes').fetchone()['id']
            conn.execute('UPDATE sessoes SET tempo_segundos = 3600, questoes_realizadas = 10 WHERE id = ?', (sessao_id,))
        dia = next(d for d in self.client.get('/api/metas-semanais').get_json()['dias'] if d['hoje'])
        self.assertEqual((dia['segundos'], dia['questoes']), (3600, 11))
        self.assertEqual(self.client.delete(f'/api/sessoes/{sessao_id}').status_code, 200)
        dia = next(d for d in self.client.get('/api/metas-semanais').get_json()['dias'] if d['hoje'])
        self.assertEqual((dia['segundos'], dia['questoes'], dia['estado']), (0, 1, 'em_andamento'))

    def test_conversao_fuso_e_limites_semanais(self):
        self.assertEqual(app.data_local('2026-12-14 02:59:59').isoformat(), '2026-12-13')
        self.assertEqual(app.data_local('2026-12-14 03:00:00').isoformat(), '2026-12-14')
        with closing(database.get_db()) as conn, conn:
            for momento in ('2026-12-14 02:59:59', '2026-12-14 03:00:00', '2026-12-21 02:59:59', '2026-12-21 03:00:00'):
                conn.execute("INSERT INTO sessoes (usuario_id, materia, assunto, tempo_segundos, questoes_realizadas, criado_em) VALUES ((SELECT id FROM usuarios WHERE email='teste@example.test'), 'M', 'A', 60, 1, ?)", (momento,))
        dados = self.client.get('/api/metas-semanais?inicio=2026-12-14').get_json()
        self.assertEqual((dados['total_segundos'], dados['total_questoes']), (120, 2))
        self.assertEqual(dados['dias'][0]['segundos'], 60)
        self.assertEqual(dados['dias'][-1]['segundos'], 60)

    def test_horas_estudo_inclui_365_dias_e_soma_sessoes(self):
        hoje = datetime.now().date()
        primeiro = hoje - timedelta(days=364)
        self.registrar_sessao(hoje, 3600, 0, 0)
        self.registrar_sessao(hoje, 1200, 0, 0)
        self.registrar_sessao(primeiro, 1800, 0, 0)
        self.registrar_sessao(primeiro - timedelta(days=1), 600, 0, 0)
        dados = self.client.get('/api/horas-estudo').get_json()
        anual = dados['historico_anual']
        self.assertEqual(len(anual), 365)
        self.assertEqual(anual[0], {'data': primeiro.isoformat(), 'segundos': 1800})
        self.assertEqual(anual[-1], {'data': hoje.isoformat(), 'segundos': 4800})
        self.assertEqual(anual[-2]['segundos'], 0)
        self.assertEqual(dados['total_segundos'], 7200)
        self.assertEqual(len(dados['historico_diario']), 30)

    def test_historico_paginado_inclui_sessoes_mais_antigas(self):
        hoje = datetime.now().date()
        for _ in range(53):
            self.registrar_sessao(hoje, 60, 0, 0)

        primeira = self.client.get("/api/sessoes?pagina=1").get_json()
        ultima = self.client.get("/api/sessoes?pagina=11").get_json()
        self.assertEqual(primeira["total"], 53)
        self.assertEqual(len(primeira["sessoes"]), 5)
        self.assertEqual(len(ultima["sessoes"]), 3)
        self.assertGreater(primeira["sessoes"][-1]["id"], ultima["sessoes"][0]["id"])
        self.assertEqual(self.client.get("/api/sessoes?pagina=0").status_code, 400)
        self.assertEqual(len(self.client.get("/api/sessoes").get_json()), 50)

    def test_anotacoes_calendario_sao_salvas_editadas_e_removidas(self):
        url = "/api/calendario-anotacoes/2026-12-06"
        self.assertEqual(self.client.put(url, json={"texto": "Português\nDireito"}).status_code, 200)
        self.assertEqual(self.client.get("/api/calendario-anotacoes").get_json()["2026-12-06"], "Português\nDireito")
        self.client.put(url, json={"texto": "Matemática"})
        self.assertEqual(self.client.get("/api/calendario-anotacoes").get_json()["2026-12-06"], "Matemática")
        self.client.put(url, json={"texto": "  "})
        self.assertNotIn("2026-12-06", self.client.get("/api/calendario-anotacoes").get_json())
        self.assertEqual(self.client.put("/api/calendario-anotacoes/2026-02-30", json={"texto": "x"}).status_code, 400)
        self.assertEqual(self.client.put(url, json={"texto": "x" * 2001}).status_code, 400)

    def test_paginas_principais_compartilham_menu_e_estilos(self):
        paginas = ("/", "/materias.html", "/sessao.html", "/historico-estudos",
                   "/caderno_de_questos.html", "/revisao.html", "/perfil.html",
                   "/calendario-estudos")
        for pagina in paginas:
            with self.subTest(pagina=pagina):
                resposta = self.client.get(pagina)
                html = resposta.get_data(as_text=True)
                self.assertEqual(resposta.status_code, 200)
                self.assertEqual(html.count('class="sidebar"'), 1)
                self.assertIn('css/tema.css', html)
                self.assertIn('menu-item ativo', html)
                self.assertIn('js/tema.js', html)
                self.assertIn('data-alternar-tema', html)
                self.assertIn('aria-current="page"', html)
                self.assertIn('href="#conteudo-principal"', html)
                self.assertIn('id="conteudo-principal"', html)
                self.assertIn('marca-studymetrics', html)
        for css in ("tema.css", "caderno.css", "revisao_questoes.css"):
            resposta_css = self.client.get('/static/css/' + css)
            self.assertEqual(resposta_css.status_code, 200)
            resposta_css.close()
        resposta = self.client.get('/revisao_questoes.html')
        self.assertEqual(resposta.status_code, 200)
        self.assertIn('css/tema.css', resposta.get_data(as_text=True))
        self.assertIn('data-alternar-tema', resposta.get_data(as_text=True))
        self.assertIn('marca-studymetrics', resposta.get_data(as_text=True))
        imagem = self.client.get('/static/img/Logotipo StudyMetrics em fundo transparente.png')
        self.assertEqual(imagem.status_code, 200)
        imagem.close()

    def test_elementos_usados_pelo_javascript_existem_na_pagina(self):
        class Ids(HTMLParser):
            def __init__(self):
                super().__init__()
                self.ids = set()

            def handle_starttag(self, tag, attrs):
                self.ids.update(value for name, value in attrs if name == "id")

        raiz = Path(__file__).resolve().parents[1]
        parser = Ids()
        parser.feed((raiz / "templates" / "index.html").read_text(encoding="utf-8"))
        script = (raiz / "static" / "js" / "dashboard.js").read_text(encoding="utf-8")
        ids = set(re.findall(r'el\("([\w]+)"\)', script))
        self.assertEqual(ids - parser.ids, set())

    def test_calculos_e_limite_da_semana(self):
        hoje = datetime.now().date()
        inicio = hoje - timedelta(days=hoje.weekday())
        self.registrar_sessao(hoje, 3600, 10, 7)
        self.registrar_sessao(hoje - timedelta(days=7), 1800, 5, 3)
        self.registrar_sessao(hoje + timedelta(days=7), 1200, 4, 4)
        self.client.put("/api/perfil", json={"nome": "Ana", "data_aprovacao": "2030-01-01", "motivacoes": []})
        dados = self.client.get("/api/dashboard").get_json()
        self.assertEqual(dados["tempo_semana"], 3600)
        self.assertEqual(dados["tempo_semana_anterior"], 1800)
        self.assertEqual(dados["questoes_semana"], 10)
        self.assertEqual(dados["hoje_tempo"], 3600)
        self.assertEqual(dados["sequencia"], 1)
        self.assertEqual(dados["perfil"]["nome"], "Ana")
        self.assertEqual(dados["grafico_horas"][-1]["acertos"], 7)
        self.assertEqual(inicio.weekday(), 0)

    def test_todas_revisoes_aparecem_na_agenda(self):
        momento = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        with closing(database.get_db()) as conn, conn:
            for numero in range(6):
                conn.execute("""INSERT INTO erros (usuario_id, questao, materia, assunto, motivo,
                    resposta_correta, para_revisar, criado_em) VALUES ((SELECT id FROM usuarios WHERE email='teste@example.test'), ?, ?, ?, ?, ?, 1, ?)""",
                    ("Questao", "Direito", f"Assunto {numero}", "esqueci", "Resposta", momento))
        dados = self.client.get("/api/dashboard").get_json()
        self.assertEqual(len(dados["proximas_revisoes"]), 6)
        self.assertEqual(dados["total_erros"], 6)
        self.assertEqual(dados["erros_7_dias"], 6)


if __name__ == "__main__":
    unittest.main()
