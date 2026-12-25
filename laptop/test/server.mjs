// A stand-in for Ascend and Firestore on this computer, so Glass Home, the add-on and the phone page can be tested
// together without touching the real account. Documents live in memory; pages get changes over an event stream.
//   node laptop/test/server.mjs [port]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = +(process.argv[2] || 8799), SITE = process.env.SITE || 'E:/imp/scratch/glass/site', PHONE = process.env.PHONE || 'E:/imp/projects/ASCEND/public/tv/index.html';
const HERE = import.meta.dirname, MEDIA = process.env.MEDIA || 'E:/imp/scratch/glass/media';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.zip': 'application/zip', '.vtt': 'text/vtt' };
const docs = new Map(), watchers = new Set(), tvs = new Map(); // tvs: key hash -> {uid, tvId, code}
const log = [];
let writes = 0;

function change(p, data) { writes++; if (data === null) docs.delete(p); else docs.set(p, data); for (const w of watchers) if (p === w.path || path.posix.dirname(p) === w.path) w.res.write('data: ' + JSON.stringify({ p, d: data }) + '\n\n'); }
const stamp = (o) => JSON.parse(JSON.stringify(o), (k, v) => (v && v.__now ? { __ts: Date.now() } : v));
function merge(a, b) { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && !b[k].__ts && a && a[k] && typeof a[k] === 'object' && !Array.isArray(a[k]) ? merge(a[k], b[k]) : b[k]; return o; }
const body = (req) => new Promise((ok) => { let s = ''; req.on('data', (c) => { s += c; }); req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch (e) { ok({}); } }); });
const send = (res, o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); };
function file(req, res, f) {
  let st; try { st = fs.statSync(f); if (st.isDirectory()) { f = path.join(f, 'index.html'); st = fs.statSync(f); } } catch (e) { res.writeHead(404); res.end('no ' + f); return; }
  const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  const r = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
  if (r) { const a = +r[1], b = r[2] ? +r[2] : st.size - 1; res.writeHead(206, { ...h, 'Content-Range': `bytes ${a}-${b}/${st.size}`, 'Content-Length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
  res.writeHead(200, { ...h, 'Content-Length': st.size }); fs.createReadStream(f).pipe(res);
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x'), p = decodeURIComponent(u.pathname);
  if (p === '/fake/watch') {
    const w = { path: u.searchParams.get('p'), res };
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
    const now = [...docs].filter(([k]) => k === w.path || path.posix.dirname(k) === w.path).map(([p2, d]) => ({ p: p2, d }));
    res.write('data: ' + JSON.stringify({ all: now }) + '\n\n');
    watchers.add(w); req.on('close', () => watchers.delete(w));
    return;
  }
  if (p === '/fake/together') { const b = await body(req); for (const w of watchers) if (w.path === b.p) w.res.write('data: ' + JSON.stringify({ all: b.list }) + '\n\n'); send(res, { ok: true }); return; } // several commands in one delivery
  if (p === '/fake/write') { const b = await body(req); if (b.op === 'delete') change(b.p, null); else change(b.p, b.merge ? merge(docs.get(b.p) || {}, stamp(b.d)) : stamp(b.d)); send(res, { ok: true }); return; }
  if (p === '/fake/docs') { send(res, { writes, docs: Object.fromEntries(docs), log }); return; }
  if (p.startsWith('/api/tv/')) {
    const b = await body(req), h = b.key && crypto.createHash('sha256').update(b.key).digest('hex');
    log.push(p + (req.headers.authorization ? ' (signed in)' : ''));
    if (p.endsWith('/pair-code')) { const t = tvs.get(h); if (t && t.uid) return send(res, { paired: true }); const code = String(100000 + crypto.randomInt(899999)); tvs.set(h, { code }); return send(res, { code }); }
    if (p.endsWith('/pair')) { const uid = (req.headers.authorization || '').replace('Bearer fake-', ''), t = [...tvs.values()].find((x) => x.code === b.code); if (!uid) return send(res, { error: 'sign in' }, 401); if (!t) return send(res, { error: 'That code is not right' }, 400); t.uid = uid; t.tvId = crypto.randomBytes(6).toString('hex'); delete t.code; return send(res, { ok: true, tvId: t.tvId }); }
    if (p.endsWith('/session')) { const t = tvs.get(h); return send(res, t && t.uid ? { paired: true, uid: t.uid, tvId: t.tvId, token: 'tv-' + t.uid } : { paired: false }); }
    if (p.endsWith('/jarvis')) return send(res, { reply: 'Test answer to: ' + b.text });
    return send(res, { error: 'no voice in tests' }, 503);
  }
  if (p === '/tv' || p === '/tv/') { res.writeHead(200, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'no-store' }); res.end(fs.readFileSync(PHONE, 'utf8').replace(/<script src="https:\/\/www\.gstatic\.com\/firebasejs\/[^"]*app-compat\.js"><\/script>/, '<script src="/fake/firebase.js"></script>').replace(/<script src="https:\/\/www\.gstatic\.com[^>]*><\/script>/g, '')); return; }
  if (/\/vendor\/firebase-app-compat\.js$/.test(p) || p === '/fake/firebase.js') { file(req, res, path.join(HERE, 'fake-firebase.js')); return; }
  if (/\/vendor\/firebase-/.test(p)) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(''); return; }
  if (p.startsWith('/media/')) { file(req, res, path.join(MEDIA, p.slice(7))); return; }
  if (p.startsWith('/sites/')) { file(req, res, path.join(HERE, 'sites', p.slice(7))); return; }
  if (p.startsWith('/tv/') && !fs.existsSync(path.join(SITE, p))) { file(req, res, path.join(path.dirname(PHONE), p.slice(4))); return; }
  file(req, res, path.join(SITE, p));
}).listen(PORT, () => console.log('test server on ' + PORT));
