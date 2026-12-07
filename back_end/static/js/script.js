document.addEventListener("DOMContentLoaded", function () {
const calendario = document.querySelector(".calendario-premium");
const diasCalendario = document.getElementById("dias_calendario");
const tituloMesAno = document.getElementById("mes_ano");


const btnAnterior = document.getElementById("mes_anterior");
const btnProximo = document.getElementById("proximo_mes");

const btnToggle = document.getElementById("toggle_calendario");

let dataCalendario = new Date();

let modoSemana = true;

const meses = [
    "Janeiro",
    "Fevereiro",
    "Março",
    "Abril",
    "Maio",
    "Junho",
    "Julho",
    "Agosto",
    "Setembro",
    "Outubro",
    "Novembro",
    "Dezembro"
];

let anotacoes = {};
let sessoesPorDia = {};
let atualizacaoCalendario = 0;
let diaSelecionado = "";
const dialogoDia = document.getElementById("dialogo_dia");
const campoAnotacao = document.getElementById("anotacao_dia");
const erroDia = document.getElementById("erro_dia");

function chaveData(data) {
    return `${data.getFullYear()}-${String(data.getMonth() + 1).padStart(2, "0")}-${String(data.getDate()).padStart(2, "0")}`;
}

async function carregarMateriasCalendario() {
    const lista = document.getElementById("materias_calendario");
    const status = document.getElementById("materias_calendario_status");
    lista.replaceChildren();
    status.hidden = false;
    status.textContent = "Carregando matérias...";
    try {
        const resposta = await fetch("/api/materias");
        if (!resposta.ok) throw new Error("Falha ao carregar matérias");
        const materias = await resposta.json();
        const nomes = [...new Set(materias.map(materia => materia.nome).filter(Boolean))]
            .sort((a, b) => a.localeCompare(b, "pt-BR"));
        if (!nomes.length) {
            status.replaceChildren("Nenhuma matéria cadastrada. ");
            const link = document.createElement("a");
            link.href = "/materias.html";
            link.textContent = "Cadastrar matéria";
            status.appendChild(link);
            return;
        }
        status.hidden = true;
        nomes.forEach(nome => {
            const botao = document.createElement("button");
            botao.type = "button";
            botao.textContent = nome;
            botao.setAttribute("aria-label", `Adicionar ${nome} à anotação`);
            botao.addEventListener("click", () => {
                const separador = campoAnotacao.value && !campoAnotacao.value.endsWith("\n") ? "\n" : "";
                const texto = `${separador}${nome} — `;
                if (campoAnotacao.value.length + texto.length > campoAnotacao.maxLength) {
                    status.hidden = false;
                    status.textContent = "A anotação atingiu o limite de caracteres.";
                    return;
                }
                campoAnotacao.value += texto;
                campoAnotacao.focus();
                campoAnotacao.setSelectionRange(campoAnotacao.value.length, campoAnotacao.value.length);
            });
            lista.appendChild(botao);
        });
    } catch (erro) {
        status.textContent = "Não foi possível carregar as matérias. Feche e abra o dia para tentar novamente.";
    }
}

async function carregarCalendario() {
    const versao = ++atualizacaoCalendario;
    try {
        const mesesVisiveis = [-1, 0, 1].map(deslocamento => {
            const data = new Date(dataCalendario.getFullYear(), dataCalendario.getMonth() + deslocamento, 1);
            return chaveData(data).slice(0, 7);
        });
        const respostas = await Promise.all([
            fetch("/api/calendario-anotacoes"),
            ...mesesVisiveis.map(mes => fetch(`/api/calendario-estudos?mes=${mes}`))
        ]);
        if (respostas.some(resposta => !resposta.ok)) throw new Error("Falha ao carregar calendário");
        const [novasAnotacoes, ...listas] = await Promise.all(respostas.map(resposta => resposta.json()));
        if (versao !== atualizacaoCalendario) return;
        anotacoes = novasAnotacoes;
        sessoesPorDia = {};
        const vistos = new Set();
        listas.flat().forEach(sessao => {
            if (vistos.has(sessao.id)) return;
            vistos.add(sessao.id);
            const data = new Date(sessao.criado_em.replace(" ", "T") + "Z");
            if (Number.isNaN(data.getTime())) return;
            const chave = chaveData(data);
            (sessoesPorDia[chave] ||= []).push(sessao);
        });
        gerarCalendario();

    } catch (erro) {
        console.error("Erro ao carregar calendário:", erro);
        if (versao === atualizacaoCalendario) document.getElementById("erro_calendario").hidden = false;
        return;
    }
    document.getElementById("erro_calendario").hidden = true;
}

document.getElementById("fechar_dia").addEventListener("click", () => dialogoDia.close());
document.getElementById("form_dia").addEventListener("submit", async evento => {
    evento.preventDefault();
    const botao = evento.currentTarget.querySelector('[type="submit"]');
    botao.disabled = true;
    erroDia.hidden = true;
    try {
        const resposta = await fetch(`/api/calendario-anotacoes/${diaSelecionado}`, {
            method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ texto: campoAnotacao.value })
        });
        if (!resposta.ok) throw new Error("Falha ao salvar anotação");
        const dados = await resposta.json();
        if (dados.texto) anotacoes[diaSelecionado] = dados.texto;
        else delete anotacoes[diaSelecionado];
        dialogoDia.close();
        gerarCalendario();
    } catch (erro) {
        erroDia.textContent = "Não foi possível salvar. Tente novamente.";
        erroDia.hidden = false;
    } finally { botao.disabled = false; }
});
document.addEventListener("sessoes-atualizadas", carregarCalendario);


