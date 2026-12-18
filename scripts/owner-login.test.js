const test = require('node:test');
const assert = require('node:assert/strict');
const { scryptSync } = require('node:crypto');
const login = require('../api/restricted-login');

test('Área Restrita exige apenas e-mail e senha válidos', async t => {
  const email = 'admin@example.test';
  const password = 'local-test';
  const salt = Buffer.alloc(16);
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'sb_secret_test', RESTRICTED_EMAIL: email,
    RESTRICTED_PASSWORD_VERIFIER: salt.toString('hex') + ':' + scryptSync(password, salt, 32).toString('hex')
  });
  let allowed = true, sessions = 0;
  t.mock.method(global, 'fetch', async (url, options) => {
    const payload = JSON.parse(options.body);
    if (url.pathname.endsWith('_attempt')) return Response.json(allowed);
    if (url.pathname.endsWith('_owner_session')) {
      sessions++;
      return Response.json(true);
    }
    assert.fail('Requisição inesperada: ' + url.pathname);
  });
  async function post(values) {
    const res = {
      setHeader(k, v) { this[k] = v; },
      status(n) { this.code = n; return this; },
      json(data) { this.data = data; }
    };
    await login({method: 'POST', headers: {'content-type': 'application/json', host: 'example.test'},
      body: {email, password, ...values}}, res);
    return res;
  }
  assert.equal((await post({password: 'wrong'})).code, 401);
  assert.equal((await post({email: 'other@example.test'})).code, 401);
  assert.equal((await post({password: ''})).code, 400);
  allowed = false;
  assert.equal((await post({})).code, 429);
  assert.equal(sessions, 0);
  allowed = true;
  const success = await post({});
  assert.equal(success.code, 200);
  assert.equal(success.data.authorized, true);
  assert.equal(success.data.owner, true);
  assert.match(success['Set-Cookie'], /HttpOnly/);
  assert.equal(sessions, 1);
});
