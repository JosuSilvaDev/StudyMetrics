// =========================
// ELEMENTOS DA PÁGINA
// =========================
const form = document.getElementById("form_erro");
const avisoSalvo = document.getElementById("aviso_salvo");
const confirmacaoSalvo = document.getElementById("confirmacao_salvo");
const tipoQuestao = document.getElementById("tipo_questao");
const enunciado = document.getElementById("questao");
const rotuloEnunciado = document.getElementById("rotulo_enunciado");
const camposMultiplaEscolha = document.getElementById("campos_multipla_escolha");
const gabaritoCertoErrado = document.getElementById("gabarito_ce");
const campoAlternativas = document.getElementById("alternativas_colar");
const gabaritoMultiplaEscolha = document.getElementById("gabarito_mc");
const avisoGabarito = document.getElementById("aviso_gabarito_mc");
const botaoSalvar = form.querySelector('button[type="submit"]');
const selectMateria = document.getElementById("disciplina");
const buscaMateria = document.getElementById("busca_disciplina");
const listaMaterias = document.getElementById("lista_disciplinas");
const listaAssuntos = document.getElementById("lista_assuntos");
const campoAssunto = document.getElementById("assunto");
const corpoTabela = document.getElementById("tabela_erros");
const listaMotivos = document.getElementById("lista_motivos");
const botoesFiltro = document.querySelectorAll(".filtros-erros .filtro");
const buscaErros = document.getElementById("busca_erros");
const limparBuscaErros = document.getElementById("limpar_busca_erros");
const paginacaoErros = document.getElementById("paginacao_erros");
const contagemErros = document.getElementById("contagem_erros");

// Nome e ícone de cada motivo (os mesmos valores do formulário)
const MOTIVOS = {
    banco_questoes: { nome: "Banco de Questões", icone: "bi-journal-text" },
    nao_sabia:     { nome: "Não sabia",       icone: "bi-question-circle" },
    esqueci:       { nome: "Esqueci",         icone: "bi-clock-history" },
    interpretacao: { nome: "Interpretação",   icone: "bi-chat-left-text" },
    desatencao:    { nome: "Desatenção",      icone: "bi-eye" },
    confusao:      { nome: "Confusão",        icone: "bi-shuffle" },
    calculo:       { nome: "Erro de cálculo", icone: "bi-calculator" },
    chute:         { nome: "Chute",           icone: "bi-dice-5" }
};

let materias = [];
let erros = [];
let filtroAtual = "todos";
let paginaErros = 1;
const errosPorPagina = 10;

// Evita que um texto digitado vire código HTML
function escapar(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
}

function infoMotivo(chave) {
    return MOTIVOS[chave] || { nome: chave, icone: "bi-question-circle" };
}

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

let assuntosDisponiveis = [];
let assuntoAtivo = -1;
let materiaAtiva = -1;

function fecharSugestoesMateria() {
    listaMaterias.hidden = true;
    buscaMateria.setAttribute("aria-expanded", "false");
    buscaMateria.removeAttribute("aria-activedescendant");
    materiaAtiva = -1;
}

function mostrarSugestoesMateria() {
    const busca = buscaMateria.value.trim().toLocaleLowerCase("pt-BR");
    const nomes = [...new Set(materias.map(m => m.nome).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b, "pt-BR"))
        .filter(nome => nome.toLocaleLowerCase("pt-BR").includes(busca));
    listaMaterias.replaceChildren();
    materiaAtiva = -1;
    buscaMateria.removeAttribute("aria-activedescendant");
    nomes.forEach((nome, indice) => {
        const opcao = document.createElement("div");
        opcao.id = `sugestao_materia_${indice}`;
        opcao.setAttribute("role", "option");
        opcao.setAttribute("aria-selected", "false");
        opcao.textContent = nome;
        opcao.addEventListener("mousedown", evento => evento.preventDefault());
        opcao.addEventListener("click", () => escolherMateria(nome));
        listaMaterias.append(opcao);
    });
    listaMaterias.hidden = nomes.length === 0;
    buscaMateria.setAttribute("aria-expanded", String(nomes.length > 0));
}

