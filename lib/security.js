const { createHash } = require('node:crypto');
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

module.exports = { securityRpc, fingerprint, clientAddress, allowAttempt };
