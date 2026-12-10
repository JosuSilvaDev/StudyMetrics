import sqlite3
from pathlib import Path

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

    conn = get_db()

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
        "resposta_marcada": "TEXT", "fonte": "TEXT"
    }.items():
        if nome not in colunas:
            conn.execute(f"ALTER TABLE erros ADD COLUMN {nome} {definicao}")
    conn.execute("CREATE UNIQUE INDEX IF NOT EXISTS erros_banco_chave ON erros(banco_chave)")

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


    conn.commit()
    conn.close()