function escolherMateria(nome) {
    buscaMateria.value = nome;
    buscaMateria.setCustomValidity("");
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
    if (evento.key === "Escape") {
        fecharSugestoesMateria();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
        if (listaMaterias.hidden) mostrarSugestoesMateria();
        const opcoes = [...listaMaterias.children];
        if (!opcoes.length) return;
        evento.preventDefault();
        if (materiaAtiva >= 0) opcoes[materiaAtiva].setAttribute("aria-selected", "false");
        materiaAtiva = evento.key === "ArrowDown" ? (materiaAtiva + 1) % opcoes.length : (materiaAtiva <= 0 ? opcoes.length - 1 : materiaAtiva - 1);
        const opcao = opcoes[materiaAtiva];
        opcao.setAttribute("aria-selected", "true");
        buscaMateria.setAttribute("aria-activedescendant", opcao.id);
        opcao.scrollIntoView({ block: "nearest" });
    } else if (evento.key === "Enter" && !listaMaterias.hidden && materiaAtiva >= 0) {
        evento.preventDefault();
        escolherMateria(listaMaterias.children[materiaAtiva].textContent);
    }
});

function fecharSugestoesAssunto() {
    listaAssuntos.hidden = true;
    campoAssunto.setAttribute("aria-expanded", "false");
    campoAssunto.removeAttribute("aria-activedescendant");
    assuntoAtivo = -1;
}

function mostrarSugestoesAssunto() {
    const busca = campoAssunto.value.trim().toLocaleLowerCase("pt-BR");
    const sugestoes = assuntosDisponiveis.filter(assunto => assunto.toLocaleLowerCase("pt-BR").includes(busca));
    listaAssuntos.replaceChildren();
    assuntoAtivo = -1;
    campoAssunto.removeAttribute("aria-activedescendant");
    sugestoes.forEach((assunto, indice) => {
        const opcao = document.createElement("div");
        opcao.id = `sugestao_assunto_${indice}`;
        opcao.setAttribute("role", "option");
        opcao.setAttribute("aria-selected", "false");
        opcao.textContent = assunto;
        opcao.addEventListener("mousedown", evento => evento.preventDefault());
        opcao.addEventListener("click", () => escolherAssunto(opcao));
        listaAssuntos.append(opcao);
    });
    listaAssuntos.hidden = sugestoes.length === 0;
    campoAssunto.setAttribute("aria-expanded", String(sugestoes.length > 0));
}

function escolherAssunto(opcao) {
    campoAssunto.value = opcao.textContent;
    campoAssunto.dispatchEvent(new Event("input", { bubbles: true }));
    fecharSugestoesAssunto();
    campoAssunto.focus();
}

selectMateria.addEventListener("change", function () {
    assuntosDisponiveis = [...new Set(
        materias
            .filter(m => m.nome === selectMateria.value)
            .map(m => m.assunto)
            .filter(assunto => typeof assunto === "string" && assunto.trim())
    )].sort((a, b) => a.localeCompare(b, "pt-BR"));
    fecharSugestoesAssunto();
});

campoAssunto.addEventListener("focus", mostrarSugestoesAssunto);
campoAssunto.addEventListener("input", mostrarSugestoesAssunto);
campoAssunto.addEventListener("blur", fecharSugestoesAssunto);
campoAssunto.addEventListener("keydown", evento => {
    if (evento.key === "Escape") {
        fecharSugestoesAssunto();
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
        if (listaAssuntos.hidden) mostrarSugestoesAssunto();
        const opcoes = [...listaAssuntos.children];
        if (!opcoes.length) return;
        evento.preventDefault();
        if (assuntoAtivo >= 0) opcoes[assuntoAtivo].setAttribute("aria-selected", "false");
        assuntoAtivo = evento.key === "ArrowDown"
            ? (assuntoAtivo + 1) % opcoes.length
            : (assuntoAtivo <= 0 ? opcoes.length - 1 : assuntoAtivo - 1);
        const opcao = opcoes[assuntoAtivo];
        opcao.setAttribute("aria-selected", "true");
        campoAssunto.setAttribute("aria-activedescendant", opcao.id);
        opcao.scrollIntoView({ block: "nearest" });
    } else if (evento.key === "Enter" && !listaAssuntos.hidden && assuntoAtivo >= 0) {
        evento.preventDefault();
        escolherAssunto(listaAssuntos.children[assuntoAtivo]);
    }
});

// =========================
// TELA
// =========================
function formatarData(criadoEm) {
    // O banco guarda a hora em UTC; aqui vira a data local
    return new Date(criadoEm.replace(" ", "T") + "Z")
        .toLocaleDateString("pt-BR");
}

