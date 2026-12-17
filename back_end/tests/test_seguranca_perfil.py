import re
import unittest
from unittest.mock import patch
from urllib.parse import urlsplit

import test_auth


class SegurancaPerfilTest(unittest.TestCase):
    def setUp(self):
        self.auth = test_auth.AuthTest()
        self.auth.setUp()
        self.addCleanup(self.auth.tearDown)
        self.app = self.auth.app
        self.cliente = self.auth.cliente
        criado = self.app.test_cli_runner().invoke(
            args=['criar-conta-original', '--nome', 'Ana Silva', '--email', 'ana@example.test'],
            input='segredo123\nsegredo123\n'
        )
        self.assertEqual(criado.exit_code, 0, criado.output)
        self.assertEqual(self.auth.cadastro('outra@example.test').status_code, 302)
        self.assertEqual(self.auth.entrar('ana@example.test').status_code, 302)

    def test_alteracao_de_senha_exige_senha_atual_e_encerra_sessoes(self):
        outra_sessao = self.app.test_client()
        with self.cliente.session_transaction() as sessao:
            identidade = sessao['_user_id']
        with outra_sessao.session_transaction() as sessao:
            sessao['_user_id'] = identidade
        rota = '/perfil/seguranca/senha'
        dados = {'nova_senha': 'nova-senha123', 'confirmacao': 'nova-senha123', 'senha_atual': 'incorreta'}
        self.assertEqual(self.cliente.post(rota, data=dados).status_code, 400)
        dados['csrf_token'] = self.auth.token('/perfil/seguranca')
        self.assertEqual(self.cliente.post(rota, data=dados).status_code, 400)
        dados['senha_atual'] = 'segredo123'
        self.assertEqual(self.cliente.post(rota, data=dados).location, '/login')
        self.assertEqual(outra_sessao.get('/perfil/seguranca').location, '/login')
        self.assertEqual(self.auth.entrar('ana@example.test').status_code, 200)
        r = self.cliente.post('/login', data={'email': 'ana@example.test', 'senha': 'nova-senha123',
                                             'csrf_token': self.auth.token('/login')})
        self.assertEqual(r.status_code, 302)

    def test_link_so_confirma_a_conta_destinataria_por_post(self):
        self.app.config.update(STUDYMETRICS_PUBLIC_URL='http://localhost:5000',
                               STUDYMETRICS_SMTP_HOST='smtp.example.test',
                               STUDYMETRICS_SMTP_FROM='study@example.test')
        area = '/perfil/seguranca'
        with patch('seguranca_perfil.enviar_email') as enviar:
            r = self.cliente.post(area + '/enviar-confirmacao', data={'csrf_token': self.auth.token(area)})
            self.assertEqual(r.location, area)
        mensagem = enviar.call_args.args[1]
        self.assertEqual(mensagem['To'], 'ana@example.test')
        link = urlsplit(re.search(r'https?://\S+', mensagem.get_content()).group())
        rota = link.path + '?' + link.query
        outra = self.app.test_client()
        self.assertEqual(outra.get(rota).location, '/login')
        html = outra.get('/login').get_data(as_text=True)
        csrf = re.search(r'name="csrf_token" value="([^"]+)', html).group(1)
        r = outra.post('/login', data={'email': 'outra@example.test', 'senha': 'segredo123', 'csrf_token': csrf})
        self.assertEqual(outra.get(r.location).status_code, 400)
        html = self.cliente.get(rota).get_data(as_text=True)
        self.assertIn('E-mail ainda não confirmado', html)
        token = re.search(r'name="token" value="([^"]+)', html).group(1)
        r = self.cliente.post(link.path, data={'token': token, 'csrf_token': self.auth.token(area)})
        self.assertEqual(r.location, area)
        self.assertIn('E-mail confirmado', self.cliente.get(area).get_data(as_text=True))
