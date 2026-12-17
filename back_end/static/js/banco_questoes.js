"use strict";
const obter = id => document.getElementById(id);
const questoes = JSON.parse(obter("questoes").textContent);
const armazenamento = window.StudyMetrics.chaveLocal("studymetrics-banco-questoes");
const chave = q => JSON.stringify([q.fonte, q.materia, q.questao]);
const respostas = new Map();
const historicoRespostas = new Map();
const chaveHistorico = window.StudyMetrics.chaveLocal("studymetrics-banco-respostas");
const salvas = new Set();
const fonte = obter("fonte"), materia = obter("materia"), tipo = obter("tipo");
const assuntoFiltro = obter("assunto-filtro");
const materiasSelecionadas = new Set();
let situacaoFiltro = 'todas';
const painel = obter("painel-comentarios"), aviso = obter("aviso"), caderno = obter("salvar-erro");
let lista = [], indice = 0, exibida = null, sincronizado = false;
let fechamentoComentarios = null;
let aberturaComentarios = null;

function ocultarComentarios() {
  clearTimeout(fechamentoComentarios);
  cancelAnimationFrame(aberturaComentarios);
  painel.classList.remove('is-open', 'is-closing');
  painel.hidden = true;
  obter('abrir-comentarios').setAttribute('aria-expanded', 'false');
}
const paineisExtras = ['gabarito', 'estatisticas', 'notificacao'];
function fecharPaineisExtras() {
  paineisExtras.forEach(nome => {
    obter(`painel-${nome}`).hidden = true;
    obter(`abrir-${nome}`).setAttribute('aria-expanded', 'false');
  });
}
try { questoes.push(...JSON.parse(localStorage.getItem(armazenamento) || "[]").map(q => ({tipo: "ce", ...q}))); }
catch { obter("importacao").textContent = "Não foi possível carregar as questões salvas neste navegador."; }
try {
  const anteriores = JSON.parse(localStorage.getItem(chaveHistorico) || "[]");
  const porChave = new Map(questoes.map(q => [chave(q), q]));
  if (Array.isArray(anteriores)) anteriores.forEach(item => {
    if (!Array.isArray(item) || item.length !== 2 || typeof item[0] !== "string") return;
    const [id, valor] = item;
    if (typeof valor === "string") {
      const q = porChave.get(id);
      historicoRespostas.set(id, { resposta: valor, primeiroErroEm: null, primeiroErroDesconhecido: !!q && valor !== q.resposta_correta });
    } else if (valor && typeof valor.resposta === "string") historicoRespostas.set(id, valor);
  });
} catch { aviso.textContent = "Não foi possível carregar o histórico deste navegador."; }

// Cada clique tem um identificador estável para que uma repetição da entrega não duplique a contagem.
const filaRespostas = window.StudyMetrics.chaveLocal('studymetrics-banco-fila');
async function sincronizarRespostas() {
  let fila;
  try { fila = JSON.parse(localStorage.getItem(filaRespostas) || '[]'); } catch { return; }
  for (const registro of fila.slice()) {
    try {
      // Completa tentativas enfileiradas por versões anteriores quando a questão ainda está disponível.
      if (!registro.questao) registro.questao = questoes.find(q => chave(q) === registro.questao_chave);
      const r = await fetch('/api/banco/respostas', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(registro)});
      if (!r.ok) throw new Error();
      const resultado = await r.json();
      if (resultado.erro_chave) { salvas.add(resultado.erro_chave); atualizarIcone(); }
      window.StudyMetrics.notificarDados();
      fila = JSON.parse(localStorage.getItem(filaRespostas) || '[]').filter(item => item.id !== registro.id);
      localStorage.setItem(filaRespostas, JSON.stringify(fila));
    } catch { aviso.textContent = 'Resposta pendente de sincronização. Reabra o banco de questões para tentar novamente.'; return; }
  }
}
function enviarResposta(q, valor) {
  try {
    const fila = JSON.parse(localStorage.getItem(filaRespostas) || '[]');
    fila.push({id: crypto.randomUUID(), questao_chave: chave(q), resposta: valor, criado_em: new Date().toISOString(), questao: q});
    localStorage.setItem(filaRespostas, JSON.stringify(fila));
    sincronizarRespostas();
  } catch { aviso.textContent = 'Não foi possível guardar a resposta para sincronização.'; }
}
sincronizarRespostas();

