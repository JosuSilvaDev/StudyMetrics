// =========================
// DADOS QUE VÊM DA URL
// Exemplo: /revisao_questoes.html?materia=Geografia&assunto=terra&quantidade=10&modo=rapida
// =========================
const parametros = new URLSearchParams(window.location.search);
 
const materia = (parametros.get("materia") || "").trim();
const materiaId = (parametros.get("materia_id") || "").trim();
const assunto = (parametros.get("assunto") || "").trim();
const modo = parametros.get("modo") || "";
const quantidade = Number(parametros.get("quantidade")) || 10;
 
// =========================
// ELEMENTOS DA PÁGINA
// =========================
const subtitulo = document.getElementById("rv_subtitulo");
 
const areaQuestao = document.getElementById("rv_questao_area");
const areaResultado = document.getElementById("rv_resultado_area");
const areaVazia = document.getElementById("rv_vazio_area");
 
const contador = document.getElementById("rv_contador");
const placar = document.getElementById("rv_placar");
const barra = document.getElementById("rv_barra");
 
const tagMateria = document.getElementById("rv_materia");
const tagAssunto = document.getElementById("rv_assunto");
const enunciado = document.getElementById("rv_enunciado");
 
const inputResposta = document.getElementById("rv_sua_resposta");
const btnMostrar = document.getElementById("rv_btn_mostrar");
 
const btnNovamente = document.getElementById("rv_btn_novamente");
 
// =========================
// ESTADO DA REVISÃO
// =========================
let questoes = [];   // questões sorteadas
let indice = 0;      // questão atual
let respostas = [];  // { erro_id, acertou } de cada questão respondida

document.getElementById("rv_sair").addEventListener("click", async function (evento) {
    if (!questoes.length || indice >= questoes.length) return;
    evento.preventDefault();
    const confirmou = await window.StudyMetricsAvisos.confirmar({
        titulo: "Sair da revisão?",
        mensagem: "As respostas desta revisão ainda não foram salvas.",
        acao: "Sair da revisão"
    });
    if (confirmou) window.location.href = this.href;
});
 
// =========================
// INICIAR
// =========================
async function iniciar() {
    subtitulo.textContent = materia
        ? materia + (assunto ? " · " + assunto : "")
        : "Todas as matérias";
 
    try {
        const consulta = new URLSearchParams({
            materia: materia,
            materia_id: materiaId,
            assunto: assunto,
            limite: quantidade
        });
 
        const resposta = await fetch("/api/revisoes/questoes?" + consulta.toString());
        if (!resposta.ok) throw new Error("Não foi possível carregar as questões.");
        questoes = await resposta.json();
    } catch (erro) {
        console.error("Erro ao carregar questões:", erro);
        subtitulo.textContent = "Não foi possível carregar as questões.";
        return;
    }
 
    if (questoes.length === 0) {
        areaVazia.classList.remove("oculto");
        return;
    }
 
    areaQuestao.classList.remove("oculto");
    mostrarQuestao();
}
 
// =========================
// MOSTRAR UMA QUESTÃO
// =========================
function mostrarQuestao() {
    const questao = questoes[indice];
 
    contador.textContent = "Questão " + (indice + 1) + " de " + questoes.length;
    placar.textContent = respostas.length + " respondidas";
    barra.style.width = Math.round((indice / questoes.length) * 100) + "%";

    tagMateria.textContent = questao.materia;
    tagAssunto.textContent = questao.assunto;
    enunciado.textContent = questao.questao;
    const alternativas = document.getElementById("rv_alternativas");
    alternativas.replaceChildren();
    let opcoes = [];
    if (questao.tipo === "mc") {
        try { opcoes = Object.entries(JSON.parse(questao.alternativas || "{}")); } catch {}
    } else if (questao.tipo === "ce") {
        opcoes = [["Certo", "Certo"], ["Errado", "Errado"]];
    }
    // Registros antigos podem ter apenas a letra do gabarito, sem alternativas salvas.
    const alternativasAusentes = !opcoes.length && /^[a-e]$/i.test((questao.resposta_correta || "").trim());
    if (alternativasAusentes) {
        opcoes = ["A", "B", "C", "D", "E"].map(letra => [letra, ""]);
        const aviso = document.createElement("p");
        aviso.className = "rv-alternativas-aviso";
        aviso.textContent = "As alternativas desta questão não foram salvas. Consulte a questão original e selecione a letra escolhida.";
        alternativas.append(aviso);
    }
    if (!opcoes.length && /^(certo|errado)$/i.test((questao.resposta_correta || "").trim())) {
        opcoes = [["Certo", "Certo"], ["Errado", "Errado"]];
    }
    opcoes.forEach(([valor, texto]) => {
        const label = document.createElement("label");
        label.style.display = "block";
        const radio = document.createElement("input");
        radio.type = "radio"; radio.name = "rv_opcao"; radio.value = valor;
        radio.addEventListener("change", () => { inputResposta.value = valor; });
        label.append(radio, document.createTextNode(alternativasAusentes ? ` ${valor}` : questao.tipo === "mc" ? ` ${valor}) ${texto}` : ` ${texto}`));
        alternativas.append(label);
    });
 
    inputResposta.value = "";
    document.getElementById("rv_campo_texto").hidden = opcoes.length > 0;
    document.getElementById("rv_erro_resposta").textContent = "";
    btnMostrar.textContent = indice === questoes.length - 1 ? "Finalizar revisão" : "Próxima questão";
    if (!opcoes.length) inputResposta.focus();
}

