const { securityRpc } = require('./security');

async function limits(url, headers = {}) {
  const response = await fetch(url, {
    headers, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(6500)
  });
  if (!response.ok) throw new Error('Quota unavailable');
  return response.json();
}

async function openRouter() {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  if (!key) return null;
  const result = await limits('https://openrouter.ai/api/v1/key', { Authorization: 'Bearer ' + key });
  const { remaining, limit } = result.data.free_model_daily_requests;
  if (![remaining, limit].every(Number.isSafeInteger) || remaining < 0 || remaining > limit) return null;
  return { remaining, limit };
}

async function vireonix() {
  const { remaining } = await limits('https://vireonix.ai/api/limits');
  const { input, output, overall, unit, resets_at } = remaining;
  if (unit !== 'percent' || ![input, output, overall].every(n => Number.isFinite(n) && n >= 0 && n <= 100)) return null;
  return { input, output, overall, reset: Date.parse(resets_at) || null };
}

module.exports = async function dashboard(supabase) {
  const [total, router, backup] = await Promise.allSettled([
    securityRpc(supabase, 'daily_total', {}), openRouter(), vireonix()
  ]);
  return {
    today: Number.isSafeInteger(total.value) && total.value >= 0 ? total.value : null,
    openrouter: router.value ?? null,
    vireonix: backup.value ?? null,
    checkedAt: Date.now()
  };
};
