const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');
const { databaseConfigured, supabase } = require('./subscribers');
const dashboard = require('../lib/owner-dashboard');
const { securityRpc, fingerprint, clientAddress, allowAttempt } = require('../lib/security');

const deriveHash = promisify(scrypt);
const ownerCookie = 'activity_owner';
const plans = new Set(['standard', 'plus']);

function cookie(req, name, token, maxAge, path) {
  const secure = /^127\.0\.0\.1:\d+$/.test(req.headers.host || '') ? '' : '; Secure';
  return `${name}=${token}; Max-Age=${maxAge}; Path=${path}; HttpOnly; SameSite=Strict${secure}`;
}

const subscriberActions = new Set(['register-subscriber', 'list-subscribers', 'delete-subscriber', 'save-subscriber-password', 'set-subscriber-limit', 'edit-subscription']);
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
  if (body.action !== 'list-subscribers' && (typeof body.userId !== 'string' || !uuidPattern.test(body.userId))) {
    return res.status(400).json({ error: 'Assinatura inválida.' });
  }
  try {
    if (body.action === 'edit-subscription') {
      const { plan, expiry, previousPlan, previousExpiry } = body;
      if (!plans.has(plan) || !plans.has(previousPlan) ||
          typeof previousExpiry !== 'string' || !Number.isFinite(Date.parse(previousExpiry)) ||
          typeof expiry !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(expiry) ||
          !Number.isFinite(Date.parse(expiry)) || new Date(expiry).toISOString().slice(0,10) !== expiry) {
        return res.status(400).json({ error: 'Confira o plano e a data de vencimento.' });
      }
      const saved = await securityRpc(supabase, 'edit_subscription', {
        p_user: body.userId, p_plan: plan, p_expiry: expiry,
        p_previous_plan: previousPlan, p_previous_expiry: previousExpiry
      });
      if (!saved) return res.status(409).json({ error: 'Esta assinatura foi alterada ou excluída. Atualize o painel antes de editar.' });
      return res.status(200).json({ saved: true });
    }
    if (body.action === 'set-subscriber-limit') {
      if (!plans.has(body.plan) || ![body.limit, body.previous].every(n => Number.isInteger(n) && n >= 0 && n <= 2147483647)) {
        return res.status(400).json({ error: 'Informe um limite anual inteiro a partir de zero.' });
      }
      const saved = await securityRpc(supabase, 'set_limit', {
        p_user: body.userId, p_limit: body.limit, p_plan: body.plan, p_previous: body.previous
      });
      if (!saved) return res.status(409).json({ error: 'A assinatura mudou ou venceu. Feche esta janela e atualize o painel.' });
      return res.status(200).json({ saved: true });
    }
    if (body.action === 'save-subscriber-password') {
      if (typeof body.password !== 'string' || body.password.trim().length < 12 || body.password.length > 256 ||
          typeof body.email !== 'string' || !body.email.trim()) {
        return res.status(400).json({ error: 'Confira o e-mail e use uma senha de 12 a 256 caracteres.' });
      }
      if (!await allowAttempt(supabase, 'owner-password:' + body.userId, 6, 600)) {
        return res.status(429).json({ error: 'Aguarde antes de alterar a senha novamente.' });
      }
      const salt = randomBytes(16);
      const hash = await deriveHash(body.password, salt, 32);
      const saved = await securityRpc(supabase, 'password', {
        p_action: 'save', p_user: body.userId, p_email: body.email,
        p_verifier: salt.toString('hex') + ':' + hash.toString('hex')
      });
      if (!saved) return res.status(409).json({ error: 'Confira se a assinatura está ativa e atualize a lista.' });
      return res.status(200).json({ saved: true });
    }
    if (body.action === 'delete-subscriber') {
      const query = new URLSearchParams({ user_id: 'eq.' + body.userId });
      const deleted = await supabase(subscribersTable + '?' + query, { method: 'DELETE', headers });
      if (!deleted.ok) throw new Error('Falha ao excluir');
      console.info('Owner removed subscriber access');
      return res.status(200).json({ deleted: true });
    }
    const subscribers = [];
    const pageSize = 200;
    for (let offset = 0; ; offset += pageSize) {
      const page = await securityRpc(supabase, 'subscriber_usage', { p_offset: offset, p_size: pageSize });
      subscribers.push(...page);
      if (page.length < pageSize) break;
    }
    return res.status(200).json({ subscribers });
  } catch {
    return res.status(503).json({ error: 'Não foi possível atualizar os dados dos assinantes. Confira a configuração do cadastro no Supabase.' });
  }
}

