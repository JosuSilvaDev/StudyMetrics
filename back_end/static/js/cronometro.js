
// CONFIGURAÇÃO
// =========================
// true  = ao sair da página, o cronômetro PAUSA
// false = ao sair da página, o cronômetro CONTINUA contando
const PAUSAR_AO_SAIR = false;
 
// Nome com que a sessão fica guardada no navegador
const CHAVE_ESTADO = window.StudyMetrics.chaveLocal("studymetrics-sessao-em-andamento");
 
// =========================
// ELEMENTOS DA PÁGINA
// =========================
const formPlanejamento = document.getElementById("form_planejamento");
const selectMateria = document.getElementById("materia_sessao");
const buscaMateria = document.getElementById("busca_materia_sessao");
const sugestoesMateria = document.getElementById("sugestoes_materia_sessao");
const inputAssunto = document.getElementById("assunto_sessao");
const listaAssuntos = document.getElementById("lista_assuntos");
const inputHoras = document.getElementById("horas_planejadas");
const inputMinutos = document.getElementById("minutos_planejados");
const seletorTempo = document.getElementById("seletor_tempo");
const tempoPlanejadoExibido = document.getElementById("tempo_planejado_exibido");

function atualizarTempoPlanejado() {
    const horas = inputHoras.value || "0";
    const minutos = inputMinutos.value || "0";
    tempoPlanejadoExibido.textContent =
        horas.padStart(2, "0") + ":" + minutos.padStart(2, "0");
    document.querySelectorAll(".tempo-coluna").forEach(coluna => {
        const input = coluna.dataset.unidade === "horas" ? inputHoras : inputMinutos;
        const limite = coluna.dataset.unidade === "horas" ? 100 : 60;
        const valor = Number(input.value) || 0;
        const formatarValor = numero => String(numero).padStart(2, "0");
        coluna.querySelector("strong").textContent = formatarValor(valor);
        coluna.querySelector(".tempo-anterior").textContent = formatarValor((valor - 1 + limite) % limite);
        coluna.querySelector(".tempo-proximo").textContent = formatarValor((valor + 1) % limite);
        coluna.querySelector(".tempo-roda").setAttribute("aria-valuenow", valor);
    });
}

document.getElementById("abrir_seletor_tempo").addEventListener("click", () => {
    atualizarTempoPlanejado();
    seletorTempo.showModal();
});
document.getElementById("fechar_seletor_tempo").addEventListener("click", () => seletorTempo.close());
document.getElementById("iniciar_pelo_relogio").addEventListener("click", () => {
    if (!formPlanejamento.checkValidity()) {
        seletorTempo.close();
        formPlanejamento.reportValidity();
        return;
    }
    formPlanejamento.requestSubmit();
});

document.querySelectorAll(".tempo-coluna").forEach(coluna => {
    const input = coluna.dataset.unidade === "horas" ? inputHoras : inputMinutos;
    const limite = coluna.dataset.unidade === "horas" ? 100 : 60;
    const roda = coluna.querySelector(".tempo-roda");
    const mudar = passo => {
        input.value = (Number(input.value) + passo + limite) % limite;
        atualizarTempoPlanejado();
    };
    coluna.querySelectorAll("[data-passo]").forEach(botao => {
        botao.addEventListener("click", () => mudar(Number(botao.dataset.passo)));
    });
    roda.addEventListener("wheel", evento => {
        evento.preventDefault();
        if (evento.deltaY) mudar(evento.deltaY > 0 ? 1 : -1);
    }, { passive: false });
    roda.addEventListener("keydown", evento => {
        if (evento.key === "ArrowUp" || evento.key === "ArrowDown") {
            evento.preventDefault();
            mudar(evento.key === "ArrowUp" ? 1 : -1);
        }
    });
    let inicioToque = null;
    roda.addEventListener("touchstart", evento => { inicioToque = evento.touches[0].clientY; }, { passive: true });
    roda.addEventListener("touchmove", evento => {
        if (inicioToque === null) return;
        evento.preventDefault();
        const atual = evento.touches[0].clientY;
        const passos = Math.trunc((inicioToque - atual) / 30);
        if (passos) { mudar(passos); inicioToque -= passos * 30; }
    }, { passive: false });
    roda.addEventListener("touchend", () => { inicioToque = null; });
});
const inputMeta = document.getElementById("meta_questoes");
 
