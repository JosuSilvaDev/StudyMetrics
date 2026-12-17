from flask import Flask, render_template, jsonify, request
from flask_login import current_user
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo
import sqlite3
from contextlib import closing
from auth import instalar_auth
import json
from database import init_db, get_db
from catalogo_compartilhado import concursos_disponiveis, normalizar as normalizar_catalogo, questoes_publicadas
from administracao import admin

app = Flask(__name__)
FUSO_ESTUDOS = ZoneInfo("America/Sao_Paulo")

# Cria o banco e as tabelas quando o sistema inicia
init_db()
instalar_auth(app)
app.register_blueprint(admin)


# =========================================================
# PÁGINAS
# =========================================================

@app.route("/")
@app.route("/index.html")
def index():
    return render_template("index.html")

@app.route("/calendario-estudos")
def calendario_estudos():
    return render_template("calendario_estudos.html")


@app.route("/materias.html")
def pagina_materias():
    return render_template("materias.html")

@app.route("/historico-estudos")
@app.route("/horas-estudo")
def pagina_historico_estudos():
    return render_template("horas_estudo.html")

@app.route("/sessao.html")
def pagina_sessao():
    return render_template("sessao.html")


@app.route("/caderno_de_questos.html")
def pagina_caderno():
    return render_template("caderno_de_questos.html")

@app.route("/banco-de-questoes")
def pagina_banco_questoes():
    with closing(get_db()) as conn:
        return render_template("banco_de_questoes.html", questoes=questoes_publicadas(conn))

@app.route("/banco-de-questoes/desempenho")
def pagina_desempenho_banco():
    return render_template("banco_desempenho.html")

@app.route("/api/banco/questoes")
def dados_banco_questoes():
    with closing(get_db()) as conn:
        return jsonify(questoes_publicadas(conn))

@app.route("/api/banco/notificacoes", methods=["GET", "POST"])
def notificar_erro_questao():
    usuario_id = int(current_user.id)
    if request.method == "GET":
        conn = get_db()
        try:
            itens = conn.execute("""
                SELECT id, fonte, materia, questao, descricao, criado_em
                FROM notificacoes_questoes WHERE usuario_id = ? ORDER BY id DESC
            """, (usuario_id,)).fetchall()
            return jsonify([dict(item) for item in itens])
        finally:
            conn.close()
    dados = request.get_json(silent=True)
    campos = ("fonte", "materia", "questao", "descricao")
    if not isinstance(dados, dict) or any(not isinstance(dados.get(campo), str) or not dados[campo].strip() for campo in campos):
        return jsonify({"erro": "Informe a questão e descreva o erro encontrado."}), 400
    if any(len(dados[campo].strip()) > limite for campo, limite in (("fonte", 300), ("materia", 300), ("questao", 20000), ("descricao", 2000))):
        return jsonify({"erro": "A descrição ou os dados da questão são muito longos."}), 400
    conn = get_db()
    try:
        cursor = conn.execute("""
            INSERT INTO notificacoes_questoes (usuario_id, fonte, materia, questao, descricao)
            VALUES (?, ?, ?, ?, ?)
        """, (usuario_id, *(dados[campo].strip() for campo in campos)))
        conn.commit()
        return jsonify({"id": cursor.lastrowid, "mensagem": "Notificação salva no banco local."}), 201
    finally:
        conn.close()



@app.route("/revisao.html")
def pagina_revisoes():
    return render_template("revisao.html")


@app.route("/revisao_questoes.html")
def pagina_revisao_questoes():
    return render_template("revisao_questoes.html")


@app.route("/perfil.html")
def pagina_perfil():
    return render_template("perfil.html")


@app.route("/api/perfil", methods=["GET", "PUT"])
def api_perfil():
    """Consulta ou substitui o perfil de estudos da conta autenticada.

    GET devolve campos vazios antes do primeiro cadastro; PUT valida o corpo
    e salva todos os campos juntos, inclusive a lista de motivações.
    """
    campos = ("nome", "email", "data_nascimento", "objetivo", "data_aprovacao")
    usuario_id = int(current_user.id)
    conn = get_db()
    try:
        if request.method == "GET":
            perfil = conn.execute("""
                SELECT nome, email, data_nascimento, objetivo, data_aprovacao, motivacoes
                FROM perfil WHERE usuario_id = ?
            """, (usuario_id,)).fetchone()
            if perfil is None:
                return jsonify({**{campo: "" for campo in campos}, "motivacoes": []})
            dados = dict(perfil)
            dados["motivacoes"] = json.loads(dados["motivacoes"])
            return jsonify(dados)

        dados = request.get_json(silent=True)
        if not isinstance(dados, dict):
            return jsonify({"erro": "Envie os dados do perfil."}), 400
        valores = []
        for campo in campos:
            valor = dados.get(campo, "")
            if not isinstance(valor, str) or len(valor) > 200:
                return jsonify({"erro": "Confira os dados informados."}), 400
            valor = valor.strip()
            if campo in ("data_nascimento", "data_aprovacao") and valor:
                try:
                    if datetime.strptime(valor, "%Y-%m-%d").strftime("%Y-%m-%d") != valor:
                        raise ValueError
                except ValueError:
                    return jsonify({"erro": "Informe uma data válida."}), 400
            valores.append(valor)
        motivacoes = dados.get("motivacoes", [])
        permitidas = {"Disciplina", "Foco", "Persistência", "Evolução", "Constância"}
        if not isinstance(motivacoes, list) or any(not isinstance(m, str) or m not in permitidas for m in motivacoes):
            return jsonify({"erro": "Confira as motivações selecionadas."}), 400
        # O mesmo comando cria o perfil na primeira gravação e atualiza depois.
        conn.execute("""
            INSERT INTO perfil (usuario_id, nome, email, data_nascimento, objetivo, data_aprovacao, motivacoes)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(usuario_id) DO UPDATE SET nome=excluded.nome, email=excluded.email,
                data_nascimento=excluded.data_nascimento, objetivo=excluded.objetivo,
                data_aprovacao=excluded.data_aprovacao, motivacoes=excluded.motivacoes
        """, (usuario_id, *valores, json.dumps(motivacoes, ensure_ascii=False)))
        conn.commit()
        return jsonify({"mensagem": "Perfil salvo com sucesso."})
    finally:
        conn.close()


# =========================================================
# API DE MATÉRIAS
# =========================================================

def resultados_catalogo():
    with closing(get_db()) as conn:
        return list(concursos_disponiveis(conn))


@app.get("/api/concursos")
def buscar_concursos():
    busca = normalizar_catalogo(request.args.get("q", ""))
    if not busca:
        return jsonify([])
    resultados = []
    for orgao, edital, cargo in resultados_catalogo():
        if busca in normalizar_catalogo(" ".join((orgao["sigla"], orgao["nome"], cargo["nome"], edital["banca"]))):
            resultados.append({"orgao_id": orgao["id"], "sigla": orgao["sigla"],
                "orgao": orgao["nome"], "edital_id": edital["id"], "ano": edital["ano"],
                "numero": edital.get("numero"), "cargo_id": cargo["id"], "cargo": cargo["nome"],
                "base": edital.get("base", ""), "url": edital["url"], "materias": cargo["materias"]})
    return jsonify(resultados)


