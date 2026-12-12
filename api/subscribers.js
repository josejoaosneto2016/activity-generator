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

async function readSubscriber(req) {
  if (!databaseConfigured()) return null;
  const token = req.headers.cookie?.split(';').map((item) => item.trim())
    .find((item) => item.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  if (!token || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) return null;
  return findSubscriber(token);
}

module.exports = async function subscribers(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ access: await readSubscriber(req) });
    const secure = /^127\.0\.0\.1:\d+$/.test(req.headers.host || '') ? '' : '; Secure';
    if (req.method === 'DELETE') {
      res.setHeader('Set-Cookie', `${cookieName}=; Max-Age=0; Path=/api; HttpOnly; SameSite=Strict${secure}`);
      return res.status(200).json({ signedOut: true });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST, DELETE');
      return res.status(405).json({ error: 'Método não permitido.' });
    }
    if (!databaseConfigured()) return res.status(503).json({ error: 'O login de assinantes ainda precisa ser configurado.' });

    const { username, email, password } = req.body || {};
    if (typeof username !== 'string' || !/^[a-z0-9_.-]{3,40}$/i.test(username.trim()) ||
        typeof email !== 'string' || email.length > 254 || !email.includes('@') ||
        typeof password !== 'string' || !password.length || password.length > 256) {
      return res.status(400).json({ error: 'Confira o nome de usuário, o e-mail e a senha.' });
    }
    const auth = await supabase('/auth/v1/token?grant_type=password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password })
    });
    if (auth.status === 429) return res.status(429).json({ error: 'Muitas tentativas. Aguarde e tente novamente.' });
    if (auth.status >= 500) throw new Error('Falha na autenticação');
    const invalid = { error: 'Confira os dados de acesso e se sua assinatura está ativa.' };
    if (!auth.ok) return res.status(401).json(invalid);

    const session = await auth.json();
    const token = session.access_token;
    if (typeof token !== 'string' || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error('Sessão inválida');
    const access = await findSubscriber(token);
    if (!access || access.username !== username.trim().toLowerCase()) return res.status(401).json(invalid);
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
