// Puts the laptop version together: the TV's own screens (assets/ui) with the laptop's files (laptop/web), and the
// Chrome add-on as a zip next to them. Goes into Ascend's public folder, which Vercel serves at /tv/home/.
//   node laptop/build.mjs                        -> E:/imp/projects/ASCEND/public/tv/home (and ../link.js for the phone page)
//   node laptop/build.mjs --out DIR --origin URL -> a test copy: DIR/tv/..., and the add-on unpacked in DIR/addon for that address
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const arg = (n) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : ''; };
const ROOT = path.resolve(import.meta.dirname, '..'), UI = path.join(ROOT, 'assets/ui'), WEB = path.join(ROOT, 'laptop/web'), ADDON = path.join(ROOT, 'laptop/extension');
const test = arg('out'), origin = arg('origin') || 'https://ascend-delta-sage.vercel.app';
const TV = test ? path.join(test, 'tv') : 'E:/imp/projects/ASCEND/public/tv', OUT = path.join(TV, 'home');

const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
if (fs.existsSync(OUT)) {
  if (!fs.existsSync(path.join(OUT, 'setup.html'))) throw new Error(OUT + ' was not made by this script: not touching it');
  fs.rmSync(OUT, { recursive: true });
}
fs.mkdirSync(OUT, { recursive: true });
const put = (name, data) => { fs.mkdirSync(path.dirname(path.join(OUT, name)), { recursive: true }); fs.writeFileSync(path.join(OUT, name), data); };

// ---- the page --------------------------------------------------------------------------------------------
let html = read(path.join(UI, 'index.html'));
const swap = (from, to) => { if (html.split(from).length !== 2) throw new Error('index.html changed: "' + from.slice(0, 60) + '" not found once'); html = html.replace(from, () => to); };
swap('<meta charset="utf-8">', `<meta charset="utf-8">
<script>if (location.pathname === '/tv/home') location.replace('/tv/home/' + location.search);</script>
<base href="/tv/home/">
<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" type="image/png" href="icon-192.png">
<meta name="theme-color" content="#02040a">
<meta name="referrer" content="strict-origin-when-cross-origin">`);
swap('<link rel="stylesheet" href="style.css">', '<link rel="stylesheet" href="style.css">\n<link rel="stylesheet" href="laptop.css">');
swap('<script src="mock.js"></script>\n', '<script src="qrcode.js"></script>\n<script src="bridge.js"></script>\n<script src="link.js"></script>\n<script src="remote.js"></script>\n');
swap('<script src="app.js"></script>', '<script src="player.js"></script>\n<script src="laptop.js"></script>\n<script src="app.js"></script>');
swap('<section id="settings" class="screen">', `<!-- Videos from this laptop, YouTube links (player.js) -->
<section id="player" class="screen">
  <img class="bg homeglass" src="img/scene-night-glass.jpg" alt="">
  <div class="dim"></div>
  <h2>My videos</h2>
  <div id="plHint"></div>
  <div class="lists"><div id="plList"></div></div>
  <div id="plStage"></div>
  <div id="plBar"><div><span id="plTitle"></span><span id="plTime"></span></div><i><u id="plFill"></u></i></div>
</section>
<section id="settings" class="screen">`);
swap('</div>\n<div class="gtoast" id="gToast"></div>', `<div id="lapOsd"><div><b></b><span></span></div><i><u></u></i></div>

<!-- Start panel: Chrome wants one click before a page may fill the screen and make sound (laptop.js) -->
<div id="lapStart" class="on">
  <div class="card">
    <div>
      <div class="eyebrow">GLASS HOME</div>
      <h1>Ready for the big screen.</h1>
      <ul>
        <li id="stPhone"><i></i><b>Phone</b><span>Linking to your Ascend account…</span></li>
        <li id="stAddon"><i></i><b>Add-on</b><span></span></li>
      </ul>
      <div class="go">Start</div><span class="or">or press any key</span>
    </div>
    <div id="stQr" hidden><img alt="Link code">Scan to link your phone<b></b></div>
  </div>
</div>
</div>
<div id="lapOff"></div>
<div id="lapElse"><div><b>Glass Home is open in another window.</b><br>That one has the phone now. Click to use this one instead.</div></div>
<div class="gtoast" id="gToast"></div>`);
swap('</body>', "<script>if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function (e) { console.warn('offline copy: ' + e); });</script>\n</body>");
put('index.html', html);
for (const f of ['style.css', 'app.js', 'brain.js', 'data.js', 'orb.js', 'relay.js']) put(f, read(path.join(UI, f)));
for (const d of ['img', 'vendor']) for (const f of fs.readdirSync(path.join(UI, d))) put(d + '/' + f, fs.readFileSync(path.join(UI, d, f)));
for (const f of fs.readdirSync(WEB)) if (f !== 'sw.js') put(f, /\.png$/.test(f) ? fs.readFileSync(path.join(WEB, f)) : read(path.join(WEB, f)));
put('remote.js', read(path.join(ADDON, 'remote.js'))); // the phone's pointer on Glass Home itself
fs.writeFileSync(path.join(TV, 'link.js'), read(path.join(WEB, 'link.js'))); // the phone page's half of the direct link