@app.get("/api/concursos/interesses")
def listar_interesses_concursos():
    with closing(get_db()) as conn:
        interesses = conn.execute("""
            SELECT orgao_id, edital_id, cargo_id FROM interesses_concursos
            WHERE usuario_id = ? ORDER BY orgao_id, edital_id, cargo_id
        """, (int(current_user.id),)).fetchall()
    return jsonify([dict(item) for item in interesses])


@app.post("/api/concursos/importar")
def importar_concurso():
    dados = request.get_json(silent=True)
    if not isinstance(dados, dict) or not isinstance(dados.get("materias"), list):
        return jsonify({"erro": "Selecione as matérias do edital."}), 400
    ids = dados["materias"]
    if not ids or any(not isinstance(i, str) for i in ids) or len(set(ids)) != len(ids):
        return jsonify({"erro": "Selecione matérias válidas."}), 400
    cargo = next((c for o, e, c in resultados_catalogo()
                  if o["id"] == dados.get("orgao_id") and e["id"] == dados.get("edital_id")
                  and c["id"] == dados.get("cargo_id")), None)
    if cargo is None:
        return jsonify({"erro": "Edital ou cargo não encontrado."}), 404
    disponiveis = {m["id"]: m for m in cargo["materias"]}
    if any(i not in disponiveis for i in ids):
        return jsonify({"erro": "Matéria não pertence a este cargo."}), 400

    usuario_id = int(current_user.id)
    conn = get_db()
    try:
        conn.execute("BEGIN IMMEDIATE")
        conn.execute("""
            INSERT INTO interesses_concursos (usuario_id, orgao_id, edital_id, cargo_id)
            VALUES (?, ?, ?, ?) ON CONFLICT(usuario_id, orgao_id, edital_id, cargo_id) DO NOTHING
        """, (usuario_id, dados["orgao_id"], dados["edital_id"], dados["cargo_id"]))
        existentes = conn.execute(
            "SELECT nome, assunto FROM materias WHERE usuario_id = ? ORDER BY id", (usuario_id,)
        ).fetchall()
        nomes = {}
        pares = set()
        for linha in existentes:
            chave = normalizar_catalogo(linha["nome"])
            nomes.setdefault(chave, linha["nome"])
            pares.add((chave, normalizar_catalogo(linha["assunto"])))
        adicionadas = ja_existiam = assuntos_adicionados = 0
        for identificador in ids:
            materia = disponiveis[identificador]
            chave = normalizar_catalogo(materia["nome"])
            nome = nomes.setdefault(chave, materia["nome"])
            novos = 0
            for assunto in materia["assuntos"]:
                par = (chave, normalizar_catalogo(assunto))
                if par not in pares:
                    conn.execute("""
                        INSERT INTO materias (usuario_id, nome, assunto, dificuldade, prioridade)
                        VALUES (?, ?, ?, 'medio', 'media')
                    """, (usuario_id, nome, assunto))
                    pares.add(par)
                    novos += 1
            assuntos_adicionados += novos
            if novos:
                adicionadas += 1
            else:
                ja_existiam += 1
        conn.commit()
        return jsonify({"adicionadas": adicionadas, "ja_existiam": ja_existiam, "assuntos_adicionados": assuntos_adicionados})
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()

@app.route("/api/materias", methods=["GET"])
def listar_materias():
    conn = get_db()

    try:
        materias = conn.execute("""
            SELECT
                id,
                nome,
                assunto,
                material,
                link_material,
                dificuldade,
                prioridade,
                observacao,
                criado_em
            FROM materias
            WHERE usuario_id = ?
            ORDER BY nome
        """, (int(current_user.id),)).fetchall()
    finally:
        conn.close()

    return jsonify([dict(materia) for materia in materias])





