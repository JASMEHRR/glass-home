// Linking with a code, a network that allows no direct link, a link shared from another app, and no laptop at all.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const [L, P] = await Promise.all([T.laptop({ addon: false }), T.phone()]);
const H = L.page, p = P.page;
await L.ctx.addInitScript(() => { if (!localStorage.getItem('fake')) localStorage.setItem('fake', 'signedout'); }); // Ascend is not signed in on this laptop
await P.ctx.addInitScript(() => { delete window.RTCPeerConnection; }); // a hotel that keeps devices apart: everything goes through Ascend
const st = () => H.evaluate(() => window.Laptop.state());
let code = '';
await step('a code on the start panel', async () => {
  await H.goto(T.BASE + '/tv/home/');
  code = await until('code', () => H.evaluate(() => Relay.state === 'pair' && Relay.code), 9000); await sleep(300);
  await H.screenshot({ path: T.SCRATCH + '/d-code.png' });
  ok('start panel shows a QR and the code', (await H.textContent('#stQr b')) === code && !(await H.evaluate(() => document.getElementById('stQr').hidden)));
});
await step('scanning it', async () => {
  await p.goto(T.BASE + '/tv/?pair=' + code); await sleep(700);
  await p.screenshot({ path: T.SCRATCH + '/d-ask.png' });
  ok('the phone asks before it links', (await st().catch(() => ({}))) && (await H.evaluate(() => Relay.state)) === 'pair' && await p.locator('#pairBtn').isVisible());
  ok('the code is out of the address', !/pair=/.test(p.url()));
  await p.locator('#pairBtn').tap();
  await until('linked', () => H.evaluate(() => Relay.state === 'paired'), 15000);
  await until('phone shows the laptop', async () => /Laptop/.test(await p.textContent('#statusText')) && p.locator('#rLap').isVisible(), 6000);
  ok('one tap links it', true);
});
await step('through Ascend only', async () => {
  await H.keyboard.press('Enter'); await sleep(300);
  ok('no direct link here', !/direct/.test(await p.textContent('#statusText')));
  const a = await H.evaluate(() => UI.kit.S.home.idx), t0 = Date.now();
  await p.locator('#lapPad .r').tap(); await until('moved', () => H.evaluate((a) => UI.kit.S.home.idx === a + 1, a), 4000); ok('arrows work (' + (Date.now() - t0) + ' ms)', true);
  const b = await p.locator('#vol').boundingBox(); await p.touchscreen.tap(b.x + b.width * 0.5, b.y + b.height / 2); await until('volume', async () => Math.abs((await st()).vol - 50) < 5, 4000); ok('volume works', true);
  await p.locator('[data-pad=touch]').tap();
  const w0 = (await (await fetch(T.BASE + '/fake/docs')).json()).writes, cdp = await P.ctx.newCDPSession(p), t = await p.locator('#touch').boundingBox(), at = (k) => [{ x: t.x + 40 + k * 200, y: t.y + 60 + k * 60, id: 0 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) }); for (let i = 1; i <= 60; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 60) }); await sleep(16); } await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(700);
  const w = (await (await fetch(T.BASE + '/fake/docs')).json()).writes - w0;
  ok('a one second slide costs few writes', w <= 18, w);
});
await step('links without the add-on', async () => {
  await p.goto(T.BASE + '/tv/?text=' + encodeURIComponent('Look https://example.org/film')); await until('laptop', async () => /Laptop/.test(await p.textContent('#statusText')), 6000); await sleep(600);
  ok('a link to a site it does not know waits for a tap', await p.locator('#linkGo').isVisible() && (await p.inputValue('#link')) === 'https://example.org/film' && (await st()).front === 'home');
  await p.goto(T.BASE + '/tv/?title=Look&text=' + encodeURIComponent('Watch this https://youtu.be/aqz-KE-bpKQ?t=30 now'));
  await until('player opens it', async () => (await st()).front === 'player', 8000);
  ok('a link shared from another app opens on the TV', true); await sleep(3500);
  await H.screenshot({ path: T.SCRATCH + '/d-yt.png' });
  const m = (await st()).media; console.log('       ', m && [m.title, m.t, m.d, m.paused]);
  ok('YouTube plays without the add-on', !!m && m.d > 100, m);
  await p.locator('#rLap .nav3 [data-k=home]').tap(); await until('home', async () => (await st()).front === 'home', 4000); ok('home stops it', (await st()).media === null);
});
await step('laptop goes away', async () => {
  await H.goto('about:blank');
  await p.evaluate(() => { const d = Date.now; Date.now = () => d() + 6 * 60000; document.dispatchEvent(new Event('visibilitychange')); }); await sleep(400);
  await p.screenshot({ path: T.SCRATCH + '/d-away.png' });
  ok('the phone says so and what to do', await p.locator('#away').isVisible() && /Laptop offline/.test(await p.textContent('#statusText')), await p.textContent('#statusText'));
});
console.log('errors seen:', [...new Set([...L.errors, ...P.errors])]);
const bad = T.done();
await Promise.all([L.ctx.close(), P.browser.close()]); T.stop(); process.exit(bad ? 1 : 0);