const telaCronometro = document.getElementById("cronometro");
const statusCronometro = document.getElementById("status_cronometro");
const detalhesCronometro = document.getElementById("detalhes_cronometro");
const alternarDetalhesCronometro = document.getElementById("alternar_detalhes_cronometro");
let temporizadorDetalhes = null;
let quadroDetalhes = null;

alternarDetalhesCronometro.addEventListener("click", () => {
    const abrir = alternarDetalhesCronometro.getAttribute("aria-expanded") !== "true";
    clearTimeout(temporizadorDetalhes);
    cancelAnimationFrame(quadroDetalhes);
    const reduzido = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    alternarDetalhesCronometro.setAttribute("aria-expanded", String(abrir));
    detalhesCronometro.inert = !abrir;
    if (abrir) {
        detalhesCronometro.hidden = false;
        detalhesCronometro.style.height = "0px";
        const altura = detalhesCronometro.scrollHeight;
        detalhesCronometro.getBoundingClientRect();
        if (reduzido) { detalhesCronometro.style.height = "auto"; return; }
        quadroDetalhes = requestAnimationFrame(() => { detalhesCronometro.style.height = `${altura}px`; });
        temporizadorDetalhes = setTimeout(() => { detalhesCronometro.style.height = "auto"; }, 350);
    } else {
        if (reduzido) { detalhesCronometro.hidden = true; detalhesCronometro.style.height = ""; return; }
        detalhesCronometro.style.height = `${detalhesCronometro.getBoundingClientRect().height}px`;
        detalhesCronometro.getBoundingClientRect();
        quadroDetalhes = requestAnimationFrame(() => { detalhesCronometro.style.height = "0px"; });
        temporizadorDetalhes = setTimeout(() => { detalhesCronometro.hidden = true; detalhesCronometro.style.height = ""; }, 350);
    }
});
const btnRetomar = document.getElementById("btn_retomar");
const btnPausar = document.getElementById("btn_pausar");
const btnFinalizar = document.getElementById("btn_finalizar");
 
const secaoResultado = document.getElementById("resultado_sessao");
const formResultado = document.getElementById("form_resultado");
 
// =========================
// VARIÁVEIS
// =========================
let materias = [];
let sessao = null;            // sessão em andamento
let sessaoFinalizada = null;  // sessão aguardando o resultado
 
let msAcumulados = 0;         // tempo já contado (em milissegundos)
let inicioTrecho = null;      // momento em que começou/retomou
let intervalo = null;
let metaSegundos = 0;         // tempo planejado (0 = sem alarme)
let alarmeTocou = false;
let alarmePendente = false;   // alarme esperando um clique para poder tocar
let audioCtx = null;
 
// =========================
// MATÉRIAS DO BANCO
// =========================
async function carregarMaterias() {
    try {
        const resposta = await fetch("/api/materias");
        materias = await resposta.json();
    } catch (erro) {
        console.error("Erro ao carregar matérias:", erro);
        return;
    }
 
    // Uma matéria pode ter vários assuntos: mostra cada nome uma vez só
    const nomes = [...new Set(materias.map(m => m.nome))]
        .sort((a, b) => a.localeCompare(b, "pt-BR"));
 
    selectMateria.innerHTML = "";
 
    if (nomes.length === 0) {
        selectMateria.add(new Option("Nenhuma matéria cadastrada", ""));
        return;
    }
 
    selectMateria.add(new Option("Selecione uma matéria", ""));
    nomes.forEach(nome => selectMateria.add(new Option(nome, nome)));
}
 
let materiaAtiva = -1;

function fecharSugestoesMateria() {
    sugestoesMateria.hidden = true;
    buscaMateria.setAttribute("aria-expanded", "false");
    buscaMateria.removeAttribute("aria-activedescendant");
    materiaAtiva = -1;
}

