// Synthetic end-to-end generation without subscriber data or quota writes.
const security = require('../lib/security');
const subscribers = require('../api/subscribers');
const assert = require('node:assert/strict');
subscribers.readSubscriber = async () => ({ userId: 'test', plan: 'standard' });
security.securityRpc = async () => ({ allowed: true });
security.allowAttempt = async () => true;
const provider = process.argv[2];
if (!['openrouter','vercel','ibge','bank'].includes(provider)) throw new Error('Informe a fonte do teste.');
if (provider !== 'openrouter') delete process.env.OPENROUTER_API_KEY;
if (provider !== 'vercel') delete process.env.VERCEL_OIDC_TOKEN;
const body = {
  idioma: 'pt', materia: 'Matemática', ano: '5º Ano', nivel: 'Fácil', tipo: 'marcar',
  quantidade: 5, gabarito: 'sim', assunto: 'Adição de números naturais'
};
if (provider === 'ibge') Object.assign(body,{materia:'Geografia',assunto:'Regiões do Brasil'});
let result;
require('../api/generate')({method:'POST',headers:{'content-type':'application/json'},body}, {
  status(n) { this.code = n; return this; },
  setHeader() {},
  end(value) { result = JSON.parse(value); }
}).then(() => {
  console.log('Validated source:', result.source);
  assert.equal(result.source,provider);
  assert.equal(result.atividade.questoes.length,5);
}).catch(() => { process.exitCode = 1; });