function desenharTabela() {
    const busca = buscaErros.value.trim().toLocaleLowerCase("pt-BR");
    const lista = erros.filter(e =>
        (filtroAtual !== "revisar" || e.para_revisar === 1) &&
        [e.materia, e.assunto, e.questao].some(valor => (valor || "").toLocaleLowerCase("pt-BR").includes(busca))
    );
    const totalPaginas = Math.ceil(lista.length / errosPorPagina);
    paginaErros = Math.min(paginaErros, Math.max(1, totalPaginas));
    const inicio = (paginaErros - 1) * errosPorPagina;
    const pagina = lista.slice(inicio, inicio + errosPorPagina);
    contagemErros.textContent = lista.length
        ? `Mostrando ${inicio + 1}–${inicio + pagina.length} de ${lista.length} questões.`
        : "Nenhuma questão encontrada.";
    desenharPaginacaoErros(totalPaginas);

    if (lista.length === 0) {
        corpoTabela.innerHTML =
            '<tr><td colspan="5">Nenhum erro encontrado.</td></tr>';
        return;
    }

    corpoTabela.innerHTML = pagina.map(function (e) {
        const motivo = infoMotivo(e.motivo);

        const revisar = e.para_revisar === 1
            ? '<span class="badge-revisao"><i class="bi bi-arrow-repeat"></i> Sim</span>'
            : '<span class="badge-nao">Não</span>';

        return `
            <tr>
                <td>${formatarData(e.criado_em)}</td>
                <td>${escapar(e.materia)}</td>
                <td>${escapar(e.assunto)}
                    <details><summary>Ver questão</summary>
                        <p>${escapar(e.questao)}</p>
                        ${e.alternativas ? Object.entries(JSON.parse(e.alternativas)).map(([letra, texto]) => `<p class="texto-alternativa">${escapar(letra)}) ${escapar(texto)}</p>`).join('') : ''}
                        ${e.resposta_marcada ? `<p>Resposta marcada: ${escapar(e.resposta_marcada)}</p>` : ''}
                        <p>${escapar(e.observacao)}</p>
                    </details>
                </td>
                <td>
                    <span class="badge-motivo">
                        <i class="bi ${motivo.icone}" aria-hidden="true"></i>
                        ${motivo.nome}
                    </span>
                </td>
                <td>${revisar}</td>
            </tr>`;
    }).join("");
}

function desenharPaginacaoErros(totalPaginas) {
    paginacaoErros.replaceChildren();
    if (totalPaginas <= 1) return;
    const numeros = new Set([1, totalPaginas]);
    for (let numero = Math.max(1, paginaErros - 2); numero <= Math.min(totalPaginas, paginaErros + 2); numero++) numeros.add(numero);
    let anterior = 0;
    for (const numero of [...numeros].sort((a, b) => a - b)) {
        if (numero > anterior + 1) {
            const reticencias = document.createElement("span");
            reticencias.textContent = "…";
            reticencias.setAttribute("aria-hidden", "true");
            paginacaoErros.append(reticencias);
        }
        const botao = document.createElement("button");
        botao.type = "button";
        botao.textContent = numero;
        botao.setAttribute("aria-label", `Página ${numero}`);
        if (numero === paginaErros) botao.setAttribute("aria-current", "page");
        botao.addEventListener("click", () => {
            paginaErros = numero;
            desenharTabela();
            paginacaoErros.querySelector('[aria-current="page"]')?.focus();
        });
        paginacaoErros.append(botao);
        anterior = numero;
    }
}