function mostrarSugestoesMateria() {
    const busca = buscaMateria.value.trim().toLocaleLowerCase("pt-BR");
    const nomes = [...selectMateria.options].map(opcao => opcao.value)
        .filter(nome => nome && nome.toLocaleLowerCase("pt-BR").includes(busca));
    sugestoesMateria.replaceChildren();
    materiaAtiva = -1;
    buscaMateria.removeAttribute("aria-activedescendant");
    nomes.forEach((nome, indice) => {
        const opcao = document.createElement("div");
        opcao.id = `sugestao_materia_sessao_${indice}`;
        opcao.setAttribute("role", "option");
        opcao.setAttribute("aria-selected", "false");
        opcao.textContent = nome;
        opcao.addEventListener("mousedown", evento => evento.preventDefault());
        opcao.addEventListener("click", () => escolherMateria(nome));
        sugestoesMateria.append(opcao);
    });
    sugestoesMateria.hidden = nomes.length === 0;
    buscaMateria.setAttribute("aria-expanded", String(nomes.length > 0));
}

function escolherMateria(nome) {
    selectMateria.value = nome;
    selectMateria.dispatchEvent(new Event("change", { bubbles: true }));
    fecharSugestoesMateria();
    buscaMateria.focus();
}

buscaMateria.addEventListener("focus", mostrarSugestoesMateria);
buscaMateria.addEventListener("input", () => {
    const nome = [...selectMateria.options].find(opcao => opcao.value && opcao.value.toLocaleLowerCase("pt-BR") === buscaMateria.value.trim().toLocaleLowerCase("pt-BR"))?.value || "";
    if (selectMateria.value !== nome) {
        selectMateria.value = nome;
        selectMateria.dispatchEvent(new Event("change", { bubbles: true }));
    }
    buscaMateria.setCustomValidity(nome || !buscaMateria.value.trim() ? "" : "Selecione uma matéria da lista.");
    mostrarSugestoesMateria();
});
buscaMateria.addEventListener("blur", fecharSugestoesMateria);
buscaMateria.addEventListener("keydown", evento => {
    if (evento.key === "Escape") fecharSugestoesMateria();
    else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
        if (sugestoesMateria.hidden) mostrarSugestoesMateria();
        const opcoes = [...sugestoesMateria.children];
        if (!opcoes.length) return;
        evento.preventDefault();
        if (materiaAtiva >= 0) opcoes[materiaAtiva].setAttribute("aria-selected", "false");
        materiaAtiva = evento.key === "ArrowDown" ? (materiaAtiva + 1) % opcoes.length : (materiaAtiva <= 0 ? opcoes.length - 1 : materiaAtiva - 1);
        const opcao = opcoes[materiaAtiva];
        opcao.setAttribute("aria-selected", "true");
        buscaMateria.setAttribute("aria-activedescendant", opcao.id);
        opcao.scrollIntoView({ block: "nearest" });
    } else if (evento.key === "Enter" && !sugestoesMateria.hidden && materiaAtiva >= 0) {
        evento.preventDefault();
        escolherMateria(sugestoesMateria.children[materiaAtiva].textContent);
    }
});

// Ao escolher a matéria, sugere os assuntos dela no campo Assunto
selectMateria.addEventListener("change", function () {
    if (selectMateria.value) {
        buscaMateria.value = selectMateria.value;
        buscaMateria.setCustomValidity("");
    }
    listaAssuntos.innerHTML = "";
 
    const assuntos = [...new Set(
        materias
            .filter(m => m.nome === selectMateria.value)
            .map(m => m.assunto)
    )];
 
    assuntos.forEach(assunto => {
        const opcao = document.createElement("option");
        opcao.value = assunto;
        listaAssuntos.appendChild(opcao);
    });
});
 
// =========================
// SOM DO ALARME
// =========================
// O navegador só libera som depois de um clique do usuário.
function prepararAudio() {
    if (!audioCtx) {
        const AudioContexto = window.AudioContext || window.webkitAudioContext;
 
        if (!AudioContexto) {
            return;
        }
 
        audioCtx = new AudioContexto();
    }
 
    if (audioCtx.state === "suspended") {
        audioCtx.resume();
    }
}
 
