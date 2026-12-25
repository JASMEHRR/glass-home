// The phone page and Glass Home together, over the direct link: a second Chrome shaped like a phone presses, slides,
// types and seeks; the laptop's Chrome with the add-on does it.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const [L, P] = await Promise.all([T.laptop(), T.phone()]);
const H = L.page, p = P.page;
await H.goto(T.BASE + '/tv/home/');
await T.begin(H);
await p.goto(T.BASE + '/tv/');
const st = () => H.evaluate(() => window.Laptop.state()), shot = (n) => p.screenshot({ path: T.SCRATCH + '/p-' + n + '.png' });
const cdp = await P.ctx.newCDPSession(p);
const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], id) => ({ x, y, id })) });
const pad = async () => { const b = await p.locator('#touch').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
const swipe = async (dx, dy, steps = 8, fingers = 1, ms = 16) => { const [x, y] = await pad(), at = (k) => Array.from({ length: fingers }, (_, i) => [x - dx / 2 + dx * k + i * 50, y - dy / 2 + dy * k]); await touch('touchStart', at(0)); for (let i = 1; i <= steps; i++) { await touch('touchMove', at(i / steps)); await sleep(ms); } await touch('touchEnd', []); };
let W;

await step('link', async () => {
  await until('laptop on the phone', async () => /Laptop/.test(await p.textContent('#statusText')), 9000);
  const t0 = Date.now();
  await until('direct link', async () => /direct/.test(await p.textContent('#statusText')), 12000);
  ok('phone and laptop talk directly', true); console.log('       after ' + (Date.now() - t0) + ' ms');
  await sleep(400); await shot('home');
  ok('on Glass Home the arrows show', await p.locator('#lapPad').isVisible() && !(await p.locator('#touch').isVisible()));
  const idx = () => H.evaluate(() => UI.kit.S.home.idx), a = await idx();
  await p.locator('#lapPad .r').tap(); await sleep(250);
  ok('an arrow moves the dock', (await idx()) === a + 1);
  // hold to repeat
  const b = await p.locator('#lapPad .r').boundingBox(); await touch('touchStart', [[b.x + 30, b.y + 30]]); await sleep(1050); await touch('touchEnd', []);
  ok('holding it repeats', (await idx()) >= a + 4, [a, await idx()]);
});
await step('touchpad on a site', async () => {
  const wait = L.ctx.waitForEvent('page');
  await p.locator('.tabs [data-t=apps]').tap(); await sleep(200); await shot('apps');
  await p.locator('#link').fill(T.BASE + '/sites/small.html'); await p.locator('#linkGo').tap();
  W = await wait; await W.waitForLoadState('load');
  await until('touchpad shows by itself', async () => p.locator('#touch').isVisible(), 5000);
  ok('opening a link from the phone brings up the touchpad', true); await sleep(500);
  await W.evaluate(() => { window.MOVES = 0; document.addEventListener('mousemove', (e) => { MOVES++; window.AT = [e.clientX, e.clientY]; }, true); });
  await swipe(60, 40); await sleep(150);
  const a = await W.evaluate(() => [MOVES, AT]);
  ok('sliding moves the pointer, smoothly', a[0] >= 5 && a[1][0] > 700 && a[1][1] > 420, a);
  const y0 = await W.evaluate(() => scrollY); await swipe(0, -120, 8, 2); await sleep(500);
  ok('two fingers scroll', (await W.evaluate(() => scrollY)) > y0 + 150, await W.evaluate(() => scrollY));
  await W.evaluate(() => scrollTo(0, 0)); await sleep(200);
});
await step('typing', async () => {
  // bring the pointer onto the search box, then tap the pad
  const q = await W.evaluate(() => { const r = document.getElementById('q').getBoundingClientRect(); return [r.left + 40, r.top + r.height / 2]; });
  for (let i = 0; i < 12; i++) { const at = await W.evaluate(() => AT); const d = [q[0] - at[0], q[1] - at[1]]; if (Math.hypot(...d) < 14) break; const k = 460 / 1280; await swipe(Math.max(-150, Math.min(150, d[0] * k / 0.62)), Math.max(-110, Math.min(110, d[1] * k / 0.62)), 24, 1, 10); await sleep(90); }
  const [x, y] = await pad(); await touch('touchStart', [[x, y]]); await sleep(40); await touch('touchEnd', []);
  await until('box lights up on the phone', async () => p.evaluate(() => document.getElementById('kb').classList.contains('on')), 4000);
  await until('keyboard', () => p.evaluate(() => document.activeElement.id === 'kbI'), 1500).catch(() => {});
  ok('tapping a search box opens typing on the phone', (await p.evaluate(() => document.activeElement.id)) === 'kbI', await p.evaluate(() => document.activeElement.id));
  await shot('typing');
  await p.locator('#kbI').pressSequentially('batman', { delay: 40 });
  await until('letters arrive', async () => (await W.evaluate(() => document.getElementById('q').value)) === 'batman', 3000);
  await p.locator('#kbI').press('Backspace'); await p.locator('#kbI').press('Backspace'); await until('corrected', async () => (await W.evaluate(() => document.getElementById('q').value)) === 'batm', 3000);
  ok('typing and correcting, letter by letter', true);
  await p.locator('#kbGo').tap(); await until('searched', async () => (await W.evaluate(() => LOG)).includes('search batm'), 3000);
  ok('Enter searches', true);
});
await step('film controls', async () => {
  await W.evaluate(() => { document.activeElement.blur(); document.getElementById('v').play(); });
  await until('now playing card', async () => p.locator('#now').isVisible(), 5000);
  ok('what is playing shows up', /Small Film/.test(await p.textContent('#nTitle')), await p.textContent('#nTitle'));
  const v = () => W.evaluate(() => { const x = document.querySelector('video'); return { t: x.currentTime, p: x.paused, vol: Math.round(x.volume * 100) }; });
  await p.locator('[data-m=fwd10]').tap(); await p.locator('[data-m=fwd10]').tap(); await sleep(250);
  ok('+10 twice', (await v()).t >= 20, await v());
  await until('Skip Intro button', async () => p.locator('#nSkip').isVisible(), 5000); await sleep(200); await shot('playing');
  await p.locator('#nSkip').tap(); await until('skipped', async () => (await v()).t >= 60, 3000);
  ok('Skip Intro from the phone', true);
  await p.locator('#nPlay').tap(); await until('paused', async () => (await v()).p, 3000); ok('pause', true);
  const s = await p.locator('#nSeek').boundingBox(); await p.touchscreen.tap(s.x + s.width * 0.75, s.y + s.height / 2);
  await until('seeked', async () => Math.abs((await v()).t - 180) < 8, 3000).catch(() => {}); ok('the seek bar jumps', Math.abs((await v()).t - 180) < 8, await v());
  const b = await p.locator('#vol').boundingBox(); await p.touchscreen.tap(b.x + b.width * 0.3, b.y + b.height / 2);
  await until('volume', async () => Math.abs((await v()).vol - 30) < 4, 3000).catch(() => {}); ok('the volume slider', Math.abs((await v()).vol - 30) < 4, await v());
  await p.locator('#nPlay').tap(); await until('plays', async () => !(await v()).p, 3000);
  const t1 = await p.textContent('#nT'); await until('clock', async () => (await p.textContent('#nT')) !== t1, 5000).catch(() => {}); ok('the time runs on the phone', (await p.textContent('#nT')) !== t1, t1);
});
await step('home and back to the film', async () => {
  const v = () => W.evaluate(() => document.querySelector('video').paused);
  await p.locator('#rLap .nav3 [data-k=home]').tap(); await until('home, paused', async () => (await st()).front === 'home' && await v(), 4000); ok('Home pauses the film', true); await sleep(300); await shot('home-paused');
  await p.locator('#nPlay').tap(); await until('back on screen', async () => (await st()).front === 'watch' && !(await v()), 4000); ok('Play from Home brings it back on screen', true);
});
await step('an advert', async () => {
  await H.evaluate((u) => window.UI.cmd({ t: 'open', url: u }), T.BASE + '/sites/prime.html');
  const X = await until('page', () => L.ctx.pages().find((x) => /prime\.html/.test(x.url())), 6000); await X.waitForSelector('#play'); await sleep(600); await X.evaluate(() => document.getElementById('play').click());
  await until('advert on the phone', async () => /^Advert, the film goes on in 0:0\d$/.test(await p.textContent('#nSub')), 6000); const a = await p.textContent('#nSub'); await shot('advert');
  ok('it counts down, and skipping is off', await p.locator('[data-m=fwd10]').isDisabled() && await p.locator('#nSeek').isDisabled()); await sleep(1600); const b = await p.textContent('#nSub'); ok('the count moves', a !== b || !/Advert/.test(b), [a, b]);
  await until('film', async () => /S1 E1/.test(await p.textContent('#nSub')), 9000); await until('time', async () => (await p.textContent('#nT')) !== '0:00', 4000); ok('then the film, with its own time and length', (await p.textContent('#nD')) === '3:54' && !(await p.locator('[data-m=fwd10]').isDisabled()), await p.textContent('#nD')); await shot('series');
  await p.locator('[data-m=fwd10]').tap(); await until('jumped', async () => (await X.evaluate(() => window.STATE())).t > 10, 3000); ok('and +10 works again', true);
});
await step('few writes', async () => {
  const w = await (await fetch(T.BASE + '/fake/docs')).json();
  ok('few writes to Ascend for all this', w.writes < 60, w.writes); console.log('       ' + w.writes + ' writes');
});
await step('setup', async () => {
  await p.locator('.tabs [data-t=setup]').tap(); await sleep(250); await p.screenshot({ path: T.SCRATCH + '/p-setup.png', fullPage: true });
  await p.locator('#lapName').fill('Batmini'); await p.locator('#lapNameGo').tap(); await until('renamed', async () => /Batmini/.test(await p.textContent('#statusText')), 3000); ok('rename from the phone', true);
  await p.locator('#appSwitches .switch', { hasText: 'FanCode' }).tap(); await until('hidden', () => H.evaluate(() => !JSON.parse(GH.apps()).some((a) => a.label === 'FanCode')), 3000); ok('hide an app from the phone', true);
  await p.locator('.tabs [data-t=remote]').tap(); await p.locator('.volbar [data-k=power]').tap(); await until('black', async () => (await st()).off, 3000); ok('screen off', true);
  await p.locator('.volbar [data-k=power]').tap(); await until('back on', async () => !(await st()).off, 3000);
});
console.log('errors seen:', [...new Set([...L.errors, ...P.errors])]);
const bad = T.done();
await Promise.all([L.ctx.close(), P.browser.close()]); T.stop(); process.exit(bad ? 1 : 0);
