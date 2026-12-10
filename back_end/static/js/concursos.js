(() => {
    const busca = document.getElementById('busca-concurso');
    const status = document.getElementById('catalogo-status');
    const resultados = document.getElementById('catalogo-resultados');
    const detalhe = document.getElementById('catalogo-detalhe');
    let encontrados = [];
    let selecionado = null;
    let sequencia = 0;
    let timer;
    let importando = false;
    let timerFechamentoEdital;
    const posicoesCartoes = new WeakMap();
    let timerRolagem;

    function comportamentoRolagem() {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    }

    // A importação considera nomes equivalentes mesmo com acentos e caixa diferentes.
    const normalizar = texto => texto.trim().replace(/\s+/g, ' ').normalize('NFKD')
        .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

    async function atualizarAssuntos(cartao) {
        const painel = cartao.querySelector('.catalogo-assuntos');
        const botao = cartao.querySelector('.catalogo-ver-assuntos');
        const materia = selecionado?.materias.find(m => m.id === botao.dataset.materia);
        if (!materia) return;
        painel.textContent = 'Carregando assuntos...';
        try {
            const resposta = await fetch('/api/materias');
            if (!resposta.ok) throw new Error();
            const registros = await resposta.json();
            if (!cartao.isConnected) return;
            const assuntos = registros.filter(m => normalizar(m.nome) === normalizar(materia.nome));
            painel.innerHTML = assuntos.length
                ? `<p class="catalogo-assuntos-titulo">Assuntos no seu plano</p><ul>${assuntos.map(item => `<li><span>${escapar(item.assunto)}</span><button type="button" class="catalogo-apagar-assunto" data-id="${item.id}" aria-label="Apagar ${escapar(item.assunto)}">Apagar</button></li>`).join('')}</ul>`
                : '<p>Esta matéria ainda não tem assuntos no seu plano.</p>';
        } catch (_) {
            painel.textContent = 'Não foi possível carregar os assuntos. Tente novamente.';
        }
    }

    busca.addEventListener('input', () => {
        clearTimeout(timer);
        const consulta = busca.value.trim();
        const pedido = ++sequencia;
        window.StudyMetricsErros?.limpar(busca);
        resultados.replaceChildren();
        detalhe.hidden = true;
        selecionado = null;
        status.textContent = '';
        if (!consulta) return;
        status.textContent = 'Buscando editais…';
        timer = setTimeout(async () => {
            try {
                const resposta = await fetch('/api/concursos?q=' + encodeURIComponent(consulta));
                if (!resposta.ok) throw new Error();
                const dados = await resposta.json();
                if (pedido !== sequencia) return;
                encontrados = dados;
                status.textContent = dados.length ? `${dados.length} resultado(s) encontrado(s).` : '';
                if (!dados.length) window.StudyMetricsErros?.mostrar(busca, 'Nenhum edital cadastrado para essa busca');
                resultados.innerHTML = dados.map((item, indice) => `<button type="button" class="catalogo-resultado" data-resultado="${indice}"><strong>${escapar(item.sigla)} · ${escapar(item.cargo)}</strong><span>${escapar(item.orgao)} · ${escapar(item.ano)}${item.numero ? ' · Edital nº ' + escapar(item.numero) : ''}</span></button>`).join('');
            } catch (_) {
                if (pedido === sequencia) {
                    status.textContent = '';
                    window.StudyMetricsErros?.mostrar(busca, 'Não foi possível buscar os editais. Tente novamente.');
                }
            }
        }, 200);
    });
    resultados.addEventListener('click', evento => {
        const botao = evento.target.closest('[data-resultado]');
        if (!botao) return;
        selecionado = encontrados[Number(botao.dataset.resultado)];
        detalhe.hidden = false;
        detalhe.innerHTML = `<div class="catalogo-detalhe-topo"><div><span class="subtitulo">${escapar(selecionado.sigla)} · ${escapar(selecionado.ano)}${selecionado.numero ? ' · Edital nº ' + escapar(selecionado.numero) : ''}</span><h3>${escapar(selecionado.cargo)}</h3><p>${escapar(selecionado.orgao)}</p><p>${escapar(selecionado.base)}</p></div><a class="t-learn" href="${escapar(selecionado.url)}" target="_blank" rel="noopener noreferrer">Ver edital oficial <span class="t-learn-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path class="t-learn-arm t-learn-arm-top" d="M6 4L10 8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/><path class="t-learn-arm t-learn-arm-bot" d="M10 8L6 12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span></a></div><button type="button" class="catalogo-recolher" aria-expanded="true" aria-controls="catalogo-detalhe-conteudo">Minimizar edital <i class="bi bi-chevron-up" aria-hidden="true"></i></button><div class="catalogo-colapso" data-open="true"><div class="catalogo-colapso-painel"><div id="catalogo-detalhe-conteudo" class="t-dropdown is-open" data-origin="top-center"><fieldset class="catalogo-materias"><legend>Escolha as matérias</legend>${selecionado.materias.map(m => `<div class="catalogo-materia t-acc" data-open="false"><div class="catalogo-materia-topo"><input type="checkbox" value="${escapar(m.id)}" aria-label="Selecionar ${escapar(m.nome)}" checked><button type="button" class="catalogo-ver-assuntos" data-materia="${escapar(m.id)}" aria-expanded="false" aria-controls="assuntos-${escapar(m.id)}"><strong>${escapar(m.nome)}</strong><small>${m.assuntos.length} assunto(s) no edital</small><span class="catalogo-ver-texto"><span class="catalogo-ver-rotulo">Ver assuntos no plano</span> <span class="t-acc-chevron" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M4 6.5L8 10.5L12 6.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg></span></span></button></div><div class="t-acc-panel" id="assuntos-${escapar(m.id)}" inert><div class="t-acc-panel-inner"><div class="catalogo-assuntos"></div></div></div></div>`).join('')}</fieldset><button class="btn-principal catalogo-adicionar" type="button">Adicionar ao meu plano</button><p class="catalogo-mensagem" role="status" aria-live="polite"></p></div></div></div>`;
        detalhe.querySelector('h3').setAttribute('tabindex', '-1');
        detalhe.querySelector('h3').focus();
    });
    detalhe.addEventListener('change', () => {
        detalhe.querySelector('.catalogo-adicionar').disabled = importando || !detalhe.querySelector('input:checked');
    });
    detalhe.addEventListener('click', async evento => {
        const recolher = evento.target.closest('.catalogo-recolher');
        if (recolher) {
            const conteudo = detalhe.querySelector('#catalogo-detalhe-conteudo');
            const colapso = detalhe.querySelector('.catalogo-colapso');
            const aberto = recolher.getAttribute('aria-expanded') === 'true';
            clearTimeout(timerFechamentoEdital);
            colapso.dataset.open = String(!aberto);
            conteudo.inert = aberto;
            conteudo.classList.toggle('is-open', !aberto);
            conteudo.classList.toggle('is-closing', aberto);
            if (aberto) {
                const valor = getComputedStyle(conteudo).getPropertyValue('--dropdown-close-dur').trim();
                const duracao = valor.endsWith('ms') ? parseFloat(valor) : parseFloat(valor) * 1000;
                const espera = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : (Number.isFinite(duracao) ? duracao : 150);
                timerFechamentoEdital = setTimeout(() => conteudo.classList.remove('is-closing'), espera);
            }
            recolher.setAttribute('aria-expanded', String(!aberto));
            recolher.innerHTML = aberto
                ? 'Mostrar edital <i class="bi bi-chevron-down" aria-hidden="true"></i>'
                : 'Minimizar edital <i class="bi bi-chevron-up" aria-hidden="true"></i>';
            return;
        }
        const abrir = evento.target.closest('.catalogo-ver-assuntos');
        if (abrir) {
            const cartao = abrir.closest('.catalogo-materia');
            const aberto = abrir.getAttribute('aria-expanded') === 'true';
            clearTimeout(timerRolagem);
            if (!aberto) posicoesCartoes.set(cartao, window.scrollY);
            abrir.setAttribute('aria-expanded', String(!aberto));
            abrir.querySelector('.catalogo-ver-rotulo').textContent = aberto ? 'Ver assuntos no plano' : 'Ocultar assuntos';
            cartao.dataset.open = String(!aberto);
            cartao.querySelector('.t-acc-panel').inert = aberto;
            if (!aberto) {
                await atualizarAssuntos(cartao);
                if (cartao.isConnected && cartao.dataset.open === 'true') {
                    timerRolagem = setTimeout(() => {
                        if (cartao.isConnected && cartao.dataset.open === 'true') {
                            cartao.scrollIntoView({behavior: comportamentoRolagem(), block:'center'});
                        }
                    }, 250);
                }
            } else {
                const posicao = posicoesCartoes.get(cartao);
                if (posicao !== undefined) {
                    timerRolagem = setTimeout(() => window.scrollTo({top:posicao, behavior:comportamentoRolagem()}), 250);
                }
            }
            return;
        }
        const apagar = evento.target.closest('.catalogo-apagar-assunto');
        if (!apagar || apagar.disabled) return;
        const assunto = apagar.closest('li').querySelector('span').textContent;
        if (!await window.StudyMetricsAvisos.confirmar({ titulo: 'Apagar assunto?', mensagem: `Apagar o assunto "${assunto}" do plano de estudos?`, acao: 'Apagar' })) return;
        const cartao = apagar.closest('.catalogo-materia');
        apagar.disabled = true;
        try {
            const resposta = await fetch('/api/materias/' + encodeURIComponent(apagar.dataset.id), {method:'DELETE'});
            if (!resposta.ok) throw new Error();
            await carregarMaterias();
            if (cartao.isConnected) await atualizarAssuntos(cartao);
        } catch (_) {
            if (cartao.isConnected) {
                apagar.disabled = false;
                window.StudyMetricsAvisos.mostrar({ tipo: 'erro', titulo: 'Não foi possível apagar', mensagem: 'Tente novamente.' });
            }
        }
    });
    detalhe.addEventListener('click', async evento => {
        const botao = evento.target.closest('.catalogo-adicionar');
        if (!botao || importando || !selecionado) return;
        const ids = [...detalhe.querySelectorAll('input:checked')].map(input => input.value);
        if (!ids.length) return;
        const item = selecionado;
        const mensagem = detalhe.querySelector('.catalogo-mensagem');
        importando = true;
        botao.disabled = true;
        botao.textContent = 'Adicionando…';
        mensagem.textContent = '';
        try {
            const resposta = await fetch('/api/concursos/importar', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({orgao_id:item.orgao_id, edital_id:item.edital_id, cargo_id:item.cargo_id, materias:ids})});
            const dados = await resposta.json();
            if (!resposta.ok) throw new Error(dados.erro || 'Não foi possível adicionar as matérias.');
            if (dados.assuntos_adicionados > 0) mostrarSucessoMateria('Matérias adicionadas ao seu plano!');
            await carregarMaterias();
            await Promise.all([...detalhe.querySelectorAll('.catalogo-ver-assuntos[aria-expanded="true"]')]
                .map(aberto => atualizarAssuntos(aberto.closest('.catalogo-materia'))));
            if (detalhe.contains(mensagem)) mensagem.textContent = `${dados.adicionadas} matéria(s) com assuntos adicionados; ${dados.ja_existiam} já estavam completas no plano. ${dados.assuntos_adicionados} assunto(s) incluídos.`;
            else status.textContent = `${dados.adicionadas} matéria(s) com assuntos adicionados; ${dados.ja_existiam} já estavam completas no plano.`;
        } catch (erro) {
            if (detalhe.contains(mensagem)) mensagem.textContent = erro.message || 'Não foi possível adicionar as matérias.';
            else status.textContent = 'Não foi possível adicionar as matérias.';
        } finally {
            importando = false;
            if (detalhe.contains(botao)) { botao.textContent = 'Adicionar ao meu plano'; botao.disabled = !detalhe.querySelector('input:checked'); }
            const novoBotao = detalhe.querySelector('.catalogo-adicionar');
            if (novoBotao && !detalhe.hidden) novoBotao.disabled = !detalhe.querySelector('input:checked');
        }
    });
})();