@app.route("/api/materias", methods=["POST"])
def cadastrar_materia():
    dados = request.get_json(silent=True)

    if not dados:
        return jsonify({"erro": "Nenhum dado foi enviado."}), 400

    nome = (dados.get("nome") or dados.get("materia") or "").strip()
    assunto = (dados.get("assunto") or "").strip()
    material = dados.get("material")
    link_material = dados.get("link_material")
    dificuldade = dados.get("dificuldade") or dados.get("nivel_dificuldade") or "medio"
    prioridade = dados.get("prioridade") or "media"
    observacao = dados.get("observacao")

    if not nome:
        return jsonify({"erro": "O nome da matéria é obrigatório."}), 400

    if not assunto:
        return jsonify({"erro": "O assunto é obrigatório."}), 400

    conn = get_db()

    try:
        cursor = conn.execute("""
            INSERT INTO materias (
                usuario_id,
                nome,
                assunto,
                material,
                link_material,
                dificuldade,
                prioridade,
                observacao
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            int(current_user.id),
            nome,
            assunto,
            material,
            link_material,
            dificuldade,
            prioridade,
            observacao
        ))

        conn.commit()
        materia_id = cursor.lastrowid
    finally:
        conn.close()

    return jsonify({
        "id": materia_id,
        "mensagem": "Matéria cadastrada com sucesso."
    }), 201


@app.route("/api/materias/<int:materia_id>", methods=["PUT"])
def editar_materia(materia_id):
    dados = request.get_json(silent=True)

    if not dados:
        return jsonify({"erro": "Nenhum dado foi enviado."}), 400

    nome = (dados.get("nome") or dados.get("materia") or "").strip()
    assunto = (dados.get("assunto") or "").strip()
    material = dados.get("material")
    link_material = dados.get("link_material")
    dificuldade = dados.get("dificuldade") or dados.get("nivel_dificuldade") or "medio"
    prioridade = dados.get("prioridade") or "media"
    observacao = dados.get("observacao")

    if not nome:
        return jsonify({"erro": "O nome da matéria é obrigatório."}), 400

    if not assunto:
        return jsonify({"erro": "O assunto é obrigatório."}), 400

    conn = get_db()

    try:
        cursor = conn.execute("""
            UPDATE materias
            SET nome = ?,
                assunto = ?,
                material = ?,
                link_material = ?,
                dificuldade = ?,
                prioridade = ?,
                observacao = ?
            WHERE id = ? AND usuario_id = ?
        """, (
            nome,
            assunto,
            material,
            link_material,
            dificuldade,
            prioridade,
            observacao,
            materia_id,
            int(current_user.id)
        ))

        conn.commit()
        alteradas = cursor.rowcount
    finally:
        conn.close()

    if alteradas == 0:
        return jsonify({"erro": "Matéria não encontrada."}), 404

    return jsonify({"mensagem": "Matéria atualizada com sucesso."})


@app.route("/api/materias/<int:materia_id>", methods=["DELETE"])
def excluir_materia(materia_id):
    conn = get_db()

    try:
        cursor = conn.execute(
            "DELETE FROM materias WHERE id = ? AND usuario_id = ?",
            (materia_id, int(current_user.id))
        )

        conn.commit()
        apagadas = cursor.rowcount
    finally:
        conn.close()

    if apagadas == 0:
        return jsonify({"erro": "Matéria não encontrada."}), 404

    return jsonify({"mensagem": "Matéria excluída com sucesso."})


# =========================================================
# API DE SESSÕES DE ESTUDO
# =========================================================

def para_inteiro(valor):
    """Converte entradas numéricas em inteiros não negativos; inválidos viram zero."""
    try:
        return max(int(valor), 0)
    except (TypeError, ValueError):
        return 0

@app.route("/api/calendario-anotacoes", methods=["GET"])
def listar_anotacoes_calendario():
    conn = get_db()
    try:
        anotacoes = conn.execute(
            "SELECT data, texto FROM anotacoes_calendario WHERE usuario_id = ?", (int(current_user.id),)
        ).fetchall()
        return jsonify({linha["data"]: linha["texto"] for linha in anotacoes})
    finally:
        conn.close()


@app.route("/api/calendario-anotacoes/<data>", methods=["PUT"])
def salvar_anotacao_calendario(data):
    try:
        if datetime.strptime(data, "%Y-%m-%d").strftime("%Y-%m-%d") != data:
            raise ValueError
    except ValueError:
        return jsonify({"erro": "Data inválida."}), 400
    dados = request.get_json(silent=True)
    if not isinstance(dados, dict) or not isinstance(dados.get("texto"), str):
        return jsonify({"erro": "Informe uma anotação válida."}), 400
    texto = dados["texto"].strip()
    if len(texto) > 2000:
        return jsonify({"erro": "A anotação deve ter no máximo 2000 caracteres."}), 400
    usuario_id = int(current_user.id)
    conn = get_db()
    try:
        if texto:
            conn.execute("""
                INSERT INTO anotacoes_calendario (usuario_id, data, texto) VALUES (?, ?, ?)
                ON CONFLICT(usuario_id, data) DO UPDATE SET texto = excluded.texto
            """, (usuario_id, data, texto))
        else:
            conn.execute("DELETE FROM anotacoes_calendario WHERE usuario_id = ? AND data = ?", (usuario_id, data))
        conn.commit()
    finally:
        conn.close()
    return jsonify({"data": data, "texto": texto})


@app.route("/api/calendario-estudos", methods=["GET"])
def api_calendario_estudos():
    """Retorna sessões próximas ao mês solicitado para o calendário do navegador."""

    mes = request.args.get("mes")

    if not mes:
        mes = datetime.now(FUSO_ESTUDOS).strftime("%Y-%m")

    try:
        data_inicio = datetime.strptime(mes, "%Y-%m").date()
        ano = data_inicio.year
        numero_mes = data_inicio.month

        if not 1 <= numero_mes <= 12:
            raise ValueError()

        if numero_mes == 12:
            proximo_mes = data_inicio.replace(
                year=ano + 1,
                month=1
            )
        else:
            proximo_mes = data_inicio.replace(
                month=numero_mes + 1
            )

    except ValueError:
        return jsonify({
            "erro": "Mês inválido."
        }), 400

    conn = get_db()

    try:
        # A margem de um dia permite que o navegador converta de UTC para a
        # data local sem perder sessões próximas à virada do mês.
        sessoes = conn.execute("""
            SELECT
                id,
                materia,
                assunto,
                tempo_planejado,
                tempo_segundos,
                meta_questoes,
                questoes_realizadas,
                acertos,
                observacao,
                criado_em
            FROM sessoes
            WHERE usuario_id = ?
              AND date(criado_em) >= date(?, '-1 day')
              AND date(criado_em) < date(?, '+1 day')
            ORDER BY criado_em ASC
        """, (
            int(current_user.id),
            data_inicio.isoformat(),
            proximo_mes.isoformat()
        )).fetchall()

    finally:
        conn.close()

    return jsonify([
        dict(sessao) for sessao in sessoes
    ])


@app.route("/api/sessoes", methods=["GET"])
def listar_sessoes():
    usuario_id = int(current_user.id)
    pagina_texto = request.args.get("pagina")
    if pagina_texto is not None:
        try:
            pagina = int(pagina_texto)
            if pagina < 1:
                raise ValueError
        except ValueError:
            return jsonify({"erro": "Página inválida."}), 400

    conn = get_db()

    try:
        consulta = """
            SELECT
                id,
                materia,
                assunto,
                tempo_planejado,
                tempo_segundos,
                meta_questoes,
                questoes_realizadas,
                acertos,
                observacao,
                criado_em
            FROM sessoes
            WHERE usuario_id = ?
            ORDER BY id DESC
        """
        if pagina_texto is not None:
            total = conn.execute("SELECT COUNT(*) FROM sessoes WHERE usuario_id = ?", (usuario_id,)).fetchone()[0]
            sessoes = conn.execute(consulta + " LIMIT 5 OFFSET ?", (usuario_id, (pagina - 1) * 5)).fetchall()
        else:
            sessoes = conn.execute(consulta + " LIMIT 50", (usuario_id,)).fetchall()
    finally:
        conn.close()

    if pagina_texto is not None:
        return jsonify({"sessoes": [dict(sessao) for sessao in sessoes], "total": total})
    return jsonify([dict(sessao) for sessao in sessoes])


@app.route("/api/sessoes", methods=["POST"])
def cadastrar_sessao():
    """Valida e registra uma sessão finalizada, incluindo tempo e questões."""
    dados = request.get_json(silent=True)

    if not dados:
        return jsonify({"erro": "Nenhum dado foi enviado."}), 400

    materia = (dados.get("materia") or "").strip()
    assunto = (dados.get("assunto") or "").strip()
    tempo_planejado = para_inteiro(dados.get("tempo_planejado"))
    tempo_segundos = para_inteiro(dados.get("tempo_segundos"))
    meta_questoes = para_inteiro(dados.get("meta_questoes"))
    questoes_realizadas = para_inteiro(dados.get("questoes_realizadas"))
    acertos = para_inteiro(dados.get("acertos"))
    observacao = dados.get("observacao")

    if not materia:
        return jsonify({"erro": "A matéria é obrigatória."}), 400

    if not assunto:
        return jsonify({"erro": "O assunto é obrigatório."}), 400

    if acertos > questoes_realizadas:
        return jsonify({
            "erro": "Os acertos não podem ser maiores que as questões."
        }), 400

    conn = get_db()

    try:
        cursor = conn.execute("""
            INSERT INTO sessoes (
                usuario_id,
                materia,
                assunto,
                tempo_planejado,
                tempo_segundos,
                meta_questoes,
                questoes_realizadas,
                acertos,
                observacao
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            int(current_user.id),
            materia,
            assunto,
            tempo_planejado,
            tempo_segundos,
            meta_questoes,
            questoes_realizadas,
            acertos,
            observacao
        ))

        conn.commit()
        sessao_id = cursor.lastrowid
    finally:
        conn.close()

    return jsonify({
        "id": sessao_id,
        "mensagem": "Sessão salva com sucesso."
    }), 201

@app.route("/api/sessoes/<int:sessao_id>", methods=["DELETE"])
def excluir_sessao(sessao_id):
    conn = get_db()

    try:
        cursor = conn.execute(
            "DELETE FROM sessoes WHERE id = ? AND usuario_id = ?",
            (sessao_id, int(current_user.id))
        )

        conn.commit()

        if cursor.rowcount == 0:
            return jsonify({
                "erro": "Sessão não encontrada."
            }), 404

    except Exception as erro:
        conn.rollback()
        return jsonify({
            "erro": "Não foi possível excluir a sessão."
        }), 500

    finally:
        conn.close()

    return jsonify({
        "mensagem": "Sessão excluída com sucesso."
    }), 200





