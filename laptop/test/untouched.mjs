// A site run only from the phone never gets a real click, and Chrome treats such a page differently: no sound, no full
// screen, no new windows, Back skips it. Playwright's own questions to a page count as clicks and hide all that, so
// nothing here ever touches the page: the add-on's background looks into it instead.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop(), H = await until('Glass Home', () => L.ctx.pages().find((x) => /\/tv\/home\//.test(x.url())), 8000);
await T.begin(H);
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state()), media = async () => (await st()).media;
/** What the watched page looks like now, in every frame that has a film; no click involved. */
const look = async () => (await L.sw.evaluate(async () => { await load(); return (await chrome.scripting.executeScript({ target: { tabId: S.cur, allFrames: true }, world: 'MAIN', func: () => {
  const v = document.querySelector('video'), r = v && v.getBoundingClientRect(), d = document.getElementById('d');
  return { film: !!v, playing: !!v && !v.paused, muted: !!v && v.muted, vol: v && Math.round(v.volume * 100), t: v && v.currentTime, w: r && Math.round(r.width), clicked: navigator.userActivation.hasBeenActive, q: (document.getElementById('q') || {}).value, log: window.LOG || [], dialog: !!(d && d.open), focus: document.activeElement && document.activeElement.id, url: location.pathname + location.search };
} })).map((x) => x.result).filter(Boolean); })).find((x) => x.film);
const spots = {};
async function where(url, ids) { // from a copy of the page
  const X = await L.ctx.newPage(); await X.goto(T.BASE + url); await sleep(300);
  Object.assign(spots, await X.evaluate((ids) => Object.fromEntries(ids.map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [i, [r.left + r.width / 2, r.top + r.height / 2]]; })), ids)); await X.close();
}
const point = async (x, y) => { const k = 460 / 1280; await cmd({ t: 'ptr', dx: -9999, dy: -9999 }); await cmd({ t: 'ptr', dx: x * k, dy: y * k }); await sleep(150); };
const tap = async (id, dx = 0, dy = 0) => { await point(spots[id][0] + dx, spots[id][1] + dy); await cmd({ t: 'ptr', a: 'tap' }); };
const open = async (url) => { await cmd({ t: 'open', url: T.BASE + url }); await until('open', async () => (await look())?.url?.includes(url.split('/').pop()) || (await L.sw.evaluate(async () => { await load(); return (await chrome.tabs.get(S.cur)).url; })).endsWith(url), 6000); await sleep(900); };