function registrarResposta(q, valor) {
  const id = chave(q);
  respostas.set(id, valor);
  const anterior = historicoRespostas.get(id);
  let primeiroErroEm = anterior?.primeiroErroEm || null;
  if (valor !== q.resposta_correta && !primeiroErroEm && !anterior?.primeiroErroDesconhecido) primeiroErroEm = new Date().toISOString();
  historicoRespostas.delete(id);
  historicoRespostas.set(id, { resposta: valor, primeiroErroEm, primeiroErroDesconhecido: !!anterior?.primeiroErroDesconhecido });
  try { localStorage.setItem(chaveHistorico, JSON.stringify([...historicoRespostas])); return true; }
  catch { return false; }
}

function mostrarHistorico() {
  const porChave = new Map(questoes.map(q => [chave(q), q]));
  const registros = [...historicoRespostas].reverse().map(([id, registro]) => ({ questao: porChave.get(id), resposta: registro.resposta })).filter(item => item.questao);
  const acertos = registros.filter(item => item.resposta === item.questao.resposta_correta).length;
  const erros = registros.length - acertos;
  const pendentes = Math.max(0, porChave.size - registros.length);
  const taxaAtividade = porChave.size ? registros.length / porChave.size * 100 : 0;
  const taxaAcertos = registros.length ? acertos / registros.length * 100 : 0;
  obter("historico-respondidas").textContent = registros.length;
  obter("historico-acertos").textContent = acertos;
  obter("historico-erros").textContent = erros;
  const atividade = obter('grafico-atividade'), desempenho = obter('grafico-historico-desempenho');
  atividade.style.setProperty('--proporcao', `${taxaAtividade}%`);
  desempenho.style.setProperty('--proporcao', `${taxaAcertos}%`);
  atividade.classList.toggle('sem-dados', porChave.size === 0);
  desempenho.classList.toggle('sem-dados', registros.length === 0);
  atividade.setAttribute('aria-label', `${registros.length} questões respondidas e ${pendentes} não respondidas.`);
  desempenho.setAttribute('aria-label', registros.length ? `${acertos} acertos e ${erros} erros.` : 'Nenhuma resposta registrada.');
  obter('atividade-percentual').textContent = porChave.size ? `${Math.round(taxaAtividade)}%` : '—';
  obter('desempenho-percentual').textContent = registros.length ? `${Math.round(taxaAcertos)}%` : '—';
  obter('atividade-resolvidas').textContent = registros.length;
  obter('atividade-pendentes').textContent = pendentes;
  obter('desempenho-acertos').textContent = acertos;
  obter('desempenho-erros').textContent = erros;
  obter("historico-vazio").hidden = registros.length > 0;
  const destino = obter("historico-lista");
  destino.replaceChildren();
  registros.slice(0, 5).forEach(({ questao, resposta }) => {
    const item = document.createElement("li");
    const topo = document.createElement("div");
    topo.className = "historico-item-topo";
    const materia = document.createElement("strong"); materia.textContent = questao.materia;
    const resultado = document.createElement("span");
    resultado.textContent = resposta === questao.resposta_correta ? "Acertou" : "Errou";
    resultado.className = resposta === questao.resposta_correta ? "historico-acerto" : "historico-erro";
    const expansao = document.createElement("details");
    const resumo = document.createElement("summary"); resumo.textContent = "Ver questão";
    const enunciado = document.createElement("p"); enunciado.textContent = questao.questao;
    const detalhes = document.createElement("small"); detalhes.textContent = `Sua resposta: ${resposta} · Gabarito: ${questao.resposta_correta}`;
    expansao.append(resumo, enunciado, detalhes);
    topo.append(materia, resultado); item.append(topo, expansao); destino.append(item);
  });
  obter('historico-ver-todos').hidden = registros.length <= 5;
  obter("historico-banco").showModal();
}
obter("abrir-historico").addEventListener("click", mostrarHistorico);
obter("fechar-historico").addEventListener("click", () => obter("historico-banco").close());
function mapa(nome) { return new Map(JSON.parse(localStorage.getItem(window.StudyMetrics.chaveLocal(nome)) || "[]")); }
function atualizarIcone() {
  const salva = lista[indice] && salvas.has(chave(lista[indice]));
  caderno.setAttribute("aria-pressed", String(!!salva));
  caderno.title = salva ? "Salva no Caderno de Erros" : "Adicionar ao Caderno de Erros";
}
async function gravar(q) {
  const resposta = await fetch('/api/banco/caderno', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({...q, resposta_marcada: respostas.get(chave(q)) || q.resposta_marcada || null})});
  if (!resposta.ok) { let erro; try { erro = (await resposta.json()).erro; } catch {} throw new Error(erro || 'Erro ao salvar no servidor.'); }
  salvas.add(chave(q));
}
async function sincronizar() {
  try {
    const resposta = await fetch('/api/erros');
    if (!resposta.ok) throw new Error();
    (await resposta.json()).forEach(e => { if (e.banco_chave) salvas.add(e.banco_chave); });
    // Os dados locais só são removidos após todas as gravações serem confirmadas.
    const antigas = mapa('studymetrics-caderno-local');
    for (const [, q] of antigas) await gravar({tipo:'ce', ...q});
    if (antigas.size) localStorage.removeItem(window.StudyMetrics.chaveLocal('studymetrics-caderno-local'));
    sincronizado = true;
  } catch { aviso.textContent = 'Não foi possível sincronizar o Caderno de Erros. Tente novamente.'; }
  atualizarIcone();
}
caderno.addEventListener('click', async () => {
  const q = lista[indice]; if (!q) return;
  caderno.disabled = true;
  try { await gravar(q); if (lista[indice] === q) { atualizarIcone(); aviso.textContent = 'Questão salva no Caderno de Erros.'; } }
  catch (erro) { aviso.textContent = 'Não foi possível salvar: ' + erro.message; }
  finally { caderno.disabled = !lista.length; }
});
function opcoes(select, valores) {
  const anterior = select.value; select.length = 1;
  [...new Set(valores)].sort((a,b) => a.localeCompare(b,'pt-BR')).forEach(v => select.add(new Option(v,v)));
  select.value = valores.includes(anterior) ? anterior : '';
}
function filtrar() {
  opcoes(fonte, questoes.map(q => q.fonte));
  opcoes(assuntoFiltro, questoes.filter(q => !materiasSelecionadas.size || materiasSelecionadas.has(q.materia)).map(q => q.assunto).filter(v => typeof v === 'string' && v));
  lista = questoes.filter(q => {
    const historico = historicoRespostas.get(chave(q));
    const situacao = situacaoFiltro === 'todas' ||
      (situacaoFiltro === 'resolvidas' && !!historico) ||
      (situacaoFiltro === 'nao-resolvidas' && !historico) ||
      (situacaoFiltro === 'acertei' && historico?.resposta === q.resposta_correta) ||
      (situacaoFiltro === 'errei' && historico && historico.resposta !== q.resposta_correta);
    return situacao && (!fonte.value || q.fonte === fonte.value) && (!materiasSelecionadas.size || materiasSelecionadas.has(q.materia)) && (!assuntoFiltro.value || q.assunto === assuntoFiltro.value) && (!tipo.value || (q.tipo || 'ce') === tipo.value);
  });
  indice = 0; mostrar();
}

