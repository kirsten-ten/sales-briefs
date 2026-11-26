// Local test server. Plays GitHub Pages: serves the site folder as static files, nothing else.
//
// Test-only relay: in production the page talks to Mixpanel directly from the visitor's
// browser. The test browser here cannot reach Mixpanel on its own, so with MP_RELAY=1
// the server injects mixpanelHost '/mp' into the page and passes those requests on to
// Mixpanel unchanged (or, without MP_FORWARD, just records them).
//   MP_TOKEN    project token written into the page in place of TEST_PROJECT_TOKEN
//   MP_FORWARD  https://api-js.mixpanel.com to send events on to the real project
// Every relayed event is also written to data/mixpanel-events.jsonl for the local report.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'docs');
const DATA = path.join(ROOT, 'data');
fs.mkdirSync(DATA, { recursive: true });
const EVENTS = path.join(DATA, 'mixpanel-events.jsonl');
const UPSTREAM = path.join(DATA, 'mixpanel-upstream.log');
const PORT = Number(process.env.PORT || 8787);
const MP_TOKEN = process.env.MP_TOKEN || '';
const MP_FORWARD = process.env.MP_FORWARD || '';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

function readBody(req) {
  return new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
}
function send(res, status, body, type = 'text/plain') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(body);
}

function record(kind, raw, req) {
  const data = new URLSearchParams(raw).get('data');
  if (!data) return;
  let items;
  try { items = JSON.parse(data); } catch { items = JSON.parse(Buffer.from(data, 'base64').toString('utf8')); }
  for (const it of [].concat(items)) {
    fs.appendFileSync(EVENTS, JSON.stringify({ kind, received: new Date().toISOString(), ua: req.headers['user-agent'] || '', item: it }) + '\n');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  if (p.startsWith('/mp/')) {
    const raw = req.method === 'POST' ? await readBody(req) : url.search.slice(1);
    record(p.includes('/engage') ? 'people' : p.includes('/track') ? 'event' : 'other', raw, req);
    if (!MP_FORWARD || req.method !== 'POST') return send(res, 200, '1');
    try {
      const up = await fetch(MP_FORWARD + p.replace(/^\/mp/, '') + url.search, {
        method: 'POST',
        headers: { 'content-type': req.headers['content-type'] || 'application/x-www-form-urlencoded', 'user-agent': req.headers['user-agent'] || '' },
        body: raw,
      });
      const text = await up.text();
      fs.appendFileSync(UPSTREAM, `${new Date().toISOString()} ${p} ${up.status} ${text}\n`);
      return send(res, up.status, text);
    } catch (e) {
      fs.appendFileSync(UPSTREAM, `${new Date().toISOString()} ${p} ERROR ${e.message}\n`);
      return send(res, 502, '0');
    }
  }

  // Static files, GitHub Pages style: /<dir>/ serves /<dir>/index.html; /<dir> redirects to /<dir>/.
  let file = path.normalize(path.join(SITE, decodeURIComponent(p)));
  if (!file.startsWith(SITE)) return send(res, 403, 'forbidden');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
    if (!p.endsWith('/')) { res.writeHead(301, { location: p + '/' + url.search }); return res.end(); }
    file = path.join(file, 'index.html');
  }
  if (!fs.existsSync(file)) return send(res, 404, 'not found');
  let content = fs.readFileSync(file);
  if (file.endsWith('.html') && process.env.MP_RELAY === '1') {
    content = content.toString('utf8')
      .replace(/mixpanelToken: '[^']*'/, `mixpanelToken: '${MP_TOKEN || 'c98066bb2ce61e7c99451c233ab113ac'}'`)
      .replace("mixpanelToken: '", "mixpanelHost: '/mp', mixpanelToken: '");
  }
  send(res, 200, content, TYPES[path.extname(file)] || 'application/octet-stream');
});

server.listen(PORT, () => console.log(`brief test server (GitHub Pages stand-in) on http://localhost:${PORT}`));
