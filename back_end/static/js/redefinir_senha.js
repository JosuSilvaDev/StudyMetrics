(() => {
    const formulario = document.getElementById('form-redefinir-senha');
    const campo = formulario.elements.namedItem('token');
    if (!campo.value) campo.value = location.hash.slice(1);
    if (location.hash) history.replaceState(null, '', location.pathname);
    const valido = /^[A-Za-z0-9_-]{43}$/.test(campo.value);
    formulario.hidden = !valido;
    document.getElementById('redefinicao-sem-link').hidden = valido;
})();
