(() => {
  const $ = id => document.getElementById(id);
  let dados;
  let ultimaRequisicao = 0;
  const data = s => new Date(`${s}T12:00:00Z`);
  const formato = s => new Intl.DateTimeFormat('pt-BR', {day:'2-digit', month:'2-digit', timeZone:'UTC'}).format(data(s));
  const tempo = s => `${Math.floor(s / 3600)}h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}min`;
  async function carregar(inicio) {
    const requisicao = ++ultimaRequisicao;
    try {
      const r = await fetch('/api/metas-semanais' + (inicio ? `?inicio=${encodeURIComponent(inicio)}` : ''), {cache:'no-store'});
      if (!r.ok) throw new Error();
      const resultado = await r.json();
      if (requisicao !== ultimaRequisicao) return;
      dados = resultado;
      $('metas-aviso').textContent = '';
      $('metas-periodo').textContent = `${formato(dados.inicio)} – ${formato(dados.fim)}`;
      $('metas-proxima').disabled = dados.inicio === dados.atual;
      $('metas-resumo').textContent = `${dados.concluidos} de 7 dias concluídos · ${tempo(dados.total_segundos)} · ${dados.total_questoes} questões`;
      $('metas-edicao').hidden = dados.inicio !== dados.atual;
      if (!$('metas-edicao').open) {
        $('metas-minutos').value = dados.meta_segundos / 60;
        $('metas-questoes').value = dados.meta_questoes;
      }
      const nomes = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];
      $('metas-dias').replaceChildren(...dados.dias.map((dia, i) => {
        const item = document.createElement('article'); item.className = 'metas-dia' + (dia.hoje ? ' hoje' : '') + (dia.concluido ? ' concluido' : '');
        const titulo = document.createElement('strong'); titulo.textContent = `${nomes[i]} ${formato(dia.data)}${dia.hoje ? ' · Hoje' : ''}`;
        const estado = document.createElement('span');
        const estados = {concluido:['✓', 'Metas concluídas'], nao_concluido:['✕', 'Metas não atingidas'], em_andamento:['◔', 'Em andamento'], futuro:['–', 'Dia futuro']};
        const [icone, descricao] = estados[dia.estado];
        estado.className = `metas-estado ${dia.estado}`; estado.textContent = icone; estado.setAttribute('aria-label', descricao); estado.title = descricao;
        const cabecalho = document.createElement('div'); cabecalho.className = 'metas-dia-topo'; cabecalho.append(titulo, estado); item.append(cabecalho);
        [[`Tempo: ${tempo(dia.segundos)} / ${tempo(dados.meta_segundos)}`, dia.segundos, dados.meta_segundos], [`Questões: ${dia.questoes} / ${dados.meta_questoes}`, dia.questoes, dados.meta_questoes]].forEach(([rotulo, valor, meta]) => {
          const label = document.createElement('span'); label.textContent = rotulo;
          const progresso = document.createElement('progress'); progresso.max = meta; progresso.value = Math.min(valor, meta); progresso.setAttribute('aria-label', `${nomes[i]} — ${rotulo}`); item.append(label, progresso);
        });
        return item;
      }));
    } catch { if (requisicao === ultimaRequisicao) $('metas-aviso').textContent = 'Não foi possível carregar as metas. Tente novamente.'; }
  }
  function navegar(dias) { const d = data(dados.inicio); d.setUTCDate(d.getUTCDate() + dias); carregar(d.toISOString().slice(0, 10)); }
  $('metas-anterior').addEventListener('click', () => dados && navegar(-7));
  $('metas-proxima').addEventListener('click', () => dados && navegar(7));
  $('metas-form').addEventListener('submit', async e => {
    e.preventDefault(); const botao = e.submitter; botao.disabled = true;
    try {
      const r = await fetch('/api/metas-semanais', {method:'PUT', headers:{'Content-Type':'application/json'}, body:JSON.stringify({segundos:Number($('metas-minutos').value) * 60, questoes:Number($('metas-questoes').value)})});
      const resultado = await r.json(); if (!r.ok) throw new Error(resultado.erro);
      $('metas-edicao').open = false; await carregar(); $('metas-aviso').textContent = 'Metas salvas.';
    } catch (erro) { $('metas-aviso').textContent = erro.message || 'Não foi possível salvar as metas.'; }
    finally { botao.disabled = false; }
  });
  function atualizar() { carregar(dados && dados.inicio !== dados.atual ? dados.inicio : undefined); }
  window.addEventListener('storage', e => { if (e.key === window.StudyMetrics.chaveAtualizacao) atualizar(); });
  window.addEventListener('focus', atualizar);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizar(); });
  setInterval(() => { if (!document.hidden) atualizar(); }, 30000);
  carregar();
})();
