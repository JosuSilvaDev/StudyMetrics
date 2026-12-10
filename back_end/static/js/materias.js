const form = document.getElementById("formMateria");
const botaoSalvar = form.querySelector('button[type="submit"]');
const corpoTabela = document.getElementById("listaMaterias");
const campoPesquisa = document.getElementById("pesquisarMateria");
const filtroDificuldade = document.getElementById("filtroDificuldade");
const filtroPrioridade = document.getElementById("filtroPrioridade");

const nomesDificuldade = { dificil: "Difícil", medio: "Médio", facil: "Fácil" };
const nomesPrioridade = { alta: "Alta", media: "Média", baixa: "Baixa" };

const TEXTO_SALVAR = '<i class="bi bi-check-lg"></i> Salvar matéria';
const TEXTO_ATUALIZAR = '<i class="bi bi-check-lg"></i> Atualizar matéria';

let materias = [];
let editandoId = null;
let paginaMaterias = 1;
const materiasPorPagina = 10;
const paginacaoMaterias = document.getElementById('paginacao-materias');
const dificuldadeBarra = document.querySelector('.lista-dificuldade.t-tabs');
const dificuldadePill = dificuldadeBarra.querySelector('.t-tabs-pill');

function atualizarDificuldade(animar = true) {
    const selecionado = dificuldadeBarra.querySelector('input:checked');
    const opcao = selecionado?.closest('.t-tab');
    if (!opcao) {
        dificuldadePill.style.opacity = '0';
        return;
    }
    if (!animar) dificuldadePill.style.transition = 'none';
    dificuldadePill.style.width = `${opcao.offsetWidth}px`;
    dificuldadePill.style.transform = `translateX(${opcao.offsetLeft}px)`;
    dificuldadePill.style.opacity = '1';
    if (!animar) {
        void dificuldadePill.offsetWidth;
        dificuldadePill.style.transition = '';
    }
}
dificuldadeBarra.addEventListener('change', () => atualizarDificuldade());
window.addEventListener('resize', () => atualizarDificuldade(false));
if (window.ResizeObserver) new ResizeObserver(() => atualizarDificuldade(false)).observe(dificuldadeBarra);
atualizarDificuldade(false);
const prioridadeSelect = document.getElementById('prioridade');
const prioridadeSlider = document.getElementById('prioridade-slider');
const niveisPrioridade = [
    {valor:'baixa', rotulo:'Baixa'}, {valor:'media', rotulo:'Média'}, {valor:'alta', rotulo:'Alta'}
];
let indicePrioridade = 1;
let arrastandoPrioridade = false;
let timerPrioridade;

