import json
import sqlite3
import sys
import tempfile
import unittest
from contextlib import closing
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import database
from catalogo_compartilhado import questoes_publicadas


class MigracaoContasTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.path = Path(self.tmp.name) / 'estudo.db'
        self.anterior = database.DATABASE
        database.DATABASE = self.path
        with closing(sqlite3.connect(self.path)) as conn, conn:
            conn.executescript('''
                CREATE TABLE perfil (id INTEGER PRIMARY KEY CHECK (id = 1), nome TEXT NOT NULL DEFAULT '',
                    email TEXT NOT NULL DEFAULT '', data_nascimento TEXT NOT NULL DEFAULT '',
                    objetivo TEXT NOT NULL DEFAULT '', data_aprovacao TEXT NOT NULL DEFAULT '',
                    motivacoes TEXT NOT NULL DEFAULT '[]');
                INSERT INTO perfil (id,nome,objetivo) VALUES (1,'Original','Aprovação');
                CREATE TABLE anotacoes_calendario (data TEXT PRIMARY KEY, texto TEXT NOT NULL);
                INSERT INTO anotacoes_calendario VALUES ('2026-01-01','Anotação antiga');
                CREATE TABLE metas_semanais (inicio TEXT PRIMARY KEY, segundos INTEGER NOT NULL, questoes INTEGER NOT NULL);
                INSERT INTO metas_semanais VALUES ('2026-01-01',60,10);
                CREATE TABLE respostas_banco (id TEXT PRIMARY KEY, questao_chave TEXT NOT NULL,
                    resposta TEXT NOT NULL, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
                INSERT INTO respostas_banco (id,questao_chave,resposta) VALUES ('id1','chave','C');
            ''')

    def tearDown(self):
        database.DATABASE = self.anterior
        self.tmp.cleanup()

    def test_backup_vinculo_e_chaves_por_usuario(self):
        database.init_db()
        backups = list((self.path.parent / 'backups').glob('*.db'))
        self.assertEqual(len(backups), 1)
        with closing(sqlite3.connect(backups[0])) as backup:
            self.assertEqual(backup.execute('PRAGMA integrity_check').fetchone()[0], 'ok')
            self.assertEqual(backup.execute('SELECT nome, objetivo FROM perfil').fetchone(), ('Original', 'Aprovação'))
            self.assertNotIn('usuario_id', [coluna[1] for coluna in backup.execute('PRAGMA table_info(perfil)')])
        with closing(database.get_db()) as conn, conn:
            self.assertIsNone(conn.execute('SELECT usuario_id FROM perfil').fetchone()[0])
            conn.execute("INSERT INTO usuarios(nome,email,senha_hash) VALUES ('Original','o@example.test','hash')")
            dono = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
            database.vincular_dados_originais(conn, dono)
            conn.execute("INSERT INTO usuarios(nome,email,senha_hash) VALUES ('Outra','a@example.test','hash')")
            outra = conn.execute('SELECT last_insert_rowid()').fetchone()[0]
            conn.execute("INSERT INTO perfil(usuario_id,nome) VALUES (?, 'Outra')", (outra,))
            conn.execute("INSERT INTO anotacoes_calendario(usuario_id,data,texto) VALUES (?, '2026-01-01', 'Outra anotação')", (outra,))
            conn.execute("INSERT INTO metas_semanais(usuario_id,inicio,segundos,questoes) VALUES (?, '2026-01-01',1,1)", (outra,))
            conn.execute("INSERT INTO respostas_banco(usuario_id,id,questao_chave,resposta) VALUES (?, 'id1','chave','E')", (outra,))
            self.assertEqual(conn.execute('SELECT objetivo FROM perfil WHERE usuario_id=?', (dono,)).fetchone()[0], 'Aprovação')
            self.assertEqual(conn.execute('SELECT texto FROM anotacoes_calendario WHERE usuario_id=?', (dono,)).fetchone()[0], 'Anotação antiga')
            with self.assertRaises(ValueError):
                database.vincular_dados_originais(conn, outra)
        database.init_db()
        self.assertEqual(len(list((self.path.parent / 'backups').glob('*.db'))), 1)
        arquivo = Path(database.__file__).parent / 'templates/_banco_questoes.json'
        antigas = json.loads(arquivo.read_text(encoding='utf-8'))
        with closing(database.get_db()) as conn:
            publicadas = questoes_publicadas(conn)
            self.assertEqual(len(publicadas), len(antigas))
            self.assertEqual([(q['materia'], q['questao'], q['resposta_correta']) for q in publicadas],
                             [(q['materia'], q['questao'], q['resposta_correta']) for q in antigas])


if __name__ == '__main__':
    unittest.main()
