const { createHmac, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { databaseConfigured, supabase } = require('./subscribers');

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

const subscriberActions = new Set(['register-subscriber', 'list-subscribers', 'delete-subscriber']);
const subscribersTable = '/rest/v1/activity_generator_subscribers';
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const saoPauloDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' });

function subscriptionExpiry(paidOn, now = new Date()) {
  const today = saoPauloDate.format(now);
  const start = paidOn || today;
  if (typeof start !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(start) || start > today) return NaN;
  const original = new Date(start + 'T00:00:00Z');
  if (Number.isNaN(original.getTime()) || original.toISOString().slice(0, 10) !== start) return NaN;
  const [year, month, day] = start.split('-').map(Number);
  const nextYear = year + 1;
  const endDay = Math.min(day, new Date(Date.UTC(nextYear, month, 0)).getUTCDate());
  const anniversary = [nextYear, String(month).padStart(2, '0'), String(endDay).padStart(2, '0')].join('-');
  return Date.parse(anniversary + 'T00:00:00-03:00');
}

async function manageSubscribers(body, res) {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!databaseConfigured() || !key?.startsWith('sb_secret_')) {
    return res.status(503).json({ error: 'O cadastro de assinantes precisa de uma chave secreta do Supabase no servidor.' });
  }
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  if (body.action === 'register-subscriber') return registerSubscriber(body, res, headers);
  if (body.action === 'delete-subscriber' && (typeof body.userId !== 'string' || !uuidPattern.test(body.userId))) {
    return res.status(400).json({ error: 'Assinatura inválida.' });
  }
  try {
    if (body.action === 'delete-subscriber') {
      const query = new URLSearchParams({ user_id: 'eq.' + body.userId });
      const deleted = await supabase(subscribersTable + '?' + query, { method: 'DELETE', headers });
      if (!deleted.ok) throw new Error('Falha ao excluir');
      return res.status(200).json({ deleted: true });
    }
    const query = new URLSearchParams({ select: 'user_id,username,email,active_until', active_until: 'gt.' + new Date().toISOString(), order: 'username.asc' });
    const subscribers = [];
    const pageSize = 200;
    for (let offset = 0; ; offset += pageSize) {
      query.set('limit', String(pageSize));
      query.set('offset', String(offset));
      const result = await supabase(subscribersTable + '?' + query, { headers });
      if (!result.ok) throw new Error('Falha ao consultar');
      const page = await result.json();
      subscribers.push(...page);
      if (page.length < pageSize) break;
    }
    return res.status(200).json({ subscribers });
  } catch {
    return res.status(503).json({ error: 'Não foi possível consultar ou excluir assinantes. Confira a configuração do cadastro no Supabase.' });
  }
}

async function registerSubscriber(body, res, adminHeaders) {
  const { email, username, password, plan, paidOn } = body;
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const login = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const name = typeof username === 'string' ? username.trim() : '';
  const expiresAt = subscriptionExpiry(paidOn);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254 ||
      !/^[a-z0-9_.-]{3,40}$/.test(login) || !name || name.length > 60 ||
      typeof password !== 'string' || password.length < 12 || password.length > 72 ||
      !plans.has(plan) || !(expiresAt > Date.now())) {
    return res.status(400).json({ error: 'Confira os dados. A data de pagamento precisa estar no passado ou ser de hoje, e a assinatura ainda deve estar válida.' });
  }

  const credentials = { email: cleanEmail, password };
  try {
    const created = await supabase('/auth/v1/admin/users', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ ...credentials, email_confirm: true })
    });
    const result = await created.json();
    let userId = result.id;
    if (!created.ok) {
      if (!['email_exists', 'user_already_exists'].includes(result.error_code || result.code)) {
        if (['weak_password', 'validation_failed'].includes(result.error_code || result.code)) {
          return res.status(400).json({ error: 'Use uma senha aceita pelo Supabase e confira o e-mail.' });
        }
        throw new Error('Falha ao criar a conta');
      }
      const existing = await supabase('/auth/v1/token?grant_type=password', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials)
      });
      if (!existing.ok) return res.status(409).json({ error: 'Já existe uma conta com esse e-mail. Se estiver repetindo um cadastro, use a mesma senha inicial. Para uma conta anterior, gerencie o plano no Supabase.' });
      userId = (await existing.json()).user?.id;
    }
    if (!uuidPattern.test(userId || '')) throw new Error('Conta sem identificador válido');
    const saved = await supabase(subscribersTable + '?on_conflict=user_id', {
      method: 'POST', headers: { ...adminHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: userId, username: login, display_name: name, email: cleanEmail, plan, active_until: new Date(expiresAt).toISOString() })
    });
    if (saved.status === 409) return res.status(409).json({ error: 'Esse nome de usuário já está em uso. Escolha outro e envie novamente.' });
    if (!saved.ok) throw new Error('Falha ao salvar a assinatura');
    return res.status(200).json({ registered: true });
  } catch {
    return res.status(503).json({ error: 'Não foi possível salvar a assinatura. Tente novamente com os mesmos dados.' });
  }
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

  const body = req.body || {};
  if (subscriberActions.has(body.action)) {
    if (!owner) return res.status(403).json({ error: 'Entre na Área Restrita para gerenciar assinantes.' });
    return manageSubscribers(body, res);
  }
  const { email, password, plan, profileEmail, validThrough } = body;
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
