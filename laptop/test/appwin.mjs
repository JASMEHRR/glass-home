// Glass Home installed as an app (its own window, no tabs): sites open as windows over it, on whichever screen it is.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop({ args: ['--app=' + T.BASE + '/tv/home/'], size: null }), H = L.ctx.pages().find((p) => /tv\/home/.test(p.url())) || await L.ctx.waitForEvent('page');
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state());
const wins = () => L.sw.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => ({ id: w.id, type: w.type, state: w.state, left: w.left, focused: w.focused, url: (w.tabs || []).map((t) => t.url).join(' ') })));
await step('starts', async () => {
  await until('loaded', () => H.evaluate(() => document.readyState === 'complete' && !!window.Laptop)); await H.reload(); await T.begin(H);
  const w = (await wins()).find((x) => /tv\/home/.test(x.url));
  ok('runs in a window of its own', w.type !== 'normal', w);
});
let P;
await step('a site goes over it', async () => {
  const wait = L.ctx.waitForEvent('page', { timeout: 8000 });
  await H.evaluate((u) => GH.openRaw({ id: 'small', label: 'Small', url: u, mode: 'web' }), T.BASE + '/sites/small.html');
  P = await wait; await until('in front', async () => (await st()).front === 'watch'); await sleep(900);
  const ws = await wins(), w = ws.find((x) => /small/.test(x.url));
  ok('in a full screen window of its own', w.state === 'fullscreen' && w.focused, ws);
  await cmd({ t: 'media', a: 'play' }); await until('plays', async () => { const m = (await st()).media; return m && !m.paused; }, 9000);
  ok('the phone runs it', true);
});
await step('home and back', async () => {
  await cmd({ t: 'key', k: 'home' }); await until('home', async () => (await st()).front === 'home'); await sleep(500);
  const ws = await wins();
  ok('Glass Home comes to the front', ws.find((x) => /tv\/home/.test(x.url)).focused && (await P.evaluate(() => document.querySelector('video').paused)), ws);
  await cmd({ t: 'media', a: 'toggle' }); await until('film again', async () => (await st()).front === 'watch' && !(await st()).media.paused); await sleep(500);
  ok('play brings the film back', (await wins()).find((x) => /small/.test(x.url)).focused);
});
await step('a TV is plugged in while a film plays', async () => {
  await L.sw.evaluate(() => { self.screensTest.list = [self.screensTest.list[0], { id: '2', isEnabled: true, isInternal: false, name: 'HOTEL TV', bounds: { left: 1280, top: 0, width: 1920, height: 1080 } }]; self.screensTest.cbs.forEach((f) => f()); });
  await until('TV known', async () => /HOTEL TV/.test((await st()).tvOut || ''), 6000); await sleep(800);
  const ws = await wins();
  ok('both windows go to the TV', ws.filter((x) => /small|tv\/home/.test(x.url)).every((x) => x.left >= 1200), ws);
  ok('the film stays on top', ws.find((x) => /small/.test(x.url)).focused, ws);
});
await step('closing', async () => {
  await cmd({ t: 'tab', a: 'close', id: (await st()).tabs[0].id }); await until('home', async () => (await st()).front === 'home' && !(await st()).tabs.length); await sleep(400);
  ok('closing the site leaves Glass Home in front', (await wins()).filter((x) => /tv\/home/.test(x.url)).every((x) => x.focused), await wins());
});
console.log('errors seen:', [...new Set(L.errors)]);
const bad = T.done(); await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