@app.route("/api/horas-estudo", methods=["GET"])
def api_horas_estudo():
    """Retorna o total acumulado e a evolução diária/mensal das sessões."""
    conn = get_db()

    try:
        sessoes = conn.execute("""
            SELECT tempo_segundos, criado_em
            FROM sessoes
            WHERE usuario_id = ? AND COALESCE(tempo_segundos, 0) > 0
            ORDER BY criado_em ASC
        """, (int(current_user.id),)).fetchall()
    finally:
        conn.close()

    hoje = datetime.now(FUSO_ESTUDOS).date()
    total_segundos = 0
    segundos_por_dia = {}
    segundos_por_mes = {}

    for sessao in sessoes:
        segundos = para_inteiro(sessao["tempo_segundos"])
        total_segundos += segundos

        dia = data_local(sessao["criado_em"])
        chave_dia = dia.isoformat()
        chave_mes = dia.strftime("%Y-%m")

        segundos_por_dia[chave_dia] = segundos_por_dia.get(chave_dia, 0) + segundos
        segundos_por_mes[chave_mes] = segundos_por_mes.get(chave_mes, 0) + segundos

    dias_ativos = len(segundos_por_dia)
    media_diaria = round(total_segundos / dias_ativos) if dias_ativos else 0

    historico_diario = []
    for deslocamento in range(29, -1, -1):
        dia = hoje - timedelta(days=deslocamento)
        chave = dia.isoformat()
        historico_diario.append({
            "data": chave,
            "segundos": segundos_por_dia.get(chave, 0)
        })

    # Série contínua para o calendário de atividade, incluindo dias sem estudo.
    historico_anual = []
    for deslocamento in range(364, -1, -1):
        chave = (hoje - timedelta(days=deslocamento)).isoformat()
        historico_anual.append({"data": chave, "segundos": segundos_por_dia.get(chave, 0)})

    historico_mensal = []
    primeiro_mes = hoje.replace(day=1)
    for deslocamento in range(11, -1, -1):
        ano = primeiro_mes.year
        mes = primeiro_mes.month - deslocamento
        while mes <= 0:
            mes += 12
            ano -= 1
        chave = f"{ano:04d}-{mes:02d}"
        historico_mensal.append({
            "mes": chave,
            "segundos": segundos_por_mes.get(chave, 0)
        })

    return jsonify({
        "total_segundos": total_segundos,
        "total_sessoes": len(sessoes),
        "dias_ativos": dias_ativos,
        "media_diaria_segundos": media_diaria,
        "historico_diario": historico_diario,
        "historico_anual": historico_anual,
        "historico_mensal": historico_mensal
    })


# =========================================================
# API DO CADERNO DE ERROS
# =========================================================

MOTIVOS_ERRO = {
    "nao_sabia", "esqueci", "interpretacao",
    "desatencao", "confusao", "calculo", "chute"
}


def gabarito_multipla_escolha_valido(alternativas, resposta_correta):
    return (
        isinstance(alternativas, dict)
        and 2 <= len(alternativas) <= 5
        and resposta_correta in alternativas
        and all(
            letra in {"A", "B", "C", "D", "E"}
            and isinstance(texto, str)
            and texto.strip()
            for letra, texto in alternativas.items()
        )
    )


@app.route("/api/erros", methods=["GET"])
def listar_erros():
    conn = get_db()

    try:
        erros = conn.execute("""
            SELECT
                id,
                questao,
                materia,
                assunto,
                motivo,
                resposta_correta,
                observacao,
                para_revisar,
                criado_em, banco_chave, tipo, alternativas, resposta_marcada, fonte
            FROM erros
            WHERE usuario_id = ?
            ORDER BY id DESC
        """, (int(current_user.id),)).fetchall()
    finally:
        conn.close()

    return jsonify([dict(erro) for erro in erros])


@app.route("/api/erros", methods=["POST"])
def cadastrar_erro():
    dados = request.get_json(silent=True)

    if not isinstance(dados, dict) or not dados:
        return jsonify({"erro": "Nenhum dado foi enviado."}), 400

    campos_texto = ("questao", "materia", "assunto", "motivo", "resposta_correta", "observacao")
    if any(dados.get(campo) is not None and not isinstance(dados[campo], str) for campo in campos_texto):
        return jsonify({"erro": "Confira os dados do erro."}), 400

    questao = (dados.get("questao") or "").strip()
    materia = (dados.get("materia") or "").strip()
    assunto = (dados.get("assunto") or "").strip()
    motivo = (dados.get("motivo") or "").strip()
    resposta_correta = (dados.get("resposta_correta") or "").strip()
    observacao = dados.get("observacao")
    para_revisar = 1 if dados.get("para_revisar") else 0

    if not questao:
        return jsonify({"erro": "O enunciado da questão é obrigatório."}), 400

    if not materia:
        return jsonify({"erro": "A matéria é obrigatória."}), 400

    if not assunto:
        return jsonify({"erro": "O assunto é obrigatório."}), 400

    if motivo not in MOTIVOS_ERRO:
        return jsonify({"erro": "Escolha o motivo do erro."}), 400

    if not resposta_correta:
        return jsonify({"erro": "A resposta correta é obrigatória."}), 400

    tipo = dados.get("tipo")
    alternativas = None
    if tipo == "mc":
        opcoes = dados.get("alternativas")
        if not gabarito_multipla_escolha_valido(opcoes, resposta_correta):
            return jsonify({"erro": "Confira as alternativas e escolha o gabarito."}), 400
        alternativas = json.dumps(opcoes, ensure_ascii=False)
    elif tipo == "ce":
        if resposta_correta not in ("Certo", "Errado"):
            return jsonify({"erro": "Escolha Certo ou Errado como gabarito."}), 400
    elif tipo is not None:
        return jsonify({"erro": "Escolha um tipo de questão válido."}), 400

    conn = get_db()

    try:
        cursor = conn.execute("""
            INSERT INTO erros (
                usuario_id,
                questao,
                materia,
                assunto,
                motivo,
                resposta_correta,
                observacao,
                para_revisar,
                tipo,
                alternativas
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """, (
            int(current_user.id),
            questao,
            materia,
            assunto,
            motivo,
            resposta_correta,
            observacao,
            para_revisar,
            tipo,
            alternativas
        ))

        conn.commit()
        erro_id = cursor.lastrowid
    finally:
        conn.close()

    return jsonify({
        "id": erro_id,
        "mensagem": "Erro registrado com sucesso."
    }), 201




# =========================================================
# API DE REVISÕES
# =========================================================

# R1 = 1 dia, R2 = 7 dias, R3 = 30 dias
INTERVALOS_REVISAO = [1, 7, 30]
PESO_PRIORIDADE = {"alta": 3, "media": 2, "baixa": 1}


def data_local(texto):
    """Converte a data do banco (UTC) para a data local."""
    momento = datetime.strptime(texto, "%Y-%m-%d %H:%M:%S")
    return momento.replace(tzinfo=timezone.utc).astimezone(FUSO_ESTUDOS).date()