function tocarAlarme() {
    if (!audioCtx) {
        return;
    }
 
    const agora = audioCtx.currentTime;
 
    // 6 bipes alternando entre dois tons
    for (let i = 0; i < 6; i++) {
        const oscilador = audioCtx.createOscillator();
        const volume = audioCtx.createGain();
        const inicio = agora + i * 0.4;
 
        oscilador.type = "sine";
        oscilador.frequency.value = i % 2 === 0 ? 880 : 1100;
 
        volume.gain.setValueAtTime(0.0001, inicio);
        volume.gain.exponentialRampToValueAtTime(0.4, inicio + 0.02);
        volume.gain.exponentialRampToValueAtTime(0.0001, inicio + 0.3);
 
        oscilador.connect(volume);
        volume.connect(audioCtx.destination);
 
        oscilador.start(inicio);
        oscilador.stop(inicio + 0.32);
    }
}
 
// Chegou no tempo planejado
function dispararAlarme() {
    mudarStatus("Tempo concluído!");
 
    if (audioCtx && audioCtx.state === "running") {
        tocarAlarme();
        return;
    }
 
    // Se a página foi aberta de novo, o navegador ainda não liberou o som.
    // O alarme toca no primeiro clique ou tecla.
    alarmePendente = true;
}
 
function liberarAlarmePendente() {
    prepararAudio();
 
    if (alarmePendente) {
        alarmePendente = false;
        tocarAlarme();
    }
}
 
document.addEventListener("pointerdown", liberarAlarmePendente);
document.addEventListener("keydown", liberarAlarmePendente);
 
// =========================
// CRONÔMETRO
// =========================
function mudarStatus(texto) {
    statusCronometro.textContent = texto;
    document.getElementById("card_cronometro").dataset.estado = texto === "Estudando" ? "estudando" : "parado";
}
 
function segundosDecorridos() {
    // Usa a diferença entre horários, não a quantidade de disparos do intervalo:
    // navegadores podem atrasar timers quando a aba está em segundo plano.
    let ms = msAcumulados;
 
    if (inicioTrecho !== null) {
        ms += Date.now() - inicioTrecho;
    }
 
    return Math.floor(ms / 1000);
}
 
function formatar(totalSegundos) {
    const h = Math.floor(totalSegundos / 3600);
    const m = Math.floor((totalSegundos % 3600) / 60);
    const s = totalSegundos % 60;
 
    return String(h).padStart(2, "0") + ":" +
           String(m).padStart(2, "0") + ":" +
           String(s).padStart(2, "0");
}
 
function atualizarTela() {
    const segundos = segundosDecorridos();
 
    telaCronometro.textContent = formatar(segundos);
    const progresso = metaSegundos > 0 ? Math.min(100, segundos / metaSegundos * 100) : 0;
    document.getElementById("cronometro_mostrador").style.setProperty("--progresso", `${progresso}%`);
    document.getElementById("cronometro_meta").textContent = metaSegundos > 0
        ? `${Math.round(progresso)}% do tempo planejado` : "Sem tempo planejado";
    document.getElementById("detalhe_tempo_planejado").textContent = metaSegundos > 0 ? formatar(metaSegundos) : "Não definido";
    document.getElementById("detalhe_tempo_restante").textContent = metaSegundos > 0 ? formatar(Math.max(0, metaSegundos - segundos)) : "—";
 
    // Chegou no tempo planejado: toca uma vez só
    if (metaSegundos > 0 && !alarmeTocou && segundos >= metaSegundos) {
        alarmeTocou = true;
        dispararAlarme();
        salvarEstado();
    }
}
 
function iniciarContagem() {
    if (intervalo !== null) {
        return;
    }
 
    inicioTrecho = Date.now();
    intervalo = setInterval(atualizarTela, 250);
    mudarStatus(alarmeTocou ? "Tempo concluído!" : "Estudando");
 
    salvarEstado();
}
 
function pausarContagem() {
    if (inicioTrecho === null) {
        return;
    }
 
    // Fecha o trecho atual e preserva o acumulado para a próxima retomada.
    msAcumulados += Date.now() - inicioTrecho;
    inicioTrecho = null;
 
    clearInterval(intervalo);
    intervalo = null;
 
    atualizarTela();
    salvarEstado();
}
 
