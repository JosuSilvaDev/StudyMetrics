// Dashboard: todos os valores vêm da API e refletem os registros salvos.
const el = id => document.getElementById(id);
let dados = null;
let periodo = 7;
let diaAgenda = 0;
let filtroAgenda = "dia";
const graficos = {};

// Textos vindos do banco são escapados antes de serem inseridos em HTML.
function escapar(valor) {
    const elemento = document.createElement("div");
    elemento.textContent = valor ?? "";
    return elemento.innerHTML;
}
function tempo(segundos) {
    const horas = Math.floor(segundos / 3600);
    const minutos = Math.floor((segundos % 3600) / 60);
    return horas ? `${horas}h ${String(minutos).padStart(2, "0")}min` : `${minutos}min`;
}
function dataIso(data) {
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}
function dataLocal(iso) { return new Date(`${iso}T00:00:00`); }
function vazio(texto) { return `<div class="db-vazio"><span>${escapar(texto)}</span></div>`; }
function porcentagem(acertos, total) { return total ? Math.round(acertos * 100 / total) : null; }
// Destruir o gráfico anterior evita sobreposição ao trocar o período ou atualizar.
// Se a biblioteca externa não carregar, os demais indicadores continuam visíveis.
function grafico(id, opcoes) {
    if (graficos[id]) { graficos[id].destroy(); delete graficos[id]; }
    el(id).innerHTML = "";
    if (typeof ApexCharts === "undefined") {
        el(id).innerHTML = vazio("Gráfico indisponível. Verifique sua conexão com a internet.");
        return;
    }
    const escuro = document.documentElement.dataset.tema === "escuro";
    opcoes.chart.foreColor = escuro ? "#b4c8c5" : "#657d7c";
    opcoes.tooltip = {...opcoes.tooltip, theme: escuro ? "dark" : "light"};
    graficos[id] = new ApexCharts(el(id), opcoes);
    graficos[id].render();
}
// Tempo e questões variam em porcentagem; aproveitamento varia em pontos
// percentuais, pois já é uma porcentagem. Sem base anterior, não há comparação.
function tendencia(id, atual, anterior, pontos = false) {
    const elemento = el(id);
    elemento.className = "db-tend";
    if (atual === null || anterior === null || (!pontos && anterior === 0)) {
        elemento.textContent = "Sem comparação";
        return;
    }
    const diferenca = pontos ? atual - anterior : Math.round((atual - anterior) * 100 / anterior);
    elemento.textContent = `${diferenca > 0 ? "+" : ""}${diferenca}${pontos ? " p.p." : "%"}`;
    if (diferenca) elemento.classList.add(diferenca > 0 ? "alta" : "baixa");
}
// A meta vem do perfil salvo. A diferença usa apenas datas, sem contar horas.
function mostrarDestaque() {
    const perfil = dados.perfil;
    const nome = perfil.nome.trim().split(/\s+/)[0];
    el("db_saudacao").textContent = nome ? `Olá, ${nome}!` : "Olá, estudante!";
    el("db_mensagem").textContent = dados.revisoes_pendentes
        ? `Você tem ${dados.revisoes_pendentes} ${dados.revisoes_pendentes === 1 ? "revisão pendente" : "revisões pendentes"} para hoje ou atrasadas.`
        : "Continue sua jornada: cada sessão de estudo conta.";
    el("db_hoje_tempo").textContent = tempo(dados.hoje_tempo);
    el("db_hoje_questoes").textContent = dados.hoje_questoes;
    el("db_sequencia").textContent = `${dados.sequencia} ${dados.sequencia === 1 ? "dia" : "dias"}`;
    const badge = el("db_badge_revisoes");
    badge.textContent = dados.revisoes_pendentes;
    badge.classList.toggle("oculto", !dados.revisoes_pendentes);
    if (!perfil.data_aprovacao) {
        el("db_meta").innerHTML = `<div class="db-meta-vazio"><i class="bi bi-flag"></i><div><strong>Sua meta de aprovação</strong><span>Defina uma data no perfil para acompanhar sua contagem regressiva.</span></div><a href="perfil.html">Definir meta</a></div>`;
        return;
    }
    const alvo = dataLocal(perfil.data_aprovacao);
    const hoje = new Date();
    const dias = Math.round((Date.UTC(alvo.getFullYear(), alvo.getMonth(), alvo.getDate()) - Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate())) / 86400000);
    const descricao = dias < 0 ? "A data passou. Atualize sua meta no perfil." : dias === 0 ? "O grande dia chegou!" : `até ${alvo.toLocaleDateString("pt-BR")}`;
    el("db_meta").innerHTML = `<div class="db-meta-topo"><span><i class="bi bi-flag-fill"></i> Rumo à aprovação</span><a href="perfil.html">Editar meta</a></div><div class="db-meta-numero"><strong>${Math.max(0, dias)}</strong><span>${dias === 1 ? "dia" : "dias"}</span></div><div class="db-meta-data">${descricao}</div>`;
}
function mostrarMetricas() {
    el("total_tempo").textContent = tempo(dados.tempo_semana);
    el("total_questoes").textContent = dados.questoes_semana;
    el("media_aproveitamento").textContent = dados.total_questoes ? `${dados.aproveitamento}%` : "Sem dados";
    el("total_erros_dashboard").textContent = dados.total_erros;
    tendencia("tend_tempo", dados.tempo_semana, dados.tempo_semana_anterior);
    tendencia("tend_questoes", dados.questoes_semana, dados.questoes_semana_anterior);
    tendencia("tend_aprov", porcentagem(dados.acertos_semana_atual, dados.questoes_semana_atual), porcentagem(dados.acertos_semana_anterior, dados.questoes_semana_anterior_total), true);
    el("nota_aprov").textContent = "geral nas sessões · variação semanal";
    el("tend_erros").textContent = `+${dados.erros_7_dias}`;
    const series = [["spark_tempo", "segundos", "#174ea6"], ["spark_questoes", "questoes", "#16a6b6"], ["spark_aprov", "aprov", "#174ea6"], ["spark_erros", "erros", "#ef4444"]];
    series.forEach(([id, chave, cor]) => {
        const valores = dados.grafico_horas.slice(-7).map(d => chave === "aprov" ? porcentagem(d.acertos, d.questoes) : d[chave]);
        if (typeof ApexCharts === "undefined") { el(id).textContent = ""; return; }
        grafico(id, {chart: {type: "area", height: 64, sparkline: {enabled: true}, animations: {enabled: false}}, series: [{data: valores}], stroke: {curve: "smooth", width: 2}, colors: [cor], fill: {opacity: .15}, tooltip: {enabled: false}});
    });
}
// Os 30 pontos já vêm da API: o filtro de 7 dias usa os últimos sete deles.
function mostrarHoras() {
    const pontos = dados.grafico_horas.slice(-periodo);
    const total = pontos.reduce((soma, p) => soma + p.segundos, 0);
    const melhor = pontos.reduce((a, b) => b.segundos > a.segundos ? b : a, pontos[0]);
    el("h_total").textContent = tempo(total);
    el("h_media").textContent = tempo(total / pontos.length);
    el("h_melhor").textContent = melhor.segundos ? `${dataLocal(melhor.data).toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"})} · ${tempo(melhor.segundos)}` : "Sem registros";
    grafico("grafico_horas", {chart: {type: "bar", height: 280, toolbar: {show: false}}, series: [{name: "Horas estudadas", data: pontos.map(p => +(p.segundos / 3600).toFixed(2))}], colors: ["#16a6b6"], plotOptions: {bar: {borderRadius: 4, columnWidth: "60%"}}, dataLabels: {enabled: false}, xaxis: {categories: pontos.map(p => dataLocal(p.data).toLocaleDateString("pt-BR", {day: "2-digit", month: "2-digit"}))}, yaxis: {labels: {formatter: n => `${n.toFixed(1)}h`}}, tooltip: {y: {formatter: (_, info) => tempo(pontos[info.dataPointIndex].segundos)}}});
}
function mostrarAproveitamento() {
    const acertos = dados.total_acertos;
    const erros = Math.max(0, dados.total_questoes - acertos);
    el("leg_acertos").textContent = acertos;
    el("leg_erros").textContent = erros;
    const percentual = dados.total_questoes ? Math.max(0, Math.min(100, dados.aproveitamento)) : 0;
    el("aprov_progresso").style.strokeDasharray = `${percentual} 100`;
    el("aprov_progresso").style.visibility = percentual ? 'visible' : 'hidden';
    el("aprov_percentual").textContent = dados.total_questoes ? `${percentual}%` : '—';
    el("aprov_total").textContent = dados.total_questoes ? `${dados.total_questoes} ${dados.total_questoes === 1 ? 'questão' : 'questões'}` : 'Sem questões';
    el("grafico_aproveitamento").setAttribute('aria-label', dados.total_questoes ? `${percentual}% de aproveitamento: ${acertos} acertos e ${erros} erros em ${dados.total_questoes} questões.` : 'Ainda não há questões registradas nas sessões.');
    const pct = porcentagem(dados.acertos_semana_atual, dados.questoes_semana_atual);
    el("aprov_semana").textContent = pct === null ? "Ainda não há questões registradas nesta semana." : `Nesta semana: ${pct}% de acertos em ${dados.questoes_semana_atual} questões.`;
}