// =========================
// CRIAR UM DIA
// =========================

function criarDia(data) {

    const elemento = document.createElement("button");
    elemento.type = "button";

    elemento.classList.add("dia-premium");

    const hoje = new Date();

    if (
        data.getDate() === hoje.getDate() &&
        data.getMonth() === hoje.getMonth() &&
        data.getFullYear() === hoje.getFullYear()
    ) {
        elemento.classList.add("hoje");
    }


    const numero = document.createElement("span");

    numero.classList.add("numero-dia-premium");

    numero.textContent = data.getDate();

    elemento.appendChild(numero);


    const chave = chaveData(data);
    const registros = sessoesPorDia[chave] || [];
    elemento.setAttribute("aria-label", `${data.toLocaleDateString("pt-BR", { dateStyle: "full" })}${registros.length ? `, ${registros.length} sessão(ões)` : ""}${anotacoes[chave] ? ", com anotação" : ""}`);
    elemento.addEventListener("click", () => {
        diaSelecionado = chave;
        document.getElementById("titulo_dia").textContent = data.toLocaleDateString("pt-BR", { day: "numeric", month: "long", year: "numeric" });
        campoAnotacao.value = anotacoes[chave] || "";
        carregarMateriasCalendario();
        erroDia.hidden = true;
        const lista = document.getElementById("sessoes_do_dia");
        lista.replaceChildren();
        if (registros.length) {
            const titulo = document.createElement("strong");
            titulo.textContent = "Sessões registradas";
            lista.appendChild(titulo);
            const ul = document.createElement("ul");
            registros.forEach(registro => {
                const item = document.createElement("li");
                item.textContent = `${registro.materia} — ${registro.assunto}`;
                ul.appendChild(item);
            });
            lista.appendChild(ul);
        }
        dialogoDia.showModal();
    });

    if (registros.length || anotacoes[chave]) {
        const resumo = document.createElement("span");
        resumo.className = "dia-resumo";
        resumo.textContent = registros.length ? registros.map(registro => registro.materia).join(", ") : anotacoes[chave].split("\n")[0];
        elemento.appendChild(resumo);
    }


    if (registros.length || anotacoes[chave]) {

        const caixaEventos =
            document.createElement("div");

        caixaEventos.classList.add("eventos-dia");


        [registros.length && "estudo", anotacoes[chave] && "revisao"].filter(Boolean).forEach(function(tipo) {

            const ponto =
                document.createElement("span");

            ponto.classList.add(
                "evento-ponto",
                tipo
            );

            caixaEventos.appendChild(ponto);

        });


        elemento.appendChild(caixaEventos);
    }


    return elemento;
}


// =========================
// CALENDÁRIO MENSAL
// =========================

function gerarMes() {

    diasCalendario.innerHTML = "";

    const ano = dataCalendario.getFullYear();
    const mes = dataCalendario.getMonth();

    tituloMesAno.textContent =
        `${meses[mes]} ${ano}`;

    const primeiroDia =
        new Date(ano, mes, 1).getDay();

    const totalDias =
        new Date(ano, mes + 1, 0).getDate();


    for (let i = 0; i < primeiroDia; i++) {

        const vazio =
            document.createElement("div");

        vazio.classList.add(
            "dia-premium",
            "vazio"
        );

        diasCalendario.appendChild(vazio);
    }


    for (let dia = 1; dia <= totalDias; dia++) {

        const data =
            new Date(ano, mes, dia);

        diasCalendario.appendChild(
            criarDia(data)
        );
    }
}