await where('/sites/small.html', ['c1', 'q', 'menu', 'pp', 'fs', 'p']);
await step('typing, buttons, dialogs', async () => {
  await open('/sites/small.html');
  ok('nobody clicked this page', (await look()).clicked === false);
  await tap('q'); await until('field', async () => (await st()).field?.on, 4000); await cmd({ t: 'text', v: 'dune' }); await sleep(200); await cmd({ t: 'text', v: 'dune', enter: 1 });
  await until('search', async () => (await look()).log.includes('search dune'), 3000); ok('typing and Enter', true);
  await cmd({ t: 'key', k: 'back' }); await sleep(300);
  await cmd({ t: 'key', k: 'down' }); await sleep(900); await cmd({ t: 'key', k: 'down' }); await sleep(900); const a = (await look()).focus; await cmd({ t: 'key', k: 'right' }); await sleep(900); const b = (await look()).focus;
  ok('arrows walk from button to button', a && b && a !== b, [a, b]);
  await tap('menu'); await until('dialog', async () => (await look()).dialog, 3000); await cmd({ t: 'key', k: 'back' }); await sleep(700);
  ok('Back closes a dialog', !(await look()).dialog && (await st()).front === 'watch');
});
await step('a film with sound', async () => {
  for (let i = 0; i < 4; i++) await cmd({ t: 'ptr', a: 'scroll', sx: 0, sy: 900 }); await sleep(300); // the arrows moved the page: back to its top
  await tap('c1'); const t0 = Date.now(); // its handler starts the film
  await until('plays', async () => { const v = await look(); return v.playing && v.t > 0.3; }, 9000); const v = await look();
  ok('starts from a tap, with sound (' + (Date.now() - t0) + ' ms)', v.playing && !v.muted && v.vol === 100, v);
  await cmd({ t: 'vol', v: 35 }); await cmd({ t: 'media', a: 'by', s: 10 }); await cmd({ t: 'media', a: 'by', s: 10 }); await sleep(400); const w = await look();
  ok('volume and skipping', w.vol === 35 && w.t > 19, w);
  await until('fills the screen', async () => (await look()).w > 1200, 9000); ok('grows to the whole screen by itself', true);
  await cmd({ t: 'key', k: 'ok' }); await until('paused', async () => !(await look()).playing, 3000); await cmd({ t: 'key', k: 'ok' }); await until('plays', async () => (await look()).playing, 3000); ok('OK pauses and plays', true);
  await cmd({ t: 'key', k: 'back' }); await sleep(500); ok('Back makes it small', (await look()).w < 700, await look());
  await point(...spots.p); await sleep(200); await tap('fs'); await sleep(700);
  ok("the site's own full screen button fills the screen", (await look()).w > 1200, await look());
  await cmd({ t: 'key', k: 'back' }); await sleep(400);
});
await step('home and back to the film', async () => {
  await cmd({ t: 'key', k: 'home' }); await until('paused', async () => !(await look()).playing && (await st()).front === 'home', 4000);
  await cmd({ t: 'media', a: 'toggle' }); await until('plays again', async () => (await look()).playing && (await st()).front === 'watch', 4000); ok('plays on, with sound', !(await look()).muted, await look());
  await cmd({ t: 'key', k: 'home' }); await cmd({ t: 'media', a: 'toggle' }); await until('and quickly', async () => (await look()).playing && (await st()).front === 'watch', 4000); ok('Home and Play in one breath', true);
});
await step('a film a site starts silently', async () => {
  await open('/sites/small.html?silent=1'); await until('sound', async () => { const v = await look(); return v.playing && !v.muted; }, 9000).catch(() => {});
  const v = await look(); ok('gets its sound', v.playing && !v.muted && v.vol === 35, v);
});
await step('slow Wi-Fi: the film comes 40 seconds after you asked', async () => {
  const late = async (ago) => { await L.sw.evaluate(async (ago) => { await load(); commandAt = Date.now() - ago; await chrome.scripting.executeScript({ target: { tabId: S.cur }, world: 'MAIN', func: () => { const v = document.querySelector('video'); v.muted = false; v.play().catch(() => {}); } }); }, ago); };
  const go = async (host, q) => { await cmd({ t: 'open', url: 'http://' + host + ':' + T.PORT + '/sites/small.html?' + q }); await until('open', async () => (await look())?.url?.endsWith(q), 6000); await sleep(900); }; // a click counts for every page of the same site: use others
  await go('127.0.0.1', 'again=1'); await L.sw.evaluate(async () => { await load(); S.watch[S.cur].wokeAt = 0; S.watch[S.cur].woke = ''; wokeAt.clear(); });
  ok('a new page, never clicked', (await look()).clicked === false, await look()); await late(40000);
  await until('plays', async () => { const v = await look(); return v.playing && !v.muted; }, 5000).catch(() => {}); const v = await look(); ok('it still starts, with sound', v.playing && !v.muted, v);
  await go('[::1]', 'again=2'); await L.sw.evaluate(async () => { await load(); S.watch[S.cur].wokeAt = Date.now() - 5000; wokeAt.clear(); }); await late(40000); await sleep(1500); const w = await look();
  ok('but only once for what you pressed', !w.playing, w);
});
await step('a film in a frame from another site', async () => {
  await where('/sites/frame.html', ['f']); await open('/sites/frame.html');
  const X = await L.ctx.newPage(); await X.goto(T.BASE + '/sites/frame.html'); const f = await X.evaluate(() => { const r = document.getElementById('f').getBoundingClientRect(); return [r.left, r.top]; }); await X.close(); await cmd({ t: 'tab', a: 'focus' }); await sleep(500);
  await point(f[0] + 60, f[1] + 416); await cmd({ t: 'ptr', a: 'tap' });
  await until('plays', async () => (await look()).playing, 9000).catch(() => {}); const v = await look();
  ok('starts from a tap, with sound', v.playing && !v.muted, v);
  await until('the phone sees it', async () => { const m = await media(); return m && !m.paused; }); await cmd({ t: 'media', a: 'by', s: 30 }); await until('skipped', async () => (await media()).t > 29, 3000).catch(() => {});
  ok('and can be skipped', (await media()).t > 29, await media());
});
console.log('errors seen:', [...new Set(L.errors)]);
const bad = T.done(); await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
