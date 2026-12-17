const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

test('revisão mostra o raio X apenas no final e registra respostas', async () => {
  const elements = {};
  function element(id) { return elements[id] ||= {
    textContent:'', value:'', children:[], style:{}, hidden:false,
    classList:{add(){}, remove(){}}, handlers:{},
    addEventListener(type, fn) { this.handlers[type]=fn; },
    replaceChildren(...children) { this.children=children; },
    append(...children) { this.children.push(...children); }, focus() {}
  }; }
  const questoes = [
    {id:1, materia:'M', assunto:'A', questao:'Primeira', tipo:'ce', resposta_correta:'Certo'},
    {id:2, materia:'M', assunto:'B', questao:'Segunda', tipo:null, resposta_correta:'c', observacao:'Comentário'}
  ];
  let gravado;
  const ctx = vm.createContext({
    document:{getElementById:element, createElement:()=>element(Symbol()), createTextNode:s=>s},
    window:{location:{search:'', reload(){}}, StudyMetricsAvisos:{confirmar:async()=>false}}, URLSearchParams, console,
    fetch:async (url, opts) => opts ? (gravado=JSON.parse(opts.body), {ok:true,json:async()=>({})}) : ({ok:true,json:async()=>questoes})
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../static/js/revisao_questoes.js'),'utf8'),ctx);
  await new Promise(resolve=>setImmediate(resolve));
  let cancelouSaida = false;
  await element('rv_sair').handlers.click({preventDefault(){ cancelouSaida = true; }});
  assert.equal(cancelouSaida, true);
  ctx.window.StudyMetricsAvisos.confirmar = async () => true;
  await element('rv_sair').handlers.click.call({href:'/revisao.html'}, {preventDefault(){}});
  assert.equal(ctx.window.location.href, '/revisao.html');
  element('rv_btn_mostrar').handlers.click();
  assert.match(element('rv_erro_resposta').textContent,/resposta/);
  element('rv_sua_resposta').value='Certo'; element('rv_btn_mostrar').handlers.click();
  assert.equal(element('rv_placar').textContent,'1 respondidas');
  assert.equal(element('rv_lista_erros').children.length,0);
  assert.equal(element('rv_campo_texto').hidden,true);
  assert.equal(element('rv_alternativas').children.length,6);
  element('rv_sua_resposta').value='A'; element('rv_btn_mostrar').handlers.click();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(element('rv_res_acertos').textContent,1);
  assert.equal(element('rv_res_erros').textContent,1);
  assert.equal(element('rv_lista_erros').children.length,1);
  assert.equal(element('rv_lista_erros').children[0].children[0].textContent,'Segunda');
  assert.deepEqual(JSON.parse(JSON.stringify(gravado.itens.map(i=>i.acertou))),[true,false]);
});
