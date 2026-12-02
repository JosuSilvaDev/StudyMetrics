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
