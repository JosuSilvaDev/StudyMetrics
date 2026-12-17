import json
import re
import unittest
from contextlib import closing
from unittest.mock import patch
from urllib.parse import urlsplit
from werkzeug.security import check_password_hash

import test_auth
from test_auth import database


class AdminTest(unittest.TestCase):
    def setUp(self):
        self.auth = test_auth.AuthTest()
        self.auth.setUp()
        self.addCleanup(self.auth.tearDown)
        self.app = self.auth.app
        self.cliente = self.auth.cliente
        with closing(database.get_db()) as conn, conn:
            conn.execute("""INSERT INTO usuarios(nome,email,senha_hash,permissao,acesso_dados)
                         VALUES ('Operador','admin@example.test','HASH_NUNCA_EXIBIR','administrador',1),
                                ('Estudante','aluno@example.test','HASH_NUNCA_EXIBIR','estudante',0)""")
            self.admin_id, self.aluno_id = [r[0] for r in conn.execute('SELECT id FROM usuarios ORDER BY id')]
        with self.cliente.session_transaction() as sessao:
            sessao['_user_id'] = str(self.admin_id)

    def post(self, rota, dados, origem=None):
        return self.cliente.post(rota, data={**dados, 'csrf_token': self.auth.token(origem or rota)})

    def test_acesso_csrf_protecao_da_conta_e_segredos(self):
        visitante = self.app.test_client()
        self.assertEqual(visitante.get('/admin').location, '/login')
        with visitante.session_transaction() as sessao:
            sessao['_user_id'] = str(self.aluno_id)
        self.assertEqual(visitante.get('/admin/usuarios').status_code, 403)
        csrf = re.search(r'name="csrf_token" value="([^"]+)', visitante.get('/perfil.html').get_data(as_text=True)).group(1)
        self.assertEqual(visitante.post('/admin/materias/nova', data={'csrf_token': csrf, 'nome': 'Invasiva'}).status_code, 403)
        self.assertEqual(self.cliente.post('/admin/configuracoes', data={'acao': 'salvar'}).status_code, 400)
        alvo = f'/admin/usuarios/{self.admin_id}'
        for acao in ('rebaixar', 'bloquear', 'arquivar'):
            self.assertEqual(self.post(alvo, {'acao': acao, 'confirmar': '1'}).status_code, 400)
        rota = f'/admin/usuarios/{self.aluno_id}'
        self.assertEqual(self.post(rota, {'acao': 'bloquear'}).status_code, 400)
        self.assertEqual(self.post(rota, {'acao': 'bloquear', 'confirmar': '1'}).status_code, 302)
        self.assertEqual(visitante.get('/perfil.html').status_code, 302)
        self.assertEqual(self.post(rota, {'acao': 'desbloquear', 'confirmar': '1'}).status_code, 302)
        self.app.config.update(STUDYMETRICS_SMTP_PASSWORD='SMTP_NUNCA_EXIBIR')
        for destino in ('/admin', '/admin/usuarios', rota, '/admin/atividades', '/admin/configuracoes'):
            pagina = self.cliente.get(destino)
            self.assertEqual(pagina.status_code, 200, destino)
            self.assertEqual(pagina.headers['Cache-Control'], 'no-store')
            self.assertNotIn('NUNCA_EXIBIR', pagina.get_data(as_text=True))
        self.assertIn('Bloquear', self.cliente.get('/admin/atividades').get_data(as_text=True))
        self.assertEqual(self.post('/admin/configuracoes', {'acao': 'salvar', 'nome': 'Nome de teste'}).status_code, 302)
        self.assertIn('Nome de teste', self.cliente.get('/admin').get_data(as_text=True))

    def test_catalogo_publicacao_importacao_e_vinculos(self):
        self.assertEqual(self.post('/admin/materias/nova', {'acao': 'salvar', 'nome': 'Álgebra', 'ativa': '1'}).status_code, 302)
        with closing(database.get_db()) as conn:
            materia_id = conn.execute("SELECT id FROM materias_compartilhadas WHERE chave='algebra'").fetchone()[0]
        self.assertEqual(self.post('/admin/materias/' + str(materia_id),
                                   {'acao': 'salvar', 'nome': 'Álgebra linear', 'ativa': '1'}).status_code, 302)
        concurso = self.post('/admin/concursos/novo', {'acao': 'salvar', 'orgao': 'Órgão local', 'sigla': 'OL',
            'cargo': 'Analista', 'banca': 'Banca X', 'ano': '2025', 'url': 'https://example.test/edital',
            'situacao': 'disponivel'})
        self.assertEqual(concurso.status_code, 302)
        cid = int(concurso.location.rsplit('/', 1)[1])
        self.assertEqual(self.post(concurso.location, {'acao': 'vincular', 'materia_id': materia_id,
                                                        'assuntos': 'Matrizes\nVetores'}).status_code, 302)
        self.assertEqual(self.cliente.get(concurso.location).status_code, 200)
        self.assertEqual(self.cliente.get('/api/concursos?q=Banca+X').json[0]['materias'][0]['assuntos'], ['Matrizes', 'Vetores'])
        r = self.post('/admin/questoes/nova', {'acao': 'salvar', 'questao': 'Calcule', 'materia_id': materia_id,
            'concurso_id': cid, 'fonte': 'Manual', 'tipo': 'mc', 'resposta_correta': 'C',
            'A': '1', 'B': '2', 'C': '3', 'D': '4'})
        self.assertEqual(r.status_code, 302)
        self.assertFalse(any(q['questao'] == 'Calcule' for q in self.cliente.get('/api/banco/questoes').json))
        with closing(database.get_db()) as conn:
            id = conn.execute("SELECT id FROM questoes_compartilhadas WHERE questao='Calcule'").fetchone()[0]
        r = self.post(f'/admin/questoes/{id}', {'acao': 'salvar', 'questao': 'Calcule', 'materia_id': materia_id,
            'concurso_id': cid, 'fonte': 'Manual', 'tipo': 'mc', 'resposta_correta': 'C',
            'A': '1', 'B': '2', 'C': '3', 'D': '4', 'E': '5', 'publicada': '1'})
        self.assertEqual(r.status_code, 302)
        publica = next(q for q in self.cliente.get('/api/banco/questoes').json if q['questao'] == 'Calcule')
        self.assertEqual((publica['tipo'], len(publica['alternativas'])), ('mc', 5))
        self.assertEqual(self.post(f'/admin/materias/{materia_id}', {'acao': 'excluir', 'confirmar': '1'}).status_code, 400)
        self.assertEqual(self.post(concurso.location, {'acao': 'desvincular', 'materia_id': materia_id,
                                                        'confirmar': '1'}).status_code, 400)

        rota = '/admin/questoes/importar'
        valida = {'questao': 'Proposição', 'materia': 'Álgebra linear', 'fonte': 'Manual', 'resposta_correta': 'Certo'}
        conteudo = json.dumps([valida, valida, {'questao': 'Incompleta'}])
        previa = self.post(rota, {'acao': 'prever', 'conteudo': conteudo}).get_data(as_text=True)
        self.assertIn('1 válidas · 1 inválidas · 1 duplicadas', previa)
        token = re.search(r'name="previa" value="([^"]+)', previa).group(1)
        self.assertEqual(self.post(rota, {'acao': 'importar', 'conteudo': '[]', 'previa': token, 'confirmar': '1'}).status_code, 400)
        self.assertEqual(self.post(rota, {'acao': 'importar', 'conteudo': conteudo, 'previa': token, 'confirmar': '1'}).status_code, 302)
        with closing(database.get_db()) as conn:
            self.assertEqual(conn.execute("SELECT publicada FROM questoes_compartilhadas WHERE questao='Proposição'").fetchone()[0], 0)
        self.assertEqual(self.post(f'/admin/questoes/{id}', {'acao': 'excluir', 'confirmar': '1'}).status_code, 302)
        self.assertFalse(any(q['id'] == id for q in self.cliente.get('/api/banco/questoes').json))

    def test_concessao_local_e_smtp_apenas_para_o_operador(self):
        resposta = self.app.test_cli_runner().invoke(args=['conceder-administrador', '--email', 'aluno@example.test'], input='y\n')
        self.assertEqual(resposta.exit_code, 0, resposta.output)
        self.assertIn('Backup:', resposta.output)
        self.app.config.update(STUDYMETRICS_SMTP_HOST='smtp.example.test', STUDYMETRICS_SMTP_FROM='app@example.test',
                               STUDYMETRICS_PUBLIC_URL='http://localhost:5001')
        with patch('administracao.enviar_email') as enviar:
            r = self.post('/admin/configuracoes', {'acao': 'testar', 'email': 'ignorar@example.test'})
            self.assertEqual(r.status_code, 302)
            self.assertEqual(enviar.call_args.args[1]['To'], 'admin@example.test')
        self.assertEqual(self.post('/admin/configuracoes', {'acao': 'testar'}).status_code, 400)

    def test_redefinicao_por_admin_entrega_link_unico_e_encerra_sessoes(self):
        self.app.config.update(STUDYMETRICS_SMTP_HOST='smtp.example.test', STUDYMETRICS_SMTP_FROM='app@example.test',
                               STUDYMETRICS_PUBLIC_URL='http://localhost:5001')
        detalhe = f'/admin/usuarios/{self.aluno_id}'
        envio = detalhe + '/redefinir-senha'
        with patch('recuperacao.enviar_email') as smtp:
            self.assertEqual(self.post(envio, {'confirmar': '1'}, detalhe).status_code, 302)
            smtp.assert_not_called()
            with closing(database.get_db()) as conn, conn:
                conn.execute('UPDATE usuarios SET email_confirmado_em=CURRENT_TIMESTAMP WHERE id=?', (self.aluno_id,))
            self.assertEqual(self.post(envio, {}, detalhe).status_code, 302)
            smtp.assert_not_called()
            self.assertEqual(self.post(envio, {'confirmar': '1', 'email': 'ignorar@example.test'}, detalhe).status_code, 302)
            mensagem = smtp.call_args.args[1]
            self.assertEqual(mensagem['To'], 'aluno@example.test')
            link = urlsplit(re.search(r'https?://\S+', mensagem.get_content()).group())
            self.assertFalse(link.query)
            self.assertRegex(link.fragment, r'^[A-Za-z0-9_-]{43}$')
            self.assertEqual(self.post(envio, {'confirmar': '1'}, detalhe).status_code, 302)
            self.assertEqual(smtp.call_count, 1)
        portal = self.app.test_client()
        with portal.session_transaction() as sessao:
            sessao['_user_id'] = str(self.aluno_id)
        tela = portal.get(link.path)
        self.assertEqual(tela.headers['Cache-Control'], 'no-store')
        html = tela.get_data(as_text=True)
        self.assertNotIn(link.fragment, html)
        csrf = re.search(r'name="csrf_token" value="([^"]+)', html).group(1)
        dados = {'token': link.fragment, 'senha': 'senha-nova-123', 'confirmacao': 'senha-nova-123'}
        self.assertEqual(portal.post(link.path, data=dados).status_code, 400)
        with closing(database.get_db()) as conn:
            resumo = conn.execute('SELECT token_hash FROM recuperacao_senha').fetchone()[0]
            self.assertNotEqual(resumo, link.fragment)
        self.assertEqual(portal.post(link.path, data={**dados, 'csrf_token': csrf}).location, '/login')
        self.assertEqual(portal.get('/perfil.html').status_code, 302)
        self.assertEqual(portal.post(link.path, data={**dados, 'csrf_token': csrf}).status_code, 400)
        with closing(database.get_db()) as conn:
            senha_hash, versao = conn.execute('SELECT senha_hash,versao_sessao FROM usuarios WHERE id=?',
                                              (self.aluno_id,)).fetchone()
            self.assertEqual(versao, 1)
            self.assertTrue(check_password_hash(senha_hash, dados['senha']))
        auditoria = self.cliente.get('/admin/atividades').get_data(as_text=True)
        for segredo in (link.fragment, resumo, dados['senha'], senha_hash):
            self.assertNotIn(segredo, auditoria)
