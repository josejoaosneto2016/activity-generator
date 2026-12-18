const { test } = require('node:test');
const assert = require('node:assert/strict');
const restricted = require('../api/restricted-login');

async function consult(cookie = '', action = 'dashboard', values = {}) {
  const res = {
    setHeader(k,v) { this[k] = v; },
    status(n) { this.code = n; return this; },
    json(data) { this.data = data; }
  };
  await restricted({ method: 'POST', headers: { cookie, 'content-type':'application/json' },
    body: { action, ...values } }, res);
  return res;
}

test('Plano e vencimento exigem sessão, data válida e versão atual da assinatura', async t => {
  Object.assign(process.env, {
    SUPABASE_URL:'https://example.test', SUPABASE_PUBLISHABLE_KEY:'test',
    SUPABASE_SECRET_KEY:'sb_secret_test', RESTRICTED_EMAIL:'owner@example.test',
    RESTRICTED_PASSWORD_VERIFIER:'a'.repeat(32)+':'+'b'.repeat(64)
  });
  const changes = [];
  t.mock.method(global,'fetch',async (url, options) => {
    if (url.pathname.endsWith('_owner_session')) return Response.json(true);
    assert.equal(url.pathname,'/rest/v1/rpc/activity_generator_edit_subscription');
    changes.push(JSON.parse(options.body));
    return Response.json(changes.length === 1);
  });
  const values = {userId:'11111111-2222-4333-8444-555555555555',plan:'plus',expiry:'2028-02-29',
    previousPlan:'standard',previousExpiry:'2027-12-18T03:00:00+00:00'};
  const edit = (overrides, cookie = 'activity_owner='+'A'.repeat(43)) =>
    consult(cookie,'edit-subscription',{...values,...overrides});
  assert.equal((await edit({},'')).code,403);
  for (const invalid of [{plan:'other'},{expiry:'2027-02-29'},{expiry:'2028-13-01'},{userId:''},{previousExpiry:null}]) {
    assert.equal((await edit(invalid)).code,400);
  }
  assert.equal(changes.length,0);
  assert.equal((await edit({})).code,200);
  assert.deepEqual(changes[0],{p_user:values.userId,p_plan:'plus',p_expiry:'2028-02-29',
    p_previous_plan:'standard',p_previous_expiry:values.previousExpiry});
  assert.equal((await edit({})).code,409);
});

test('Alteração individual exige administrador, valida limite e rejeita edição desatualizada', async t => {
  Object.assign(process.env, {
    SUPABASE_URL:'https://example.test', SUPABASE_PUBLISHABLE_KEY:'test',
    SUPABASE_SECRET_KEY:'sb_secret_test', RESTRICTED_EMAIL:'owner@example.test',
    RESTRICTED_PASSWORD_VERIFIER:'a'.repeat(32)+':'+'b'.repeat(64)
  });
  const changes = [];
  t.mock.method(global,'fetch',async (url, options) => {
    if (url.pathname.endsWith('_owner_session')) return Response.json(true);
    assert.equal(url.pathname,'/rest/v1/rpc/activity_generator_set_limit');
    const data = JSON.parse(options.body);
    changes.push(data);
    return Response.json(data.p_previous === 300);
  });
  const userId = '11111111-2222-4333-8444-555555555555';
  const change = (limit,previous = 300,cookie = 'activity_owner='+'A'.repeat(43)) =>
    consult(cookie,'set-subscriber-limit',{userId,limit,previous,plan:'standard'});
  assert.equal((await change(450,300,'')).code,403);
  for (const invalid of [-1, 2.5, null, '450', 2147483648]) assert.equal((await change(invalid)).code,400);
  assert.equal(changes.length,0);
  assert.equal((await change(450)).code,200);
  assert.deepEqual(changes[0],{p_user:userId,p_limit:450,p_previous:300,p_plan:'standard'});
  assert.equal((await change(0)).code,200);
  assert.equal((await change(500,100)).code,409);
});