function atualizarMateriasFiltro() {
  const busca = obter('busca-materias-filtro').value.trim().toLocaleLowerCase('pt-BR');
  const nomes = [...new Set(questoes.map(q => q.materia).filter(Boolean))].sort((a,b) => a.localeCompare(b,'pt-BR')).filter(nome => nome.toLocaleLowerCase('pt-BR').includes(busca));
  const destino = obter('opcoes-materias-filtro');
  destino.replaceChildren();
  nomes.forEach(nome => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox'; input.value = nome; input.checked = materiasSelecionadas.has(nome);
    input.addEventListener('change', () => {
      if (input.checked) materiasSelecionadas.add(nome); else materiasSelecionadas.delete(nome);
      obter('materia-selecao').textContent = materiasSelecionadas.size ? `${materiasSelecionadas.size} selecionada(s)` : 'Todas as matérias';
      filtrar();
    });
    const texto = document.createElement('span'); texto.textContent = nome;
    label.append(input, texto); destino.append(label);
  });
  obter('materias-sem-resultados').hidden = nomes.length > 0;
}

obter('busca-materias-filtro').addEventListener('input', atualizarMateriasFiltro);
materia.addEventListener('toggle', () => { if (materia.open) { atualizarMateriasFiltro(); obter('busca-materias-filtro').focus(); } });
document.addEventListener('click', evento => { if (materia.open && !materia.contains(evento.target)) materia.open = false; });
materia.addEventListener('keydown', evento => { if (evento.key === 'Escape' && materia.open) { materia.open = false; materia.querySelector('summary').focus(); } });
document.querySelectorAll('.filtro-situacao button').forEach(botao => botao.addEventListener('click', () => {
  situacaoFiltro = botao.dataset.situacao;
  document.querySelectorAll('.filtro-situacao button').forEach(item => item.setAttribute('aria-pressed', String(item === botao)));
  filtrar();
}));
obter('limpar-filtros').addEventListener('click', () => {
  fonte.value = ''; tipo.value = ''; assuntoFiltro.value = ''; materiasSelecionadas.clear(); situacaoFiltro = 'todas';
  obter('busca-materias-filtro').value = ''; obter('materia-selecao').textContent = 'Todas as matérias'; materia.open = false;
  document.querySelectorAll('.filtro-situacao button').forEach(botao => botao.setAttribute('aria-pressed', String(botao.dataset.situacao === 'todas')));
  filtrar();
});
function proximaPendente() {
  for (let d=1; d<lista.length; d++) { const i=(indice+d)%lista.length; if (!respostas.has(chave(lista[i]))) return i; }
  return -1;
}
function mostrar(foco=false) {
  const q = lista[indice], marcada = q && respostas.get(chave(q));
  if (exibida !== q) { exibida=q; ocultarComentarios(); fecharPaineisExtras(); obter('novo-comentario').value=''; obter('notificacao-form').reset(); obter('notificacao-status').textContent=''; obter('notificacoes-lista').replaceChildren(); aviso.textContent=''; }
  const respondidas=lista.filter(x => historicoRespostas.has(chave(x))), acertos=respondidas.filter(x => historicoRespostas.get(chave(x)).resposta===x.resposta_correta).length;
  obter('total-disponiveis').textContent=lista.length; obter('total-respondidas').textContent=respondidas.length; obter('total-acertos').textContent=acertos;
  obter('anel-progresso').style.setProperty('--progresso', `${lista.length ? respondidas.length/lista.length*100 : 0}%`);
  obter('placar').textContent=`${respondidas.length} de ${lista.length} respondidas · ${acertos} acertos`;
  obter('posicao').textContent=q ? `Questão ${indice+1} de ${lista.length}` : 'Nenhuma questão encontrada';
  const numeroQuestao = obter('numero-questao');
  numeroQuestao.max = String(lista.length || 1);
  numeroQuestao.placeholder = lista.length ? `1 a ${lista.length}` : 'Sem questões';
  numeroQuestao.disabled = !lista.length;
  obter('ir-questao').disabled = !lista.length;
  obter('enunciado').textContent=q?.questao || ''; obter('materia-atual').textContent=q?.materia || '';
  const area=obter('respostas'); area.replaceChildren();
  if(q) {
    const alternativas = q.tipo === 'mc' ? Object.entries(q.alternativas || {}).sort() : [['Certo','Certo'],['Errado','Errado']];
    alternativas.forEach(([valor,texto]) => { const botao=document.createElement('button'); botao.type='button'; botao.textContent=q.tipo==='mc' ? `${valor}) ${texto}` : texto; botao.disabled=marcada!==undefined; botao.setAttribute('aria-pressed',String(marcada===valor)); if (marcada===valor && marcada!==q.resposta_correta) botao.dataset.incorreta='true'; botao.addEventListener('click', () => { const salva = registrarResposta(q, valor); enviarResposta(q, valor); mostrar(); obter('resultado').scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }); if (!salva) aviso.textContent='Não foi possível guardar o histórico neste navegador.'; if (salvas.has(chave(q))) gravar(q).catch(() => { aviso.textContent='Não foi possível atualizar a resposta no Caderno de Erros.'; }); }); area.append(botao); });
  }
  const resultado=obter('resultado'); resultado.hidden=!q || marcada===undefined; resultado.dataset.correta=String(!!q && marcada===q.resposta_correta);
  obter('resultado-titulo').textContent=resultado.hidden ? '' : (marcada===q.resposta_correta ? 'Resposta correta!' : 'Não foi desta vez');
  obter('resultado-icone').className=marcada===q?.resposta_correta ? 'bi bi-check-circle' : 'bi bi-x-circle';
  obter('gabarito').textContent=resultado.hidden ? '' : q.resposta_correta;
  obter('comentario').textContent=resultado.hidden ? '' : q.observacao || '';
  obter('comentario').parentElement.hidden=resultado.hidden || !q.observacao;
  if (!obter('painel-gabarito').hidden && q) {
    obter('gabarito-comentado-texto').textContent = marcada !== undefined ? `Resposta correta: ${q.resposta_correta}` : 'Responda à questão para consultar o gabarito.';
    obter('gabarito-comentado-explicacao').textContent = marcada !== undefined ? (q.observacao || 'Não há comentário disponível para esta questão.') : '';
  }
  const primeiroErro = obter('primeiro-erro');
  const registro = q && historicoRespostas.get(chave(q));
  primeiroErro.hidden = resultado.hidden || marcada === q.resposta_correta;
  if (!primeiroErro.hidden) {
    const data = registro?.primeiroErroEm && new Date(registro.primeiroErroEm);
    primeiroErro.textContent = data && !Number.isNaN(data.getTime())
      ? `Primeiro erro registrado: ${new Intl.DateTimeFormat('pt-BR', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(data)}.`
      : 'A data do primeiro erro anterior não está disponível.';
  } else primeiroErro.textContent = '';
  const prox=proximaPendente(); obter('pular-questao').hidden=!q || marcada!==undefined || prox===-1; obter('proxima').hidden=!q || marcada===undefined || prox===-1;
  obter('proxima').textContent=prox<=indice ? 'Voltar às pendentes' : 'Próxima questão';
  caderno.disabled=!q; obter('abrir-comentarios').disabled=!q; paineisExtras.forEach(nome => { obter(`abrir-${nome}`).disabled = !q; }); atualizarIcone(); if(foco) obter('posicao').focus();
}
['fonte','assunto-filtro','tipo'].forEach(id => obter(id).addEventListener('change',filtrar));
obter('ir-questao-form').addEventListener('submit', evento => {
  evento.preventDefault();
  const campo = obter('numero-questao');
  const numero = Number(campo.value);
  if (!campo.reportValidity() || !Number.isInteger(numero) || numero < 1 || numero > lista.length) return;
  indice = numero - 1;
  mostrar(true);
});
['pular-questao','proxima'].forEach(id => obter(id).addEventListener('click',() => { const i=proximaPendente(); if(i>=0){indice=i; mostrar(true);} }));
let nomePerfilComentario = '';

