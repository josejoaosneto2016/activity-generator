const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const deriveHash = require('node:util').promisify(scrypt);
const { allowAttempt, clientAddress, securityRpc, fingerprint } = require('../lib/security');
const cookieName = 'activity_subscriber';

function databaseSettings() {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, VERCEL } = process.env;
  if (SUPABASE_URL || SUPABASE_PUBLISHABLE_KEY) {
    return { url: SUPABASE_URL, key: SUPABASE_PUBLISHABLE_KEY };
  }
  // These public defaults connect this Vercel project to its existing database.
  return VERCEL === '1' ? {
    url: "https://lvafubpudfiuouketqcj.supabase.co",
    key: "sb_publishable_TZN-R8CQfMI4buOYkH9Scw_OjwqsRu2"
  } : {};
}

function databaseConfigured() {
  const { url, key } = databaseSettings();
  return Boolean(url && key);
}

function supabase(path, options = {}) {
  const { url, key } = databaseSettings();
  return fetch(new URL(path, url), {
    ...options,
    headers: { apikey: key, ...options.headers },
    signal: AbortSignal.timeout(8000)
  });
}

async function findSubscriber(token) {
  const query = '/rest/v1/activity_generator_subscribers?select=user_id,username,display_name,plan,active_until&limit=1';
  const response = await supabase(query, { headers: { Authorization: 'Bearer ' + token } });
  if (response.status === 401 || response.status === 403) return null;
  if (!response.ok) throw new Error('Falha ao consultar assinaturas');
  const [row] = await response.json();
  if (!row || !['standard', 'plus'].includes(row.plan)) return null;
  const expiresAt = Date.parse(row.active_until);
  if (!(expiresAt > Date.now())) return null;
  return { userId: row.user_id, username: row.username, name: row.display_name, plan: row.plan, expiresAt };
}

function subscriberToken(req) {
  return req.headers.cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
}