function normalizarResposta(valor) {
    return String(valor || "").normalize("NFKC").trim().replace(/\s+/g, " ").toLocaleLowerCase("pt-BR");
}

btnMostrar.addEventListener("click", function () {
    const resposta = inputResposta.value.trim();
    if (!resposta) {
        document.getElementById("rv_erro_resposta").textContent = "Selecione ou informe uma resposta para continuar.";
        return;
    }
    const questao = questoes[indice];
    respostas.push({erro_id: questao.id, acertou: normalizarResposta(resposta) === normalizarResposta(questao.resposta_correta), resposta});
    indice++;
    if (indice < questoes.length) mostrarQuestao();
    else finalizar();
});

// =========================
// FINALIZAR: MOSTRA E SALVA O RESULTADO
// =========================
async function finalizar() {
    // Mostra o resumo localmente e depois tenta gravar a rodada completa na API.
    areaQuestao.classList.add("oculto");
 
    const total = respostas.length;
    const acertos = respostas.filter(r => r.acertou).length;
    const erros = total - acertos;
    const pct = total > 0 ? Math.round((acertos / total) * 100) : 0;
 
    document.getElementById("rv_res_total").textContent = total;
    document.getElementById("rv_res_acertos").textContent = acertos;
    document.getElementById("rv_res_erros").textContent = erros;
    document.getElementById("rv_res_pct").textContent = pct + "%";
 
    const listaErros = document.getElementById("rv_lista_erros");
    listaErros.replaceChildren();
    const erradas = respostas.filter(r => !r.acertou);
    if (!erradas.length) {
        listaErros.textContent = "Você acertou todas as questões.";
    }
    for (const resultado of erradas) {
        const questao = questoes.find(q => q.id === resultado.erro_id);
        const item = document.createElement("article"); item.className = "rv-erro-item";
        const titulo = document.createElement("strong"); titulo.textContent = questao.questao;
        const sua = document.createElement("p"); sua.textContent = "Sua resposta: " + resultado.resposta;
        const correta = document.createElement("p"); correta.textContent = "Resposta correta: " + questao.resposta_correta;
        item.append(titulo, sua, correta);
        if (questao.observacao) { const obs = document.createElement("p"); obs.textContent = questao.observacao; item.append(obs); }
        listaErros.append(item);
    }

    const textoSalvo = document.getElementById("rv_res_salvo");
 
    areaResultado.classList.remove("oculto");
    textoSalvo.textContent = "Salvando resultado...";
 
    try {
        const resposta = await fetch("/api/revisoes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                materia: materia,
                assunto: assunto,
                modo: modo,
                itens: respostas
            })
        });
 
        const resultado = await resposta.json();
 
        if (!resposta.ok) {
            throw new Error(resultado.erro);
        }
 
        textoSalvo.textContent = "Resultado salvo no histórico de revisões.";
    } catch (erro) {
        textoSalvo.textContent =
            "Não foi possível salvar o resultado: " + erro.message;
    }
}
 
// Revisar novamente: recarrega a página e sorteia as questões que ainda faltam
btnNovamente.addEventListener("click", function () {
    window.location.reload();
});
 
iniciar();

