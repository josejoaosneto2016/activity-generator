const http = require('node:http');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { headers } = require('../vercel.json');

const port = Number(process.env.ACTIVITY_GENERATOR_PORT || 3000);
const host = `127.0.0.1:${port}`;
const origin = `http://${host}`;
const assets = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/index.html', ['index.html', 'text/html; charset=utf-8']],
  ['/css/styles.css', ['css/styles.css', 'text/css; charset=utf-8']],
  ['/js/app.js', ['js/app.js', 'text/javascript; charset=utf-8']],
  ['/js/activity-options.js', ['js/activity-options.js', 'text/javascript; charset=utf-8']],
  ['/activity-generator.mp4', ['activity-generator.mp4', 'video/mp4']],
  ['/manifest.webmanifest', ['manifest.webmanifest', 'application/manifest+json']],
  ['/app-192.png', ['app-192.png', 'image/png']],
  ['/app-512.png', ['app-512.png', 'image/png']],
  ['/logo-activity-generator.png', ['logo-activity-generator.png', 'image/png']],
  ['/logo-activity-generator-transparent.png', ['logo-activity-generator-transparent.png', 'image/png']],
  ['/logo-activity-generator-plus-transparent.png', ['logo-activity-generator-plus-transparent.png', 'image/png']],
  ['/logo-activity-generator-plus.png', ['logo-activity-generator-plus.png', 'image/png']]
]);
const handlers = new Map([
  ['/api/release-estimate', require('../api/release-estimate')],
  ['/api/generate', require('../api/generate')],
  ['/api/subscribers', require('../api/subscribers')],
  ['/api/restricted-login', require('../api/restricted-login')]
]);

const server = http.createServer(async (req, res) => {
  for (const { key, value } of headers[0].headers) {
    if (key !== 'Strict-Transport-Security') res.setHeader(key, value);
  }
  res.setHeader('Cache-Control', 'no-store');
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };
  res.json = (body) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
  };

  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== origin)) {
    return res.status(403).json({ error: 'Use o endereço local do clone.' });
  }

  try {
    const pathname = new URL(req.url, origin).pathname;
    const handler = handlers.get(pathname);
    if (handler) {
      if (req.method === 'POST') {
        if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
          return res.status(415).json({ error: 'Envie os dados em JSON.' });
        }
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          size += chunk.length;
          if (size <= 16384) chunks.push(chunk);
        }
        if (size > 16384) return res.status(413).json({ error: 'Requisição muito grande.' });
        try {
          req.body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        } catch {
          return res.status(400).json({ error: 'JSON inválido.' });
        }
      }
      return await handler(req, res);
    }

    const asset = assets.get(pathname);
    if (!asset || !['GET', 'HEAD'].includes(req.method)) {
      return res.status(404).json({ error: 'Página não encontrada.' });
    }
    const [filename, contentType] = asset;
    const content = await readFile(path.join(__dirname, '..', filename));
    res.setHeader('Content-Type', contentType);
    res.end(req.method === 'HEAD' ? undefined : content);
  } catch (error) {
    console.error('Erro no servidor local:', error.code || error.name);
    if (!res.headersSent) res.status(500).json({ error: 'Erro no servidor local.' });
  }
});

server.listen(port, '127.0.0.1', () => console.log(`Activity Generator: ${origin}/`));