async function registerSubscriber(body, res, adminHeaders) {
  const { email, username, plan, paidOn } = body;
  const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  const login = typeof username === 'string' ? username.trim().toLowerCase() : '';
  const name = typeof username === 'string' ? username.trim() : '';
  const expiresAt = subscriptionExpiry(paidOn);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || cleanEmail.length > 254 ||
      !/^[a-z0-9_.-]{3,40}$/.test(login) || !name || name.length > 60 ||
      !plans.has(plan) || !(expiresAt > Date.now())) {
    return res.status(400).json({ error: 'Confira os dados. A data de pagamento precisa estar no passado ou ser de hoje, e a assinatura ainda deve estar válida.' });
  }

  try {
    const created = await supabase('/auth/v1/admin/users', {
      method: 'POST', headers: adminHeaders, body: JSON.stringify({ email: cleanEmail })
    });
    const result = await created.json();
    let userId = result.id;
    if (!created.ok) {
      if (!['email_exists', 'user_already_exists'].includes(result.error_code || result.code)) {
        if ((result.error_code || result.code) === 'validation_failed') {
          return res.status(400).json({ error: 'Confira o e-mail informado.' });
        }
        throw new Error('Falha ao criar a conta');
      }
      for (let page = 1; ; page += 1) {
        const existing = await supabase('/auth/v1/admin/users?page=' + page + '&per_page=200', { headers: adminHeaders });
        if (!existing.ok) throw new Error('Falha ao localizar a conta');
        const { users } = await existing.json();
        userId = users.find((user) => user.email?.toLowerCase() === cleanEmail)?.id;
        if (userId || users.length < 200) break;
      }
    }
    if (!uuidPattern.test(userId || '')) throw new Error('Conta sem identificador válido');
    const saved = await supabase(subscribersTable + '?on_conflict=user_id', {
      method: 'POST', headers: { ...adminHeaders, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify({ user_id: userId, username: login, display_name: name, email: cleanEmail, plan, active_until: new Date(expiresAt).toISOString() })
    });
    if (saved.status === 409) return res.status(409).json({ error: 'Esse nome de usuário já está em uso. Escolha outro e envie novamente.' });
    if (!saved.ok) throw new Error('Falha ao salvar a assinatura');
    console.info('Owner saved subscriber access');
    return res.status(200).json({ registered: true });
  } catch {
    return res.status(503).json({ error: 'Não foi possível salvar a assinatura. Tente novamente com os mesmos dados.' });
  }
}

module.exports = async function restrictedLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    return await handleRestrictedLogin(req, res);
  } catch {
    return res.status(503).json({ error: 'A Área Restrita está temporariamente indisponível.' });
  }
};