function desenharResumo() {
    // Conta quantos erros existem por motivo
    const contagem = {};

    erros.forEach(function (e) {
        contagem[e.motivo] = (contagem[e.motivo] || 0) + 1;
    });

    const ordenados = Object.entries(contagem).sort((a, b) => b[1] - a[1]);

    // Cartões do topo
    document.getElementById("total_erros").textContent = erros.length;
    document.getElementById("total_revisoes").textContent =
        erros.filter(e => e.para_revisar === 1).length;
    document.getElementById("motivo_principal").textContent =
        ordenados.length > 0 ? infoMotivo(ordenados[0][0]).nome : "-";

    // Barras dos motivos mais frequentes
    if (ordenados.length === 0) {
        listaMotivos.innerHTML = "<p>Nenhum erro registrado ainda.</p>";
        return;
    }

    listaMotivos.innerHTML = ordenados.map(function (item) {
        const motivo = infoMotivo(item[0]);
        const percentual = Math.round((item[1] / erros.length) * 100);
        const quantidade = `${item[1]} ${item[1] === 1 ? "questão" : "questões"}`;

        return `
            <div class="linha-motivo">
                <div class="barra" aria-hidden="true">
                    <div class="barra-coluna" style="height:${(item[1] / ordenados[0][1]) * 100}%">
                        <span class="barra-quantidade">${item[1]}</span>
                    </div>
                </div>
                <div class="motivo-info">
                    <span class="motivo-nome">${escapar(motivo.nome)}</span>
                    <span class="motivo-valores">${quantidade} · ${percentual}%</span>
                </div>
            </div>`;
    }).join("");
}

async function carregarErros() {
    try {
        const resposta = await fetch("/api/erros");
        erros = await resposta.json();
        desenharTabela();
        desenharResumo();
    } catch (erro) {
        console.error("Erro ao carregar erros:", erro);
    }
}

// =========================
// FILTROS
// =========================
botoesFiltro.forEach(function (botao) {
    botao.addEventListener("click", function () {
        filtroAtual = botao.dataset.filtro;
        paginaErros = 1;

        botoesFiltro.forEach(b => b.classList.remove("ativo"));
        botao.classList.add("ativo");

        desenharTabela();
    });
});
buscaErros.addEventListener("input", () => {
    limparBuscaErros.hidden = !buscaErros.value;
    paginaErros = 1;
    desenharTabela();
});
limparBuscaErros.addEventListener("click", () => {
    buscaErros.value = "";
    buscaErros.dispatchEvent(new Event("input", { bubbles: true }));
    buscaErros.focus();
});


// =========================
// TIPO DE QUESTÃO E GABARITO
// =========================
function atualizarTipo() {
    const tipo = tipoQuestao.querySelector("input:checked")?.value;
    const multiplaEscolha = tipo === "mc";
    const certoErrado = tipo === "ce";

    form.hidden = !tipo;
    camposMultiplaEscolha.hidden = camposMultiplaEscolha.disabled = !multiplaEscolha;
    gabaritoCertoErrado.hidden = gabaritoCertoErrado.disabled = !certoErrado;

    rotuloEnunciado.textContent = certoErrado ? "Afirmação para julgar" : "Enunciado da questão";
    enunciado.placeholder = certoErrado
        ? "Cole aqui a afirmação de Certo ou Errado..."
        : "Cole aqui o enunciado da questão...";
}

function separarAlternativas(texto) {
    // Também aceita marcadores separados do texto e várias opções na mesma linha.
    const linhas = texto.replace(/\r\n?/g, "\n")
        .replace(/[^\S\n]+(?=\(?[A-Ea-e][).:\-][ \t]+)/g, "\n")
        .split("\n");
    const alternativas = new Map();
    let letraAtual;

    for (const linha of linhas) {
        const item = linha.match(/^\s*\(?([A-Ea-e])[).:\-]\s*(.*)$/)
            || linha.match(/^\s*([A-E])\s*$/);
        if (item) {
            letraAtual = item[1].toUpperCase();
            if (alternativas.has(letraAtual)) {
                return { erro: `A alternativa ${letraAtual} está duplicada. Corrija a letra repetida.` };
            }
            alternativas.set(letraAtual, (item[2] || "").trim());
        } else if (letraAtual && linha.trim()) {
            const anterior = alternativas.get(letraAtual);
            alternativas.set(letraAtual, anterior ? anterior + "\n" + linha.trim() : linha.trim());
        }
    }

    for (const [letra, conteudo] of alternativas) {
        if (!conteudo.trim()) {
            return { erro: `A alternativa ${letra} está sem texto. Preencha essa alternativa.` };
        }
    }
    if (alternativas.size < 2 || alternativas.size > 5) {
        return { erro: "Informe de duas a cinco alternativas com letras diferentes de A a E." };
    }
    return { alternativas: Object.fromEntries(alternativas) };
}

function limparGabaritoMultiplaEscolha() {
    gabaritoMultiplaEscolha.replaceChildren();
    avisoGabarito.hidden = false;
    campoAlternativas.setCustomValidity("");
}

