const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('dados locais antigos pertencem somente à conta original', () => {
  const codigo = fs.readFileSync(path.join(__dirname, '../static/js/tema.js'), 'utf8');
  const dados = new Map([['studymetrics-banco-questoes', 'questões antigas']]);
  const localStorage = {
    getItem: chave => dados.has(chave) ? dados.get(chave) : null,
    setItem: (chave, valor) => dados.set(chave, valor),
    removeItem: chave => dados.delete(chave)
  };
  function abrir(usuario, legado) {
    const window = {addEventListener() {}, matchMedia: () => ({matches: false})};
    const document = {currentScript: {dataset: {usuario, legado}}, documentElement: {dataset: {}, style: {}},
      querySelectorAll: () => [], addEventListener() {}};
    vm.runInNewContext(codigo, {window, document, localStorage, location: {pathname: '/', href: 'http://localhost/'}});
    return window.StudyMetrics;
  }
  const outra = abrir('2', '0');
  assert.equal(localStorage.getItem(outra.chaveLocal('studymetrics-banco-questoes')), null);
  assert.equal(dados.get('studymetrics-banco-questoes'), 'questões antigas');
  const original = abrir('1', '1');
  assert.equal(localStorage.getItem(original.chaveLocal('studymetrics-banco-questoes')), 'questões antigas');
  localStorage.setItem(outra.chaveLocal('studymetrics-banco-questoes'), 'questões da outra conta');
  assert.equal(localStorage.getItem(original.chaveLocal('studymetrics-banco-questoes')), 'questões antigas');
  assert.notEqual(original.chaveAtualizacao, outra.chaveAtualizacao);
});