// =========================
// CALENDÁRIO SEMANAL
// =========================

function gerarSemana() {

    diasCalendario.innerHTML = "";

    const dataInicio =
        new Date(dataCalendario);

    const diaSemana =
        dataInicio.getDay();


    // Vai para o domingo da semana atual
    dataInicio.setDate(
        dataInicio.getDate() - diaSemana
    );


    const dataFim =
        new Date(dataInicio);

    dataFim.setDate(
        dataInicio.getDate() + 6
    );


    // título
    if (
        dataInicio.getMonth() ===
        dataFim.getMonth()
    ) {

        tituloMesAno.textContent =
            `${dataInicio.getDate()} - ${dataFim.getDate()} de ${meses[dataFim.getMonth()]} ${dataFim.getFullYear()}`;

    } else {

        tituloMesAno.textContent =
            `${dataInicio.getDate()} ${meses[dataInicio.getMonth()]} - ${dataFim.getDate()} ${meses[dataFim.getMonth()]}`;

    }


    for (let i = 0; i < 7; i++) {

        const data =
            new Date(dataInicio);

        data.setDate(
            dataInicio.getDate() + i
        );

        diasCalendario.appendChild(
            criarDia(data)
        );
    }
}


// =========================
// ATUALIZAR
// =========================

function gerarCalendario() {

    if (modoSemana) {

        gerarSemana();

    } else {

        gerarMes();

    }
}


// =========================
// SETA PARA DIMINUIR
// =========================

btnToggle.addEventListener(
    "click",
    function() {

        modoSemana =
            !modoSemana;

        calendario.classList.toggle(
            "modo-semana",
            modoSemana
        );


        if (modoSemana) {

            btnToggle.title =
                "Mostrar calendário mensal";

            btnToggle.setAttribute("aria-label", "Mostrar calendário mensal");
            btnToggle.setAttribute("aria-expanded", "false");

        } else {

            btnToggle.title =
                "Mostrar somente a semana";

            btnToggle.setAttribute("aria-label", "Mostrar somente a semana");
            btnToggle.setAttribute("aria-expanded", "true");

        }


        gerarCalendario();
        if (!modoSemana) {
            calendario.scrollIntoView({
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
                block: "center"
            });
        }

    }
);


// =========================
// =========================
// AVANÇAR
// =========================

btnAnterior.addEventListener("click", function () {

    if (modoSemana) {

        dataCalendario.setDate(dataCalendario.getDate() - 7);

    } else {

        dataCalendario.setDate(1);
        dataCalendario.setMonth(dataCalendario.getMonth() - 1);

    }

    gerarCalendario();
    carregarCalendario();

});


// =========================
// AVANÇAR
// =========================

btnProximo.addEventListener("click", function () {

    if (modoSemana) {

        dataCalendario.setDate(dataCalendario.getDate() + 7);

    } else {

        dataCalendario.setDate(1);
        dataCalendario.setMonth(dataCalendario.getMonth() + 1);

    }

    gerarCalendario();
    carregarCalendario();

});

gerarCalendario();
carregarCalendario();
    // ===============================
    // MENSAGEM DO DIA
    // ===============================

    const frases = [

        {
            texto: "A constância transforma pequenos esforços em grandes resultados.",
            categoria: "Constância"
        },

        {
            texto: "Você não precisa estar motivado todos os dias. Precisa continuar.",
            categoria: "Disciplina"
        },

        {
            texto: "Concentre sua energia no que você consegue fazer hoje.",
            categoria: "Foco"
        },

        {
            texto: "Um erro mostra exatamente onde o próximo aprendizado deve começar.",
            categoria: "Evolução"
        },

        {
            texto: "Uma tentativa difícil ainda é uma tentativa que faz você avançar.",
            categoria: "Persistência"
        },

        {
            texto: "Não conte apenas as horas estudadas. Observe o quanto você evoluiu.",
            categoria: "Evolução"
        }

    ];


    function carregarFraseDoDia() {

        const elementoFrase =
            document.getElementById("frase_do_dia");

        const elementoCategoria =
            document.getElementById("categoria_frase");

        if (!elementoFrase || !elementoCategoria) {
            return;
        }

        const hoje = new Date();

        const dia = hoje.getDate();

        const indice =
            dia % frases.length;

        const frase =
            frases[indice];

        elementoFrase.textContent =
            `“${frase.texto}”`;

        elementoCategoria.textContent =
            frase.categoria;
    }


    carregarFraseDoDia();



});
