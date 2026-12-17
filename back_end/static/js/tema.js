// A identidade é a da página renderizada. Outra aba pode ter trocado o cookie de sessão.
(function () {
    const {usuario, legado, csrf} = document.currentScript.dataset;
    const contaAtiva = 'studymetrics-conta-ativa';
    if (usuario || location.pathname === '/login') {
        try { localStorage.setItem(contaAtiva, usuario || ''); } catch { /* A API também verifica a conta. */ }
    }
    if (!usuario) return;

    function conferirConta() {
        let ativa;
        try { ativa = localStorage.getItem(contaAtiva); } catch { /* Verifica a sessão no servidor. */ }
        if (ativa !== usuario) {
            document.documentElement.hidden = true;
            location.replace('/');
        }
    }
    window.addEventListener('storage', e => { if (e.key === contaAtiva) conferirConta(); });
    window.addEventListener('pageshow', e => { if (e.persisted) conferirConta(); });

    function chaveLocal(nome) {
        const chave = `${nome}:${usuario}`;
        // Dados sem dono são anteriores à autenticação. Só a conta vinculada pode migrá-los.
        if (legado === '1') {
            try {
                if (localStorage.getItem(chave) === null) {
                    const anterior = localStorage.getItem(nome);
                    if (anterior !== null) {
                        localStorage.setItem(chave, anterior);
                        localStorage.removeItem(nome);
                    }
                }
            } catch { /* Em caso de falha o original permanece no navegador. */ }
        }
        return chave;
    }
    const chaveAtualizacao = `studymetrics-dados-atualizados:${usuario}`;
    function notificarDados() {
        try { localStorage.setItem(chaveAtualizacao, `${Date.now()}-${Math.random()}`); } catch { /* O dashboard também consulta a API. */ }
    }
    window.StudyMetrics = {chaveLocal, chaveAtualizacao, notificarDados};

    const original = window.fetch;
    if (!original) return;
    window.fetch = function (recurso, opcoes = {}) {
        const pedido = recurso instanceof Request ? recurso : null;
        const url = new URL(pedido ? pedido.url : recurso, location.href);
        if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) {
            return original.call(this, recurso, opcoes);
        }
        const headers = new Headers(opcoes.headers || pedido?.headers);
        headers.set('X-StudyMetrics-User', usuario);
        const metodo = (opcoes.method || pedido?.method || 'GET').toUpperCase();
        if (!['GET', 'HEAD', 'OPTIONS', 'TRACE'].includes(metodo)) {
            const token = document.cookie.split('; ').find(item => item.startsWith('studymetrics_csrf='));
            headers.set('X-CSRFToken', token ? decodeURIComponent(token.slice('studymetrics_csrf='.length)) : csrf);
        }
        return original.call(this, recurso, {...opcoes, headers});
    };
})();

// Aplica a preferência antes da pintura e a compartilha entre todas as páginas.
(function () {
    const chave = "studymetrics-tema";
    let salvo = null;
    try { salvo = localStorage.getItem(chave); } catch (erro) { /* O tema continua disponível nesta página. */ }
    const preferenciaSistema = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
    let atual = salvo === "escuro" || salvo === "claro" ? salvo : (preferenciaSistema ? "escuro" : "claro");

    function aplicar(tema) {
        atual = tema;
        document.documentElement.dataset.tema = tema;
        document.documentElement.style.colorScheme = tema === "escuro" ? "dark" : "light";
        document.querySelectorAll("[data-alternar-tema]").forEach(botao => {
            const escuro = tema === "escuro";
            botao.setAttribute("aria-pressed", String(escuro));
            botao.setAttribute("aria-label", escuro ? "Ativar modo claro" : "Ativar modo escuro");
            const texto = botao.querySelector("[data-tema-rotulo]");
            const icone = botao.querySelector("i");
            if (texto) texto.textContent = escuro ? "Modo claro" : "Modo escuro";
            if (icone) icone.className = escuro ? "bi bi-sun" : "bi bi-moon-stars";
        });
    }
    aplicar(atual);
    document.addEventListener("DOMContentLoaded", () => {
        aplicar(atual);
        document.querySelectorAll("[data-alternar-tema]").forEach(botao => botao.addEventListener("click", () => {
            aplicar(atual === "escuro" ? "claro" : "escuro");
            try { localStorage.setItem(chave, atual); } catch (erro) { /* Mantém o tema até sair da página. */ }
            window.dispatchEvent(new CustomEvent("studymetrics:tema", {detail: atual}));
        }));
    });
    window.addEventListener("storage", evento => {
        if (evento.key === chave && (evento.newValue === "claro" || evento.newValue === "escuro")) {
            aplicar(evento.newValue);
            window.dispatchEvent(new CustomEvent("studymetrics:tema", {detail: atual}));
        }
    });
})();
