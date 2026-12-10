const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");

const codigo = fs.readFileSync(path.join(__dirname, "../static/js/caderno_de_erro.js"), "utf8");
const trecho = codigo.slice(codigo.indexOf("function separarAlternativas("), codigo.indexOf('tipoQuestao.addEventListener("change"'));
const contexto = vm.createContext({
    document: { createElement: () => ({ children: [], append(...filhos) { this.children.push(...filhos); } }) },
    avisoGabarito: { hidden: false },
    gabaritoMultiplaEscolha: { children: [], replaceChildren() { this.children = []; }, append(opcao) { this.children.push(opcao); }, querySelector() { return this.children.map(opcao => opcao.children[0]).find(radio => radio.checked) || null; } },
    campoAlternativas: { value: "texto", setCustomValidity(mensagem) { this.erro = mensagem; }, reportValidity() {} }
});
vm.runInContext(trecho, contexto);

for (const quantidade of [4, 5]) {
    for (const separado of [false, true]) {
        test(`${quantidade} alternativas com letra ${separado ? "em linha própria" : "junto ao texto"}`, () => {
            const letras = "ABCDE".slice(0, quantidade).split("");
            const texto = letras.map(letra => separado ? `${letra}\nTexto ${letra}\ncontinuação ${letra}` : `${letra}) Texto ${letra}\ncontinuação ${letra}`).join("\n");
            const resultado = contexto.separarAlternativas(texto);
            assert.equal(resultado.erro, undefined);
            assert.deepEqual(Object.keys(resultado.alternativas), letras);
            assert.equal(resultado.alternativas.D, "Texto D\ncontinuação D");
            contexto.mostrarGabaritoMultiplaEscolha(resultado);
            assert.deepEqual(contexto.gabaritoMultiplaEscolha.children.map(item => item.children[0].value), letras);
            assert.equal(contexto.gabaritoMultiplaEscolha.children[3].children[0].value, "D");
            assert.ok(contexto.gabaritoMultiplaEscolha.children.every(item => item.children[0].required));
        });
    }
}

test("trocar o tipo mostra apenas os campos correspondentes", () => {
    const inicio = codigo.indexOf("function atualizarTipo(");
    const fim = codigo.indexOf("function separarAlternativas(", inicio);
    const pagina = vm.createContext({
        tipoQuestao: { tipo: null, querySelector() { return this.tipo ? { value: this.tipo } : null; } },
        form: {}, camposMultiplaEscolha: {}, gabaritoCertoErrado: {}, rotuloEnunciado: {}, enunciado: {}
    });
    vm.runInContext(codigo.slice(inicio, fim), pagina);
    pagina.atualizarTipo();
    assert.equal(pagina.form.hidden, true);
    pagina.tipoQuestao.tipo = "mc"; pagina.atualizarTipo();
    assert.equal(pagina.form.hidden, false);
    assert.equal(pagina.camposMultiplaEscolha.disabled, false);
    assert.equal(pagina.gabaritoCertoErrado.disabled, true);
    pagina.tipoQuestao.tipo = "ce"; pagina.atualizarTipo();
    assert.equal(pagina.camposMultiplaEscolha.disabled, true);
    assert.equal(pagina.gabaritoCertoErrado.disabled, false);
    pagina.tipoQuestao.tipo = "mc"; pagina.atualizarTipo();
    assert.equal(pagina.camposMultiplaEscolha.disabled, false);
});

test("aponta alternativas duplicadas e sem texto", () => {
    assert.match(contexto.separarAlternativas("A) Um\nB) Dois\nB) Outro").erro, /alternativa B.*duplicada/);
    assert.match(contexto.separarAlternativas("A) Um\nB)\nC) Três").erro, /alternativa B.*sem texto/);
    assert.match(contexto.separarAlternativas("A) Um\nB").erro, /alternativa B.*sem texto/);
});

test("aceita alternativas coladas na mesma linha", () => {
    const resultado = contexto.separarAlternativas("A) Um B) Dois C) Três D) Quatro");
    assert.deepEqual(Object.keys(resultado.alternativas), ["A", "B", "C", "D"]);
});