function pintarPrioridade(proporcao) {
    const tamanho = prioridadeSlider.getBoundingClientRect().width;
    const tamanhoIndicador = parseFloat(getComputedStyle(prioridadeSlider).getPropertyValue('--mslider-thumb')) || 32;
    const percurso = Math.max(0, tamanho - tamanhoIndicador);
    const posicao = percurso * proporcao;
    prioridadeSlider.style.setProperty('--x', `${posicao}px`);
    prioridadeSlider.style.setProperty('--cut', `${tamanho ? 100 - ((posicao + tamanhoIndicador / 2) / tamanho) * 100 : 100}%`);
    prioridadeSlider.classList.toggle('is-min', proporcao === 0);
}
function definirPrioridade(indice) {
    indicePrioridade = Math.max(0, Math.min(niveisPrioridade.length - 1, indice));
    const nivel = niveisPrioridade[indicePrioridade];
    prioridadeSelect.value = nivel.valor;
    prioridadeSlider.setAttribute('aria-valuenow', String(indicePrioridade + 1));
    prioridadeSlider.setAttribute('aria-valuetext', nivel.rotulo);
    document.getElementById('prioridade-atual').textContent = nivel.rotulo;
    pintarPrioridade(indicePrioridade / (niveisPrioridade.length - 1));
}
function sincronizarControlePrioridade() {
    const indice = niveisPrioridade.findIndex(nivel => nivel.valor === prioridadeSelect.value);
    definirPrioridade(indice < 0 ? 1 : indice);
}
function proporcaoPrioridade(evento) {
    const area = prioridadeSlider.getBoundingClientRect();
    const indicador = parseFloat(getComputedStyle(prioridadeSlider).getPropertyValue('--mslider-thumb')) || 32;
    const percurso = Math.max(1, area.width - indicador);
    return Math.max(0, Math.min(1, (evento.clientX - area.left - indicador / 2) / percurso));
}
function concluirPrioridade(indice) {
    clearTimeout(timerPrioridade);
    prioridadeSlider.classList.remove('is-grabbed');
    prioridadeSlider.classList.add('is-snapping');
    definirPrioridade(indice);
    const duracao = getComputedStyle(prioridadeSlider).getPropertyValue('--mslider-snap').trim();
    const ms = duracao.endsWith('ms') ? parseFloat(duracao) : parseFloat(duracao) * 1000;
    timerPrioridade = setTimeout(() => prioridadeSlider.classList.remove('is-snapping'), Number.isFinite(ms) ? ms + 40 : 420);
}
prioridadeSlider.addEventListener('pointerdown', evento => {
    if (evento.button !== 0) return;
    arrastandoPrioridade = true;
    clearTimeout(timerPrioridade);
    prioridadeSlider.classList.remove('is-snapping');
    prioridadeSlider.classList.add('is-grabbed');
    prioridadeSlider.setPointerCapture(evento.pointerId);
    pintarPrioridade(proporcaoPrioridade(evento));
});
prioridadeSlider.addEventListener('pointermove', evento => {
    if (arrastandoPrioridade) pintarPrioridade(proporcaoPrioridade(evento));
});
prioridadeSlider.addEventListener('pointerup', evento => {
    if (!arrastandoPrioridade) return;
    arrastandoPrioridade = false;
    concluirPrioridade(Math.round(proporcaoPrioridade(evento) * 2));
});
prioridadeSlider.addEventListener('pointercancel', () => {
    if (!arrastandoPrioridade) return;
    arrastandoPrioridade = false;
    concluirPrioridade(indicePrioridade);
});
prioridadeSlider.addEventListener('keydown', evento => {
    let proximo = indicePrioridade;
    if (evento.key === 'ArrowRight' || evento.key === 'ArrowUp') proximo++;
    else if (evento.key === 'ArrowLeft' || evento.key === 'ArrowDown') proximo--;
    else if (evento.key === 'Home') proximo = 0;
    else if (evento.key === 'End') proximo = 2;
    else return;
    evento.preventDefault();
    concluirPrioridade(proximo);
});
document.getElementById('prioridade-rotulo').addEventListener('click', evento => {
    evento.preventDefault();
    prioridadeSlider.focus();
});
document.getElementById('prioridade-controle').hidden = false;
prioridadeSelect.style.display = 'none';
sincronizarControlePrioridade();
window.addEventListener('resize', () => pintarPrioridade(indicePrioridade / 2));
if (window.ResizeObserver) new ResizeObserver(() => pintarPrioridade(indicePrioridade / 2)).observe(prioridadeSlider);
let timerNotificacaoMateria;
function mostrarSucessoMateria(mensagem) {
    const notificacao = document.getElementById('notificacao-materia');
    const conteudo = notificacao.querySelector('.notificacao-materia-conteudo');
    const icone = notificacao.querySelector('.t-success-check');
    clearTimeout(timerNotificacaoMateria);
    icone.dataset.state = 'out';
    conteudo.hidden = false;
    document.getElementById('notificacao-materia-texto').textContent = mensagem;
    void icone.offsetWidth;
    icone.dataset.state = 'in';
    timerNotificacaoMateria = setTimeout(() => {
        conteudo.hidden = true;
        icone.dataset.state = 'out';
    }, 5000);
}
const dialogoMaterias = document.getElementById('dialogo-materias');
const listaDialogo = document.getElementById('dialogo-materias-lista');
const tituloDialogo = document.getElementById('dialogo-materias-titulo');
let tipoDialogo = 'todas';
let dadosDesempenho = null;
let erroDesempenho = false;

