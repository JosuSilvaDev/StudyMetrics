(() => {
    const mapa = document.getElementById('he_mapa');
    const meses = document.getElementById('he_mapa_meses');
    const detalhe = document.getElementById('he_mapa_detalhe');
    const rolagem = document.getElementById('he_mapa_rolagem');
    const dataLonga = new Intl.DateTimeFormat('pt-BR', {day:'numeric', month:'long', year:'numeric'});
    const nomesMeses = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

    function formatarTempo(valor) {
        const segundos = Math.max(0, Number(valor) || 0);
        const horas = Math.floor(segundos / 3600);
        const minutos = Math.floor((segundos % 3600) / 60);
        if (horas) return `${horas}h ${String(minutos).padStart(2, '0')}min`;
        if (minutos) return `${minutos}min`;
        return segundos ? `${segundos}s` : '0min';
    }
    function nivel(segundos) {
        if (!segundos) return 0;
        if (segundos <= 1800) return 1;
        if (segundos <= 3600) return 2;
        if (segundos <= 7200) return 3;
        return 4;
    }
    function renderizarCalendario(dias) {
        mapa.replaceChildren();
        meses.replaceChildren();
        if (!dias.length) {
            detalhe.textContent = 'Não há datas disponíveis para este período.';
            return;
        }
        const primeiraData = new Date(`${dias[0].data}T12:00:00`);
        const espacos = primeiraData.getDay();
        const semanas = Math.ceil((espacos + dias.length) / 7);
        mapa.style.setProperty('--he-semanas', semanas);
        meses.style.setProperty('--he-semanas', semanas);
        for (let i = 0; i < espacos; i++) {
            const espaco = document.createElement('span');
            espaco.setAttribute('aria-hidden', 'true');
            mapa.appendChild(espaco);
        }
        const botoes = [];
        let colunaAnterior = -1;
        dias.forEach((dia, indice) => {
            const data = new Date(`${dia.data}T12:00:00`);
            const coluna = Math.floor((espacos + indice) / 7) + 1;
            if ((indice === 0 || data.getDate() === 1) && coluna !== colunaAnterior) {
                const mes = document.createElement('span');
                mes.textContent = nomesMeses[data.getMonth()];
                mes.style.gridColumn = String(coluna);
                meses.appendChild(mes);
                colunaAnterior = coluna;
            }
            const segundos = Math.max(0, Number(dia.segundos) || 0);
            const texto = `${dataLonga.format(data)}: ${segundos ? formatarTempo(segundos) + ' de estudo' : 'nenhum estudo registrado'}`;
            const botao = document.createElement('button');
            botao.type = 'button';
            botao.className = `he-dia he-nivel-${nivel(segundos)}`;
            botao.setAttribute('aria-label', texto);
            botao.title = texto;
            botao.tabIndex = indice === dias.length - 1 ? 0 : -1;
            botao.addEventListener('focus', () => { detalhe.textContent = texto; });
            botao.addEventListener('mouseenter', () => { detalhe.textContent = texto; });
            botao.addEventListener('keydown', evento => {
                let proximo = indice;
                if (evento.key === 'ArrowRight') proximo += 7;
                else if (evento.key === 'ArrowLeft') proximo -= 7;
                else if (evento.key === 'ArrowDown') proximo++;
                else if (evento.key === 'ArrowUp') proximo--;
                else if (evento.key === 'Home') proximo = 0;
                else if (evento.key === 'End') proximo = dias.length - 1;
                else return;
                evento.preventDefault();
                proximo = Math.max(0, Math.min(dias.length - 1, proximo));
                botao.tabIndex = -1;
                botoes[proximo].tabIndex = 0;
                botoes[proximo].focus();
            });
            mapa.appendChild(botao);
            botoes.push(botao);
        });
        const ativos = dias.filter(dia => Number(dia.segundos) > 0).length;
        document.getElementById('he_dias_ano').textContent = `${ativos} ${ativos === 1 ? 'dia estudado' : 'dias estudados'} no período`;
        requestAnimationFrame(() => { rolagem.scrollLeft = rolagem.scrollWidth; });
    }
    async function carregarHistorico() {
        try {
            const resposta = await fetch('/api/horas-estudo');
            if (!resposta.ok) throw new Error('Falha ao consultar a API.');
            const dados = await resposta.json();
            document.getElementById('he_total').textContent = formatarTempo(dados.total_segundos);
            document.getElementById('he_sessoes').textContent = dados.total_sessoes;
            document.getElementById('he_dias').textContent = dados.dias_ativos;
            document.getElementById('he_media').textContent = formatarTempo(dados.media_diaria_segundos);
            renderizarCalendario(dados.historico_anual);
        } catch (erro) {
            document.getElementById('he_erro').style.display = 'block';
            document.getElementById('he_dias_ano').textContent = 'Dados indisponíveis';
            detalhe.textContent = 'Não foi possível carregar o histórico.';
            console.error(erro);
        }
    }
    carregarHistorico();
})();
