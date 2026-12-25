// Harder pages: a film in a frame from another site, a TV-style page that takes the arrow keys itself, sound that
// Chrome refuses until there was a click, a page with only a video, and a TV being plugged in.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop(), H = L.page;
await H.goto(T.BASE + '/tv/home/');
await T.begin(H);
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state()), media = async () => (await st()).media;
const open = async (url, id) => { const wait = L.ctx.waitForEvent('page', { timeout: 6000 }).catch(() => null); await H.evaluate(([url, id]) => GH.openRaw({ id, label: id, url, mode: id === 'tvkeys' ? 'tv' : 'web' }), [url, id]); const p = await wait; await until('in front', async () => (await st()).front === 'watch' && (await st()).app === id); await sleep(900); return p; };

let F;
await step('film in a frame from another site', async () => {
  F = await open(T.BASE + '/sites/frame.html', 'frame');
  const inner = () => F.frames().find((f) => /inner/.test(f.url()));
  const box = async () => { const f = await F.evaluate(() => { const r = document.getElementById('f').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width }; }); return f; };
  // press the button inside the frame with the pointer; the sound needs a click Chrome believes: the add-on has to help
  const b = await box(), k = 1280 / 460;
  await cmd({ t: 'ptr', dx: (b.x + 60 - 640) / k, dy: (b.y + 450 - 34 - 360) / k }); await sleep(150); await cmd({ t: 'ptr', a: 'tap' });
  await until('plays inside the frame', async () => { const m = await media(); return m && !m.paused; }, 9000);
  ok('a tap goes through into the frame and the film starts with sound', true);
  await cmd({ t: 'media', a: 'by', s: 30 }); await until('skipped', async () => (await media()).t > 29);
  ok('skipping works in the frame', true);
  await until('frame fills the screen', async () => (await box()).w > 1200, 9000);
  ok('the framed film fills the whole screen', true); await F.screenshot({ path: T.SCRATCH + '/c-frame-filled.png' });
  await cmd({ t: 'key', k: 'ok' }); await until('paused', async () => (await media()).paused);
  ok('OK pauses it', true);
  await cmd({ t: 'key', k: 'back' }); await sleep(400);
  ok('back makes it small', (await box()).w < 900, await box());
  await sleep(5200); // arrows leave watching mode after a while: walk from the page into the frame
  const where = async () => (await F.evaluate(() => document.activeElement.id)) + '/' + (await inner().evaluate(() => document.activeElement.id)), path = [];
  for (const x of ['up', 'up', 'down', 'down', 'up']) { await cmd({ t: 'key', k: x }); await sleep(800); path.push(x + ' ' + await where()); }
  await F.screenshot({ path: T.SCRATCH + '/c-frame-arrows.png' });
  ok('the arrows walk into the frame and out again', path.some((p) => /\/b$/.test(p)) && /^top/.test(path[1].slice(3)), path);
  const heard = [...await F.evaluate(() => HEARD), ...await inner().evaluate(() => HEARD)];
  ok('pages hear nothing they could use', heard.length > 0 && heard.every((h) => /^\{"glass(Who|Here)":[^{}]*\}$/.test(h)), heard.slice(0, 5));
});
await step('a page made for a remote', async () => {
  const P = await open(T.BASE + '/sites/tvkeys.html', 'tvkeys');
  await cmd({ t: 'key', k: 'down' }); await cmd({ t: 'key', k: 'down' }); await cmd({ t: 'key', k: 'up' }); await cmd({ t: 'key', k: 'ok' }); await cmd({ t: 'key', k: 'back' }); await sleep(300);
  await L.sw.evaluate(() => { commandAt = 0; wokeAt.clear(); }); await P.evaluate(() => document.dispatchEvent(new CustomEvent('glass:state', { detail: '{"blocked":1}' }))); await sleep(700);
  ok('a page cannot ask for a click by itself', (await L.sw.evaluate(() => wokeAt.size)) === 0);
  ok('gets the keys as they are', JSON.stringify(await P.evaluate(() => LOG)) === '[40,40,38,13,27]', await P.evaluate(() => LOG));
  ok('film in the tab left behind is paused', (await F.frames().find((f) => /inner/.test(f.url())).evaluate(() => v.paused)));
  await cmd({ t: 'say', text: 'what is the time' }); await sleep(2600);
  await P.screenshot({ path: T.SCRATCH + '/c-jarvis.png' });
  ok('Jarvis answers small, over the page', (await st()).front === 'watch');
});
await step('a bare video file', async () => {
  const P = await open(T.BASE + '/media/film.mp4', 'file');
  await cmd({ t: 'media', a: 'play' }); await until('plays', async () => { const m = await media(); return m && !m.paused && m.app === 'file'; }, 9000);
  ok('plays from the phone', true);
  await cmd({ t: 'vol', v: 20 }); await until('volume', async () => Math.round((await P.evaluate(() => document.querySelector('video').volume)) * 100) === 20);
  ok('volume follows into a new page', true);
});
await step('sleep, screen off, TV plugged in', async () => {
  await cmd({ t: 'key', k: 'power' }); await sleep(900);
  ok('power: black screen, film paused, home behind it', (await st()).off === true && (await st()).front === 'home' && (await H.evaluate(() => getComputedStyle(document.getElementById('lapOff')).opacity)) === '1');
  await cmd({ t: 'key', k: 'power' }); await sleep(300);
  ok('power again wakes it', (await st()).off === false);
  const mail = await L.ctx.newPage(); await mail.goto(T.BASE + '/sites/small.html'); // you were on another tab when the cable went in
  await L.sw.evaluate(() => { self.screensTest.list = [self.screensTest.list[0], { id: '2', isEnabled: true, isInternal: false, name: 'HOTEL TV', bounds: { left: 1280, top: 0, width: 1920, height: 1080 } }]; self.screensTest.cbs.forEach((f) => f()); });
  await until('TV known', async () => /HOTEL TV/.test((await st()).tvOut || ''), 6000);
  const w = await L.sw.evaluate(async () => { const t = await chrome.tabs.get(S.home); return chrome.windows.get(t.windowId); });
  ok('Glass Home moves to the TV', w.left >= 1200, w);
  ok('and it is Glass Home that shows, not the tab you were on', await L.sw.evaluate(async () => (await chrome.tabs.get(S.home)).active));
  await mail.close();
});
await step('the add-on wakes up after sleeping', async () => {
  const cdp = await L.ctx.browser().newBrowserCDPSession();
  const { targetInfos } = await cdp.send('Target.getTargets'), t = targetInfos.find((x) => x.type === 'service_worker');
  await cdp.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {}); await sleep(600);
  await cmd({ t: 'tab', a: 'focus', id: (await st()).tabs[0].id }); await until('tab back in front', async () => (await st()).front === 'watch');
  ok('still knows its tabs', (await st()).tabs.length === 3, (await st()).tabs);
});
console.log('errors seen:', [...new Set(L.errors)]);
const bad = T.done();
await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