// =========================
// GUARDAR A SESSÃO NO NAVEGADOR
// =========================
// Assim o tempo não se perde quando você troca de página.
function salvarEstado() {
    try {
        if (!sessao && !sessaoFinalizada) {
            localStorage.removeItem(CHAVE_ESTADO);
            return;
        }
 
        localStorage.setItem(CHAVE_ESTADO, JSON.stringify({
            sessao: sessao,
            sessaoFinalizada: sessaoFinalizada,
            msAcumulados: msAcumulados,
            inicioTrecho: inicioTrecho,
            metaSegundos: metaSegundos,
            alarmeTocou: alarmeTocou
        }));
    } catch (erro) {
        console.warn("Não foi possível guardar a sessão:", erro);
    }
}
 
function lerEstado() {
    try {
        const texto = localStorage.getItem(CHAVE_ESTADO);
        return texto ? JSON.parse(texto) : null;
    } catch (erro) {
        return null;
    }
}
 
// Coloca de volta, no formulário, os dados da sessão
function preencherPlanejamento(dados) {
    const existe = Array.from(selectMateria.options)
        .some(opcao => opcao.value === dados.materia);
 
    // A matéria pode ter sido apagada depois: mantém ela na lista
    if (!existe) {
        selectMateria.add(new Option(dados.materia, dados.materia));
    }
 
    selectMateria.value = dados.materia;
    selectMateria.dispatchEvent(new Event("change"));
 
    inputAssunto.value = dados.assunto;
    inputHoras.value = dados.horas || "";
    inputMinutos.value = dados.minutos || "";
    atualizarTempoPlanejado();
    inputMeta.value = dados.meta || "";
}
 
function mostrarResultado(rolarAteLa) {
    let tempoPlanejado = "-";
 
    if (sessaoFinalizada.horas > 0) {
        tempoPlanejado = sessaoFinalizada.horas + "h" +
            String(sessaoFinalizada.minutos).padStart(2, "0");
    } else if (sessaoFinalizada.minutos > 0) {
        tempoPlanejado = sessaoFinalizada.minutos + " min";
    }
 
    document.getElementById("resultado_materia").textContent =
        sessaoFinalizada.materia;
    document.getElementById("resultado_assunto").textContent =
        sessaoFinalizada.assunto;
    document.getElementById("resultado_tempo_planejado").textContent =
        tempoPlanejado;
    document.getElementById("resultado_meta_questoes").textContent =
        sessaoFinalizada.meta || "-";
 
    secaoResultado.classList.remove("oculto");
 
    if (rolarAteLa) {
        secaoResultado.scrollIntoView({ behavior: "smooth", block: "center" });
    }
}
 
// Ao abrir a página, continua de onde parou
function restaurarSessao() {
    const estado = lerEstado();
 
    if (!estado || (!estado.sessao && !estado.sessaoFinalizada)) {
        return;
    }
 
    sessao = estado.sessao;
    sessaoFinalizada = estado.sessaoFinalizada;
    msAcumulados = estado.msAcumulados || 0;
    metaSegundos = estado.metaSegundos || 0;
    alarmeTocou = Boolean(estado.alarmeTocou);
 
    preencherPlanejamento(sessao || sessaoFinalizada);
 
    // Sessão já finalizada, esperando o resultado
    if (sessaoFinalizada) {
        atualizarTela();
        mudarStatus("Finalizada");
        mostrarResultado(false);
        return;
    }
 
    if (estado.inicioTrecho) {
        // Estava contando: o tempo que passou fora da página já entra na conta
        inicioTrecho = estado.inicioTrecho;
        intervalo = setInterval(atualizarTela, 250);
        mudarStatus(alarmeTocou ? "Tempo concluído!" : "Estudando");
    } else {
        mudarStatus("Pausado");
    }
 
    atualizarTela();
}
 
// Ao sair da página
window.addEventListener("pagehide", function () {
    if (PAUSAR_AO_SAIR && inicioTrecho !== null) {
        pausarContagem();
    }
 
    salvarEstado();
});
 
// Ao voltar usando o botão "voltar" do navegador
window.addEventListener("pageshow", atualizarTela);
 
// =========================
// BOTÕES
// =========================
 
