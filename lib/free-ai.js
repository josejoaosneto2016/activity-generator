const gateway = 'https://ai-gateway.vercel.sh/v1';
const model = 'nvidia/nemotron-3.5-lightning-free';

async function generate(provider, token, request) {
  const vercel = provider === 'vercel';
  const signal = AbortSignal.timeout(vercel ? 38000 : 45000);
  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const configured = process.env.OPENROUTER_MODEL?.trim();
  const body = { ...request };
  if (vercel) {
    // Fail closed if the free endpoint disappears or its pricing changes.
    const catalog = await fetch(gateway + '/models', { signal: AbortSignal.timeout(5000) });
    if (!catalog.ok) throw new Error('catalog');
    const pricing = (await catalog.json()).data.find(item => item.id === model)?.pricing;
    if (String(pricing?.input) !== '0' || String(pricing?.output) !== '0') throw new Error('pricing');
    body.model = model;
    body.max_tokens = body.max_completion_tokens;
    delete body.max_completion_tokens;
  } else {
    headers['X-Title'] = 'Activity Generator';
    body.model = configured?.endsWith(':free') ? configured : 'openrouter/free';
    body.reasoning_effort = 'low';
  }
  const url = vercel ? gateway + '/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
  const response = await fetch(url, {
    method: 'POST', headers, signal, redirect: 'error', body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(String(response.status));
  const result = await response.json();
  const content = result.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('empty');
  return JSON.parse(content.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
}

module.exports = { generate };