function mostrarGabaritoMultiplaEscolha(resultado, informarErro = false) {
    const selecionada = gabaritoMultiplaEscolha.querySelector('input:checked')?.value;
    limparGabaritoMultiplaEscolha();

    if (resultado.erro) {
        if (campoAlternativas.value.trim()) campoAlternativas.setCustomValidity(resultado.erro);
        if (informarErro) campoAlternativas.reportValidity();
        return;
    }

    for (const letra of Object.keys(resultado.alternativas)) {
        const opcao = document.createElement("label");
        opcao.className = "gabarito-opcao";
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "gabarito_mc";
        radio.value = letra;
        radio.required = true;
        radio.checked = letra === selecionada;
        const marcador = document.createElement("span");
        marcador.textContent = letra;
        opcao.append(radio, marcador);
        gabaritoMultiplaEscolha.append(opcao);
    }
    avisoGabarito.hidden = true;
}

tipoQuestao.addEventListener("change", atualizarTipo);
document.getElementById("fechar_confirmacao_salvo").addEventListener("click", () => confirmacaoSalvo.close());
avisoSalvo.addEventListener("transitionend", evento => {
    if (evento.propertyName === "height" && confirmacaoSalvo.open) avisoSalvo.style.height = "auto";
});
campoAlternativas.addEventListener("input", () => {
    mostrarGabaritoMultiplaEscolha(separarAlternativas(campoAlternativas.value));
});

// =========================
// SALVAR ERRO
// =========================
form.addEventListener("submit", async function (evento) {
    evento.preventDefault();

    const tipoEscolhido = tipoQuestao.querySelector("input:checked");
    if (!tipoEscolhido || botaoSalvar.disabled) return;

    const tipo = tipoEscolhido.value;
    const resultadoAlternativas = tipo === "mc" ? separarAlternativas(campoAlternativas.value) : null;
    if (resultadoAlternativas?.erro) {
        mostrarGabaritoMultiplaEscolha(resultadoAlternativas, true);
        return;
    }

    const nomeGabarito = tipo === "mc" ? "gabarito_mc" : "gabarito_ce";
    const campos = new FormData(form);
    const dados = {
        tipo,
        alternativas: resultadoAlternativas?.alternativas || {},
        questao: enunciado.value,
        materia: campos.get("disciplina"),
        assunto: campos.get("assunto"),
        motivo: campos.get("motivo_erro"),
        resposta_correta: campos.get(nomeGabarito),
        observacao: campos.get("observacao"),
        para_revisar: campos.has("adicionar_revisao")
    };

    botaoSalvar.disabled = true;
    try {
        const resposta = await fetch("/api/erros", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(dados)
        });
        const resultado = await resposta.json();

        if (!resposta.ok) {
            window.StudyMetricsErros?.mostrarFormulario(form, resultado.erro || 'Não foi possível salvar o erro. Tente novamente.');
            return;
        }

        form.reset();
        buscaMateria.setCustomValidity("");
        fecharSugestoesMateria();
        tipoQuestao.querySelectorAll("input").forEach(opcao => { opcao.checked = false; });
        listaAssuntos.replaceChildren();
        assuntosDisponiveis = [];
        fecharSugestoesAssunto();
        limparGabaritoMultiplaEscolha();
        atualizarTipo();

        confirmacaoSalvo.showModal();
        avisoSalvo.style.transition = "none";
        avisoSalvo.style.width = "100%";
        avisoSalvo.style.height = "auto";
        const altura = avisoSalvo.scrollHeight;
        avisoSalvo.style.width = "0px";
        avisoSalvo.style.height = "0px";
        avisoSalvo.getBoundingClientRect();
        avisoSalvo.style.transition = "";
        requestAnimationFrame(() => {
            if (!confirmacaoSalvo.open) return;
            avisoSalvo.style.width = "100%";
            avisoSalvo.style.height = `${altura}px`;
            if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) avisoSalvo.style.height = "auto";
        });
        await carregarErros();
    } catch (erro) {
        window.StudyMetricsErros?.mostrarFormulario(form, 'Não foi possível salvar o erro. Verifique sua conexão e tente novamente.');
    } finally {
        botaoSalvar.disabled = false;
    }
});

atualizarTipo();
carregarMaterias();
carregarErros();