function listarComentarios() {
  const ul = obter('comentarios-lista');
  ul.replaceChildren();
  const nome = nomePerfilComentario || 'Estudante';
  obter('comentario-usuario').textContent = `Comentando como ${nome}`;
  for (const texto of mapa('studymetrics-comentarios').get(chave(lista[indice])) || []) {
    const li = document.createElement('li');
    const avatar = document.createElement('span');
    avatar.className = 'comentario-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    if (nomePerfilComentario) avatar.textContent = nomePerfilComentario.split(/\s+/).slice(0, 2).map(parte => parte[0]).join('').toLocaleUpperCase('pt-BR');
    else { const icone = document.createElement('i'); icone.className = 'bi bi-person-fill'; avatar.append(icone); }
    const conteudo = document.createElement('div');
    const autor = document.createElement('strong'); autor.textContent = nome;
    const mensagem = document.createElement('p'); mensagem.textContent = texto;
    conteudo.append(autor, mensagem);
    li.append(avatar, conteudo);
    ul.append(li);
  }
}

async function carregarPerfilComentarios(questaoAtual) {
  try {
    const resposta = await fetch('/api/perfil');
    if (!resposta.ok) throw new Error();
    const perfil = await resposta.json();
    nomePerfilComentario = typeof perfil.nome === 'string' ? perfil.nome.trim() : '';
    if (!painel.hidden && lista[indice] === questaoAtual) listarComentarios();
  } catch {
    if (!painel.hidden && lista[indice] === questaoAtual) aviso.textContent = 'Não foi possível carregar o nome do perfil.';
  }
}
obter('abrir-comentarios').addEventListener('click', () => {
  const botao = obter('abrir-comentarios');
  if (botao.getAttribute('aria-expanded') === 'true') {
    cancelAnimationFrame(aberturaComentarios);
    botao.setAttribute('aria-expanded', 'false');
    painel.classList.remove('is-open');
    painel.classList.add('is-closing');
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) ocultarComentarios();
    else fechamentoComentarios = setTimeout(ocultarComentarios, 150);
    return;
  }
  clearTimeout(fechamentoComentarios);
  fecharPaineisExtras();
  painel.classList.remove('is-closing');
  painel.hidden = false;
  botao.setAttribute('aria-expanded', 'true');
  try { listarComentarios(); } catch { aviso.textContent = 'Não foi possível carregar os comentários.'; }
  carregarPerfilComentarios(lista[indice]);
  aberturaComentarios = requestAnimationFrame(() => painel.classList.add('is-open'));
});
async function carregarNotificacoes(q) {
  const destino = obter('notificacoes-lista');
  destino.replaceChildren();
  try {
    const resposta = await fetch('/api/banco/notificacoes');
    if (!resposta.ok) throw new Error();
    const itens = (await resposta.json()).filter(item => item.fonte === q.fonte && item.materia === q.materia && item.questao === q.questao);
    if (lista[indice] !== q || obter('painel-notificacao').hidden) return;
    if (!itens.length) return;
    const titulo = document.createElement('h3'); titulo.textContent = 'Notificações salvas para esta questão'; destino.append(titulo);
    const ul = document.createElement('ul');
    itens.forEach(item => { const li = document.createElement('li'); li.textContent = item.descricao; ul.append(li); });
    destino.append(ul);
  } catch {
    if (lista[indice] === q && !obter('painel-notificacao').hidden) obter('notificacao-status').textContent = 'Não foi possível carregar as notificações salvas.';
  }
}

