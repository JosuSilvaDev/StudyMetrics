document.querySelectorAll('[data-senha]').forEach(botao => {
    botao.addEventListener('click', () => {
        const campo = document.getElementById(botao.dataset.senha);
        const mostrar = campo.type === 'password';
        campo.type = mostrar ? 'text' : 'password';
        botao.setAttribute('aria-pressed', String(mostrar));
        botao.setAttribute('aria-label', `${mostrar ? 'Ocultar' : 'Mostrar'} ${botao.dataset.senha === 'confirmacao' ? 'confirmação de senha' : 'senha'}`);
        botao.querySelector('i').className = mostrar ? 'bi bi-eye-slash' : 'bi bi-eye';
    });
});