test("atualizar alternativas conserva o gabarito escolhido quando ele continua disponível", () => {
    const resultado = contexto.separarAlternativas("A) Um\nB) Dois\nC) Três\nD) Quatro");
    contexto.mostrarGabaritoMultiplaEscolha(resultado);
    contexto.gabaritoMultiplaEscolha.children.forEach(item => { item.children[0].checked = item.children[0].value === "D"; });
    contexto.mostrarGabaritoMultiplaEscolha(resultado);
    assert.equal(contexto.gabaritoMultiplaEscolha.querySelector('input:checked').value, "D");
});

test("histórico renderiza alternativas sem mostrar o gabarito", () => {
    const inicio = codigo.indexOf("function formatarData(");
    const fim = codigo.indexOf("function desenharResumo(", inicio);
    const tabela = { innerHTML: "" };
    const pagina = vm.createContext({
        filtroAtual: "todos", corpoTabela: tabela, buscaErros: { value: "" },
        paginaErros: 1, errosPorPagina: 10, contagemErros: {},
        paginacaoErros: { replaceChildren() {} },
        erros: [{ criado_em: "2026-01-01 12:00:00", materia: "Direito", assunto: "Tema",
            questao: "Questão", motivo: "nao_sabia", para_revisar: 0,
            resposta_correta: "D", alternativas: JSON.stringify({ A: "Um", B: "Dois", C: "Três", D: "Quatro" }) },
            { criado_em: "2026-01-01 12:00:00", materia: "Direito", assunto: "Tema", questao: "Afirmação",
              motivo: "nao_sabia", para_revisar: 0, resposta_correta: "Errado", alternativas: null }],
        escapar: texto => texto || "", infoMotivo: () => ({ icone: "bi-question-circle", nome: "Não sabia" })
    });
    vm.runInContext(codigo.slice(inicio, fim) + "\ndesenharTabela();", pagina);
    assert.doesNotMatch(tabela.innerHTML, /Gabarito:/);
    assert.match(tabela.innerHTML, /D\) Quatro/);
});

test("histórico pagina e combina busca com o filtro de revisão", () => {
    const inicio = codigo.indexOf("function formatarData(");
    const fim = codigo.indexOf("function desenharResumo(", inicio);
    const tabela = { innerHTML: "" };
    const botoes = { children: [], replaceChildren() { this.children = []; }, append(item) { this.children.push(item); } };
    const pagina = vm.createContext({
        filtroAtual: "todos", corpoTabela: tabela, buscaErros: { value: "" },
        paginaErros: 1, errosPorPagina: 10, contagemErros: {}, paginacaoErros: botoes,
        document: { createElement: () => ({ setAttribute() {}, addEventListener() {} }) },
        erros: Array.from({ length: 25 }, (_, i) => ({ criado_em: "2026-01-01 12:00:00", materia: i < 12 ? "Direito" : "Português", assunto: `Tema ${i + 1}`, questao: "Questão", motivo: "chute", para_revisar: i % 2 })),
        escapar: texto => texto || "", infoMotivo: () => ({ icone: "bi-dice", nome: "Chute" })
    });
    vm.runInContext(codigo.slice(inicio, fim) + "\ndesenharTabela();", pagina);
    assert.equal((tabela.innerHTML.match(/<tr>/g) || []).length, 10);
    assert.equal(botoes.children.length, 3);
    pagina.paginaErros = 3;
    pagina.desenharTabela();
    assert.equal((tabela.innerHTML.match(/<tr>/g) || []).length, 5);
    pagina.buscaErros.value = "Direito";
    pagina.filtroAtual = "revisar";
    pagina.paginaErros = 1;
    pagina.desenharTabela();
    assert.equal((tabela.innerHTML.match(/<tr>/g) || []).length, 6);
    assert.match(pagina.contagemErros.textContent, /de 6 questões/);
    pagina.buscaErros.value = "inexistente";
    pagina.desenharTabela();
    assert.match(tabela.innerHTML, /Nenhum erro encontrado/);
    assert.equal(botoes.children.length, 0);
});