paineisExtras.forEach(nome => obter(`abrir-${nome}`).addEventListener('click', () => {
  const botao = obter(`abrir-${nome}`), estavaAberto = botao.getAttribute('aria-expanded') === 'true';
  ocultarComentarios(); fecharPaineisExtras();
  if (estavaAberto) return;
  const q = lista[indice];
  if (!q) return;
  obter(`painel-${nome}`).hidden = false;
  botao.setAttribute('aria-expanded', 'true');
  if (nome === 'gabarito') {
    const respondida = respostas.has(chave(q));
    obter('gabarito-comentado-texto').textContent = respondida ? `Resposta correta: ${q.resposta_correta}` : 'Responda à questão para consultar o gabarito.';
    obter('gabarito-comentado-explicacao').textContent = respondida ? (q.observacao || 'Não há comentário disponível para esta questão.') : '';
  }
  if (nome === 'notificacao') carregarNotificacoes(q);
}));

obter('notificacao-form').addEventListener('submit', async evento => {
  evento.preventDefault();
  const q = lista[indice];
  if (!q) return;
  const campo = obter('notificacao-descricao'), botao = obter('notificacao-salvar');
  const descricao = campo.value.trim();
  if (!descricao) { campo.setCustomValidity('Descreva o erro encontrado.'); campo.reportValidity(); return; }
  campo.setCustomValidity(''); botao.disabled = true;
  try {
    const resposta = await fetch('/api/banco/notificacoes', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fonte: q.fonte, materia: q.materia, questao: q.questao, descricao }) });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível salvar.');
    if (lista[indice] === q) { campo.value = ''; obter('notificacao-status').textContent = 'Notificação salva neste projeto.'; await carregarNotificacoes(q); }
  } catch (erro) {
    if (lista[indice] === q) obter('notificacao-status').textContent = erro.message || 'Não foi possível salvar a notificação.';
  } finally { botao.disabled = false; }
});
obter('notificacao-descricao').addEventListener('input', evento => evento.target.setCustomValidity(''));
obter('comentario-form').addEventListener('submit', e => { e.preventDefault(); try {const campo=obter('novo-comentario'), m=mapa('studymetrics-comentarios'), id=chave(lista[indice]); m.set(id,[...(m.get(id)||[]),campo.value.trim()]); localStorage.setItem(window.StudyMetrics.chaveLocal('studymetrics-comentarios'),JSON.stringify([...m])); campo.value=''; listarComentarios(); aviso.textContent='Comentário salvo neste navegador.';} catch {aviso.textContent='Não foi possível salvar o comentário.';} });
obter('arquivo').addEventListener('change', async e => {
  const arquivo=e.target, status=obter('importacao'); if(!arquivo.files[0]) return;
  try {
    const dados=JSON.parse(await arquivo.files[0].text()); if(!Array.isArray(dados)||!dados.length) throw new Error('Envie uma lista de questões.');
    const existentes=new Set(questoes.map(chave)), novas=[];
    dados.forEach((item,i) => {
      const falha=texto => {throw new Error(`Questão ${i+1}: ${texto}`);};
      const campos=['fonte','materia','questao','resposta_correta','observacao'];
      if(!item || campos.some(c => typeof item[c]!=='string' || !item[c].trim())) falha('campos obrigatórios ausentes.');
      const q={...item}; campos.forEach(c => q[c]=q[c].trim()); q.tipo=q.tipo || 'ce';
      if(q.tipo==='mc') { if(!q.alternativas || Array.isArray(q.alternativas) || typeof q.alternativas!=='object' || Object.keys(q.alternativas).length<2 || Object.keys(q.alternativas).length>5 || Object.entries(q.alternativas).some(([k,v])=>! /^[A-E]$/.test(k)||typeof v!=='string'||!v.trim()) || !Object.hasOwn(q.alternativas,q.resposta_correta)) falha('informe alternativas de A a E e uma letra correta existente.'); }
      else if(q.tipo!=='ce' || !['Certo','Errado'].includes(q.resposta_correta)) falha('tipo ou gabarito inválido.');
      if(!existentes.has(chave(q))) { existentes.add(chave(q)); novas.push(q); }
    });
    const anteriores=JSON.parse(localStorage.getItem(armazenamento)||'[]'); localStorage.setItem(armazenamento,JSON.stringify([...anteriores,...novas])); questoes.push(...novas); status.textContent=`${novas.length} adicionadas. ${dados.length-novas.length} repetidas.`; filtrar();
  } catch(erro) { status.textContent='Importação interrompida. '+erro.message; } finally {arquivo.value='';}
});
obter('atalho-importar').addEventListener('click',e => {e.preventDefault(); obter('adicionar-questoes').open=true; obter('adicionar-questoes').querySelector('summary').focus();});
filtrar(); sincronizar();
