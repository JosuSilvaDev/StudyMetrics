"use strict";
const obter = id => document.getElementById(id);
const questoes = JSON.parse(obter("questoes").textContent);
questoes.forEach(q => { q.fonte = "Apostila INSS"; q.tipo = "ce"; });
const armazenamento = "studymetrics-banco-questoes";
const chave = q => JSON.stringify([q.fonte, q.materia, q.questao]);
const respostas = new Map();
const salvas = new Set();
const fonte = obter("fonte"), materia = obter("materia"), tipo = obter("tipo");
const painel = obter("painel-comentarios"), aviso = obter("aviso"), caderno = obter("salvar-erro");
let lista = [], indice = 0, exibida = null, sincronizado = false;
try { questoes.push(...JSON.parse(localStorage.getItem(armazenamento) || "[]").map(q => ({tipo: "ce", ...q}))); }
catch { obter("importacao").textContent = "Não foi possível carregar as questões salvas neste navegador."; }
function mapa(nome) { return new Map(JSON.parse(localStorage.getItem(nome) || "[]")); }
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
    if (antigas.size) localStorage.removeItem('studymetrics-caderno-local');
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
  opcoes(materia, questoes.map(q => q.materia));
  lista = questoes.filter(q => (!fonte.value || q.fonte === fonte.value) && (!materia.value || q.materia === materia.value) && (!tipo.value || (q.tipo || 'ce') === tipo.value));
  indice = 0; mostrar();
}
function proximaPendente() {
  for (let d=1; d<lista.length; d++) { const i=(indice+d)%lista.length; if (!respostas.has(chave(lista[i]))) return i; }
  return -1;
}
function mostrar(foco=false) {
  const q = lista[indice], marcada = q && respostas.get(chave(q));
  if (exibida !== q) { exibida=q; painel.hidden=true; obter('abrir-comentarios').setAttribute('aria-expanded','false'); obter('novo-comentario').value=''; aviso.textContent=''; }
  const respondidas=lista.filter(x => respostas.has(chave(x))), acertos=respondidas.filter(x => respostas.get(chave(x))===x.resposta_correta).length;
  obter('total-disponiveis').textContent=lista.length; obter('total-respondidas').textContent=respondidas.length; obter('total-acertos').textContent=acertos;
  obter('anel-progresso').style.setProperty('--progresso', `${lista.length ? respondidas.length/lista.length*100 : 0}%`);
  obter('placar').textContent=`${respondidas.length} de ${lista.length} respondidas · ${acertos} acertos`;
  obter('posicao').textContent=q ? `Questão ${indice+1} de ${lista.length}` : 'Nenhuma questão encontrada';
  obter('enunciado').textContent=q?.questao || ''; obter('materia-atual').textContent=q?.materia || '';
  const area=obter('respostas'); area.replaceChildren();
  if(q) {
    const alternativas = q.tipo === 'mc' ? Object.entries(q.alternativas || {}).sort() : [['Certo','Certo'],['Errado','Errado']];
    alternativas.forEach(([valor,texto]) => { const botao=document.createElement('button'); botao.type='button'; botao.textContent=q.tipo==='mc' ? `${valor}) ${texto}` : texto; botao.disabled=marcada!==undefined; botao.setAttribute('aria-pressed',String(marcada===valor)); botao.addEventListener('click', () => { respostas.set(chave(q),valor); mostrar(); if (salvas.has(chave(q))) gravar(q).catch(() => { aviso.textContent='Não foi possível atualizar a resposta no Caderno de Erros.'; }); }); area.append(botao); });
  }
  const resultado=obter('resultado'); resultado.hidden=!q || marcada===undefined; resultado.dataset.correta=String(!!q && marcada===q.resposta_correta);
  obter('gabarito').textContent=resultado.hidden ? '' : `${marcada===q.resposta_correta ? 'Você acertou.' : 'Você errou.'} Gabarito: ${q.resposta_correta}.`;
  obter('comentario').textContent=resultado.hidden ? '' : q.observacao || '';
  const prox=proximaPendente(); obter('pular-questao').hidden=!q || marcada!==undefined || prox===-1; obter('proxima').hidden=!q || marcada===undefined || prox===-1;
  obter('proxima').textContent=prox<=indice ? 'Voltar às pendentes' : 'Próxima questão';
  caderno.disabled=!q; obter('abrir-comentarios').disabled=!q; atualizarIcone(); if(foco) obter('posicao').focus();
}
['fonte','materia','tipo'].forEach(id => obter(id).addEventListener('change',filtrar));
['pular-questao','proxima'].forEach(id => obter(id).addEventListener('click',() => { const i=proximaPendente(); if(i>=0){indice=i; mostrar(true);} }));
function listarComentarios() { const ul=obter('comentarios-lista'); ul.replaceChildren(); for(const texto of mapa('studymetrics-comentarios').get(chave(lista[indice])) || []) {const li=document.createElement('li'); li.textContent=texto; ul.append(li);} }
obter('abrir-comentarios').addEventListener('click',() => { painel.hidden=!painel.hidden; obter('abrir-comentarios').setAttribute('aria-expanded',String(!painel.hidden)); if(!painel.hidden) { try { listarComentarios(); } catch { aviso.textContent='Não foi possível carregar os comentários.'; } } });
obter('comentario-form').addEventListener('submit', e => { e.preventDefault(); try {const campo=obter('novo-comentario'), m=mapa('studymetrics-comentarios'), id=chave(lista[indice]); m.set(id,[...(m.get(id)||[]),campo.value.trim()]); localStorage.setItem('studymetrics-comentarios',JSON.stringify([...m])); campo.value=''; listarComentarios(); aviso.textContent='Comentário salvo neste navegador.';} catch {aviso.textContent='Não foi possível salvar o comentário.';} });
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
