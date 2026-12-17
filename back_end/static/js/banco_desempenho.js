"use strict";

const elemento = id => document.getElementById(id);
const chaveQuestao = q => JSON.stringify([q.fonte, q.materia, q.questao]);
let registros = [];
let pagina = 1;
let filtroResultado = 'todas';
const porPagina = 5;

function calcularResumo(itens) {
  const acertos = itens.filter(item => item.resposta === item.questao.resposta_correta).length;
  return { total: itens.length, acertos, erros: itens.length - acertos,
    taxa: itens.length ? Math.round(acertos * 100 / itens.length) : null };
}

function renderizarMaterias() {
  const grupos = new Map();
  registros.forEach(item => {
    const nome = item.questao.materia || 'Sem matéria';
    if (!grupos.has(nome)) grupos.set(nome, []);
    grupos.get(nome).push(item);
  });
  const destino = elemento('desempenho-materias');
  destino.replaceChildren();
  elemento('materias-vazio').hidden = grupos.size > 0;
  [...grupos].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0], 'pt-BR')).forEach(([nome, itens]) => {
    const resumo = calcularResumo(itens);
    const linha = document.createElement('article'); linha.className = 'desempenho-materia';
    const cabecalho = document.createElement('div'); cabecalho.className = 'materia-linha';
    const titulo = document.createElement('strong'); titulo.textContent = nome;
    const valor = document.createElement('span'); valor.textContent = `${resumo.acertos} de ${resumo.total} · ${resumo.taxa}%`;
    const barra = document.createElement('div'); barra.className = 'materia-trilho'; barra.setAttribute('aria-hidden', 'true');
    const progresso = document.createElement('div'); progresso.style.width = `${resumo.taxa}%`;
    barra.append(progresso); cabecalho.append(titulo, valor); linha.append(cabecalho, barra); destino.append(linha);
  });
}

function renderizarHistorico() {
  const busca = elemento('busca-historico').value.trim().toLocaleLowerCase('pt-BR');
  const filtrados = registros.filter(item => {
    const acertou = item.resposta === item.questao.resposta_correta;
    return (filtroResultado === 'todas' || (filtroResultado === 'acertos' ? acertou : !acertou)) &&
      [item.questao.materia, item.questao.questao].some(valor => (valor || '').toLocaleLowerCase('pt-BR').includes(busca));
  });
  const totalPaginas = Math.ceil(filtrados.length / porPagina);
  pagina = Math.min(pagina, Math.max(1, totalPaginas));
  const inicio = (pagina - 1) * porPagina;
  const atual = filtrados.slice(inicio, inicio + porPagina);
  const destino = elemento('desempenho-historico'); destino.replaceChildren();
  elemento('historico-vazio').hidden = filtrados.length > 0;
  atual.forEach(item => {
    const li = document.createElement('li');
    const cabecalho = document.createElement('div'); cabecalho.className = 'historico-cabecalho';
    const materia = document.createElement('strong'); materia.textContent = item.questao.materia;
    const resultado = document.createElement('span'); const acertou = item.resposta === item.questao.resposta_correta;
    resultado.className = acertou ? 'resultado-certo' : 'resultado-errado'; resultado.textContent = acertou ? 'Acertou' : 'Errou';
    const expansao = document.createElement('details');
    const resumo = document.createElement('summary'); resumo.textContent = 'Ver questão';
    const enunciado = document.createElement('p'); enunciado.textContent = item.questao.questao;
    const detalhes = document.createElement('small'); detalhes.textContent = `Sua resposta: ${item.resposta} · Gabarito: ${item.questao.resposta_correta}`;
    expansao.append(resumo, enunciado, detalhes);
    cabecalho.append(materia, resultado); li.append(cabecalho, expansao); destino.append(li);
  });
  elemento('historico-contagem').textContent = filtrados.length ? `Mostrando ${inicio + 1}–${inicio + atual.length} de ${filtrados.length} questões.` : '';
  const nav = elemento('historico-paginacao'); nav.replaceChildren();
  if (totalPaginas > 1) {
    const numeros = new Set([1, totalPaginas]);
    for (let n = Math.max(1, pagina - 2); n <= Math.min(totalPaginas, pagina + 2); n++) numeros.add(n);
    let anterior = 0;
    [...numeros].sort((a, b) => a - b).forEach(n => {
      if (n > anterior + 1) { const ret = document.createElement('span'); ret.textContent = '…'; ret.setAttribute('aria-hidden', 'true'); nav.append(ret); }
      const botao = document.createElement('button'); botao.type = 'button'; botao.textContent = n; botao.setAttribute('aria-label', `Página ${n}`);
      if (n === pagina) botao.setAttribute('aria-current', 'page');
      botao.addEventListener('click', () => { pagina = n; renderizarHistorico(); nav.querySelector('[aria-current="page"]')?.focus(); });
      nav.append(botao); anterior = n;
    });
  }
}