// Iniciar sessão (formulário de planejamento)
formPlanejamento.addEventListener("submit", async function (evento) {
    evento.preventDefault();
    prepararAudio();
 
    // Evita perder uma sessão sem querer
    if ((sessao && segundosDecorridos() > 0) || sessaoFinalizada) {
        const continuar = await window.StudyMetricsAvisos.confirmar({
            titulo: "Iniciar outra sessão?",
            mensagem: "Existe uma sessão que ainda não foi salva. Começar outra vai descartar o tempo atual.",
            acao: "Iniciar sessão"
        });
 
        if (!continuar) {
            return;
        }
    }
 
    if (seletorTempo.open) seletorTempo.close();
    const horas = Number(inputHoras.value) || 0;
    const minutos = Number(inputMinutos.value) || 0;
 
    sessao = {
        materia: selectMateria.value,
        assunto: inputAssunto.value.trim(),
        horas: horas,
        minutos: minutos,
        meta: inputMeta.value
    };
 
    sessaoFinalizada = null;
    metaSegundos = horas * 3600 + minutos * 60;
    alarmeTocou = false;
    alarmePendente = false;
    msAcumulados = 0;
    inicioTrecho = null;
 
    clearInterval(intervalo);
    intervalo = null;
 
    secaoResultado.classList.add("oculto");
 
    iniciarContagem();
    atualizarTela();
});
 
// Retomar
btnRetomar.addEventListener("click", function () {
    if (!sessao) {
        window.StudyMetricsAvisos.mostrar({ titulo: "Planeje sua sessão", mensagem: "Preencha o planejamento e clique em Iniciar sessão." });
        return;
    }
 
    prepararAudio();
    iniciarContagem();
});
 
// Pausar
btnPausar.addEventListener("click", function () {
    if (!sessao) {
        return;
    }
 
    pausarContagem();
    mudarStatus("Pausado");
});
 
// Finalizar: para o tempo e mostra o resultado
btnFinalizar.addEventListener("click", function () {
    if (!sessao) {
        window.StudyMetricsAvisos.mostrar({ titulo: "Nenhuma sessão em andamento", mensagem: "Inicie uma sessão para registrar seus estudos." });
        return;
    }
 
    pausarContagem();
    mudarStatus("Finalizada");
 
    sessaoFinalizada = sessao;
    sessao = null;
 
    salvarEstado();
    mostrarResultado(true);
});
 
function validarQuantidadeAcertos() {
    const acertos = document.getElementById('acertos');
    const incorreto = acertos.value !== '' && Number(acertos.value) > Number(document.getElementById('questoes_realizadas').value);
    acertos.setCustomValidity(incorreto ? 'Os acertos não podem ser maiores que as questões realizadas.' : '');
    if (!incorreto) {
        window.StudyMetricsErros?.limpar(acertos);
    }
}
const camposResultadoQuestoes = document.getElementById('campos_resultado_questoes');
formResultado.querySelectorAll('input[name="realizou_questoes"]').forEach(opcao => {
    opcao.addEventListener('change', () => {
        const realizou = opcao.value === 'sim' && opcao.checked;
        camposResultadoQuestoes.hidden = !realizou;
        camposResultadoQuestoes.disabled = !realizou;
        if (!realizou) {
            document.getElementById('acertos').setCustomValidity('');
            window.StudyMetricsErros?.limpar(document.getElementById('acertos'));
        } else validarQuantidadeAcertos();
    });
});
document.getElementById('questoes_realizadas').addEventListener('input', validarQuantidadeAcertos);
document.getElementById('acertos').addEventListener('input', validarQuantidadeAcertos);
formResultado.addEventListener('reset', () => {
    document.getElementById('acertos').setCustomValidity('');
    camposResultadoQuestoes.hidden = true;
    camposResultadoQuestoes.disabled = true;
});

