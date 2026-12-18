const test = require('node:test');
const assert = require('node:assert/strict');
const owner = require('../api/restricted-login');
const subscriber = require('../api/subscribers');

test('Cadastro e redefinição pelo administrador sem código por e-mail', async t => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'sb_secret_test', RESTRICTED_EMAIL: 'owner@example.test',
    RESTRICTED_PASSWORD_VERIFIER: 'a'.repeat(32) + ':' + 'b'.repeat(64)
  });
  const id = '11111111-2222-4333-8444-555555555555';
  const email = 'subscriber@example.test';
  let verifier, session, active = true;
  const unexpected = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const body = JSON.parse(options.body);
    if (url.pathname.endsWith('_attempt') || url.pathname.endsWith('_owner_session')) return Response.json(true);
    if (!url.pathname.endsWith('_password')) {
      unexpected.push(url.pathname);
      return Response.json({}, {status: 401});
    }
    if (body.p_action === 'save') {
      if (!active || body.p_user !== id || body.p_email !== email) return Response.json(false);
      verifier = body.p_verifier;
      session = null;
      return Response.json(true);
    }
    if (body.p_action === 'lookup') return Response.json({verifier, id, username:'demo'});
    if (body.p_action === 'login' && body.p_verifier === verifier) {
      session = body.p_hash;
      return Response.json(true);
    }
    if (body.p_action === 'session') return Response.json(active && session === body.p_hash ?
      {userId:id, username:'demo', plan:'standard', expiresAt:Date.now()+3600000} : null);
    return Response.json(false);
  });
  async function post(handler, body, admin = false) {
    const res = {
      setHeader(k,v) { this[k] = v; },
      status(n) { this.code = n; return this; },
      json(data) { this.data = data; }
    };
    await handler({method:'POST', headers:{'content-type':'application/json',
      cookie: admin ? 'activity_owner=' + 'a'.repeat(43) : ''}, body}, res);
    return res;
  }
  const save = {action:'save-subscriber-password', userId:id, email, password:'test password one'};
  assert.equal((await post(owner,save)).code,403);
  assert.equal((await post(owner,{...save,password:'short'},true)).code,400);
  active = false;
  assert.equal((await post(owner,save,true)).code,409);
  active = true;
  assert.equal((await post(owner,save,true)).code,200);
  assert.match(verifier,/^[a-f0-9]{32}:[a-f0-9]{64}$/);
  const login = {action:'password',username:'demo',email,password:save.password};
  assert.equal((await post(subscriber,{...login,username:'other'})).code,401);
  const result = await post(subscriber,login);
  assert.equal(result.code,200);
  assert.match(result['Set-Cookie'],/HttpOnly/);
  const request = {headers:{cookie:result['Set-Cookie']}};
  assert.equal((await subscriber.readSubscriber(request)).userId,id);
  const password = 'test password two';
  assert.equal((await post(owner,{...save,password},true)).code,200);
  assert.equal(await subscriber.readSubscriber(request),null);
  assert.equal((await post(subscriber,login)).code,401);
  assert.equal((await post(subscriber,{...login,password})).code,200);
  assert.deepEqual(unexpected,[]);
});
