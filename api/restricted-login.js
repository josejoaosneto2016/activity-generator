const { scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const deriveHash = promisify(scrypt);

module.exports = async function restrictedLogin(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const expectedEmail = process.env.RESTRICTED_EMAIL?.trim().toLowerCase();
  const verifier = process.env.RESTRICTED_PASSWORD_VERIFIER;
  if (!expectedEmail || !/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(verifier || '')) {
    return res.status(503).json({ error: 'O acesso restrito ainda precisa ser configurado no servidor.' });
  }

  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || email.length > 254 || password.length > 256) {
    return res.status(400).json({ error: 'Informe um e-mail e uma senha válidos.' });
  }

  const [salt, expectedHash] = verifier.split(':');
  const hash = await deriveHash(password, Buffer.from(salt, 'hex'), 32);
  const validPassword = timingSafeEqual(hash, Buffer.from(expectedHash, 'hex'));
  if (!validPassword || email.trim().toLowerCase() !== expectedEmail) {
    return res.status(401).json({ error: 'E-mail ou senha incorretos.' });
  }

  return res.status(200).json({ authorized: true });
};