async function handleRestrictedLogin(req, res) {
  const verifier = process.env.RESTRICTED_PASSWORD_VERIFIER;
  const expectedEmail = process.env.RESTRICTED_EMAIL?.trim().toLowerCase();
  const ready = databaseConfigured() && expectedEmail && /^[a-f0-9]{32}:[a-f0-9]{64}$/.test(verifier || '');
  const token = req.headers.cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(ownerCookie + '='))?.slice(ownerCookie.length + 1);
  const sessionHash = (value) => fingerprint([expectedEmail, verifier, 'password-v1', value].join(':'));
  const hash = ready && /^[\w-]{43}$/.test(token || '') ? sessionHash(token) : null;
  if (req.method === 'DELETE') {
    if (hash) await securityRpc(supabase, 'owner_session', { p_hash: hash, p_action: 'delete' });
    res.setHeader('Set-Cookie', cookie(req, ownerCookie, '', 0, '/api/restricted-login'));
    return res.status(200).json({ signedOut: true });
  }
  const owner = hash ? await securityRpc(supabase, 'owner_session', { p_hash: hash, p_action: 'check' }) : false;
  if (req.method === 'GET') return res.status(200).json({ owner });
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return res.status(405).json({ error: 'Método não permitido.' });
  }
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    return res.status(415).json({ error: 'Envie os dados em JSON.' });
  }

  if (!ready) {
    return res.status(503).json({ error: 'O acesso restrito ainda precisa ser configurado no servidor.' });
  }

  const body = req.body || {};
  if (body.action === 'save-release-estimate') {
    if (!owner) return res.status(403).json({ error: 'Entre na Área Restrita para alterar o prazo.' });
    const estimate = typeof body.estimate === 'string' ? body.estimate.trim() : null;
    if (estimate === null || estimate.length > 100 || /[\r\n]/.test(estimate)) {
      return res.status(400).json({ error: 'Informe um prazo de até 100 caracteres em uma linha.' });
    }
    const key = process.env.SUPABASE_SECRET_KEY?.trim();
    if (!key?.startsWith('sb_secret_')) {
      return res.status(503).json({ error: 'A chave de administração do Supabase precisa ser configurada.' });
    }
    const saved = await supabase('/rest/v1/activity_generator_release?on_conflict=singleton', {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
      body: JSON.stringify({ singleton: true, estimate })
    });
    if (!saved.ok) return res.status(503).json({ error: 'Não foi possível salvar o prazo.' });
    return res.status(200).json({ estimate });
  }
  if (body.action === 'dashboard') {
    if (!owner) return res.status(403).json({ error: 'Entre na Área Restrita para consultar o painel.' });
    return res.status(200).json(await dashboard(supabase));
  }
  if (subscriberActions.has(body.action)) {
    if (!owner) return res.status(403).json({ error: 'Entre na Área Restrita para gerenciar assinantes.' });
    return manageSubscribers(body, res);
  }
  const { email, password } = body;
  if (body.action !== undefined || typeof email !== 'string' || !email.trim() || email.length > 254 ||
      typeof password !== 'string' || !password || password.length > 256) {
    return res.status(400).json({ error: 'Informe seu e-mail e sua senha.' });
  }

  const [byAddress, byAccount] = await Promise.all([
    allowAttempt(supabase, 'owner-ip:' + clientAddress(req), 10, 900),
    allowAttempt(supabase, 'owner-account:' + expectedEmail, 25, 900)
  ]);
  if (!byAddress || !byAccount) {
    res.setHeader('Retry-After', '900');
    return res.status(429).json({ error: 'Muitas tentativas. Aguarde antes de tentar novamente.' });
  }
  const [salt, expectedHash] = verifier.split(':');
  const passwordHash = await deriveHash(password, Buffer.from(salt, 'hex'), 32);
  const validPassword = timingSafeEqual(passwordHash, Buffer.from(expectedHash, 'hex'));
  if (!validPassword || email.trim().toLowerCase() !== expectedEmail) {
    return res.status(401).json({ error: 'Confira o e-mail e a senha.' });
  }
  const session = randomBytes(32).toString('base64url');
  if (hash) await securityRpc(supabase, 'owner_session', { p_hash: hash, p_action: 'delete' });
  await securityRpc(supabase, 'owner_session', { p_hash: sessionHash(session), p_action: 'create' });
  res.setHeader('Set-Cookie', cookie(req, ownerCookie, session, 3600, '/api/restricted-login'));
  return res.status(200).json({ authorized: true, owner: true });
}