// ---- the add-on: a zip whose files sit at the top, so it can be dropped on chrome://extensions as it is -------------
const files = [];
const walk = (dir, base = '') => { for (const f of fs.readdirSync(dir).sort()) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) walk(p, base + f + '/'); else files.push([base + f, /\.png$/.test(f) ? fs.readFileSync(p) : Buffer.from(read(p))]); } };
walk(ADDON);
files.push(['orb.js', Buffer.from(read(path.join(UI, 'orb.js')))]);
const m = JSON.parse(files.find((f) => f[0] === 'manifest.json')[1].toString());
if (origin !== 'https://ascend-delta-sage.vercel.app') m.content_scripts[0].matches = [origin + '/tv/home/*'];
files.find((f) => f[0] === 'manifest.json')[1] = Buffer.from(JSON.stringify(m, null, 2));
function zip(list) {
  const parts = [], dir = [];
  let at = 0;
  for (const [name, data] of list) {
    const n = Buffer.from(name), z = zlib.deflateRawSync(data, { level: 9 }), head = Buffer.alloc(30), c = Buffer.alloc(46), crc = zlib.crc32(data);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt16LE(0x21, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(z.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(8, 10); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(z.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(head, n, z); dir.push(c, n); at += 30 + n.length + z.length;
  }
  const d = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(list.length, 8); end.writeUInt16LE(list.length, 10); end.writeUInt32LE(d.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, d, end]);
}
put('glass-home-remote.zip', zip(files));
// Hidden Chrome (the tests) crashes when asked about screens: the test copy asks a stand-in, which can also "plug in" a TV.
if (test) { const b = files.find((f) => f[0] === 'bg.js'); b[1] = Buffer.from(`self.screensTest = { list: [{ id: '1', isEnabled: true, isInternal: true, name: 'Laptop', bounds: { left: 0, top: 0, width: 1280, height: 720 } }], cbs: [], getInfo: async () => self.screensTest.list, onDisplayChanged: { addListener: (f) => self.screensTest.cbs.push(f) } };\n` + b[1].toString().replaceAll('chrome.system.display', 'self.screensTest')); }
if (test) { fs.rmSync(path.join(test, 'addon'), { recursive: true, force: true }); for (const [n, d] of files) { const p = path.join(test, 'addon', n); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, d); } }
put('version.json', JSON.stringify({ addon: m.version }));

// ---- offline copy -------------------------------------------------------------------------------------------------------
const list = [], hash = crypto.createHash('sha256');
const each = (dir, base = '') => { for (const f of fs.readdirSync(dir).sort()) { const p = path.join(dir, f); if (fs.statSync(p).isDirectory()) each(p, base + f + '/'); else { hash.update(f).update(fs.readFileSync(p)); if (!/\.zip$/.test(f)) list.push('./' + base + f); } } };
each(OUT);
const build = hash.digest('hex').slice(0, 10);
put('sw.js', read(path.join(WEB, 'sw.js')).replace('__BUILD__', build).replace('__FILES__', JSON.stringify(['./', ...list.filter((f) => f !== './index.html')])));
console.log('built ' + OUT + ' (' + build + '), add-on ' + m.version + ', ' + list.length + ' files, ' + Math.round(list.reduce((s, f) => s + fs.statSync(path.join(OUT, f)).size, 0) / 1e4) / 100 + ' MB');
