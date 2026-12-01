const { createHmac, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { databaseConfigured } = require('./subscribers');

const deriveHash = promisify(scrypt);
const planCookie = 'activity_plan_access';
const legacyPlanCookie = 'activity_plan';
const ownerCookie = 'activity_owner';
const plans = new Set(['standard', 'plus']);

function signAccess(payload, verifier, name) {
  const purpose = name === ownerCookie ? 'activity-owner:' : 'activity-plan:';
  return createHmac('sha256', verifier).update(purpose).update(payload).digest();
}

function readAccess(cookieHeader, verifier, name) {
  const token = cookieHeader?.split(';').map((cookie) => cookie.trim())
    .find((cookie) => cookie.startsWith(name + '='))?.slice(name.length + 1);
  if (!/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(verifier || '') ||
      !token || !/^[\w-]{1,1600}\.[\w-]{43}$/.test(token)) return null;
  const [payload, signature] = token.split('.');
  const actual = Buffer.from(signature, 'base64url');
  if (actual.length !== 32 || !timingSafeEqual(actual, signAccess(payload, verifier, name))) return null;
  const access = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  return access.expiresAt > Date.now() ? access : null;
}

function readPlan(req) {
  const access = readAccess(req.headers.cookie, process.env.RESTRICTED_PASSWORD_VERIFIER, planCookie);
  return plans.has(access?.plan) ? access : null;
}

function cookie(req, name, token, maxAge, path) {
  const secure = /^127\.0\.0\.1:\d+$/.test(req.headers.host || '') ? '' : '; Secure';
  return `${name}=${token}; Max-Age=${maxAge}; Path=${path}; HttpOnly; SameSite=Strict${secure}`;
}

function accessCookie(req, name, access, verifier, path) {
  const payload = Buffer.from(JSON.stringify(access)).toString('base64url');
  const token = payload + '.' + signAccess(payload, verifier, name).toString('base64url');
  return cookie(req, name, token, Math.floor((access.expiresAt - Date.now()) / 1000), path);
}

module.exports = async function restrictedLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const verifier = process.env.RESTRICTED_PASSWORD_VERIFIER;
  const expectedEmail = process.env.RESTRICTED_EMAIL?.trim().toLowerCase();
  const owner = readAccess(req.headers.cookie, verifier, ownerCookie)?.email === expectedEmail && Boolean(expectedEmail);
  if (req.method === 'GET') {
    if (databaseConfigured()) return res.status(200).json({ access: null, owner, subscriberDatabase: true });
    const current = readPlan(req);
    const legacy = current ? null : readAccess(req.headers.cookie, verifier, legacyPlanCookie);
    const access = current || (plans.has(legacy?.plan) ? legacy : null);
    if (!current && access) {
      res.setHeader('Set-Cookie', [
        accessCookie(req, planCookie, access, verifier, '/api'),
        cookie(req, legacyPlanCookie, '', 0, '/api/restricted-login')
      ]);
    }
    return res.status(200).json({ access, owner });
  }
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  if (!expectedEmail || !/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(verifier || '')) {
    return res.status(503).json({ error: 'O acesso restrito ainda precisa ser configurado no servidor.' });
  }

  const { email, password, plan, profileEmail, validThrough } = req.body || {};
  if (plan === undefined) {
    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254 || password.length > 256) {
      return res.status(400).json({ error: 'Informe um e-mail e uma senha válidos.' });
    }

    const [salt, expectedHash] = verifier.split(':');
    const hash = await deriveHash(password, Buffer.from(salt, 'hex'), 32);
    const validPassword = timingSafeEqual(hash, Buffer.from(expectedHash, 'hex'));
    if (!validPassword || email.trim().toLowerCase() !== expectedEmail) {
      return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
    }
    const session = { email: expectedEmail, expiresAt: Date.now() + 8 * 60 * 60 * 1000 };
    res.setHeader('Set-Cookie', accessCookie(req, ownerCookie, session, verifier, '/api/restricted-login'));
    return res.status(200).json({ authorized: true, owner: true, subscriberDatabase: databaseConfigured() });
  }

  if (!owner) return res.status(403).json({ error: 'Entre como proprietário para ativar um plano.' });
  if (databaseConfigured()) {
    return res.status(409).json({ error: 'Gerencie as assinaturas na tabela activity_generator_subscribers do Supabase.' });
  }

  const expiresAt = typeof validThrough === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(validThrough)
    ? Date.parse(validThrough + 'T23:59:59.999-03:00')
    : NaN;
  const maxAge = Math.floor((expiresAt - Date.now()) / 1000);
  if (!plans.has(plan) || typeof profileEmail !== 'string' || profileEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(profileEmail) || !(maxAge > 0 && maxAge <= 34_560_000)) {
    return res.status(400).json({ error: 'Escolha um plano e uma data de validade futura de até 400 dias.' });
  }
  const access = { plan, email: profileEmail.trim().toLowerCase(), expiresAt };
  const keepOwner = access.email === expectedEmail;
  const cookies = [
    accessCookie(req, planCookie, access, verifier, '/api'),
    cookie(req, legacyPlanCookie, '', 0, '/api/restricted-login')
  ];
  if (!keepOwner) cookies.push(cookie(req, ownerCookie, '', 0, '/api/restricted-login'));
  res.setHeader('Set-Cookie', cookies);
  return res.status(200).json({ authorized: true, owner: keepOwner, access });
};

module.exports.readPlan = readPlan;
