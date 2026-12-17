const test = require('node:test');
const assert = require('node:assert/strict');
const { scryptSync } = require('node:crypto');
const login = require('../api/restricted-login');

test('Área Restrita exige senha e código do e-mail administrativo', async t => {
  const email = 'admin@example.test';
  const password = 'local-test';
  const salt = Buffer.alloc(16);
  Object.assign(process.env, {
    SUPABASE_URL: 'https://example.test', SUPABASE_PUBLISHABLE_KEY: 'test',
    SUPABASE_SECRET_KEY: 'sb_secret_test', RESTRICTED_EMAIL: email,
    RESTRICTED_PASSWORD_VERIFIER: salt.toString('hex') + ':' + scryptSync(password, salt, 32).toString('hex')
  });
  let sent = 0, sessions = 0;
  t.mock.method(global, 'fetch', async (url, options) => {
    const payload = JSON.parse(options.body);
    if (url.pathname.endsWith('_attempt')) return Response.json(payload.p_seconds !== 60 || !sent);
    if (url.pathname.endsWith('_owner_session')) {
      sessions++;
      return Response.json(true);
    }
    if (url.pathname === '/auth/v1/otp') {
      assert.deepEqual(payload, { email, create_user: false });
      sent++;
      return Response.json({});
    }
    assert.equal(url.pathname, '/auth/v1/verify');
    assert.equal(payload.type, 'email');
    if (payload.token === '000000') return Response.json({}, {status: 403});
    return Response.json({access_token: 'test', user: { email: payload.token === '111111' ? 'other@example.test' : email }});
  });
  async function post(values) {
    const res = {
      setHeader(k, v) { this[k] = v; },
      status(n) { this.code = n; return this; },
      json(data) { this.data = data; }
    };
    await login({method: 'POST', headers: {'content-type': 'application/json', host: 'example.test'},
      body: {email, password, action: 'request-code', ...values}}, res);
    return res;
  }
  assert.equal((await post({password: 'wrong'})).code, 401);
  assert.equal(sent, 0);
  assert.deepEqual((await post({})).data, {codeRequested: true});
  assert.equal((await post({})).code, 429);
  assert.equal(sent, 1);
  const verify = code => post({action: 'verify-code', code});
  assert.equal((await verify('123')).code, 400);
  assert.equal((await verify('000000')).code, 401);
  assert.equal((await verify('111111')).code, 401);
  assert.equal(sessions, 0);
  const success = await verify('01234567');
  assert.equal(success.data.owner, true);
  assert.match(success['Set-Cookie'], /HttpOnly/);
  assert.equal(sessions, 1);
});
