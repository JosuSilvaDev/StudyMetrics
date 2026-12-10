const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');

test('respostas são guardadas e podem ser recuperadas após recarregar', () => {
    const codigo = fs.readFileSync(path.join(__dirname, '../static/js/banco_questoes.js'), 'utf8');
    const inicio = codigo.indexOf('function registrarResposta(');
    const fim = codigo.indexOf('function mostrarHistorico(', inicio);
    const gravados = new Map();
    const contexto = vm.createContext({
        respostas: new Map(), historicoRespostas: new Map(), chaveHistorico: 'historico', chave: q => q.id,
        localStorage: { setItem: (k, v) => gravados.set(k, v) }
    });
    vm.runInContext(codigo.slice(inicio, fim), contexto);
    assert.equal(contexto.registrarResposta({ id: '1', resposta_correta: 'Errado' }, 'Certo'), true);
    const primeiro = JSON.parse(gravados.get('historico'))[0][1].primeiroErroEm;
    assert.ok(primeiro);
    assert.equal(contexto.registrarResposta({ id: '1', resposta_correta: 'Errado' }, 'Errado'), true);
    const salvo = JSON.parse(gravados.get('historico'))[0][1];
    assert.equal(salvo.resposta, 'Errado');
    assert.equal(salvo.primeiroErroEm, primeiro);
    contexto.registrarResposta({ id: '2', resposta_correta: 'B' }, 'B');
    contexto.registrarResposta({ id: '1', resposta_correta: 'Errado' }, 'Errado');
    assert.deepEqual(JSON.parse(gravados.get('historico')).map(item => item[0]), ['2', '1']);
    const novaSessao = new Map();
    const historicoRecarregado = new Map(JSON.parse(gravados.get('historico')));
    assert.equal(novaSessao.has('1'), false);
    assert.equal(historicoRecarregado.get('1').primeiroErroEm, primeiro);
});

test('filtros combinam matérias, assunto e situação registrada', () => {
    const codigo = fs.readFileSync(path.join(__dirname, '../static/js/banco_questoes.js'), 'utf8');
    const inicio = codigo.indexOf('function filtrar()');
    const fim = codigo.indexOf('function atualizarMateriasFiltro()', inicio);
    const contexto = vm.createContext({
        questoes: [
            { id: '1', fonte: 'F', materia: 'Direito', assunto: 'Tema', tipo: 'ce', resposta_correta: 'Certo' },
            { id: '2', fonte: 'F', materia: 'Português', assunto: 'Tema', tipo: 'ce', resposta_correta: 'Certo' },
            { id: '3', fonte: 'F', materia: 'Direito', assunto: 'Outro', tipo: 'ce', resposta_correta: 'Certo' }
        ],
        historicoRespostas: new Map([['1', { resposta: 'Certo' }], ['2', { resposta: 'Errado' }]]),
        chave: q => q.id, fonte: { value: '' }, tipo: { value: '' }, assuntoFiltro: { value: '' },
        materiasSelecionadas: new Set(), situacaoFiltro: 'todas', lista: [], indice: 0,
        opcoes() {}, mostrar() {}
    });
    vm.runInContext(codigo.slice(inicio, fim), contexto);
    contexto.situacaoFiltro = 'errei'; contexto.filtrar();
    assert.deepEqual(Array.from(contexto.lista, q => q.id), ['2']);
    contexto.situacaoFiltro = 'nao-resolvidas'; contexto.filtrar();
    assert.deepEqual(Array.from(contexto.lista, q => q.id), ['3']);
    contexto.situacaoFiltro = 'todas'; contexto.materiasSelecionadas.add('Direito'); contexto.assuntoFiltro.value = 'Tema'; contexto.filtrar();
    assert.deepEqual(Array.from(contexto.lista, q => q.id), ['1']);
});

test('resumo calcula acertos sobre as últimas respostas e trata histórico vazio', () => {
    const codigo = fs.readFileSync(path.join(__dirname, '../static/js/banco_desempenho.js'), 'utf8');
    const inicio = codigo.indexOf('function calcularResumo(');
    const fim = codigo.indexOf('function renderizarMaterias(', inicio);
    const contexto = vm.createContext({});
    vm.runInContext(codigo.slice(inicio, fim), contexto);
    const vazio = contexto.calcularResumo([]);
    assert.equal(vazio.total, 0);
    assert.equal(vazio.taxa, null);
    const resumo = contexto.calcularResumo([
        { resposta: 'Certo', questao: { resposta_correta: 'Certo' } },
        { resposta: 'A', questao: { resposta_correta: 'B' } }
    ]);
    assert.equal(resumo.acertos, 1);
    assert.equal(resumo.erros, 1);
    assert.equal(resumo.taxa, 50);
});