@app.route("/api/banco/caderno", methods=["POST"])
def salvar_questao_banco():
    dados = request.get_json(silent=True)
    if not isinstance(dados, dict):
        return jsonify({"erro": "Dados invalidos."}), 400
    campos = ("fonte", "materia", "questao", "resposta_correta")
    if any(not isinstance(dados.get(c), str) or not dados[c].strip() for c in campos):
        return jsonify({"erro": "Confira fonte, materia, enunciado e gabarito."}), 400
    tipo = dados.get("tipo", "ce")
    alternativas = dados.get("alternativas", {})
    correta = dados["resposta_correta"].strip()
    if tipo == "mc":
        if not gabarito_multipla_escolha_valido(alternativas, correta):
            return jsonify({"erro": "Alternativas ou gabarito invalidos."}), 400
    elif tipo != "ce" or correta not in ("Certo", "Errado"):
        return jsonify({"erro": "Tipo ou gabarito invalido."}), 400
    chave = json.dumps([dados[c].strip() for c in ("fonte", "materia", "questao")], ensure_ascii=False, separators=(',', ':'))
    usuario_id = int(current_user.id)
    conn = get_db()
    try:
        conn.execute("""INSERT INTO erros
            (usuario_id, banco_chave, questao, materia, assunto, motivo, resposta_correta, observacao,
             para_revisar, tipo, alternativas, resposta_marcada, fonte)
            VALUES (?, ?, ?, ?, ?, 'banco_questoes', ?, ?, 1, ?, ?, ?, ?)
            ON CONFLICT(usuario_id, banco_chave) DO UPDATE SET
                resposta_marcada = COALESCE(excluded.resposta_marcada, erros.resposta_marcada)""",
            (usuario_id, chave, dados["questao"].strip(), dados["materia"].strip(),
             str(dados.get("assunto") or dados["fonte"]).strip(), correta,
             str(dados.get("observacao") or ""), tipo,
             json.dumps(alternativas, ensure_ascii=False), dados.get("resposta_marcada"), dados["fonte"].strip()))
        registro = conn.execute(
            "SELECT id FROM erros WHERE usuario_id = ? AND banco_chave = ?", (usuario_id, chave)
        ).fetchone()
        conn.commit()
        return jsonify({"id": registro["id"], "chave": chave})
    finally:
        conn.close()


def chave_materia(valor):
    """Identificador estável para grafias equivalentes de uma matéria."""
    chave = " ".join(normalizar_catalogo(valor).split())
    return "portugues" if chave in ("portugues", "lingua portuguesa") else chave


def nome_materia(valor):
    return "Português" if chave_materia(valor) == "portugues" else valor.strip()


def carregar_pendencias():
    """Reconstrói o ciclo de cada questão a partir do histórico individual."""
    usuario_id = int(current_user.id)
    with closing(get_db()) as conn:
        erros = conn.execute("""
            SELECT id, questao, materia, assunto, motivo, resposta_correta, observacao,
                   para_revisar, criado_em, banco_chave, tipo, alternativas, resposta_marcada,
                   fonte, ultima_falha_banco, reinicio_item_id
            FROM erros WHERE usuario_id = ? AND para_revisar = 1
        """, (usuario_id,)).fetchall()
        itens = conn.execute("""
            SELECT erro_id, acertou, criado_em, id FROM revisoes_itens
            WHERE usuario_id = ? ORDER BY criado_em, id
        """, (usuario_id,)).fetchall()
        prioridades = conn.execute(
            "SELECT nome, prioridade FROM materias WHERE usuario_id = ?", (usuario_id,)
        ).fetchall()
    por_erro = {}
    for item in itens:
        por_erro.setdefault(item["erro_id"], []).append(item)
    por_materia = {}
    for prioridade in prioridades:
        chave = chave_materia(prioridade["nome"])
        nivel = prioridade["prioridade"] or "media"
        anterior = por_materia.get(chave, "baixa")
        if PESO_PRIORIDADE.get(nivel, 0) > PESO_PRIORIDADE.get(anterior, 0):
            por_materia[chave] = nivel
    hoje = datetime.now(FUSO_ESTUDOS).date()
    pendencias = []
    for erro in erros:
        reinicio = erro["ultima_falha_banco"]
        historico = [item for item in por_erro.get(erro["id"], []) if item["id"] > erro["reinicio_item_id"]]
        acertos_seguidos = 0
        for item in historico:
            acertos_seguidos = min(3, acertos_seguidos + 1) if item["acertou"] else 0
        if acertos_seguidos >= 3:
            continue
        etapa = acertos_seguidos + 1
        ultima = historico[-1]["criado_em"] if historico else None
        base = ultima or reinicio or erro["criado_em"]
        vence = data_local(base) + timedelta(days=INTERVALOS_REVISAO[etapa - 1])
        d = dict(erro)
        d.update(materia_id=chave_materia(erro["materia"]), etapa=etapa,
                 intervalo=INTERVALOS_REVISAO[etapa - 1], vence=vence.isoformat(),
                 dias=(vence-hoje).days, ultima=ultima, respondidas=len(historico),
                 acertos=sum(i["acertou"] for i in historico),
                 prioridade=por_materia.get(chave_materia(erro["materia"]), "media"))
        pendencias.append(d)
    return pendencias


@app.route("/api/revisoes/resumo", methods=["GET"])
def resumo_revisoes():
    pendencias = carregar_pendencias()
    grupos = {}
    for q in pendencias:
        chave = q["materia_id"]
        g = grupos.setdefault(chave, {"materia": nome_materia(q["materia"]), "materia_id": chave,
            "assunto": "", "pendentes": 0, "questoes": [], "respondidas": 0, "acertos": 0,
            "prioridade": q["prioridade"], "para_hoje": 0, "atrasadas": 0})
        g["pendentes"] += 1
        g["respondidas"] += q["respondidas"]
        g["acertos"] += q["acertos"]
        g["para_hoje"] += int(q["dias"] == 0)
        g["atrasadas"] += int(q["dias"] < 0)
        g["questoes"].append({"id": q["id"], "enunciado": q["questao"], "assunto": q["assunto"], "etapa": q["etapa"], "vence": q["vence"], "dias": q["dias"]})
        if "dias" not in g or q["dias"] < g["dias"]:
            for campo in ("dias", "vence", "etapa", "intervalo", "ultima"):
                g[campo] = q[campo]
    lista = sorted(grupos.values(), key=lambda g: (g["dias"], g["materia"]))
    with closing(get_db()) as conn:
        concluidas = conn.execute(
            "SELECT COUNT(*) FROM revisoes WHERE usuario_id = ?", (int(current_user.id),)
        ).fetchone()[0]
    return jsonify(para_hoje=sum(q["dias"] == 0 for q in pendencias),
                   atrasadas=sum(q["dias"] < 0 for q in pendencias),
                   esta_semana=sum(0 <= q["dias"] <= 7 for q in pendencias),
                   concluidas=concluidas, grupos=lista)


