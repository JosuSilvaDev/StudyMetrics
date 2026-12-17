(() => {
    const painel = document.querySelector('.painel-admin');
    const status = document.getElementById('admin-processando');
    let pendente = false;
    painel.addEventListener('submit', evento => {
        if (pendente) {
            evento.preventDefault();
            return;
        }
        pendente = true;
        status.hidden = false;
    });
    window.addEventListener('pageshow', () => {
        pendente = false;
        status.hidden = true;
    });
})();
