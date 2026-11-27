// Local development: site + Decap CMS + auto-rebuild + live reload.
//   npm run dev  →  site:  http://localhost:5174
//                   CMS:   http://localhost:5174/admin/
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = +(process.env.PORT || 5174);
const CMS_PORT = 8081;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.yml': 'text/yaml; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.ico': 'image/x-icon', '.xml': 'application/xml', '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2' };

// ---------- build queue ----------
let building = false, again = false;
const clients = new Set();
function build() {
  if (building) { again = true; return; }
  building = true;
  const t = Date.now();
  const p = spawn(process.execPath, [path.join(ROOT, 'src', 'build.mjs')], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', d => process.stdout.write(d));
  p.stderr.on('data', d => process.stderr.write(d));
  p.on('close', code => {
    building = false;
    if (code === 0) { console.log(`  ↻ reload (${((Date.now() - t) / 1000).toFixed(1)}s)`); for (const c of clients) c.write('data: reload\n\n'); }
    else console.log('  ✗ Η δημιουργία απέτυχε — δείτε το μήνυμα παραπάνω.');
    if (again) { again = false; build(); }
  });
}

// ---------- watch content / static / src ----------
let timer;
for (const dir of ['content', 'static', 'src']) {
  fs.watch(path.join(ROOT, dir), { recursive: true }, (ev, file) => {
    if (!file || /(^|[\\/])\.|~$|\.tmp$/.test(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => { console.log(`• Αλλαγή: ${dir}/${file.replace(/\\/g, '/')}`); build(); }, 350);
  });
}

// ---------- static server with live reload ----------
const RELOAD = `<script>new EventSource('/__reload').onmessage=()=>location.reload()</script>`;
http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/__reload') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
    res.write(': ok\n\n'); clients.add(res); req.on('close', () => clients.delete(res)); return;
  }
  if (/^\/api\/booking\/?$/.test(url.pathname) && req.method === 'POST') {
    let raw = '';
    req.on('data', c => raw += c);
    req.on('end', async () => {
      let body = {}; try { body = JSON.parse(raw); } catch {}
      if (!process.env.RESEND_API_KEY) {
        console.log('\n[dev] Αίτημα ραντεβού (δεν στάλθηκε email τοπικά):', { ...body, company: undefined });
        res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"ok":true,"dev":true}');
      }
      const { default: handler } = await import(new URL('../api/booking.js', import.meta.url));
      const r = { statusCode: 200, setHeader: (k, v) => res.setHeader(k, v), status(c) { this.statusCode = c; return this; }, json(o) { res.writeHead(this.statusCode, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); } };
      await handler({ method: 'POST', body, headers: req.headers, query: {} }, r);
    });
    return;
  }
  let p = decodeURIComponent(url.pathname);
  let f = path.join(DIST, p);
  if (!f.startsWith(DIST)) { res.writeHead(403); return res.end(); }
  try { if (fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); } catch {}
  let status = 200;
  if (!fs.existsSync(f)) { f = path.join(DIST, '404.html'); status = 404; }
  fs.readFile(f, (err, data) => {
    if (err) { res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Η σελίδα δημιουργείται… ανανεώστε σε λίγα δευτερόλεπτα.'); }
    const ext = path.extname(f).toLowerCase();
    if (ext === '.html' && !p.startsWith('/admin')) data = Buffer.from(data.toString('utf8').replace('</body>', RELOAD + '</body>'));
    res.writeHead(status, { 'content-type': TYPES[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(data);
  });
}).listen(PORT, () => {
  console.log(`\n  Site:  http://localhost:${PORT}\n  CMS:   http://localhost:${PORT}/admin/\n`);
});

// ---------- Decap local backend (writes directly to ./content) ----------
const cms = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'decap-server', 'dist', 'index.js')], {
  cwd: ROOT, env: { ...process.env, PORT: String(CMS_PORT), MODE: 'fs', GIT_REPO_DIRECTORY: ROOT, LOG_LEVEL: 'warn' }, stdio: 'inherit',
});
const stop = () => { cms.kill(); process.exit(0); };
process.on('SIGINT', stop); process.on('SIGTERM', stop);

build();
