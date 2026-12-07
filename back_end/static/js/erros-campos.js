(() => {
    const erros = new WeakMap();
    let contador = 0;
    let focoPendente = false;

    function nomeCampo(campo) {
        if (campo.type === 'radio') {
            const titulo = campo.closest('.campo')?.querySelector('.titulo-motivos, legend, label');
            if (titulo) return titulo.textContent.trim().replace(/\s+/g, ' ');
        }
        return campo.labels?.[0]?.textContent.replace(/\s+/g, ' ').replace(/\*/g, '').trim()
            || campo.getAttribute('aria-label') || campo.placeholder || 'este campo';
    }
    function mensagemValidade(campo) {
        const nome = nomeCampo(campo);
        const v = campo.validity;
        if (v.valueMissing) return campo.type === 'radio' ? `Selecione uma opção para ${nome}.` : campo.tagName === 'SELECT' ? `Selecione ${nome}.` : `Preencha ${nome}.`;
        if (v.typeMismatch && campo.type === 'email') return 'Digite um endereço de e-mail válido.';
        if (v.typeMismatch && campo.type === 'url') return 'Digite um endereço válido, começando com http:// ou https://.';
        if (v.rangeUnderflow) return `${nome} deve ser maior ou igual a ${campo.min}.`;
        if (v.rangeOverflow) return `${nome} deve ser menor ou igual a ${campo.max}.`;
        if (v.tooShort) return `${nome} deve ter pelo menos ${campo.minLength} caracteres.`;
        if (v.tooLong) return `${nome} deve ter no máximo ${campo.maxLength} caracteres.`;
        if (v.stepMismatch) return `Informe um valor permitido para ${nome}.`;
        if (v.badInput) return `Informe um valor válido para ${nome}.`;
        if (v.patternMismatch) return campo.title || `Confira o formato de ${nome}.`;
        return campo.validationMessage || `Confira ${nome}.`;
    }
    function mostrar(campo, texto, opcoes = {}) {
        if (!campo) return;
        let registro = erros.get(campo);
        if (!registro) {
            const grupo = campo.type === 'radio' ? campo.closest('.motivos') : null;
            const ancora = grupo || campo.closest('.input-com-icone, .campo-pesquisa-controle') || campo;
            const mensagem = document.createElement('p');
            mensagem.id = `erro-campo-${++contador}`;
            mensagem.className = 't-error-msg';
            mensagem.setAttribute('aria-live', 'polite');
            ancora.insertAdjacentElement('afterend', mensagem);
            registro = {mensagem, alvo: grupo || campo};
            erros.set(campo, registro);
            const descricoes = (campo.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
            campo.setAttribute('aria-describedby', [...descricoes, mensagem.id].join(' '));
        }
        registro.mensagem.textContent = texto;
        registro.mensagem.classList.add('is-error');
        registro.alvo.classList.add('t-input', 'is-error');
        campo.setAttribute('aria-invalid', 'true');
        registro.alvo.classList.remove('is-shaking');
        void registro.alvo.offsetWidth;
        registro.alvo.classList.add('is-shaking');
        if (opcoes.focar) campo.focus();
    }
    function limpar(campo) {
        const registro = erros.get(campo);
        if (!registro) return;
        registro.alvo.classList.remove('is-error', 'is-shaking');
        registro.mensagem.classList.remove('is-error');
        campo.removeAttribute('aria-invalid');
    }
    document.addEventListener('invalid', evento => {
        const campo = evento.target;
        evento.preventDefault();
        mostrar(campo, mensagemValidade(campo));
        if (!focoPendente) {
            focoPendente = true;
            requestAnimationFrame(() => {
                focoPendente = false;
                if (campo.isConnected && campo.getClientRects().length) campo.focus();
            });
        }
    }, true);
    for (const evento of ['input', 'change']) document.addEventListener(evento, e => {
        const campo = e.target;
        if (!campo.matches?.('input, select, textarea')) return;
        if (campo.type === 'radio' && campo.name && campo.form) {
            for (const outro of campo.form.elements) if (outro.name === campo.name && outro.type === 'radio') limpar(outro);
        } else if (campo.type !== 'search' && campo.validity.valid && (!campo.required || campo.value.trim())) limpar(campo);
    });
    document.addEventListener('submit', evento => {
        const campo = [...evento.target.elements].find(el => el.required && !el.disabled && ['text', 'search', 'textarea'].includes(el.type) && !el.value.trim());
        if (campo) {
            evento.preventDefault();
            evento.stopImmediatePropagation();
            mostrar(campo, `Preencha ${nomeCampo(campo)}.`, {focar:true});
        }
    }, true);
    document.addEventListener('reset', evento => {
        for (const campo of evento.target.elements) limpar(campo);
    }, true);
    function mostrarFormulario(form, texto) {
        let mensagem = form.querySelector('.t-form-error');
        if (!mensagem) {
            mensagem = document.createElement('p');
            mensagem.className = 't-error-msg t-form-error';
            mensagem.setAttribute('role', 'alert');
            const botao = form.querySelector('[type="submit"]');
            (botao || form).insertAdjacentElement(botao ? 'afterend' : 'beforeend', mensagem);
        }
        mensagem.textContent = texto;
        mensagem.classList.add('is-error');
    }
    document.addEventListener('input', evento => {
        evento.target.form?.querySelector('.t-form-error')?.classList.remove('is-error');
    });
    document.addEventListener('reset', evento => evento.target.querySelector('.t-form-error')?.classList.remove('is-error'), true);
    window.StudyMetricsErros = {mostrar, limpar, mostrarFormulario};
})();