// Salvar resultado
formResultado.addEventListener("submit", async function (evento) {
    evento.preventDefault();
 
    if (!sessaoFinalizada) {
        return;
    }
 
    const realizouQuestoes = formResultado.querySelector('input[name="realizou_questoes"]:checked')?.value === 'sim';
    const questoes = realizouQuestoes ? Number(document.getElementById("questoes_realizadas").value) : 0;
    const acertos = realizouQuestoes ? Number(document.getElementById("acertos").value) : 0;
 
    if (acertos > questoes) {
        validarQuantidadeAcertos();
        window.StudyMetricsErros?.mostrar(document.getElementById('acertos'), 'Os acertos não podem ser maiores que as questões realizadas.', {focar:true});
        return;
    }
 
    const dados = {
        materia: sessaoFinalizada.materia,
        assunto: sessaoFinalizada.assunto,
        tempo_planejado: sessaoFinalizada.horas * 3600 + sessaoFinalizada.minutos * 60,
        tempo_segundos: Math.floor(msAcumulados / 1000),
        meta_questoes: Number(sessaoFinalizada.meta) || 0,
        questoes_realizadas: questoes,
        acertos: acertos,
        observacao: realizouQuestoes ? document.getElementById("observacao_sessao").value : ""
    };
 
    let resposta, resultado;
    try {
        resposta = await fetch("/api/sessoes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(dados)
        });
        resultado = await resposta.json();
    } catch (_) {
        window.StudyMetricsErros?.mostrarFormulario(formResultado, 'Não foi possível salvar a sessão. Verifique sua conexão e tente novamente.');
        return;
    }
 
    if (!resposta.ok) {
        window.StudyMetricsErros?.mostrarFormulario(formResultado, resultado.erro || 'Não foi possível salvar a sessão. Tente novamente.');
        return;
    }
    window.StudyMetrics.notificarDados();
 
    formResultado.reset();
    formPlanejamento.reset();
    atualizarTempoPlanejado();
    if (seletorTempo.open) seletorTempo.close();
    secaoResultado.classList.add("oculto");
 
    sessaoFinalizada = null;
    msAcumulados = 0;
    metaSegundos = 0;
    alarmeTocou = false;
    alarmePendente = false;
 
    telaCronometro.textContent = "00:00:00";
    mudarStatus("Aguardando");
    atualizarTela();
 
    // Sessão salva no banco: não precisa mais ficar guardada no navegador
    salvarEstado();
 
    await carregarHistorico();
    document.dispatchEvent(new Event("sessoes-atualizadas"));
    window.StudyMetricsAvisos.mostrar({ tipo: "sucesso", titulo: "Sessão salva com sucesso!", mensagem: "Seu estudo foi adicionado ao histórico." });
});
 
// =========================
// HISTÓRICO DE SESSÕES
// =========================
const historicoRecolhivel = document.getElementById("historico_recolhivel");
const conteudoHistorico = historicoRecolhivel.querySelector(".historico-conteudo");
let paginaHistorico = 1;
let historicoAberto = historicoRecolhivel.open;
let animacaoHistorico = null;

historicoRecolhivel.querySelector("summary").addEventListener("click", evento => {
    evento.preventDefault();
    const alturaAtual = historicoRecolhivel.open ? conteudoHistorico.getBoundingClientRect().height : 0;
    if (animacaoHistorico) animacaoHistorico.cancel();
    historicoAberto = !historicoAberto;
    const controle = historicoRecolhivel.querySelector(".historico-toggle");
    controle.dataset.on = String(historicoAberto);
    controle.classList.add("is-init");

    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !conteudoHistorico.animate) {
        historicoRecolhivel.open = historicoAberto;
        return;
    }

    historicoRecolhivel.open = true;
    const alturaFinal = historicoAberto ? conteudoHistorico.scrollHeight : 0;
    animacaoHistorico = conteudoHistorico.animate(
        [{ height: `${alturaAtual}px`, opacity: alturaAtual ? 1 : 0 },
         { height: `${alturaFinal}px`, opacity: historicoAberto ? 1 : 0 }],
        { duration: 350, easing: "ease-in-out" }
    );
    animacaoHistorico.onfinish = () => {
        historicoRecolhivel.open = historicoAberto;
        animacaoHistorico = null;
    };
});

function escapar(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
}
 
function formatarTempoHistorico(segundos) {
    const h = Math.floor(segundos / 3600);
    const m = Math.floor((segundos % 3600) / 60);
 
    if (h > 0) {
        return h + "h" + String(m).padStart(2, "0");
    }
 
    if (m > 0) {
        return m + "min";
    }
 
    return segundos + "s";
}
 

