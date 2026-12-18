async function generate(provider, request) {
  const secondary = provider === 'vireonix';
  const signal = AbortSignal.timeout(secondary ? 38000 : 45000);
  const headers = { 'Content-Type': 'application/json' };
  const configured = process.env.OPENROUTER_MODEL?.trim();
  const body = { ...request };
  if (secondary) {
    body.model = 'auto';
    body.messages = [
      ...request.messages,
      { role: 'user', content: 'Retorne exclusivamente JSON válido, sem Markdown, seguindo este esquema: ' + JSON.stringify(request.response_format.json_schema.schema) }
    ];
    delete body.response_format;
    body.max_tokens = body.max_completion_tokens;
    delete body.max_completion_tokens;
  } else {
    headers.Authorization = 'Bearer ' + process.env.OPENROUTER_API_KEY;
    headers['X-Title'] = 'Activity Generator';
    body.model = configured?.endsWith(':free') ? configured : 'openrouter/free';
    body.reasoning_effort = 'low';
  }
  const url = secondary ? 'https://vireonix.ai/v1/chat/completions' : 'https://openrouter.ai/api/v1/chat/completions';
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
