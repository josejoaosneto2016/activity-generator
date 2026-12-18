const test = require('node:test');
const assert = require('node:assert/strict');
const owner = require('../api/restricted-login');
const subscriber = require('../api/subscribers');

test('Cadastro e redefinição exigem código e assinatura ativa da mesma conta', async t => {
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'sb_secret_test', RESTRICTED_EMAIL: 'owner@example.test',
    RESTRICTED_PASSWORD_VERIFIER: 'a'.repeat(32) + ':' + 'b'.repeat(64)
  });
  const id = '11111111-2222-4333-8444-555555555555';
  const email = 'subscriber@example.test';
  const token = 'test.session.jwt';
  let active = true, rejectUpdate = false;
  const sent = [], updates = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const body = options.body && JSON.parse(options.body);
    if (url.pathname.endsWith('_attempt') || url.pathname.endsWith('_owner_session')) return Response.json(true);
    if (url.pathname.endsWith('_subscribers')) {
      return Response.json(active ? [{email, username: 'demo', user_id: id, plan: 'standard',
        active_until: new Date(Date.now() + 86400000).toISOString()}] : []);
    }
    if (url.pathname === '/auth/v1/otp') {
      sent.push(body);
      return Response.json({});
    }
    if (url.pathname === '/auth/v1/verify' && body.token === '123456') {
      return Response.json({access_token: token, expires_in: 3600, user: {id}});
    }
    if (url.pathname === '/auth/v1/user') {
      updates.push([options.method, options.headers.Authorization, body]);
      return Response.json({}, {status: rejectUpdate ? 422 : 200});
    }
    return Response.json({}, {status: 401});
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
  const send = {action:'send-password-code', userId:id, email:'other@example.test'};
  assert.equal((await post(owner,send)).code,403);
  assert.equal((await post(owner,send,true)).code,200);
  assert.deepEqual(sent,[{email,create_user:false}]);
  const password = 'local test only';
  const save = fields => post(subscriber,{action:'set-password', username:'demo', email, password, code:'123456', ...fields});
  assert.equal((await save({password:'short'})).code,400);
  assert.equal((await save({code:'000000'})).code,401);
  assert.equal((await save({username:'other'})).code,401);
  active = false;
  assert.equal((await post(owner,send,true)).code,404);
  assert.equal((await save()).code,401);
  assert.equal(updates.length,0);
  active = true;
  const result = await save();
  assert.equal(result.code,200);
  assert.match(result['Set-Cookie'],/HttpOnly/);
  assert.deepEqual(updates,[['PUT','Bearer ' + token,{password}]]);
  rejectUpdate = true;
  const failed = await save();
  assert.equal(failed.code,400);
  assert.equal(failed['Set-Cookie'],undefined);
});
