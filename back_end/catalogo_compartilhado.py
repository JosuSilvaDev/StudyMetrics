import json
import unicodedata
from pathlib import Path


def normalizar(texto):
    base = unicodedata.normalize('NFKD', ' '.join(texto.casefold().split()))
    return ''.join(c for c in base if not unicodedata.combining(c))


def chave_questao(dados):
    return json.dumps([normalizar(dados[c]) for c in ('fonte', 'materia', 'questao')], ensure_ascii=False)


def migrar_admin(conn):
    if conn.execute("SELECT 1 FROM studymetrics_migrations WHERE nome='administracao_v1'").fetchone():
        return
    for ddl in (
        """ALTER TABLE usuarios ADD COLUMN arquivado_em TEXT""",
        """CREATE TABLE admin_auditoria (
            id INTEGER PRIMARY KEY, ator_id INTEGER REFERENCES usuarios(id), acao TEXT NOT NULL,
            recurso TEXT NOT NULL, recurso_id TEXT, criado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        )""",
        """CREATE TABLE sistema_config (
            chave TEXT PRIMARY KEY, valor TEXT NOT NULL
        )""",
        """CREATE TABLE materias_compartilhadas (
            id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, chave TEXT NOT NULL UNIQUE,
            ativa INTEGER NOT NULL DEFAULT 1
        )""",
        """CREATE TABLE concursos_compartilhados (
            id INTEGER PRIMARY KEY AUTOINCREMENT, orgao_id TEXT NOT NULL, edital_id TEXT NOT NULL,
            cargo_id TEXT NOT NULL, orgao TEXT NOT NULL, sigla TEXT NOT NULL, cargo TEXT NOT NULL,
            banca TEXT NOT NULL DEFAULT '', ano INTEGER NOT NULL, situacao TEXT NOT NULL DEFAULT 'disponivel',
            numero TEXT NOT NULL DEFAULT '', url TEXT NOT NULL, base TEXT NOT NULL DEFAULT '',
            fontes TEXT NOT NULL DEFAULT '[]', atualizado_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(orgao_id, edital_id, cargo_id)
        )""",
        """CREATE TABLE concurso_materias (
            concurso_id INTEGER NOT NULL REFERENCES concursos_compartilhados(id),
            materia_id INTEGER NOT NULL REFERENCES materias_compartilhadas(id),
            codigo TEXT NOT NULL, assuntos TEXT NOT NULL,
            PRIMARY KEY(concurso_id, materia_id), UNIQUE(concurso_id, codigo)
        )""",
        """CREATE TABLE questoes_compartilhadas (
            id INTEGER PRIMARY KEY AUTOINCREMENT, chave TEXT NOT NULL UNIQUE,
            materia_id INTEGER NOT NULL REFERENCES materias_compartilhadas(id),
            concurso_id INTEGER REFERENCES concursos_compartilhados(id),
            questao TEXT NOT NULL, materia_nome TEXT NOT NULL, assunto TEXT NOT NULL, fonte TEXT NOT NULL, banca TEXT NOT NULL DEFAULT '',
            ano INTEGER, tipo TEXT NOT NULL CHECK(tipo IN ('ce','mc')), alternativas TEXT NOT NULL DEFAULT '{}',
            resposta_correta TEXT NOT NULL, observacao TEXT NOT NULL DEFAULT '', numero INTEGER,
            publicada INTEGER NOT NULL DEFAULT 0, excluida_em TEXT
        )""",
        "CREATE INDEX idx_questoes_materia ON questoes_compartilhadas(materia_id)",
        "CREATE INDEX idx_questoes_concurso ON questoes_compartilhadas(concurso_id)",
    ):
        conn.execute(ddl)
    pasta = Path(__file__).parent
    catalogo = json.loads((pasta / 'dados/concursos.json').read_text(encoding='utf-8'))
    questoes = json.loads((pasta / 'templates/_banco_questoes.json').read_text(encoding='utf-8'))

    def materia(nome):
        chave = normalizar(nome)
        conn.execute('INSERT OR IGNORE INTO materias_compartilhadas(nome,chave) VALUES (?,?)', (nome, chave))
        return conn.execute('SELECT id FROM materias_compartilhadas WHERE chave=?', (chave,)).fetchone()[0]

    for orgao in catalogo['orgaos']:
        for edital in orgao['editais']:
            for cargo in edital['cargos']:
                concurso_id = conn.execute("""
                    INSERT INTO concursos_compartilhados
                    (orgao_id,edital_id,cargo_id,orgao,sigla,cargo,ano,numero,url,base,fontes)
                    VALUES (?,?,?,?,?,?,?,?,?,?,?)
                """, (orgao['id'], edital['id'], cargo['id'], orgao['nome'], orgao['sigla'], cargo['nome'],
                      edital['ano'], edital.get('numero', ''), edital['url'], edital.get('base', ''),
                      json.dumps(edital.get('fontes', []), ensure_ascii=False))).lastrowid
                for item in cargo['materias']:
                    conn.execute('INSERT INTO concurso_materias VALUES (?,?,?,?)',
                                 (concurso_id, materia(item['nome']), item['id'], json.dumps(item['assuntos'], ensure_ascii=False)))
    for item in questoes:
        fonte = item.get('fonte', 'Apostila INSS')
        # Preserva cada linha do catálogo, mesmo que a fonte contenha enunciados repetidos.
        chave = chave_questao({**item, 'fonte': fonte})
        if conn.execute('SELECT 1 FROM questoes_compartilhadas WHERE chave=?', (chave,)).fetchone():
            chave = json.dumps([chave, 'legado', item['numero']])
        conn.execute("""
            INSERT INTO questoes_compartilhadas
            (chave,materia_id,questao,materia_nome,assunto,fonte,tipo,resposta_correta,observacao,numero,publicada)
            VALUES (?,?,?,?,?,?,?,?,?,?,1)
        """, (chave, materia(item['materia']), item['questao'], item['materia'], item['assunto'], fonte,
              'ce', item['resposta_correta'], item.get('observacao', ''), item.get('numero')))
    conn.execute("INSERT INTO studymetrics_migrations VALUES ('administracao_v1')")


def questoes_publicadas(conn):
    registros = conn.execute("""
        SELECT q.id, q.questao, q.materia_nome AS materia, q.assunto, q.fonte, q.banca, q.ano, q.tipo,
               q.alternativas, q.resposta_correta, q.observacao, q.numero
        FROM questoes_compartilhadas q JOIN materias_compartilhadas m ON m.id=q.materia_id
        WHERE q.publicada=1 AND q.excluida_em IS NULL AND m.ativa=1 ORDER BY q.id
    """)
    return [dict(row, alternativas=json.loads(row['alternativas'])) for row in registros]


def concursos_disponiveis(conn):
    for row in conn.execute("SELECT * FROM concursos_compartilhados WHERE situacao='disponivel' ORDER BY id"):
        materias = conn.execute("""
            SELECT cm.codigo, m.nome, cm.assuntos FROM concurso_materias cm
            JOIN materias_compartilhadas m ON m.id=cm.materia_id
            WHERE cm.concurso_id=? AND m.ativa=1 ORDER BY cm.rowid
        """, (row['id'],))
        yield (
            {'id': row['orgao_id'], 'nome': row['orgao'], 'sigla': row['sigla']},
            dict(row, id=row['edital_id']),
            {'id': row['cargo_id'], 'nome': row['cargo'], 'materias': [
                {'id': m['codigo'], 'nome': m['nome'], 'assuntos': json.loads(m['assuntos'])} for m in materias
            ]}
        )
