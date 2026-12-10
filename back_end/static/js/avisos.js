(function () {
    let fila = Promise.resolve();

    function abrir({ titulo, mensagem = '', tipo = 'info', confirmar = false, acao = 'Continuar' }) {
        const dialogo = document.createElement('dialog');
        dialogo.className = 'sm-aviso';
        dialogo.setAttribute('aria-labelledby', 'sm-aviso-titulo');
        dialogo.innerHTML = '<div class="sm-aviso-conteudo"><span class="sm-aviso-icone" aria-hidden="true"><i></i></span><h2 id="sm-aviso-titulo"></h2><p></p><div class="sm-aviso-acoes"><button type="button" class="sm-aviso-cancelar">Cancelar</button><button type="button" class="sm-aviso-confirmar"></button></div></div>';
        dialogo.dataset.tipo = tipo;
        dialogo.querySelector('i').className = tipo === 'sucesso' ? 'bi bi-check-circle' : tipo === 'erro' ? 'bi bi-exclamation-circle' : 'bi bi-question-circle';
        dialogo.querySelector('h2').textContent = titulo;
        const texto = dialogo.querySelector('p');
        texto.textContent = mensagem;
        texto.hidden = !mensagem;
        dialogo.querySelector('.sm-aviso-cancelar').hidden = !confirmar;
        dialogo.querySelector('.sm-aviso-confirmar').textContent = acao;
        document.body.append(dialogo);
        return new Promise(resolve => {
            dialogo.querySelector('.sm-aviso-confirmar').addEventListener('click', () => dialogo.close('confirmar'));
            dialogo.querySelector('.sm-aviso-cancelar').addEventListener('click', () => dialogo.close('cancelar'));
            dialogo.addEventListener('close', () => { const aceitou = dialogo.returnValue === 'confirmar'; dialogo.remove(); resolve(aceitou); }, { once: true });
            dialogo.showModal();
        });
    }

    function enfileirar(opcoes) {
        const resultado = fila.then(() => abrir(opcoes));
        fila = resultado.catch(() => {});
        return resultado;
    }

    window.StudyMetricsAvisos = {
        mostrar: opcoes => enfileirar(opcoes),
        confirmar: opcoes => enfileirar({ ...opcoes, confirmar: true })
    };
})();