@app.route("/api/revisoes/questoes", methods=["GET"])
def questoes_para_revisar():
    import random
    materia = request.args.get("materia_id", request.args.get("materia", "")).strip()
    assunto = request.args.get("assunto", "").strip()
    limite = min(max(para_inteiro(request.args.get("limite")) or 10, 1), 100)
    questoes = [q for q in carregar_pendencias() if (not materia or q["materia_id"] == chave_materia(materia))
                and (not assunto or q["assunto"] == assunto)]
    random.shuffle(questoes)
    questoes.sort(key=lambda q: (0 if q["dias"] < 0 else 1 if q["dias"] == 0 else 2, q["dias"] if q["dias"] > 0 else 0))
    return jsonify(questoes[:limite])


@app.route("/api/revisoes", methods=["POST"])
def registrar_revisao():
    """Salva uma revisão e os resultados individuais das questões respondidas."""
    dados = request.get_json(silent=True)

    if not isinstance(dados, dict) or not dados:
        return jsonify({"erro": "Nenhum dado foi enviado."}), 400

    if any(not isinstance(dados.get(campo, ""), str) for campo in ("materia", "assunto", "modo")):
        return jsonify({"erro": "Confira os dados da revisão."}), 400
    materia = (dados.get("materia") or "").strip()
    assunto = (dados.get("assunto") or "").strip()
    modo = (dados.get("modo") or "").strip()
    itens = dados.get("itens")

    if not isinstance(itens, list) or len(itens) == 0:
        return jsonify({"erro": "Nenhuma questão foi respondida."}), 400

    usuario_id = int(current_user.id)
    conn = get_db()
    try:
        ids_validos = {
            linha["id"] for linha in conn.execute("SELECT id FROM erros WHERE usuario_id = ?", (usuario_id,))
        }

        validos = []
        vistos = set()

        for item in itens:
            if not isinstance(item, dict) or type(item.get("erro_id")) not in (int, str):
                return jsonify({"erro": "Questão inválida."}), 400
            erro_id = para_inteiro(item["erro_id"])
            if erro_id not in ids_validos:
                return jsonify({"erro": "Questão inválida."}), 400
            if erro_id not in vistos:
                validos.append((erro_id, 1 if item.get("acertou") else 0))
                vistos.add(erro_id)

        total = len(validos)
        acertos = sum(v[1] for v in validos)

        cursor = conn.execute("""
            INSERT INTO revisoes (
                usuario_id, materia, assunto, modo, total_questoes, acertos, erros
            )
            VALUES (?, ?, ?, ?, ?, ?, ?)
        """, (usuario_id, materia or "Todas", assunto, modo, total, acertos, total - acertos))

        revisao_id = cursor.lastrowid

        conn.executemany(
            "INSERT INTO revisoes_itens (usuario_id, revisao_id, erro_id, acertou) VALUES (?, ?, ?, ?)",
            [(usuario_id, revisao_id, erro_id, acertou) for erro_id, acertou in validos]
        )

        conn.commit()
    finally:
        conn.close()

    return jsonify({
        "id": revisao_id,
        "total": total,
        "acertos": acertos,
        "mensagem": "Revisão registrada com sucesso."
    }), 201





# =========================================================
# API DO DASHBOARD
# =========================================================

def porcentagem(acertos, total):
    """Porcentagem inteira, ou None quando não há questões."""
    if not total:
        return None

    return round(acertos * 100 / total)


