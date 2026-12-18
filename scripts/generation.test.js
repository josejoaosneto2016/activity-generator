const { test } = require('node:test');
const assert = require('node:assert/strict');
const subscribers = require('../api/subscribers');
const security = require('../lib/security');
const bank = require('../lib/question-bank');
const base = { allowVireonix:true, idioma:'pt', nivel:'Fácil', ano:'5º Ano', materia:'Matemática',
  assunto:'Adição', tipo:'marcar', quantidade:5, gabarito:'sim' };

function setup(t) {
  process.env.OPENROUTER_API_KEY = 'fake';
  const calls = [], usage = [];
  // Reload the handler after mocking the authentication boundary.
  t.mock.method(subscribers,'readSubscriber',async () => ({ userId:'test', plan:'plus' }));
  t.mock.method(security,'allowAttempt',async () => true);
  t.mock.method(security,'securityRpc',async (_,name,params) => {
    assert.equal(name,'usage');
    usage.push(params);
    return {allowed:true};
  });
  delete require.cache[require.resolve('../api/generate')];
  const handler = require('../api/generate');
  async function run(options = {}) {
    const res = {status(n) { this.code=n; return this; },setHeader(){},end(s){this.body=JSON.parse(s);}};
    await handler({method:'POST',headers:{'content-type':'application/json'},body:{...base,...options}},res);
    return res;
  }
  return {calls,usage,run};
}

test('429 no OpenRouter leva à segunda IA gratuita e contabiliza uma só atividade', async t => {
  const {calls,usage,run} = setup(t);
  t.mock.method(global,'fetch',async (url,opts) => {
    calls.push([url,opts]);
    if (url.includes('openrouter.ai')) return Response.json({}, {status:429});
    return Response.json({choices:[{message:{content:JSON.stringify(bank.create(base))}}]});
  });
  const res = await run();
  assert.equal(res.body.source,'vireonix');
  assert.equal(calls.length,2);
  assert.equal(calls[1][0],'https://vireonix.ai/v1/chat/completions');
  assert.equal(calls[1][1].headers.Authorization,undefined);
  assert.equal(usage.length,2);
  assert.equal(usage[0].p_reservation,usage[1].p_reservation);
  assert.equal(usage[1].p_complete,true);
});

test('Sem permissão, a falha do OpenRouter não envia o pedido à Vireonix', async t => {
  const {calls,run} = setup(t);
  t.mock.method(global,'fetch',async url=>{
    calls.push(url);
    return Response.json({}, {status:429});
  });
  for (const allowVireonix of [false, undefined, 'false']) {
    const res = await run({allowVireonix});
    assert.equal(res.body.source,'bank');
  }
  assert.deepEqual(calls,Array(3).fill('https://openrouter.ai/api/v1/chat/completions'));
});

test('Respostas inválidas das duas IAs levam ao banco',async t=>{
  const {calls,run} = setup(t);
  t.mock.method(global,'fetch',async url=>{
    calls.push(url);
    return Response.json({choices:[{message:{content:'{}'}}]});
  });
  const res = await run({assunto:'Frações',tipo:'mistas-imagem',quantidade:20});
  assert.equal(res.body.source,'bank');
  assert.equal(calls.length,2);
  assert.equal(res.body.atividade.questoes.length,20);
});

test('Sem tema compatível libera reserva sem descontar cota',async t=>{
  const {run,usage} = setup(t);
  t.mock.method(global,'fetch',async ()=>{throw new Error('offline');});
  const res = await run({assunto:'Integrais',idioma:'en'});
  assert.equal(res.code,503);
  assert.equal(usage.length,2);
  assert.equal(usage[1].p_release,true);
});

test('Banco offline entrega 20 questões distintas com gabarito em cada tema',async t=>{
  const {run} = setup(t);
  delete process.env.OPENROUTER_API_KEY;
  t.mock.method(global,'fetch',async ()=>Response.json({}, {status:503}));
  for (const [materia,assunto] of [
    ['Matemática','Adição e subtração de números naturais'],['Matemática','Tabuada do 7'],
    ['Matemática','Divisão'],['Matemática','Frações'],['Português','Antônimos'],
    ['Português','Plural'],['Inglês','Animais'],['Ciências','Vertebrados'],
    ['Ciências','Tabela periódica'],['Geografia','Estados do Brasil'],['Geografia','Capitais do Brasil']
  ]) {
    const res = await run({allowVireonix:false,materia,assunto,quantidade:20,tipo:'mistas'});
    assert.equal(res.body.source,'bank',assunto);
    res.body.atividade.questoes.forEach((q,i)=>{
      assert.equal(q.alternativas.length,i%2?0:4);
      if (!(i%2)) assert.ok(q.alternativas.includes(q.resposta));
    });
  }
});
