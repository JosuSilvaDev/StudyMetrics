"use strict";
const listaRevisoes = document.getElementById("lista_revisoes");
const filtroRevisoes = document.getElementById("filtro_revisoes");
const modal = document.getElementById("escolher_modo_revisao");
const botoesVisualizacao = document.querySelectorAll("[data-visualizacao]");
let grupos = [];
let grupoEscolhido = null;
let visualizacao = "lista";
const chaveVisualizacao = window.StudyMetrics.chaveLocal("studymetrics-revisao-visualizacao");
try {
    const salva = localStorage.getItem(chaveVisualizacao);
    if (salva === "cards" || salva === "lista") visualizacao = salva;
} catch (_) {}
function escapar(texto) {
    const div = document.createElement("div"); div.textContent = texto ?? ""; return div.innerHTML;
}
// Ícones decorativos usam somente classes fixas; matérias desconhecidas recebem o livro.
function iconeMateria(materia) {
    const nome = String(materia || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const opcoes = [
        [/portugues|redacao|literatura/, "bi-journal-text"],
        [/matematica|raciocinio|logica/, "bi-calculator"],
        [/informatica|computacao|tecnologia|programacao/, "bi-laptop"],
        [/direito|legislacao|normas/, "bi-bank"],
        [/previdenc|seguridade|servico social/, "bi-shield-check"],
        [/administracao|gestao|recursos humanos/, "bi-people"],
        [/contabilidade|financas|economia|estatistica/, "bi-bar-chart"],
        [/geografia|atualidades|historia/, "bi-globe-americas"],
        [/ingles|espanhol|idiomas/, "bi-translate"],
        [/etica|filosofia/, "bi-lightbulb"]
    ];
    const classe = opcoes.find(([padrao]) => padrao.test(nome))?.[1] || "bi-book";
    return `<span class="revisao-materia-icone" aria-hidden="true"><i class="bi ${classe}"></i></span>`;
}
function situacao(g) {
    if ((g.atrasadas || 0) > 0 || g.dias < 0) return {classe:"alta", texto:"Atrasada"};
    if ((g.para_hoje || 0) > 0 || g.dias === 0) return {classe:"hoje", texto:"Hoje"};
    if (g.prioridade === "alta") return {classe:"alta", texto:"Prioridade alta"};
    return {classe:"", texto:g.dias === 1 ? "Amanhã" : "Em " + g.dias + " dias"};
}
function desenharCards() {
    const filtro = filtroRevisoes.value;
    listaRevisoes.classList.toggle("revisoes-em-lista", visualizacao === "lista");
    const visiveis = grupos.filter(g => filtro === "alta" ? g.prioridade === "alta" :
        filtro === "hoje" ? (g.para_hoje || 0) > 0 || g.dias === 0 :
        filtro === "atrasadas" ? (g.atrasadas || 0) > 0 || g.dias < 0 : true);
    if (!visiveis.length) {
        listaRevisoes.innerHTML = '<p>Nenhuma revisão para mostrar neste filtro.</p>';
        return;
    }
    listaRevisoes.innerHTML = visiveis.map(g => {
        const indice = grupos.indexOf(g), sit = situacao(g);
        const contagem = `${g.pendentes} ${g.pendentes === 1 ? "questão pendente" : "questões pendentes"}`;
        if (visualizacao === "lista") {
            const questoes = (g.questoes || []).map(q => `<li>${escapar(q.enunciado)}</li>`).join("");
            return `<details class="revisao-grupo"><summary><span class="revisao-grupo-nomes">${iconeMateria(g.materia)}<strong>${escapar(g.materia)}</strong></span>
                <span class="revisao-grupo-resumo"><span>${contagem}</span><span class="badge-prioridade ${sit.classe}">${sit.texto}</span><i class="bi bi-chevron-down" aria-hidden="true"></i></span></summary>
                <div class="revisao-grupo-conteudo"><ol class="revisao-grupo-questoes">${questoes}</ol>
                <button type="button" class="btn-iniciar-revisao" data-indice="${indice}">Revisar matéria</button></div></details>`;
        }
        return `<article class="card-revisao ${g.prioridade === "alta" ? "prioridade-alta" : ""}">
            <div class="card-revisao-topo"><span class="badge-materia">Matéria</span><span class="badge-prioridade ${sit.classe}">${sit.texto}</span></div>
            <h3>${iconeMateria(g.materia)}${escapar(g.materia)}</h3><p class="descricao-revisao">${contagem} para revisar.</p>
            <div class="acoes-revisao"><a href="caderno_de_questos.html" class="btn-secundario">Ver erros</a>
            <button type="button" class="btn-iniciar-revisao" data-indice="${indice}">Revisar matéria</button></div></article>`;
    }).join("");
}
async function carregarResumo() {
    try {
        const resposta = await fetch("/api/revisoes/resumo", {cache:"no-store"});
        if (!resposta.ok) throw new Error();
        const dados = await resposta.json();
        document.getElementById("total_hoje").textContent = dados.para_hoje;
        document.getElementById("total_atrasadas").textContent = dados.atrasadas;
        document.getElementById("total_semana").textContent = dados.esta_semana;
        document.getElementById("total_concluidas").textContent = dados.concluidas;
        grupos = dados.grupos;
        desenharCards();
    } catch (_) { listaRevisoes.innerHTML = '<p>Não foi possível carregar as revisões. Recarregue a página para tentar novamente.</p>'; }
}
function atualizarVisualizacao() {
    botoesVisualizacao.forEach(botao => botao.setAttribute("aria-pressed", String(botao.dataset.visualizacao === visualizacao)));
    desenharCards();
}
botoesVisualizacao.forEach(botao => botao.addEventListener("click", () => {
    visualizacao = botao.dataset.visualizacao;
    try { localStorage.setItem(chaveVisualizacao, visualizacao); } catch (_) {}
    atualizarVisualizacao();
}));
atualizarVisualizacao();
filtroRevisoes.addEventListener("change", desenharCards);
function fecharModal() { modal.classList.add("oculto"); grupoEscolhido = null; }
listaRevisoes.addEventListener("click", evento => {
    const botao = evento.target.closest(".btn-iniciar-revisao");
    if (!botao) return;
    grupoEscolhido = grupos[Number(botao.dataset.indice)];
    if (grupoEscolhido) modal.classList.remove("oculto");
});
document.getElementById("revisao_geral").addEventListener("click", () => {
    grupoEscolhido = {geral:true}; modal.classList.remove("oculto");
});
modal.addEventListener("click", evento => {
    if (evento.target === modal) { fecharModal(); return; }
    const botao = evento.target.closest(".modo-revisao");
    if (!botao || !grupoEscolhido) return;
    const parametros = new URLSearchParams({quantidade:botao.dataset.quantidade, modo:botao.dataset.modo});
    if (!grupoEscolhido.geral) {
        parametros.set("materia_id", grupoEscolhido.materia_id);
        parametros.set("materia", grupoEscolhido.materia);
    }
    window.location.href = "/revisao_questoes.html?" + parametros.toString();
});
document.addEventListener("keydown", evento => { if (evento.key === "Escape") fecharModal(); });
carregarResumo();