async function readSubscriber(req) {
  if (!databaseConfigured()) return null;
  const token = subscriberToken(req);
  if (/^pw_[A-Za-z0-9_-]{43}$/.test(token || '')) {
    return securityRpc(supabase, 'password', { p_action: 'session', p_hash: fingerprint(token) });
  }
  if (!token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  return findSubscriber(token);
}

module.exports = async function subscribers(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ access: await readSubscriber(req) });
    const secure = /^127\.0\.0\.1:\d+$/.test(req.headers.host || '') ? '' : '; Secure';
    if (req.method === 'DELETE') {
      const token = subscriberToken(req);
      if (token?.startsWith('pw_')) {
        await securityRpc(supabase, 'password', { p_action: 'logout', p_hash: fingerprint(token) });
      }
      res.setHeader('Set-Cookie', `${cookieName}=; Max-Age=0; Path=/api; HttpOnly; SameSite=Strict${secure}`);
      return res.status(200).json({ signedOut: true });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, DELETE');
      return res.status(405).json({ error: 'Método não permitido.' });
    }
    if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
      return res.status(415).json({ error: 'Envie os dados em JSON.' });
    }
    if (!databaseConfigured()) return res.status(503).json({ error: 'O login de assinantes ainda precisa ser configurado.' });

    const { username, email, password, action, code } = req.body || {};
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (typeof username !== 'string' || !/^[a-z0-9_.-]{3,40}$/i.test(username.trim()) ||
        cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Confira o nome de usuário e o e-mail.' });
    }
    const login = username.trim().toLowerCase();
    const jsonHeaders = { 'Content-Type': 'application/json' };
    const requestingCode = action === 'request-code';
    const bucket = requestingCode ? 'subscriber-code' : 'subscriber-login';
    const [byAddress, byAccount] = await Promise.all([
      allowAttempt(supabase, bucket + ':ip:' + clientAddress(req), requestingCode ? 15 : 30, 600),
      allowAttempt(supabase, bucket + ':account:' + cleanEmail, requestingCode ? 4 : 10, 600)
    ]);
    if (!byAddress || !byAccount) {
      res.setHeader('Retry-After', '600');
      return res.status(429).json({ error: 'Muitas tentativas. Aguarde antes de tentar novamente.' });
    }
    if (requestingCode) {
      const key = process.env.SUPABASE_SECRET_KEY?.trim();
      if (!key?.startsWith('sb_secret_')) return res.status(503).json({ error: 'O acesso por código ainda precisa ser configurado.' });
      const query = new URLSearchParams({ select: 'user_id', email: 'eq.' + cleanEmail, username: 'eq.' + login, active_until: 'gt.' + new Date().toISOString(), limit: '1' });
      const eligible = await supabase('/rest/v1/activity_generator_subscribers?' + query, { headers: { apikey: key } });
      if (!eligible.ok) throw new Error('Falha ao consultar assinaturas');
      if ((await eligible.json()).length) {
        const sent = await supabase('/auth/v1/otp', {
          method: 'POST', headers: jsonHeaders, body: JSON.stringify({ email: cleanEmail, create_user: false })
        });
        if (!sent.ok && sent.status !== 429) throw new Error('Falha ao enviar o código');
      }
      return res.status(200).json({ codeRequested: true });
    }
    if (!['password', 'verify-code'].includes(action)) return res.status(400).json({ error: 'Escolha uma opção de acesso.' });
    const withCode = action === 'verify-code';
    if (withCode ? (typeof code !== 'string' || !/^\d{6,10}$/.test(code)) :
        (typeof password !== 'string' || !password.length || password.length > 256)) {
      return res.status(400).json({ error: withCode ? 'Informe o código recebido por e-mail.' : 'Informe a senha.' });
    }
    const invalid = { error: withCode ? 'Confira o código e os dados da assinatura.' : 'Confira o usuário, o e-mail e a senha. Se precisar, peça uma nova senha ao administrador.' };
    if (!withCode) {
      const record = await securityRpc(supabase, 'password', { p_action: 'lookup', p_email: cleanEmail });
      // Preserve existing Supabase logins only until an app password has been assigned.
      if (record.verifier) {
        const [salt, hash] = record.verifier.split(':');
        const actual = await deriveHash(password, Buffer.from(salt, 'hex'), 32);
        if (!timingSafeEqual(actual, Buffer.from(hash, 'hex')) || record.username !== login) {
          return res.status(401).json(invalid);
        }
        const token = 'pw_' + randomBytes(32).toString('base64url');
        const p_hash = fingerprint(token);
        const created = await securityRpc(supabase, 'password', {
          p_action: 'login', p_hash, p_user: record.id, p_email: cleanEmail, p_verifier: record.verifier
        });
        const access = created && await securityRpc(supabase, 'password', { p_action: 'session', p_hash });
        if (!access || access.username !== login) return res.status(401).json(invalid);
        res.setHeader('Set-Cookie', cookieName + '=' + token + '; Max-Age=3600; Path=/api; HttpOnly; SameSite=Strict' + secure);
        return res.status(200).json({ access });
      }
    }
    const auth = await supabase(withCode ? '/auth/v1/verify' : '/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify(withCode ? { email: cleanEmail, token: code, type: 'email' } : { email: cleanEmail, password })
    });
    if (auth.status === 429) return res.status(429).json({ error: 'Muitas tentativas. Aguarde e tente novamente.' });
    if (auth.status >= 500) throw new Error('Falha na autenticação');
    if (!auth.ok) return res.status(401).json(invalid);

    const session = await auth.json();
    const token = session.access_token;
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error('Sessão inválida');
    const access = await findSubscriber(token);
    if (!access || access.username !== login) return res.status(401).json(invalid);
    const maxAge = Math.floor(Math.min(Number(session.expires_in), (access.expiresAt - Date.now()) / 1000));
    if (!(maxAge > 0)) return res.status(401).json(invalid);
    res.setHeader('Set-Cookie', `${cookieName}=${token}; Max-Age=${maxAge}; Path=/api; HttpOnly; SameSite=Strict${secure}`);
    return res.status(200).json({ access });
  } catch {
    return res.status(503).json({ error: 'O banco de assinantes está indisponível. Tente novamente.' });
  }
};

module.exports.databaseConfigured = databaseConfigured;
module.exports.readSubscriber = readSubscriber;
module.exports.supabase = supabase;