function mostrarEvolucao() {
    const dias = dados.grafico_horas.slice(-30);
    const comQuestoes = dias.filter(dia => dia.questoes > 0);
    const total = comQuestoes.reduce((soma, dia) => soma + dia.questoes, 0);
    const acertos = comQuestoes.reduce((soma, dia) => soma + dia.acertos, 0);
    const resumo = porcentagem(acertos, total);
    el('evolucao_resumo').textContent = resumo === null ? 'Sem dados' : `${resumo}%`;
    el('evolucao_detalhes').hidden = !comQuestoes.length;
    el('evolucao_tabela').innerHTML = comQuestoes.map(dia => `<tr><td>${dataLocal(dia.data).toLocaleDateString('pt-BR')}</td><td>${dia.acertos}</td><td>${dia.questoes}</td><td>${porcentagem(dia.acertos, dia.questoes)}%</td></tr>`).join('');
    el('evolucao_nota').textContent = total
        ? `${acertos} acertos em ${total} ${total === 1 ? 'questão' : 'questões'} no período. Dias sem questões não aparecem como 0%.`
        : 'Registre questões em uma sessão para acompanhar sua evolução.';
    if (!total) {
        if (graficos.grafico_evolucao) { graficos.grafico_evolucao.destroy(); delete graficos.grafico_evolucao; }
        el('grafico_evolucao').innerHTML = '';
        return;
    }
    // O gráfico é desenhado quando o painel está visível, para medir a largura correta.
    if (!el('evolucao_painel').open) return;
    grafico('grafico_evolucao', {
        chart: {type:'line', height:240, toolbar:{show:false}, animations:{enabled:false}},
        series: [{name:'Aproveitamento', data:dias.map(dia => porcentagem(dia.acertos, dia.questoes))}],
        colors:['#258bd4'], stroke:{curve:'straight', width:3}, markers:{size:4, strokeWidth:0, hover:{size:6}},
        dataLabels:{enabled:false}, grid:{borderColor:'rgba(128,160,190,.2)', strokeDashArray:4},
        xaxis:{categories:dias.map(dia => dataLocal(dia.data).toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'})), tickAmount:6},
        yaxis:{min:0, max:100, tickAmount:4, labels:{formatter:valor => `${Math.round(valor)}%`}},
        tooltip:{y:{formatter:valor => `${valor}%`}}
    });
}
// Matérias sem questões são listadas separadamente: ausência não significa 0%.
function mostrarMaterias() {
    const comDados = dados.desempenho_materias.filter(m => m.aproveitamento !== null);
    const semDados = dados.desempenho_materias.filter(m => m.aproveitamento === null);
    el("materias_sem_dados_grupo").hidden = semDados.length === 0;
    el("materias_sem_dados_titulo").textContent = `${semDados.length} ${semDados.length === 1 ? 'matéria sem questões' : 'matérias sem questões'}`;
    el("materias_sem_dados").innerHTML = semDados.map(m => `<span class="db-chip">${escapar(m.materia)}</span>`).join("");
    if (!comDados.length) { el("grafico_materias").innerHTML = vazio("Registre questões nas sessões para acompanhar o desempenho por matéria."); return; }
    el("grafico_materias").innerHTML = comDados.map(m => {
        const percentual = Math.min(100, Math.max(0, Number(m.aproveitamento) || 0));
        return `<div class="db-desempenho"><div class="db-desempenho-cabecalho"><div class="db-desempenho-nome"><strong>${escapar(m.materia)}</strong><small>${m.questoes} ${m.questoes === 1 ? 'questão' : 'questões'}</small></div><strong class="db-desempenho-percentual">${percentual}%</strong></div><div class="db-desempenho-trilho" role="progressbar" aria-label="Aproveitamento" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percentual}"><span style="width:${percentual}%"></span></div></div>`;
    }).join("");
}
function mostrarAtencao() {
    el("lista_atencao").innerHTML = dados.atencao.length ? dados.atencao.map((a, indice) => `<a class="db-atencao-item" href="caderno_de_questos.html"><span class="db-atencao-numero" aria-hidden="true">${String(indice + 1).padStart(2, '0')}</span><span class="db-atencao-texto"><small>${escapar(a.materia)}</small><strong>${escapar(a.assunto)}</strong><span class="db-atencao-meta">${a.erros} ${a.erros === 1 ? 'erro registrado' : 'erros registrados'}${a.aproveitamento === null ? '' : ` · ${a.aproveitamento}% de acertos`}</span></span><i class="bi bi-arrow-up-right db-atencao-seta" aria-hidden="true"></i></a>`).join("") : vazio("Nenhum assunto precisa de atenção no momento.");
}
// A agenda filtra todos os grupos retornados pela API pelo dia selecionado;
// revisões atrasadas possuem um filtro próprio para não desaparecerem da lista.
function mostrarAgenda() {
    const hoje = new Date();
    const dias = Array.from({length: 7}, (_, i) => { const d = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + i); return d; });
    el("agenda_semana").innerHTML = dias.map((d, i) => `<button type="button" class="db-dia ${i === 0 ? "hoje" : ""} ${filtroAgenda === "dia" && diaAgenda === i ? "ativo" : ""}" data-dia="${i}" aria-label="${d.toLocaleDateString("pt-BR")}" aria-pressed="${filtroAgenda === 'dia' && diaAgenda === i}"><small>${d.toLocaleDateString("pt-BR", {weekday: "short"}).replace(".", "")}</small><strong>${d.getDate()}</strong><span class="db-pontos" aria-hidden="true">${dados.proximas_revisoes.some(g => g.vence === dataIso(d)) ? "<i></i>" : ""}</span></button>`).join("");
    const atrasadas = dados.proximas_revisoes.filter(g => g.dias < 0);
    el("agenda_filtros").innerHTML = `<button type="button" class="db-chip-agenda alerta ${filtroAgenda === "atrasadas" ? "ativo" : ""}" id="agenda_atrasadas" aria-pressed="${filtroAgenda === 'atrasadas'}"><i class="bi bi-clock-history" aria-hidden="true"></i> Atrasadas <strong>${atrasadas.length}</strong></button>`;
    const lista = filtroAgenda === "atrasadas" ? atrasadas : dados.proximas_revisoes.filter(g => g.vence === dataIso(dias[diaAgenda]));
    el("agenda_lista").innerHTML = lista.length ? lista.map(g => `<a href="revisao.html" class="db-agenda-item"><span class="db-agenda-etapa">R${g.etapa}</span><span class="db-agenda-texto"><strong>${escapar(g.assunto)}</strong><small>${escapar(g.materia)} · ${g.pendentes} ${g.pendentes === 1 ? "questão" : "questões"}${g.dias < 0 ? " · atrasada desde " + escapar(dataLocal(g.vence).toLocaleDateString("pt-BR")) : ""}</small></span><i class="bi bi-arrow-up-right db-agenda-ir" aria-hidden="true"></i></a>`).join("") : `<div class="db-agenda-vazio"><i class="bi bi-calendar-check" aria-hidden="true"></i><span>${filtroAgenda === 'atrasadas' ? 'Nenhuma revisão atrasada.' : 'Nenhuma revisão programada para este dia.'}</span></div>`;
}
function mostrarAtividade() {
    el("atividade_recente").innerHTML = dados.atividade.length ? dados.atividade.map(a => {
        const titulo = a.tipo === "sessao" ? `Sessão de ${a.materia}` : a.tipo === "erro" ? `Erro em ${a.materia}` : `Revisão de ${a.materia}`;
        const detalhe = a.tipo === "sessao" ? `${tempo(a.segundos)} · ${a.questoes} questões` : a.tipo === "erro" ? "Erro registrado no caderno" : `${a.acertos}/${a.questoes} acertos`;
        const data = new Date(a.criado_em.replace(" ", "T") + "Z");
        const tipo = a.tipo === 'erro' ? 'erro' : a.tipo === 'sessao' ? 'sessao' : 'revisao';
        return `<div class="db-tl-item" data-tipo="${tipo}"><span class="db-tl-no"><i class="bi ${tipo === "sessao" ? "bi-stopwatch" : tipo === "erro" ? "bi-journal-x" : "bi-arrow-repeat"}" aria-hidden="true"></i></span><div class="db-tl-corpo"><div class="db-tl-linha"><strong>${escapar(titulo)}</strong><time class="db-tl-hora" datetime="${escapar(dataIso(data))}">${escapar(data.toLocaleDateString("pt-BR"))}</time></div><small>${escapar(a.assunto)} · ${escapar(detalhe)}</small></div></div>`;
    }).join("") : vazio("Nenhuma atividade registrada.");
}
// Uma única requisição abastece todos os blocos; falhas ficam visíveis na página.
async function carregarDashboard() {
    try {
        const resposta = await fetch("/api/dashboard");
        if (!resposta.ok) throw new Error(`HTTP ${resposta.status}`);
        dados = await resposta.json();
        mostrarDestaque(); mostrarMetricas(); mostrarHoras(); mostrarAproveitamento(); mostrarEvolucao(); mostrarMaterias(); mostrarAtencao(); mostrarAgenda(); mostrarAtividade();
        el("db_erro").classList.add("oculto");
    } catch (erro) {
        console.error("Erro ao carregar o dashboard:", erro);
        el("db_erro").classList.remove("oculto");
        el("db_mensagem").textContent = "Não foi possível carregar seus dados.";
    }
}
// Os botões são filhos do contêiner: a delegação trata cliques mesmo após redesenho.
el("periodo_grafico").addEventListener("click", evento => {
    const botao = evento.target.closest("button[data-periodo]");
    if (!botao || !dados) return;
    periodo = Number(botao.dataset.periodo);
    el("periodo_grafico").querySelectorAll("button").forEach(b => b.classList.toggle("ativo", b === botao));
    mostrarHoras();
});
el("agenda_semana").addEventListener("click", evento => { const botao = evento.target.closest("button[data-dia]"); if (botao && dados) { diaAgenda = Number(botao.dataset.dia); filtroAgenda = "dia"; mostrarAgenda(); el("agenda_semana").querySelector(`[data-dia="${diaAgenda}"]`)?.focus(); } });
el("agenda_filtros").addEventListener("click", evento => { if (evento.target.closest("#agenda_atrasadas") && dados) { filtroAgenda = "atrasadas"; mostrarAgenda(); el("agenda_filtros").querySelector("#agenda_atrasadas")?.focus(); } });
el('evolucao_painel').addEventListener('toggle', () => { if (dados && el('evolucao_painel').open) mostrarEvolucao(); });
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") carregarDashboard(); });
window.addEventListener("pageshow", evento => { if (evento.persisted) carregarDashboard(); });
window.addEventListener("studymetrics:tema", () => { if (dados) { mostrarHoras(); mostrarAproveitamento(); mostrarEvolucao(); } });
el("data_atual").textContent = new Date().toLocaleDateString("pt-BR", {weekday: "long", day: "numeric", month: "long"});
carregarDashboard();
