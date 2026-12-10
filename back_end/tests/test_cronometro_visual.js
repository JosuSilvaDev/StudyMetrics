const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

test('mostrador acompanha tempo, meta e sessão sem meta', () => {
    const codigo = fs.readFileSync(path.join(__dirname, '../static/js/cronometro.js'), 'utf8');
    const inicio = codigo.indexOf('function mudarStatus(');
    const fim = codigo.indexOf('function iniciarContagem()', inicio);
    const elementos = {};
    for (const id of ['card_cronometro', 'cronometro_mostrador', 'cronometro_meta', 'detalhe_tempo_planejado', 'detalhe_tempo_restante']) {
        elementos[id] = { dataset: {}, style: { setProperty(chave, valor) { this[chave] = valor; } }, textContent: '' };
    }
    const ctx = vm.createContext({
        document: { getElementById: id => elementos[id] }, telaCronometro: {}, statusCronometro: {},
        msAcumulados: 30000, inicioTrecho: null, metaSegundos: 60, alarmeTocou: false,
        dispararAlarme() {}, salvarEstado() {}
    });
    vm.runInContext(codigo.slice(inicio, fim), ctx);
    ctx.atualizarTela();
    assert.equal(ctx.telaCronometro.textContent, '00:00:30');
    assert.equal(elementos.cronometro_mostrador.style['--progresso'], '50%');
    assert.equal(elementos.detalhe_tempo_restante.textContent, '00:00:30');
    ctx.metaSegundos = 0;
    ctx.atualizarTela();
    assert.equal(elementos.cronometro_meta.textContent, 'Sem tempo planejado');
    ctx.mudarStatus('Estudando');
    assert.equal(elementos.card_cronometro.dataset.estado, 'estudando');
});

test('escolha de questões ativa os campos apenas para sim e limpa ao reiniciar', () => {
    const codigo = fs.readFileSync(path.join(__dirname, '../static/js/cronometro.js'), 'utf8');
    const inicio = codigo.indexOf("const camposResultadoQuestoes =");
    const fim = codigo.indexOf('// Salvar resultado', inicio);
    const callbacks = {};
    const sim = { value: 'sim', checked: false, addEventListener: (_, fn) => { callbacks.sim = fn; } };
    const nao = { value: 'nao', checked: false, addEventListener: (_, fn) => { callbacks.nao = fn; } };
    const campos = { hidden: true, disabled: true };
    const acertos = { setCustomValidity() {}, addEventListener() {} };
    const form = { querySelectorAll: () => [sim, nao], addEventListener: (_, fn) => { callbacks.reset = fn; } };
    const contexto = vm.createContext({
        document: { getElementById: id => id === 'campos_resultado_questoes' ? campos : acertos },
        formResultado: form, window: {}, validarQuantidadeAcertos() {}
    });
    vm.runInContext(codigo.slice(inicio, fim), contexto);
    sim.checked = true; callbacks.sim();
    assert.equal(campos.hidden, false); assert.equal(campos.disabled, false);
    sim.checked = false; nao.checked = true; callbacks.nao();
    assert.equal(campos.hidden, true); assert.equal(campos.disabled, true);
    callbacks.reset(); assert.equal(campos.hidden, true);
});