async function carregarDesempenho() {
  try {
    const resposta = await fetch('/api/banco/questoes');
    if (!resposta.ok) throw new Error();
    const originais = await resposta.json();
    const importadas = JSON.parse(localStorage.getItem(window.StudyMetrics.chaveLocal('studymetrics-banco-questoes')) || '[]');
    const anteriores = JSON.parse(localStorage.getItem(window.StudyMetrics.chaveLocal('studymetrics-banco-respostas')) || '[]');
    if (!Array.isArray(importadas) || !Array.isArray(anteriores)) throw new Error();
    const questoes = new Map([...originais, ...importadas].map(q => [chaveQuestao(q), q]));
    const unicos = new Map();
    anteriores.forEach(item => {
      if (!Array.isArray(item) || typeof item[0] !== 'string') return;
      const questao = questoes.get(item[0]);
      const valor = typeof item[1] === 'string' ? item[1] : item[1]?.resposta;
      if (questao && typeof valor === 'string') unicos.set(item[0], { questao, resposta: valor });
    });
    registros = [...unicos.values()].reverse();
    const resumo = calcularResumo(registros);
    elemento('resumo-respondidas').textContent = resumo.total;
    elemento('resumo-acertos').textContent = resumo.acertos;
    elemento('resumo-erros').textContent = resumo.erros;
    elemento('resumo-taxa').textContent = resumo.taxa === null ? '—' : `${resumo.taxa}%`;
    const grafico = elemento('grafico-rosca');
    grafico.style.setProperty('--percentual-acertos', `${resumo.taxa || 0}%`);
    grafico.classList.toggle('sem-dados', resumo.total === 0);
    grafico.setAttribute('aria-label', resumo.total ? `${resumo.acertos} acertos e ${resumo.erros} erros em ${resumo.total} questões.` : 'Nenhuma questão respondida');
    elemento('grafico-taxa').textContent = resumo.taxa === null ? '—' : `${resumo.taxa}%`;
    elemento('grafico-acertos').textContent = resumo.acertos;
    elemento('grafico-erros').textContent = resumo.erros;
    renderizarMaterias(); renderizarHistorico();
    elemento('desempenho-conteudo').hidden = false;
  } catch {
    elemento('desempenho-erro').textContent = 'Não foi possível carregar seus dados. Atualize a página e tente novamente.';
    elemento('desempenho-erro').hidden = false;
  }
}
elemento('busca-historico').addEventListener('input', () => { pagina = 1; renderizarHistorico(); });
function irParaDetalhe(id) {
  const alvo = elemento(id);
  alvo.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  alvo.focus({ preventScroll: true });
}
function filtrarResultado(filtro) {
  filtroResultado = filtro;
  pagina = 1;
  elemento('busca-historico').value = '';
  elemento('historico-filtro-ativo').hidden = filtro === 'todas';
  elemento('historico-filtro-texto').textContent = filtro === 'acertos' ? 'Exibindo respostas corretas' : filtro === 'erros' ? 'Exibindo respostas incorretas' : '';
  renderizarHistorico();
}
document.querySelectorAll('.resumo-card').forEach(card => card.addEventListener('click', () => {
  const detalhe = card.dataset.detalhe;
  if (detalhe === 'aproveitamento') irParaDetalhe('titulo-grafico');
  else { filtrarResultado(detalhe); irParaDetalhe('titulo-historico'); }
}));
elemento('historico-limpar-filtro').addEventListener('click', () => { filtrarResultado('todas'); irParaDetalhe('titulo-historico'); });
carregarDesempenho();
