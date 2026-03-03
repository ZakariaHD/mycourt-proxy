// MyCourt CORS proxy — forwards requests to mahakim.ma.
// Usage: node server.js  (listens on http://localhost:3001)
// For production deployment see README.md.

const http  = require('http');
const https = require('https');
const url   = require('url');

const PORT         = process.env.PORT || 3001;
const ALLOWED_HOST = 'www.mahakim.ma';

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // Expect: GET /proxy?url=https://www.mahakim.ma/...
  const parsed = url.parse(req.url, true);
  const target = parsed.query['url'];

  if (!target) {
    res.writeHead(400);
    res.end(JSON.stringify({ error: 'Missing ?url= parameter' }));
    return;
  }

  let targetParsed;
  try {
    targetParsed = new URL(target);
  } catch (e) {
    res.writeHead(400);
    res.end(JSON.stringify({ error: 'Invalid URL' }));
    return;
  }

  // Safety: only proxy to mahakim.ma
  if (targetParsed.hostname !== ALLOWED_HOST) {
    res.writeHead(403);
    res.end(JSON.stringify({ error: 'Forbidden host' }));
    return;
  }

  const options = {
    hostname: targetParsed.hostname,
    path:     targetParsed.pathname + targetParsed.search,
    method:   'GET',
    headers: {
      'Accept':     'application/json, */*',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      'Referer':    'https://www.mahakim.ma/',
    },
    timeout: 20000,
  };

  console.log(`--> ${targetParsed.pathname.split('/').pop()}`);

  const proxyReq = https.request(options, (proxyRes) => {
    let body = '';
    proxyRes.on('data', chunk => body += chunk);
    proxyRes.on('end', () => {
      console.log(`<-- ${proxyRes.statusCode} (${body.length} bytes)`);
      res.writeHead(proxyRes.statusCode, {
        'Content-Type': 'application/json',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(body);
    });
  });

  proxyReq.on('timeout', () => {
    proxyReq.destroy();
    res.writeHead(504);
    res.end(JSON.stringify({ error: 'Gateway timeout' }));
  });

  proxyReq.on('error', (e) => {
    res.writeHead(502);
    res.end(JSON.stringify({ error: e.message }));
  });

  proxyReq.end();
});

server.listen(PORT, () => {
  console.log(`MyCourt proxy → http://localhost:${PORT}`);
});
