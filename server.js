// MyCourt CORS proxy — forwards requests to mahakim.ma.
// Usage: node server.js  (listens on http://localhost:3001)
// Deploy on any non-GCP VPS (Railway, Render, Fly.io, etc.)

const http  = require('http');
const https = require('https');
const url   = require('url');

const PORT         = process.env.PORT || 3001;
const ALLOWED_HOST = 'www.mahakim.ma';

// ─── Session cookie cache (Imperva/F5 WAF) ────────────────────
let _sessionCookie = null;
let _cookieExpiry  = 0;

function extractCookies(headers) {
  const raw = headers['set-cookie'];
  if (!raw) return null;
  const pairs = (Array.isArray(raw) ? raw : [raw])
    .map(c => c.split(';')[0].trim()).filter(Boolean);
  return pairs.length ? pairs.join('; ') : null;
}

function getSessionCookie() {
  if (_sessionCookie && Date.now() < _cookieExpiry) return Promise.resolve(_sessionCookie);
  return new Promise((resolve) => {
    const req = https.request({
      hostname: ALLOWED_HOST, path: '/', method: 'GET',
      headers: {
        'User-Agent':      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
        'Accept':          'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'fr,fr-FR;q=0.8,en-US;q=0.5,en;q=0.3',
        'Accept-Encoding': 'identity', 'Connection': 'keep-alive',
      },
    }, (res) => {
      const cookie = extractCookies(res.headers);
      res.resume();
      if (cookie) { _sessionCookie = cookie; _cookieExpiry = Date.now() + 25000; console.log('[session] acquired:', cookie.substring(0, 60) + '...'); }
      resolve(_sessionCookie);
    });
    req.setTimeout(10000, () => { req.destroy(); resolve(null); });
    req.on('error', () => resolve(null));
    req.end();
  });
}

async function fetchMahakim(targetUrl) {
  const cookie = await getSessionCookie();
  const parsed = new URL(targetUrl);
  const reqHeaders = {
    'Accept': 'application/json, */*', 'Accept-Encoding': 'identity',
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
    'Accept-Language': 'fr,fr-FR;q=0.8,en-US;q=0.5,en;q=0.3',
    'Referer': 'https://www.mahakim.ma/', 'Connection': 'keep-alive',
  };
  if (cookie) reqHeaders['Cookie'] = cookie;
  return new Promise((resolve) => {
    let responded = false;
    const req = https.request({
      hostname: parsed.hostname, path: parsed.pathname + parsed.search,
      method: 'GET', headers: reqHeaders,
    }, (res) => {
      const newCookie = extractCookies(res.headers);
      if (newCookie) { _sessionCookie = newCookie; _cookieExpiry = Date.now() + 25000; }
      let body = '';
      res.on('data', c => body += c);
      res.on('end', () => { if (responded) return; responded = true; console.log(`<-- ${res.statusCode} (${body.length} bytes)`); resolve({ status: res.statusCode, body }); });
    });
    req.setTimeout(28000, () => { if (!responded) { responded = true; req.destroy(); resolve(null); } });
    req.on('error', () => { if (!responded) { responded = true; resolve(null); } });
    req.end();
  });
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

  const parsedReq  = url.parse(req.url, true);
  const rawTarget  = parsedReq.query['url'];
  if (!rawTarget) { res.writeHead(400); res.end(JSON.stringify({ error: 'Missing ?url= parameter' })); return; }

  // Dart sends Uri.encodeComponent(targetUrl). url.parse partially decodes
  // %3F→? and %26→& but not %2B %2F %3D. decodeURIComponent restores fully.
  let target;
  try { target = decodeURIComponent(rawTarget); } catch { target = rawTarget; }

  let targetParsed;
  try { targetParsed = new URL(target); } catch {
    res.writeHead(400); res.end(JSON.stringify({ error: 'Invalid URL' })); return;
  }
  if (targetParsed.hostname !== ALLOWED_HOST) {
    res.writeHead(403); res.end(JSON.stringify({ error: 'Forbidden host' })); return;
  }

  console.log(`--> ${targetParsed.pathname.split('/').pop()}${targetParsed.search}`);

  const result = await fetchMahakim(target);
  if (!result) { res.writeHead(504); res.end(JSON.stringify({ error: 'Gateway timeout' })); return; }
  res.writeHead(result.status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(result.body);
});

server.listen(PORT, () => {
  console.log(`MyCourt proxy → http://localhost:${PORT}`);
});
