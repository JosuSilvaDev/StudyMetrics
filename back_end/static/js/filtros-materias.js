(() => {
    const filtros = [];
    const movimentoReduzido = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    function criarFiltro(select, rotulo) {
        const wrapper = document.createElement('div');
        wrapper.className = 'filtro-animado';
        select.before(wrapper);
        wrapper.append(select);

        const botao = document.createElement('button');
        botao.type = 'button';
        botao.className = 'filtro-animado-botao';
        botao.setAttribute('aria-expanded', 'false');
        const valor = document.createElement('span');
        const seta = document.createElement('i');
        seta.className = 'bi bi-chevron-down';
        seta.setAttribute('aria-hidden', 'true');
        botao.append(valor, seta);

        const painel = document.createElement('div');
        painel.id = `${select.id}-opcoes`;
        painel.className = 'filtro-animado-opcoes t-toast';
        painel.hidden = true;
        painel.inert = true;
        painel.setAttribute('role', 'group');
        painel.setAttribute('aria-label', rotulo);
        botao.setAttribute('aria-controls', painel.id);
        const opcoes = [...select.options].map(opcao => {
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'filtro-animado-opcao';
            item.textContent = opcao.textContent.trim();
            item.dataset.valor = opcao.value;
            painel.appendChild(item);
            return item;
        });
        wrapper.append(botao, painel);
        select.hidden = true;
        select.style.display = 'none';
        let fechamento;
        let quadro;

        function sincronizar() {
            valor.textContent = select.selectedOptions[0].textContent.trim();
            botao.setAttribute('aria-label', `${rotulo}: ${valor.textContent}`);
            opcoes.forEach(opcao => {
                const ativo = opcao.dataset.valor === select.value;
                opcao.classList.toggle('ativo', ativo);
                if (ativo) opcao.setAttribute('aria-current', 'true');
                else opcao.removeAttribute('aria-current');
            });
        }
        function fechar(devolverFoco = false) {
            if (botao.getAttribute('aria-expanded') !== 'true') return;
            clearTimeout(fechamento);
            cancelAnimationFrame(quadro);
            botao.setAttribute('aria-expanded', 'false');
            painel.inert = true;
            painel.classList.remove('is-open');
            if (devolverFoco) botao.focus();
            const token = getComputedStyle(painel).getPropertyValue('--toast-close').trim();
            const duracao = token.endsWith('ms') ? parseFloat(token) : parseFloat(token) * 1000;
            fechamento = setTimeout(() => { painel.hidden = true; }, movimentoReduzido() ? 0 : (Number.isFinite(duracao) ? duracao : 250));
        }
        function abrir(moverFoco = false) {
            filtros.forEach(outro => { if (outro !== filtro) outro.fechar(); });
            clearTimeout(fechamento);
            painel.hidden = false;
            painel.inert = false;
            botao.setAttribute('aria-expanded', 'true');
            // Primeiro pinta o estado fechado, depois inicia a transição de entrada.
            void painel.offsetWidth;
            quadro = requestAnimationFrame(() => painel.classList.add('is-open'));
            if (moverFoco) (opcoes.find(opcao => opcao.dataset.valor === select.value) || opcoes[0]).focus();
        }
        const filtro = {wrapper, fechar};
        filtros.push(filtro);
        botao.addEventListener('click', () => botao.getAttribute('aria-expanded') === 'true' ? fechar() : abrir());
        botao.addEventListener('keydown', evento => {
            if (evento.key === 'ArrowDown' || evento.key === 'ArrowUp') { evento.preventDefault(); abrir(true); }
            else if (evento.key === 'Escape') fechar();
        });
        painel.addEventListener('click', evento => {
            const opcao = evento.target.closest('.filtro-animado-opcao');
            if (!opcao) return;
            select.value = opcao.dataset.valor;
            sincronizar();
            select.dispatchEvent(new Event('change', {bubbles:true}));
            fechar(true);
        });
        painel.addEventListener('keydown', evento => {
            if (evento.key === 'Escape') { evento.preventDefault(); fechar(true); return; }
            const indice = opcoes.indexOf(document.activeElement);
            let proximo;
            if (evento.key === 'ArrowDown') proximo = (indice + 1) % opcoes.length;
            else if (evento.key === 'ArrowUp') proximo = (indice - 1 + opcoes.length) % opcoes.length;
            else if (evento.key === 'Home') proximo = 0;
            else if (evento.key === 'End') proximo = opcoes.length - 1;
            else return;
            evento.preventDefault();
            opcoes[proximo].focus();
        });
        wrapper.addEventListener('focusout', evento => {
            if (!wrapper.contains(evento.relatedTarget)) fechar();
        });
        select.addEventListener('change', sincronizar);
        sincronizar();
    }
    criarFiltro(document.getElementById('filtroDificuldade'), 'Filtrar por dificuldade');
    criarFiltro(document.getElementById('filtroPrioridade'), 'Filtrar por prioridade');
    document.addEventListener('pointerdown', evento => filtros.forEach(filtro => {
        if (!filtro.wrapper.contains(evento.target)) filtro.fechar();
    }));
})();