test('Consumo por assinante exige sessão de administrador e inclui todas as páginas', async t => {
  Object.assign(process.env, {
    SUPABASE_URL:'https://example.test', SUPABASE_PUBLISHABLE_KEY:'test',
    SUPABASE_SECRET_KEY:'sb_secret_test', RESTRICTED_EMAIL:'owner@example.test',
    RESTRICTED_PASSWORD_VERIFIER:'a'.repeat(32)+':'+'b'.repeat(64)
  });
  const offsets = [];
  t.mock.method(global,'fetch',async (url, options) => {
    if (url.pathname.endsWith('_owner_session')) return Response.json(true);
    assert.equal(url.pathname,'/rest/v1/rpc/activity_generator_subscriber_usage');
    const {p_offset,p_size} = JSON.parse(options.body);
    offsets.push(p_offset);
    return Response.json(p_offset === 0
      ? Array(p_size).fill({plan:'standard',completed:12,quota:300,remaining:288,pending:0})
      : [{plan:'plus',completed:599,quota:600,remaining:0,pending:1}]);
  });
  assert.equal((await consult('', 'list-subscribers')).code,403);
  assert.equal(offsets.length,0);
  const result = await consult('activity_owner=' + 'A'.repeat(43), 'list-subscribers');
  assert.equal(result.code,200);
  assert.deepEqual(offsets,[0,200]);
  assert.equal(result.data.subscribers.length,201);
  assert.equal(result.data.subscribers[0].remaining,288);
  assert.equal(result.data.subscribers[200].remaining,0);
});

test('Painel exige sessão administrativa e só expõe os números necessários', async t => {
  Object.assign(process.env, {
    SUPABASE_URL:'https://example.test', SUPABASE_PUBLISHABLE_KEY:'test',
    SUPABASE_SECRET_KEY:'sb_secret_test', OPENROUTER_API_KEY:'private-key',
    RESTRICTED_EMAIL:'owner@example.test', RESTRICTED_PASSWORD_VERIFIER:'a'.repeat(32)+':'+'b'.repeat(64)
  });
  const cookie = 'activity_owner=' + 'A'.repeat(43);
  let owner = false, failed = false;
  const calls = [];
  t.mock.method(global,'fetch',async (url, options) => {
    const path = new URL(url).pathname;
    if (path.endsWith('_owner_session')) return Response.json(owner);
    calls.push([path,options.headers.Authorization]);
    if (path.endsWith('_daily_total')) return Response.json(0);
    if (path === '/api/v1/key') return failed ? Response.json({}, {status:429})
      : Response.json({data:{label:'private',free_model_daily_requests:{used:50,remaining:0,limit:50}}});
    if (path === '/api/limits') return Response.json({remaining:{
      unit:'percent',input:96.2,output:35,overall:35,resets_at:'2026-12-18T14:00:00Z'
    }});
    throw new Error('Unexpected request');
  });
  assert.equal((await consult()).code,403);
  assert.equal((await consult(cookie)).code,403);
  assert.equal(calls.length,0);
  owner = true;
  const res = await consult(cookie);
  assert.equal(res.code,200);
  assert.equal(res['Cache-Control'],'no-store');
  assert.equal(res.data.today,0);
  assert.deepEqual(res.data.openrouter,{remaining:0,limit:50});
  assert.deepEqual(res.data.vireonix,{input:96.2,output:35,overall:35,reset:Date.parse('2026-12-18T14:00:00Z')});
  assert.doesNotMatch(JSON.stringify(res.data),/private/);
  assert.deepEqual(calls.filter(([,auth])=>auth),[['/api/v1/key','Bearer private-key']]);
  failed = true;
  const partial = await consult(cookie);
  assert.equal(partial.data.openrouter,null);
  assert.equal(partial.data.today,0);
  assert.equal(partial.data.vireonix.overall,35);
});
