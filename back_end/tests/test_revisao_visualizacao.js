const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('lista e cards usam os mesmos grupos, filtros e fluxo de revisão', async () => {
  const handlers = {};
  const el = id => elementos[id] ||= { value: 'todas', innerHTML: '', textContent: '', dataset: {}, classList: {toggle() {}, add() {}, remove() {}}, addEventListener: (nome, fn) => { handlers[id + ':' + nome] = fn; } };
  const elementos = {};
  const botoes = ['cards', 'lista'].map(nome => ({dataset: {visualizacao:nome}, attrs:{}, setAttribute(k,v) {this.attrs[k]=v;}, addEventListener(_,fn) {this.click=fn;}}));
  const storage = new Map();
  const grupos = [
    {materia:'Direito', materia_id:'direito', pendentes:2, questoes:[{enunciado:'Questão A'},{enunciado:'Questão B'}], prioridade:'alta', dias:0, para_hoje:1},
    {materia:'Português', materia_id:'portugues', pendentes:1, questoes:[{enunciado:'Questão C'}], prioridade:'media', dias:-1, atrasadas:1}
  ];
  const context = vm.createContext({
    document: {getElementById: el, querySelectorAll: () => botoes, addEventListener() {}, createElement: () => ({set textContent(v) {this.innerHTML=String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');}})},
    localStorage: {getItem:k=>storage.get(k), setItem:(k,v)=>storage.set(k,v)},
    fetch: async () => ({ok:true, json: async () => ({grupos, para_hoje:1, atrasadas:1, esta_semana:1, concluidas:0})}),
    window: {location:{}, StudyMetrics: {chaveLocal: nome => nome + ':7'}}, URLSearchParams, console
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../static/js/revisao.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(botoes[1].attrs['aria-pressed'], 'true');
  assert.match(el('lista_revisoes').innerHTML, /Questão A/);
  assert.match(el('lista_revisoes').innerHTML, /revisao-materia-icone" aria-hidden="true"><i class="bi bi-bank/);
  assert.match(el('lista_revisoes').innerHTML, /bi-journal-text/);
  assert.match(el('lista_revisoes').innerHTML, /2 questões pendentes/);
  botoes[0].click();
  assert.equal(storage.get('studymetrics-revisao-visualizacao:7'), 'cards');
  assert.match(el('lista_revisoes').innerHTML, /card-revisao/);
  assert.match(el('lista_revisoes').innerHTML, /bi-bank/);
  assert.equal(context.iconeMateria('Matéria personalizada').includes('bi-book'), true);
  el('filtro_revisoes').value = 'atrasadas'; handlers['filtro_revisoes:change']();
  assert.doesNotMatch(el('lista_revisoes').innerHTML, /Direito/);
  assert.match(el('lista_revisoes').innerHTML, /Português/);
  botoes[1].click();
  assert.doesNotMatch(el('lista_revisoes').innerHTML, /Questão A/);
  assert.match(el('lista_revisoes').innerHTML, /Questão C/);
  handlers['lista_revisoes:click']({target:{closest:()=>({dataset:{indice:'1'}})}});
  handlers['escolher_modo_revisao:click']({target:{closest:()=>({dataset:{quantidade:'10', modo:'rapida'}})}});
  assert.match(context.window.location.href, /materia=Portugu/);
  assert.match(context.window.location.href, /materia_id=portugues/);
  assert.doesNotMatch(context.window.location.href, /assunto=/);
  handlers['revisao_geral:click']();
  handlers['escolher_modo_revisao:click']({target:{closest:()=>({dataset:{quantidade:'30', modo:'normal'}})}});
  assert.doesNotMatch(context.window.location.href, /materia/);
  assert.match(context.window.location.href, /quantidade=30/);
});
