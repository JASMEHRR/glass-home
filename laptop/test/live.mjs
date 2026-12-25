// The real thing: the add-on as downloaded from the live site, on the live page, in a real (muted) window of a
// throwaway Chrome. Not linked to any account. node laptop/test/live.mjs [first] (only the first part)
import * as T from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const { ok, step, until, sleep, SCRATCH } = T;
const LIVE = 'https://ascend-delta-sage.vercel.app/tv/home/', DIR = SCRATCH + '/live-addon';
fs.rmSync(DIR, { recursive: true, force: true }); fs.mkdirSync(DIR, { recursive: true });
const zip = Buffer.from(await (await fetch(LIVE + 'glass-home-remote.zip')).arrayBuffer());
fs.writeFileSync(SCRATCH + '/live.zip', zip);
execFileSync('C:/Windows/System32/tar.exe', ['-xf', path.resolve(SCRATCH + '/live.zip'), '-C', path.resolve(DIR)]);
const L = await T.laptop({ addon: false, headless: false, size: null, profile: 'prof-live', args: ['--window-position=60,60', '--window-size=1100,700'] }), H = L.page;
const st = () => H.evaluate(() => window.Laptop.state()), cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c);
let sw;
await step('the page first, then the add-on', async () => {
  await H.goto(LIVE); await sleep(1500);
  ok('works without the add-on', await H.evaluate(() => !GH.ext.on && /Add it/.test(document.querySelector('#stAddon').textContent)));
  await until('a code', () => H.evaluate(() => !document.getElementById('stQr').hidden), 15000);
  ok('shows a code when nobody is signed in here', true);
  const cdp = await L.ctx.browser().newBrowserCDPSession();
  await cdp.send('Extensions.loadUnpacked', { path: path.resolve(DIR) });
  sw = await until('the add-on', () => L.ctx.serviceWorkers().find((w) => w.url().startsWith('chrome-extension:'))); // the page has a worker too
  await until('hello', () => H.evaluate(() => GH.ext.on), 8000);
  ok('the add-on connects to the open page, no reload', true);
  console.log('       screens:', JSON.stringify(await sw.evaluate(async () => (await chrome.system.display.getInfo()).map((d) => ({ name: d.name, internal: d.isInternal, primary: d.isPrimary, w: d.bounds.width, h: d.bounds.height })))));
  await H.keyboard.press('Enter'); await until('started', () => H.evaluate(() => !document.getElementById('lapStart').classList.contains('on')), 4000); await sleep(1200);
  await H.screenshot({ path: SCRATCH + '/live-home.png' });
  ok('fills the screen', (await st()).full === true, await st());
});
const all = process.argv[2] !== 'first';
if (all) await step('YouTube from a link', async () => {
  const wait = L.ctx.waitForEvent('page', { timeout: 8000 });
  await cmd({ t: 'open', url: 'https://youtu.be/aqz-KE-bpKQ?t=30' });
  const P = await wait;
  await until('plays', async () => { const m = (await st()).media; return m && !m.paused && m.t > 30; }, 25000);
  // looked at from the add-on: a question from here would count as a click on the page (untouched.mjs)
  const look = () => sw.evaluate(async () => { await load(); return (await chrome.scripting.executeScript({ target: { tabId: S.cur }, world: 'MAIN', func: () => { const v = document.querySelector('video'); return { sound: !v.muted && v.volume > 0, plays: !v.paused, wide: v.getBoundingClientRect().width >= innerWidth - 2 }; } }))[0].result; });
  const v = await look(); ok('plays with sound allowed', v.sound && v.plays, v);
  await until('fills the screen', async () => (await look()).wide, 12000);
  ok('the video fills the screen', true);
  await cmd({ t: 'media', a: 'by', s: 30 }); await until('skipped', async () => (await st()).media.t > 60, 6000); ok('skips', true);
  await cmd({ t: 'media', a: 'pause' }); await until('paused', async () => (await st()).media.paused); ok('pauses', true);
  await P.screenshot({ path: SCRATCH + '/live-youtube.png' });
  await cmd({ t: 'key', k: 'home' }); await until('home', async () => (await st()).front === 'home'); ok('home', true);
});
if (all) await step('Back between real sites', async () => {
  const at = () => sw.evaluate(async () => { await load(); return (await chrome.tabs.get(S.cur)).url; }), back = async () => { await cmd({ t: 'key', k: 'back' }); await sleep(2500); };
  const go = (pick) => sw.evaluate(async (pick) => { await load(); const [r] = await chrome.scripting.executeScript({ target: { tabId: S.cur }, args: [pick], func: (pick) => { const a = [...document.querySelectorAll('a[href]')].find((x) => new RegExp(pick).test(x.href)); if (!a) return null; a.scrollIntoView({ block: 'center' }); const r = a.getClientRects()[0]; return [(r.left + r.width / 2) * 460 / innerWidth, (r.top + r.height / 2) * 460 / innerWidth]; } }); return r.result; }, pick)
    .then(async (p) => { if (!p) throw new Error('no link like ' + pick + ' on ' + await at()); await sleep(300); await cmd({ t: 'ptr', dx: -9999, dy: -9999 }); await cmd({ t: 'ptr', dx: p[0], dy: p[1] }); await sleep(150); await cmd({ t: 'ptr', a: 'tap' }); await sleep(3500); });
  await cmd({ t: 'open', url: 'https://en.wikipedia.org/wiki/Big_Buck_Bunny' }); await sleep(3500);
  await go('wikipedia\\.org/wiki/Blender'); const a = await at(); await back(); const b = await at();
  ok('inside one site', /Blender/.test(a) && /Big_Buck_Bunny$/.test(b), [a, b]);
  await go('^https://(www\\.)?(peach\\.blender|bigbuckbunny|blender)\\.org'); const c = await at(); await back(); const d = await at();
  ok('from another site', !/wikipedia/.test(c) && /Big_Buck_Bunny$/.test(d), [c, d]);
  await back(); ok('then Home', (await st()).front === 'home', (await st()).front);
});
if (all) await step('sites', async () => {
  for (const [id, name] of [['youtube', 'YouTube'], ['stremio', 'Stremio']]) {
    const before = Date.now();
    await H.evaluate((id) => { const a = JSON.parse(GH.apps()).find((x) => x.id.toLowerCase().includes(id) || x.label.toLowerCase().includes(id)); GH.launch(a.id); }, id);
    await until(name, async () => (await st()).front === 'watch' && new RegExp(name, 'i').test((await st()).label || (await st()).app), 9000); await sleep(4500);
    const P = L.ctx.pages().at(-1); await P.screenshot({ path: SCRATCH + '/live-' + id + '.png' });
    ok(name + ' opens (' + (await P.title()).slice(0, 40) + ')', true);
    await cmd({ t: 'key', k: 'home' }); await until('home', async () => (await st()).front === 'home');
  }
});
console.log('errors seen:', L.errors.filter((e) => /THROWN|bg:/.test(e)).slice(0, 8));
await L.ctx.close(); process.exit(T.done() ? 1 : 0);
