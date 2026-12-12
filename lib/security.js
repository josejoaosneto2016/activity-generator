const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');

async function securityRpc(supabase, name, params) {
  const key = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!key?.startsWith('sb_secret_')) throw new Error('Security storage is not configured');
  const response = await supabase('/rest/v1/rpc/activity_generator_' + name, {
    method: 'POST',
    headers: { apikey: key, 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  if (!response.ok) throw new Error('Security storage request failed');
  return response.json();
}

function fingerprint(value) {
  return createHash('sha256').update(value).digest('hex');
}

function clientAddress(req) {
  const address = process.env.VERCEL === '1'
    ? req.headers['x-vercel-forwarded-for']
    : req.socket?.remoteAddress;
  return typeof address === 'string' && isIP(address) ? address : 'unavailable';
}

function allowAttempt(supabase, key, limit, seconds) {
  return securityRpc(supabase, 'attempt', {
    p_key: fingerprint(key), p_limit: limit, p_seconds: seconds
  });
}

function readTotpSecret(value) {
  const encoded = value?.trim().toUpperCase();
  if (!/^[A-Z2-7]{32}$/.test(encoded || '')) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = 0;
  let accumulator = 0;
  const bytes = [];
  for (const char of encoded) {
    accumulator = (accumulator << 5) | alphabet.indexOf(char);
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >>> bits) & 255);
    }
  }
  return Buffer.from(bytes);
}

function matchTotp(secret, code, now = Date.now()) {
  if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return null;
  const step = Math.floor(now / 30_000);
  const expected = Buffer.from(code);
  for (const candidate of [step, step - 1, step + 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(candidate));
    const digest = createHmac('sha1', secret).update(counter).digest();
    const offset = digest[digest.length - 1] & 15;
    const number = (digest.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
    const generated = Buffer.from(String(number).padStart(6, '0'));
    if (timingSafeEqual(expected, generated)) return candidate;
  }
  return null;
}

module.exports = { securityRpc, fingerprint, clientAddress, allowAttempt, readTotpSecret, matchTotp };