function agruparMaterias(registros = materias) {
    const grupos = new Map();
    for (const materia of registros) {
        const chave = materia.nome.trim().replace(/\s+/g, ' ').normalize('NFKD')
            .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
        if (!grupos.has(chave)) grupos.set(chave, {nome: materia.nome, assuntos: []});
        grupos.get(chave).assuntos.push(materia.assunto);
    }
    return [...grupos.values()].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

function desenharDialogoMaterias() {
    if (tipoDialogo === 'dificuldade' || tipoDialogo === 'desempenho') {
        const dificuldade = tipoDialogo === 'dificuldade';
        tituloDialogo.textContent = dificuldade ? 'Maior dificuldade' : 'Desempenho médio';
        if (!dadosDesempenho) {
            listaDialogo.innerHTML = `<p>${erroDesempenho ? 'Não foi possível carregar o desempenho. Tente novamente.' : 'Carregando desempenho...'}</p>`;
            return;
        }
        const resultados = dadosDesempenho.desempenho_materias
            .filter(item => item.aproveitamento !== null && item.questoes > 0)
            .sort((a, b) => a.aproveitamento - b.aproveitamento || a.materia.localeCompare(b.materia, 'pt-BR'));
        if (!resultados.length) {
            listaDialogo.innerHTML = '<p>Registre questões em uma sessão de estudo para acompanhar seu desempenho.</p>';
            return;
        }
        const itens = dificuldade ? resultados.filter(item => item.aproveitamento === resultados[0].aproveitamento) : resultados;
        const explicacao = dificuldade
            ? 'Matérias com menor aproveitamento nas questões das sessões registradas.'
            : `Aproveitamento geral: ${dadosDesempenho.aproveitamento}% em ${dadosDesempenho.total_questoes} questão(ões) registradas.`;
        listaDialogo.innerHTML = `<p>${escapar(explicacao)}</p><ul class="resumo-desempenho">${itens.map(item => `<li><strong>${escapar(item.materia)}</strong><span>${item.aproveitamento}% · ${item.questoes} questão(ões)</span></li>`).join('')}</ul>`;
        return;
    }
    const prioridade = tipoDialogo === 'prioridade';
    tituloDialogo.textContent = prioridade ? 'Matérias de prioridade alta' : 'Todas as matérias';
    const grupos = agruparMaterias(prioridade ? materias.filter(m => m.prioridade === 'alta') : materias);
    listaDialogo.innerHTML = grupos.length
        ? grupos.map((grupo, indice) => `<div class="materias-dialogo-item t-acc" data-open="false"><button type="button" class="materias-dialogo-abrir" aria-expanded="false" aria-controls="dialogo-assuntos-${indice}"><span>${escapar(grupo.nome)} · ${grupo.assuntos.length} assunto(s)</span><span class="t-acc-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 6.5L8 10.5L12 6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span></button><div class="t-acc-panel" id="dialogo-assuntos-${indice}" inert><div class="t-acc-panel-inner"><ul>${grupo.assuntos.map(assunto => `<li>${escapar(assunto)}</li>`).join('')}</ul></div></div></div>`).join('')
        : `<p>${prioridade ? 'Nenhum assunto com prioridade alta no seu plano.' : 'Nenhuma matéria cadastrada no seu plano.'}</p>`;
}

for (const [id, tipo] of [['abrir-todas-materias', 'todas'], ['abrir-prioridade-alta', 'prioridade'], ['abrir-maior-dificuldade', 'dificuldade'], ['abrir-desempenho-medio', 'desempenho']]) {
    document.getElementById(id).addEventListener('click', () => {
        tipoDialogo = tipo;
        desenharDialogoMaterias();
        dialogoMaterias.showModal();
        if (tipo === 'dificuldade' || tipo === 'desempenho') carregarDesempenho();
    });
}
document.getElementById('fechar-dialogo-materias').addEventListener('click', () => dialogoMaterias.close());
listaDialogo.addEventListener('click', evento => {
    const botao = evento.target.closest('.materias-dialogo-abrir');
    if (!botao) return;
    const item = botao.closest('.t-acc');
    const aberto = botao.getAttribute('aria-expanded') === 'true';
    botao.setAttribute('aria-expanded', String(!aberto));
    item.dataset.open = String(!aberto);
    item.querySelector('.t-acc-panel').inert = aberto;
});

// Evita que um texto digitado vire código HTML
function escapar(texto) {
    const div = document.createElement("div");
    div.textContent = texto ?? "";
    return div.innerHTML;
}

function desenharTabela() {
    // Filtra a lista já carregada no navegador; os totais abaixo usam a lista inteira.
    const busca = campoPesquisa.value.toLowerCase();

    const filtradas = materias.filter(function (m) {
        const texto = (m.nome + " " + m.assunto).toLowerCase();
        return texto.includes(busca)
            && (!filtroDificuldade.value || m.dificuldade === filtroDificuldade.value)
            && (!filtroPrioridade.value || m.prioridade === filtroPrioridade.value);
    });
    const pesquisaSemResultado = busca.trim() && !materias.some(m => (m.nome + ' ' + m.assunto).toLowerCase().includes(busca));
    if (pesquisaSemResultado) window.StudyMetricsErros?.mostrar(campoPesquisa, 'Nenhuma matéria ou assunto encontrado para essa pesquisa.');
    else window.StudyMetricsErros?.limpar(campoPesquisa);

    const totalPaginas = Math.ceil(filtradas.length / materiasPorPagina);
    paginaMaterias = Math.min(paginaMaterias, Math.max(1, totalPaginas));
    paginacaoMaterias.replaceChildren();
    if (totalPaginas > 1) {
        const numeros = new Set([1, totalPaginas]);
        for (let numero = Math.max(1, paginaMaterias - 2); numero <= Math.min(totalPaginas, paginaMaterias + 2); numero++) numeros.add(numero);
        let anterior = 0;
        for (const numero of [...numeros].sort((a, b) => a - b)) {
            if (numero - anterior > 1) {
                const reticencias = document.createElement('span');
                reticencias.textContent = '…';
                reticencias.setAttribute('aria-hidden', 'true');
                paginacaoMaterias.appendChild(reticencias);
            }
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.textContent = numero;
            botao.setAttribute('aria-label', `Página ${numero}`);
            if (numero === paginaMaterias) botao.setAttribute('aria-current', 'page');
            botao.addEventListener('click', () => {
                paginaMaterias = numero;
                desenharTabela();
                paginacaoMaterias.querySelector('[aria-current="page"]')?.focus();
            });
            paginacaoMaterias.appendChild(botao);
            anterior = numero;
        }
    }
    if (filtradas.length === 0) {
        corpoTabela.innerHTML =
            '<tr><td colspan="6">Nenhuma matéria encontrada.</td></tr>';
    } else {
        const inicio = (paginaMaterias - 1) * materiasPorPagina;
        corpoTabela.innerHTML = filtradas.slice(inicio, inicio + materiasPorPagina).map(function (m) {
            return `
                <tr>
                    <td>
                        <div class="materia-nome">
                            <div class="materia-icone"><i class="bi bi-book"></i></div>
                            <span>${escapar(m.nome)}</span>
                        </div>
                    </td>
                    <td>${escapar(m.assunto)}</td>
                    <td>
                        <span class="badge dificuldade-${escapar(m.dificuldade)}">
                            ${nomesDificuldade[m.dificuldade] || "-"}
                        </span>
                    </td>
                    <td>
                        <span class="badge prioridade-${escapar(m.prioridade)}">
                            ${nomesPrioridade[m.prioridade] || "-"}
                        </span>
                    </td>
                    <td>-</td>
                    <td>
                        <div class="acoes-tabela">
                            <button type="button" class="btn-acao"
                                    data-acao="editar" data-id="${m.id}"
                                    title="Editar matéria" aria-label="Editar matéria">
                                <i class="bi bi-pencil-square" aria-hidden="true"></i>
                            </button>
                            <button type="button" class="btn-acao excluir"
                                    data-acao="excluir" data-id="${m.id}"
                                    title="Excluir matéria" aria-label="Excluir matéria">
                                <i class="bi bi-trash3" aria-hidden="true"></i>
                            </button>
                        </div>
                    </td>
                </tr>`;
        }).join("");
    }

    // Cartões de resumo (usam todas as matérias, sem filtro)
    document.getElementById("totalMaterias").textContent = agruparMaterias().length;
    if (dialogoMaterias.open) desenharDialogoMaterias();
    document.getElementById("totalPrioridadeAlta").textContent =
        agruparMaterias(materias.filter(m => m.prioridade === "alta")).length;
}

async function carregarMaterias() {
    try {
        const resposta = await fetch("/api/materias");
        materias = await resposta.json();
        desenharTabela();
    } catch (erro) {
        console.error("Erro ao carregar matérias:", erro);
    }
}

// O resumo usa sessões reais: não há aproveitamento antes de registrar questões.
async function carregarDesempenho() {
    try {
        const resposta = await fetch("/api/dashboard");
        if (!resposta.ok) throw new Error("Falha ao carregar desempenho");
        const dados = await resposta.json();
        dadosDesempenho = dados;
        erroDesempenho = false;
        const desempenho = dados.desempenho_materias.filter(item => item.aproveitamento !== null);
        const pior = desempenho.reduce((atual, item) => !atual || item.aproveitamento < atual.aproveitamento ? item : atual, null);
        document.getElementById("maiorDificuldade").textContent = pior ? pior.materia : "Sem dados";
        document.getElementById("mediaDesempenho").textContent = dados.total_questoes ? `${dados.aproveitamento}%` : "Sem dados";
    } catch (erro) {
        erroDesempenho = true;
        console.error("Erro ao carregar desempenho:", erro);
    } finally {
        if (dialogoMaterias.open && (tipoDialogo === 'dificuldade' || tipoDialogo === 'desempenho')) desenharDialogoMaterias();
    }
}
carregarDesempenho();

// Volta o formulário para o modo "cadastrar"
function sairModoEdicao() {
    editandoId = null;
    botaoSalvar.innerHTML = TEXTO_SALVAR;
}

// Coloca os dados da matéria dentro do formulário
function iniciarEdicao(materia) {
    editandoId = materia.id;

    // Aceita tanto os nomes novos quanto os antigos dos campos
    const campoNome = form.elements["nome"] || form.elements["materia"];
    const campoDificuldade =
        form.elements["dificuldade"] || form.elements["nivel_dificuldade"];

    campoNome.value = materia.nome;
    form.elements["assunto"].value = materia.assunto;
    form.elements["material"].value = materia.material ?? "";
    form.elements["link_material"].value = materia.link_material ?? "";
    form.elements["prioridade"].value = materia.prioridade ?? "";
    sincronizarControlePrioridade();
    form.elements["observacao"].value = materia.observacao ?? "";

    if (campoDificuldade) {
        campoDificuldade.value = materia.dificuldade;
        atualizarDificuldade(false);
    }

    botaoSalvar.innerHTML = TEXTO_ATUALIZAR;
    form.scrollIntoView({ behavior: "smooth", block: "center" });
}

async function excluirMateria(materia) {
    const certeza = await window.StudyMetricsAvisos.confirmar({ titulo: 'Excluir matéria?', mensagem: `Excluir "${materia.nome}" (${materia.assunto})?`, acao: 'Excluir' });

    if (!certeza) {
        return;
    }

    const resposta = await fetch("/api/materias/" + materia.id, {
        method: "DELETE"
    });

    const resultado = await resposta.json();

    if (!resposta.ok) {
        window.StudyMetricsAvisos.mostrar({ tipo: 'erro', titulo: 'Não foi possível excluir', mensagem: resultado.erro });
        return;
    }

    // Se estava editando justamente essa matéria, cancela a edição
    if (editandoId === materia.id) {
        form.reset();
    }

    await carregarMaterias();
}

// Cliques nos botões de editar e excluir da tabela
corpoTabela.addEventListener("click", function (evento) {
    const botao = evento.target.closest("button[data-acao]");

    if (!botao) {
        return;
    }

    const id = Number(botao.dataset.id);
    const materia = materias.find(m => m.id === id);

    if (!materia) {
        return;
    }

    if (botao.dataset.acao === "editar") {
        iniciarEdicao(materia);
    } else if (botao.dataset.acao === "excluir") {
        excluirMateria(materia);
    }
});

// Botão "Limpar" também cancela a edição
form.addEventListener("reset", () => {
    sairModoEdicao();
    setTimeout(() => {
        sincronizarControlePrioridade();
        atualizarDificuldade(false);
    }, 0);
});

form.addEventListener("submit", async function (evento) {
    // Impede o envio padrão (que só recarrega a página)
    evento.preventDefault();

    const dados = Object.fromEntries(new FormData(form));

    const url = editandoId
        ? "/api/materias/" + editandoId
        : "/api/materias";

    let resposta, resultado;
    try {
        resposta = await fetch(url, {
            method: editandoId ? "PUT" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(dados)
        });
        resultado = await resposta.json();
    } catch (_) {
        window.StudyMetricsErros?.mostrarFormulario(form, 'Não foi possível salvar a matéria. Verifique sua conexão e tente novamente.');
        return;
    }

    if (!resposta.ok) {
        window.StudyMetricsErros?.mostrarFormulario(form, resultado.erro || 'Não foi possível salvar a matéria. Tente novamente.');
        return;
    }

    const mensagem = editandoId
        ? "Matéria atualizada com sucesso!"
        : "Matéria cadastrada com sucesso!";

    form.reset();
    await carregarMaterias();
    mostrarSucessoMateria(mensagem);
});

function filtrarMaterias() { paginaMaterias = 1; desenharTabela(); }
campoPesquisa.addEventListener("input", filtrarMaterias);
filtroDificuldade.addEventListener("change", filtrarMaterias);
filtroPrioridade.addEventListener("change", filtrarMaterias);

carregarMaterias();
