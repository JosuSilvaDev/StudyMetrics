import sqlite3
import re
import uuid
from contextlib import closing
from datetime import datetime
from pathlib import Path
from catalogo_compartilhado import migrar_admin

# O banco fica sempre dentro de back_end/database/
DATABASE = Path(__file__).parent / "database" / "studymetrics.db"


def get_db():
    """Abre uma conexão SQLite cujas linhas podem ser acessadas pelo nome da coluna.

    Quem chama esta função deve fechar a conexão após a consulta ou alteração.
    """
    conn = sqlite3.connect(DATABASE)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    """Cria as tabelas ausentes; registros e tabelas existentes são preservados."""
    DATABASE.parent.mkdir(parents=True, exist_ok=True)

    _backup_antes_da_migracao()
    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")

        # O CHECK limita a tabela a um único perfil neste aplicativo de uso individual.
        conn.execute("""
            CREATE TABLE IF NOT EXISTS perfil (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                nome TEXT NOT NULL DEFAULT '',
                email TEXT NOT NULL DEFAULT '',
                data_nascimento TEXT NOT NULL DEFAULT '',
                objetivo TEXT NOT NULL DEFAULT '',
                data_aprovacao TEXT NOT NULL DEFAULT '',
                motivacoes TEXT NOT NULL DEFAULT '[]'
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS materias (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                nome TEXT NOT NULL,
                assunto TEXT NOT NULL,
                material TEXT,
                link_material TEXT,
                dificuldade TEXT DEFAULT 'medio',
                prioridade TEXT DEFAULT 'normal',
                observacao TEXT,
                criado_em TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)
        conn.execute("""
        CREATE TABLE IF NOT EXISTS sessoes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            materia TEXT NOT NULL,
            assunto TEXT NOT NULL,
            tempo_planejado INTEGER DEFAULT 0,
            tempo_segundos INTEGER DEFAULT 0,
            meta_questoes INTEGER DEFAULT 0,
            questoes_realizadas INTEGER DEFAULT 0,
            acertos INTEGER DEFAULT 0,
            observacao TEXT,
            criado_em TEXT DEFAULT CURRENT_TIMESTAMP
        )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS anotacoes_calendario (
                data TEXT PRIMARY KEY,
                texto TEXT NOT NULL
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS notificacoes_questoes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                fonte TEXT NOT NULL,
                materia TEXT NOT NULL,
                questao TEXT NOT NULL,
                descricao TEXT NOT NULL,
                criado_em TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)

        conn.execute("""
            CREATE TABLE IF NOT EXISTS erros (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                questao TEXT NOT NULL,
                materia TEXT NOT NULL,
                assunto TEXT NOT NULL,
                motivo TEXT NOT NULL,
                resposta_correta TEXT NOT NULL,
                observacao TEXT,
                para_revisar INTEGER DEFAULT 0,
                criado_em TEXT DEFAULT CURRENT_TIMESTAMP
            )
        """)



        # Migração aditiva: mantém os registros e o histórico existentes.
        colunas = {row["name"] for row in conn.execute("PRAGMA table_info(erros)")}
        for nome, definicao in {
            "banco_chave": "TEXT", "tipo": "TEXT", "alternativas": "TEXT",
            "resposta_marcada": "TEXT", "fonte": "TEXT",
            "ultima_falha_banco": "TEXT", "reinicio_item_id": "INTEGER NOT NULL DEFAULT 0"
        }.items():
            if nome not in colunas:
                conn.execute(f"ALTER TABLE erros ADD COLUMN {nome} {definicao}")

        conn.execute("""
                CREATE TABLE IF NOT EXISTS revisoes (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    materia TEXT NOT NULL,
                    assunto TEXT,
                    modo TEXT,
                    total_questoes INTEGER DEFAULT 0,
                    acertos INTEGER DEFAULT 0,
                    erros INTEGER DEFAULT 0,
                    criado_em TEXT DEFAULT CURRENT_TIMESTAMP
                )
            """)

        conn.execute("""
                CREATE TABLE IF NOT EXISTS revisoes_itens (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    revisao_id INTEGER NOT NULL,
                    erro_id INTEGER NOT NULL,
                    acertou INTEGER NOT NULL,
                    criado_em TEXT DEFAULT CURRENT_TIMESTAMP
                )
            """)


        conn.execute("""CREATE TABLE IF NOT EXISTS usuarios (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            nome TEXT NOT NULL, email TEXT NOT NULL COLLATE NOCASE UNIQUE,
            senha_hash TEXT NOT NULL, permissao TEXT NOT NULL DEFAULT 'estudante',
            acesso_dados INTEGER NOT NULL DEFAULT 0 CHECK(acesso_dados IN (0, 1)),
            criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        colunas_usuarios = {row['name'] for row in conn.execute('PRAGMA table_info(usuarios)')}
        for nome, definicao in {
            'ativo': 'INTEGER NOT NULL DEFAULT 1',
            'ultimo_acesso': 'TEXT',
            'atualizado_em': 'TEXT',
            'versao_sessao': 'INTEGER NOT NULL DEFAULT 0',
            'email_confirmado_em': 'TEXT',
            'confirmacao_enviada_em': 'INTEGER NOT NULL DEFAULT 0',
        }.items():
            if nome not in colunas_usuarios:
                conn.execute(f'ALTER TABLE usuarios ADD COLUMN {nome} {definicao}')
        conn.execute("""CREATE TABLE IF NOT EXISTS tentativas_login (
            chave TEXT PRIMARY KEY, tentativas INTEGER NOT NULL, bloqueado_ate INTEGER NOT NULL
        )""")
        conn.execute("""CREATE UNIQUE INDEX IF NOT EXISTS usuario_dados_original
            ON usuarios(acesso_dados) WHERE acesso_dados = 1""")
        conn.execute("""CREATE TABLE IF NOT EXISTS metas_semanais (
            inicio TEXT PRIMARY KEY, segundos INTEGER NOT NULL, questoes INTEGER NOT NULL
        )""")
        conn.execute("""CREATE TABLE IF NOT EXISTS respostas_banco (
            id TEXT PRIMARY KEY, questao_chave TEXT NOT NULL, resposta TEXT NOT NULL,
            criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""")
        _migrar_para_contas(conn)
        conn.execute("INSERT OR IGNORE INTO studymetrics_migrations (nome) VALUES ('seguranca_perfil_v1')")
        migrar_admin(conn)
        conn.execute("""CREATE TABLE IF NOT EXISTS recuperacao_senha (
            usuario_id INTEGER PRIMARY KEY REFERENCES usuarios(id),
            token_hash TEXT NOT NULL UNIQUE, versao_sessao INTEGER NOT NULL,
            expira_em INTEGER NOT NULL, criado_em INTEGER NOT NULL
        )""")
        conn.execute("INSERT OR IGNORE INTO studymetrics_migrations VALUES ('recuperacao_senha_v1')")
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

# Tabelas cujos registros pertencem a uma conta. A coluna aceita NULL apenas
# enquanto os registros anteriores ainda não tiverem sido vinculados.
TABELAS_DE_ESTUDO = (
    'perfil', 'materias', 'sessoes', 'anotacoes_calendario',
    'notificacoes_questoes', 'erros', 'revisoes', 'revisoes_itens',
    'metas_semanais', 'respostas_banco',
)


def _backup_antes_da_migracao():
    """Faz uma cópia SQLite consistente antes de alterar um banco existente."""
    if not DATABASE.exists() or DATABASE.stat().st_size == 0:
        return
    origem = sqlite3.connect(f'{DATABASE.resolve().as_uri()}?mode=ro', uri=True)
    try:
        concluida = origem.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='studymetrics_migrations'").fetchone()
        if concluida and origem.execute(
            """SELECT COUNT(*) FROM studymetrics_migrations WHERE nome IN
                ('contas_v1', 'seguranca_perfil_v1', 'administracao_v1', 'recuperacao_senha_v1')"""
        ).fetchone()[0] == 4:
            return
        backup_banco(origem, motivo='migracao')
    finally:
        origem.close()


def backup_banco(origem=None, *, motivo='administracao'):
    if origem is None:
        with closing(sqlite3.connect(f'{DATABASE.resolve().as_uri()}?mode=ro', uri=True)) as fonte:
            return backup_banco(fonte, motivo=motivo)
    pasta = DATABASE.parent / 'backups'
    pasta.mkdir(parents=True, exist_ok=True)
    destino_path = pasta / f"studymetrics_antes_{motivo}_{datetime.now():%Y%m%d_%H%M%S}_{uuid.uuid4().hex[:8]}.db"
    with destino_path.open('xb'):
        pass
    with closing(sqlite3.connect(destino_path)) as destino:
        origem.backup(destino)
        if destino.execute('PRAGMA integrity_check').fetchone()[0] != 'ok':
            raise RuntimeError('O backup do banco não passou na verificação de integridade.')
    return destino_path


def _reconstruir_chave_global(conn, tabela, coluna):
    """Retira a chave global preservando colunas, dados, índices e gatilhos."""
    info = list(conn.execute(f'PRAGMA table_info("{tabela}")'))
    pk = [linha['name'] for linha in info if linha['pk']]
    if not pk:
        return
    if pk != [coluna]:
        raise RuntimeError(f'Chave primária inesperada em {tabela}; migração cancelada.')
    sql = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (tabela,)).fetchone()[0]
    objetos = [linha[0] for linha in conn.execute(
        "SELECT sql FROM sqlite_master WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL", (tabela,))]
    temporaria = f'_migracao_contas_{tabela}'
    sql, alteracoes = re.subn(r'(?i)^CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:["`\[]?' + re.escape(tabela) + r'["`\]]?)',
                              f'CREATE TABLE "{temporaria}"', sql, count=1)
    if alteracoes != 1:
        raise RuntimeError(f'Não foi possível interpretar a tabela {tabela}.')
    if tabela == 'perfil':
        sql, alteracoes = re.subn(r'(?i)\s+CHECK\s*\(\s*id\s*=\s*1\s*\)', '', sql, count=1)
    else:
        sql, alteracoes = re.subn(r'(?i)(\b' + re.escape(coluna) + r'\s+\w+)\s+PRIMARY\s+KEY\b', r'\1', sql, count=1)
    if alteracoes != 1:
        raise RuntimeError(f'Não foi possível adaptar a chave de {tabela}; migração cancelada.')
    conn.execute(sql)
    colunas = ', '.join('"' + linha['name'].replace('"', '""') + '"' for linha in info)
    conn.execute(f'INSERT INTO "{temporaria}" ({colunas}) SELECT {colunas} FROM "{tabela}"')
    conn.execute(f'DROP TABLE "{tabela}"')
    conn.execute(f'ALTER TABLE "{temporaria}" RENAME TO "{tabela}"')
    for objeto in objetos:
        conn.execute(objeto)


def _migrar_para_contas(conn):
    conn.execute('CREATE TABLE IF NOT EXISTS studymetrics_migrations (nome TEXT PRIMARY KEY)')
    migrada = conn.execute('SELECT 1 FROM studymetrics_migrations WHERE nome=?', ('contas_v1',)).fetchone()
    if not migrada:
        # As chaves antigas impediam que duas contas usassem a mesma data ou ID.
        for tabela, coluna in (('perfil', 'id'), ('anotacoes_calendario', 'data'),
                               ('metas_semanais', 'inicio'), ('respostas_banco', 'id')):
            _reconstruir_chave_global(conn, tabela, coluna)
        for tabela in TABELAS_DE_ESTUDO:
            colunas = {linha['name'] for linha in conn.execute(f'PRAGMA table_info("{tabela}")')}
            if 'usuario_id' not in colunas:
                conn.execute(f'ALTER TABLE "{tabela}" ADD COLUMN usuario_id INTEGER REFERENCES usuarios(id)')
        conn.execute('DROP INDEX IF EXISTS erros_banco_chave')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS erros_usuario_banco_chave ON erros(usuario_id, banco_chave)')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS perfil_usuario ON perfil(usuario_id)')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS anotacoes_usuario_data ON anotacoes_calendario(usuario_id, data)')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS metas_usuario_inicio ON metas_semanais(usuario_id, inicio)')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS respostas_usuario_id ON respostas_banco(usuario_id, id)')
        # Versões anteriores já podiam marcar uma conta como dona dos dados.
        proprietario = conn.execute('SELECT id FROM usuarios WHERE acesso_dados=1').fetchone()
        if proprietario:
            for tabela in TABELAS_DE_ESTUDO:
                conn.execute(f'UPDATE "{tabela}" SET usuario_id=? WHERE usuario_id IS NULL', (proprietario['id'],))
        conn.execute('INSERT INTO studymetrics_migrations (nome) VALUES (?)', ('contas_v1',))
    conn.execute('''CREATE TABLE IF NOT EXISTS interesses_concursos (
        usuario_id INTEGER NOT NULL REFERENCES usuarios(id), orgao_id TEXT NOT NULL,
        edital_id TEXT NOT NULL, cargo_id TEXT NOT NULL,
        PRIMARY KEY (usuario_id, orgao_id, edital_id, cargo_id)
    )''')


def vincular_dados_originais(conn, usuario_id):
    """Vincula somente registros sem dono. O chamador controla a transação."""
    if not conn.in_transaction:
        raise RuntimeError('A vinculação exige uma transação aberta.')
    if not conn.execute('SELECT 1 FROM usuarios WHERE id=?', (usuario_id,)).fetchone():
        raise ValueError('Conta não encontrada.')
    if conn.execute('SELECT 1 FROM usuarios WHERE acesso_dados=1').fetchone():
        raise ValueError('Os dados originais já estão vinculados a uma conta.')
    for tabela in TABELAS_DE_ESTUDO:
        conn.execute(f'UPDATE "{tabela}" SET usuario_id=? WHERE usuario_id IS NULL', (usuario_id,))
    conn.execute('UPDATE usuarios SET acesso_dados=1, atualizado_em=CURRENT_TIMESTAMP WHERE id=?', (usuario_id,))