async function carregarHistorico() {
    const corpo = document.getElementById("historico_sessoes");

    if (!corpo) {
        return;
    }

    try {
        const resposta = await fetch(`/api/sessoes?pagina=${paginaHistorico}`);
        if (!resposta.ok) {
            throw new Error("Não foi possível carregar as sessões.");
        }
        const dados = await resposta.json();
        const totalPaginas = Math.ceil(dados.total / 5);
        if (paginaHistorico > Math.max(1, totalPaginas)) {
            paginaHistorico = Math.max(1, totalPaginas);
            return carregarHistorico();
        }
        const sessoes = dados.sessoes;
        const paginacao = document.getElementById("paginacao_sessoes");
        paginacao.replaceChildren();
        if (totalPaginas > 1) {
            for (let numero = 1; numero <= totalPaginas; numero++) {
                const botao = document.createElement("button");
                botao.type = "button";
                botao.textContent = numero;
                botao.setAttribute("aria-label", `Página ${numero}`);
                if (numero === paginaHistorico) botao.setAttribute("aria-current", "page");
                botao.addEventListener("click", () => {
                    paginaHistorico = numero;
                    carregarHistorico();
                });
                paginacao.appendChild(botao);
            }
        }

        if (sessoes.length === 0) {
            corpo.innerHTML =
                '<tr><td colspan="8">Nenhuma sessão registrada ainda.</td></tr>';
            return;
        }

        corpo.innerHTML = sessoes.map(function (s) {

            // Converte a data UTC para a data local
            const data = new Date(
                s.criado_em.replace(" ", "T") + "Z"
            ).toLocaleDateString("pt-BR");

            let desempenho = "-";

            if (s.questoes_realizadas > 0) {
                const pct = Math.round(
                    (s.acertos / s.questoes_realizadas) * 100
                );

                const classe = pct >= 80 ? "bom" : pct >= 60 ? "medio" : "ruim";

                desempenho =
                    '<span class="desempenho ' + classe + '">' + pct + "%</span>";
            }

            return `
                <tr>
                    <td>${data}</td>
                    <td>${escapar(s.materia)}</td>
                    <td>${escapar(s.assunto)}</td>
                    <td>${formatarTempoHistorico(s.tempo_segundos)}</td>
                    <td>${s.questoes_realizadas}</td>
                    <td>${s.acertos}</td>
                    <td>${desempenho}</td>
                    <td>
                        <button
                            class="btn-excluir"
                            onclick="excluirSessao(${s.id})">
                            Excluir
                        </button>
                    </td>
                </tr>
            `;
        }).join("");

    } catch (erro) {
        console.error("Erro ao carregar histórico:", erro);
        corpo.innerHTML = '<tr><td colspan="8">Não foi possível carregar as sessões.</td></tr>';
        document.getElementById("paginacao_sessoes").replaceChildren();
    }
}


// FUNÇÃO PARA EXCLUIR UMA SESSÃO
async function excluirSessao(id) {

    const confirmar = await window.StudyMetricsAvisos.confirmar({ titulo: "Excluir sessão?", mensagem: "Esta sessão será removida do histórico.", acao: "Excluir sessão" });

    if (!confirmar) {
        return;
    }

    try {
        const resposta = await fetch(`/api/sessoes/${id}`, {
            method: "DELETE"
        });

        const dados = await resposta.json();

        if (!resposta.ok) {
            throw new Error(dados.erro);
        }
        window.StudyMetrics.notificarDados();

        window.StudyMetricsAvisos.mostrar({ tipo: "sucesso", titulo: "Sessão excluída", mensagem: dados.mensagem });

        // Atualiza a tabela após a exclusão
        carregarHistorico();
        document.dispatchEvent(new Event("sessoes-atualizadas"));

    } catch (erro) {
        console.error("Erro ao excluir sessão:", erro);
        window.StudyMetricsAvisos.mostrar({ tipo: "erro", titulo: "Não foi possível excluir", mensagem: "Tente novamente." });
    }
}

 
// =========================
// INÍCIO
// =========================
async function iniciarPagina() {
    // Espera as matérias carregarem para poder escolher a da sessão guardada
    await carregarMaterias();
    restaurarSessao();
    carregarHistorico();
}
 
iniciarPagina();