@app.route("/api/banco/respostas", methods=["POST"])
def registrar_resposta_banco():
    dados = request.get_json(silent=True)
    if not isinstance(dados, dict) or any(
        not isinstance(dados.get(k), str) or not dados[k].strip() or len(dados[k]) > limite
        for k, limite in (("id", 100), ("questao_chave", 10000), ("resposta", 100))
    ):
        return jsonify(erro="Resposta inválida."), 400
    try:
        momento = datetime.fromisoformat(dados["criado_em"].replace("Z", "+00:00"))
        if momento.tzinfo is None or momento > datetime.now(timezone.utc) + timedelta(minutes=5):
            raise ValueError()
        criado_em = momento.astimezone(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
    except (KeyError, TypeError, ValueError, OverflowError):
        return jsonify(erro="Data da resposta inválida."), 400
    questao = dados.get("questao")
    chave_banco = None
    incorreta = False
    if questao is not None:
        campos = ("fonte", "materia", "questao", "resposta_correta")
        if not isinstance(questao, dict) or any(not isinstance(questao.get(c), str) or not questao[c].strip() for c in campos):
            return jsonify(erro="Dados da questão inválidos."), 400
        tipo = questao.get("tipo", "ce")
        correta = questao["resposta_correta"].strip()
        alternativas = questao.get("alternativas") or {}
        if tipo == "mc":
            if not gabarito_multipla_escolha_valido(alternativas, correta) or dados["resposta"] not in alternativas:
                return jsonify(erro="Alternativas ou resposta inválidas."), 400
        elif tipo != "ce" or correta not in ("Certo", "Errado") or dados["resposta"] not in ("Certo", "Errado"):
            return jsonify(erro="Tipo ou resposta inválidos."), 400
        try:
            if json.loads(dados["questao_chave"]) != [questao[c] for c in ("fonte", "materia", "questao")]:
                raise ValueError()
        except (ValueError, TypeError):
            return jsonify(erro="Identificação da questão inválida."), 400
        chave_banco = json.dumps([questao[c].strip() for c in ("fonte", "materia", "questao")], ensure_ascii=False, separators=(',', ':'))
        incorreta = dados["resposta"] != correta
    try:
        with closing(get_db()) as conn, conn:
            usuario_id = int(current_user.id)
            anterior = conn.execute("SELECT questao_chave, resposta FROM respostas_banco WHERE usuario_id = ? AND id = ?", (usuario_id, dados["id"])).fetchone()
            if anterior:
                if anterior["questao_chave"] != dados["questao_chave"] or anterior["resposta"] != dados["resposta"]:
                    return jsonify(erro="Identificador já utilizado."), 409
                existente = conn.execute("SELECT banco_chave FROM erros WHERE usuario_id = ? AND banco_chave = ?", (usuario_id, chave_banco)).fetchone() if chave_banco else None
                return jsonify(salvo=True, erro_chave=existente["banco_chave"] if existente else None), 200
            conn.execute("INSERT INTO respostas_banco (usuario_id, id, questao_chave, resposta, criado_em) VALUES (?, ?, ?, ?, ?)",
                         (usuario_id, dados["id"], dados["questao_chave"], dados["resposta"], criado_em))
            if incorreta:
                conn.execute("""INSERT INTO erros
                    (usuario_id, banco_chave, questao, materia, assunto, motivo, resposta_correta, observacao,
                     para_revisar, tipo, alternativas, resposta_marcada, fonte, criado_em, ultima_falha_banco)
                    VALUES (?, ?, ?, ?, ?, 'banco_questoes', ?, ?, 1, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(usuario_id, banco_chave) DO UPDATE SET
                        resposta_marcada=excluded.resposta_marcada, para_revisar=1,
                        ultima_falha_banco=excluded.ultima_falha_banco,
                        reinicio_item_id=COALESCE((SELECT MAX(id) FROM revisoes_itens WHERE usuario_id=erros.usuario_id AND erro_id=erros.id), 0)
                    WHERE excluded.ultima_falha_banco >= COALESCE(erros.ultima_falha_banco, erros.criado_em)
                      AND excluded.ultima_falha_banco >= COALESCE((SELECT MAX(criado_em) FROM revisoes_itens WHERE usuario_id=erros.usuario_id AND erro_id=erros.id), erros.criado_em)
                    """, (usuario_id, chave_banco, questao["questao"].strip(), questao["materia"].strip(),
                          str(questao.get("assunto") or questao["fonte"]).strip(), correta,
                          str(questao.get("observacao") or ""), tipo, json.dumps(alternativas, ensure_ascii=False),
                          dados["resposta"], questao["fonte"].strip(), criado_em, criado_em))
        return jsonify(salvo=True, erro_chave=chave_banco if incorreta else None), 201
    except sqlite3.Error:
        app.logger.exception("Erro ao registrar resposta")
        return jsonify(erro="Não foi possível registrar a resposta."), 500


@app.route("/api/metas-semanais", methods=["GET", "PUT"])
def metas_semanais():
    hoje = datetime.now(FUSO_ESTUDOS).date()
    atual = hoje - timedelta(days=hoje.weekday())
    if request.method == "PUT":
        dados = request.get_json(silent=True)
        if not isinstance(dados, dict) or any(type(dados.get(k)) is not int or not 1 <= dados[k] <= limite
                for k, limite in (("segundos", 86400), ("questoes", 10000))):
            return jsonify(erro="Informe tempo entre 1 e 86400 segundos e 1 a 10000 questões."), 400
        try:
            with closing(get_db()) as conn, conn:
                conn.execute("INSERT INTO metas_semanais (usuario_id, inicio, segundos, questoes) VALUES (?, ?, ?, ?) ON CONFLICT(usuario_id, inicio) DO UPDATE SET segundos=excluded.segundos, questoes=excluded.questoes",
                             (int(current_user.id), atual.isoformat(), dados["segundos"], dados["questoes"]))
            return jsonify(salvo=True)
        except sqlite3.Error:
            app.logger.exception("Erro ao salvar metas")
            return jsonify(erro="Não foi possível salvar as metas."), 500
    try:
        inicio = date.fromisoformat(request.args.get("inicio", atual.isoformat()))
        if inicio.weekday() != 0 or inicio > atual:
            raise ValueError()
    except (ValueError, TypeError):
        return jsonify(erro="Informe uma segunda-feira válida que não esteja no futuro."), 400
    try:
        with closing(get_db()) as conn:
            usuario_id = int(current_user.id)
            meta = conn.execute("SELECT segundos, questoes FROM metas_semanais WHERE usuario_id = ? AND inicio <= ? ORDER BY inicio DESC LIMIT 1", (usuario_id, inicio.isoformat())).fetchone()
            sessoes = conn.execute("SELECT tempo_segundos, questoes_realizadas, criado_em FROM sessoes WHERE usuario_id = ?", (usuario_id,)).fetchall()
            respostas = conn.execute("SELECT criado_em FROM respostas_banco WHERE usuario_id = ?", (usuario_id,)).fetchall()
        segundos_meta, questoes_meta = (meta["segundos"], meta["questoes"]) if meta else (10800, 50)
        dias = [{"data": (inicio + timedelta(days=i)).isoformat(), "segundos": 0, "questoes": 0} for i in range(7)]
        por_data = {d["data"]: d for d in dias}
        for sessao in sessoes:
            dia = por_data.get(data_local(sessao["criado_em"]).isoformat())
            if dia:
                dia["segundos"] += sessao["tempo_segundos"] or 0
                dia["questoes"] += sessao["questoes_realizadas"] or 0
        for resposta in respostas:
            dia = por_data.get(data_local(resposta["criado_em"]).isoformat())
            if dia:
                dia["questoes"] += 1
        for dia in dias:
            dia["concluido"] = dia["segundos"] >= segundos_meta and dia["questoes"] >= questoes_meta
            dia["hoje"] = dia["data"] == hoje.isoformat()
            dia["estado"] = ("futuro" if dia["data"] > hoje.isoformat() else
                             "concluido" if dia["concluido"] else
                             "em_andamento" if dia["hoje"] else "nao_concluido")
        return jsonify(inicio=inicio.isoformat(), fim=dias[-1]["data"], atual=atual.isoformat(),
                       meta_segundos=segundos_meta, meta_questoes=questoes_meta, dias=dias,
                       concluidos=sum(d["concluido"] for d in dias),
                       total_segundos=sum(d["segundos"] for d in dias), total_questoes=sum(d["questoes"] for d in dias))
    except sqlite3.Error:
        app.logger.exception("Erro ao carregar metas")
        return jsonify(erro="Não foi possível carregar as metas."), 500


@app.route("/api/dashboard", methods=["GET"])
def dados_dashboard():
    """Reúne sessões, erros, revisões e perfil para os cartões do dashboard.

    A semana começa na segunda-feira. Os gráficos usam os últimos 30 dias locais,
    enquanto o aproveitamento geral considera todas as sessões registradas.
    """
    usuario_id = int(current_user.id)
    conn = get_db()

    try:
        sessoes = conn.execute("""
            SELECT materia, assunto, tempo_segundos,
                   questoes_realizadas, acertos, criado_em
            FROM sessoes
            WHERE usuario_id = ?
        """, (usuario_id,)).fetchall()

        respostas_banco = conn.execute("SELECT criado_em FROM respostas_banco WHERE usuario_id = ?", (usuario_id,)).fetchall()
        erros = conn.execute("""
            SELECT materia, assunto, motivo, criado_em
            FROM erros
            WHERE usuario_id = ?
        """, (usuario_id,)).fetchall()

        revisoes = conn.execute("""
            SELECT materia, assunto, total_questoes, acertos, criado_em
            FROM revisoes
            WHERE usuario_id = ?
            ORDER BY id DESC
            LIMIT 6
        """, (usuario_id,)).fetchall()
        nomes_materias = conn.execute(
            "SELECT DISTINCT nome FROM materias WHERE usuario_id = ?", (usuario_id,)
        ).fetchall()
        perfil = conn.execute(
            "SELECT nome, objetivo, data_aprovacao FROM perfil WHERE usuario_id = ?", (usuario_id,)
        ).fetchone()
    finally:
        conn.close()

    hoje = datetime.now(FUSO_ESTUDOS).date()

    inicio_semana = hoje - timedelta(days=hoje.weekday())

    segundos_por_dia = {}
    questoes_por_dia = {}
    acertos_por_dia = {}
    erros_por_dia = {}
    tempo_semana = 0
    questoes_semana = 0
    total_questoes = 0
    total_acertos = 0
    por_materia = {}
    por_assunto = {}

    def grupo_assunto(materia, assunto):
        chave = (materia.strip().lower(), assunto.strip().lower())

        return por_assunto.setdefault(chave, {
            "materia": materia,
            "assunto": assunto,
            "questoes": 0,
            "acertos": 0,
            "erros": 0
        })

    for s in sessoes:
        dia = data_local(s["criado_em"])
        segundos_por_dia[dia] = segundos_por_dia.get(dia, 0) + s["tempo_segundos"]
        questoes_por_dia[dia] = questoes_por_dia.get(dia, 0) + s["questoes_realizadas"]
        acertos_por_dia[dia] = acertos_por_dia.get(dia, 0) + s["acertos"]

        if inicio_semana <= dia <= hoje:
            tempo_semana += s["tempo_segundos"]
            questoes_semana += s["questoes_realizadas"]

        total_questoes += s["questoes_realizadas"]
        total_acertos += s["acertos"]

        da_materia = por_materia.setdefault(
            s["materia"], {"questoes": 0, "acertos": 0}
        )
        da_materia["questoes"] += s["questoes_realizadas"]
        da_materia["acertos"] += s["acertos"]

        do_assunto = grupo_assunto(s["materia"], s["assunto"])
        do_assunto["questoes"] += s["questoes_realizadas"]
        do_assunto["acertos"] += s["acertos"]

    questoes_banco_por_dia = {}
    for resposta in respostas_banco:
        dia = data_local(resposta["criado_em"])
        questoes_banco_por_dia[dia] = questoes_banco_por_dia.get(dia, 0) + 1
    questoes_semana += sum(n for dia, n in questoes_banco_por_dia.items() if inicio_semana <= dia <= hoje)

    for e in erros:
        grupo_assunto(e["materia"], e["assunto"])["erros"] += 1
        dia = data_local(e["criado_em"])
        erros_por_dia[dia] = erros_por_dia.get(dia, 0) + 1

    # Horas por dia (últimos 30 dias; o gráfico de 7 dias usa os 7 últimos)
    grafico_horas = []

    for i in range(29, -1, -1):
        dia = hoje - timedelta(days=i)
        grafico_horas.append({
            "data": dia.isoformat(),
            "segundos": segundos_por_dia.get(dia, 0),
            "questoes": questoes_por_dia.get(dia, 0),
            "acertos": acertos_por_dia.get(dia, 0),
            "erros": erros_por_dia.get(dia, 0)
        })

    # Desempenho por matéria (inclui as cadastradas que ainda não têm sessão)
    nomes = {linha["nome"] for linha in nomes_materias} | set(por_materia)
    desempenho_materias = []

    for nome in nomes:
        dados = por_materia.get(nome, {"questoes": 0, "acertos": 0})

        desempenho_materias.append({
            "materia": nome,
            "questoes": dados["questoes"],
            "aproveitamento": porcentagem(dados["acertos"], dados["questoes"])
        })

    desempenho_materias.sort(key=lambda d: (
        d["aproveitamento"] is None,
        -(d["aproveitamento"] or 0),
        d["materia"]
    ))

    # Assuntos que precisam de atenção: mais erros e baixo aproveitamento
    atencao = []

    for a in por_assunto.values():
        pct = porcentagem(a["acertos"], a["questoes"])

        if a["erros"] > 0 or (pct is not None and pct < 60):
            atencao.append({
                "materia": a["materia"],
                "assunto": a["assunto"],
                "erros": a["erros"],
                "aproveitamento": pct
            })

    atencao.sort(key=lambda a: (
        -a["erros"],
        a["aproveitamento"] if a["aproveitamento"] is not None else 101
    ))

    # Atividade recente (sessões, erros e revisões juntos)
    atividade = []

    for s in sorted(sessoes, key=lambda s: s["criado_em"], reverse=True)[:6]:
        atividade.append({
            "tipo": "sessao",
            "materia": s["materia"],
            "assunto": s["assunto"],
            "segundos": s["tempo_segundos"],
            "questoes": s["questoes_realizadas"],
            "acertos": s["acertos"],
            "criado_em": s["criado_em"]
        })

    for e in sorted(erros, key=lambda e: e["criado_em"], reverse=True)[:6]:
        atividade.append({
            "tipo": "erro",
            "materia": e["materia"],
            "assunto": e["assunto"],
            "motivo": e["motivo"],
            "criado_em": e["criado_em"]
        })

    for r in revisoes:
        atividade.append({
            "tipo": "revisao",
            "materia": r["materia"],
            "assunto": r["assunto"],
            "questoes": r["total_questoes"],
            "acertos": r["acertos"],
            "criado_em": r["criado_em"]
        })

    atividade.sort(key=lambda a: a["criado_em"], reverse=True)

    # Próximas revisões: usa o mesmo cálculo da página de Revisões
    resumo = resumo_revisoes().get_json()
    # A agenda mostra as datas individuais, mesmo quando a revisão é agrupada por matéria.
    proximas_revisoes = [
        {"materia": grupo["materia"], "assunto": questao.get("assunto", ""),
         "etapa": questao["etapa"], "vence": questao["vence"],
         "dias": questao["dias"], "pendentes": 1}
        for grupo in resumo["grupos"] for questao in grupo["questoes"]
    ]

    # Compara a semana atual com os mesmos dias da semana anterior; assim, por
    # exemplo, uma terça-feira não é comparada a uma semana anterior inteira.
    def soma_periodo(valores, inicio, fim):
        return sum(valor for dia, valor in valores.items() if inicio <= dia <= fim)

    inicio_anterior = inicio_semana - timedelta(days=7)
    fim_anterior = hoje - timedelta(days=7)
    # A sequência inclui hoje quando houve estudo; caso contrário, começa ontem.
    # Só contam dias consecutivos com tempo estudado maior que zero.
    sequencia = 0
    dia_sequencia = hoje if segundos_por_dia.get(hoje, 0) > 0 else hoje - timedelta(days=1)
    while segundos_por_dia.get(dia_sequencia, 0) > 0:
        sequencia += 1
        dia_sequencia -= timedelta(days=1)

    return jsonify({
        "tempo_semana": tempo_semana,
        "questoes_semana": questoes_semana,
        "aproveitamento": porcentagem(total_acertos, total_questoes) or 0,
        "total_acertos": total_acertos,
        "total_questoes": total_questoes,
        "total_erros": len(erros),
        "perfil": dict(perfil) if perfil else {"nome": "", "objetivo": "", "data_aprovacao": ""},
        "hoje_tempo": segundos_por_dia.get(hoje, 0),
        "hoje_questoes": questoes_por_dia.get(hoje, 0) + questoes_banco_por_dia.get(hoje, 0),
        "sequencia": sequencia,
        "tempo_semana_anterior": soma_periodo(segundos_por_dia, inicio_anterior, fim_anterior),
        "questoes_semana_anterior": soma_periodo(questoes_por_dia, inicio_anterior, fim_anterior) + soma_periodo(questoes_banco_por_dia, inicio_anterior, fim_anterior),
        "questoes_semana_atual": soma_periodo(questoes_por_dia, inicio_semana, hoje),
        "acertos_semana_atual": soma_periodo(acertos_por_dia, inicio_semana, hoje),
        "questoes_semana_anterior_total": soma_periodo(questoes_por_dia, inicio_anterior, fim_anterior),
        "acertos_semana_anterior": soma_periodo(acertos_por_dia, inicio_anterior, fim_anterior),
        "erros_7_dias": soma_periodo(erros_por_dia, hoje - timedelta(days=6), hoje),
        "revisoes_pendentes": resumo["para_hoje"] + resumo["atrasadas"],
        "grafico_horas": grafico_horas,
        "desempenho_materias": desempenho_materias,
        "atencao": atencao[:4],
        "proximas_revisoes": proximas_revisoes,
        "atividade": atividade[:6]
    })    

if __name__ == "__main__":
    app.run(debug=False)
