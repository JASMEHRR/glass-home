// Pictures of every screen at the sizes that matter: a small laptop (1280x800), a TV (1920x1080), two phone widths.
import * as T from './lib.mjs';
const { sleep, until } = T;
await T.start();
const shot = (p, n, o = {}) => p.screenshot({ path: T.SCRATCH + '/k-' + n + '.png', ...o });
const wide = (p) => p.evaluate(() => { const out = []; for (const e of document.querySelectorAll('body *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed' && !e.closest('svg')) out.push(e.tagName + '#' + e.id + '.' + String(e.className).slice(0, 20)); } const small = [...document.querySelectorAll('button,a,input')].filter((b) => { const r = b.getBoundingClientRect(); return r.width && (r.height < 40 || r.width < 40); }).map((b) => (b.id || b.textContent || b.className).trim().slice(0, 18) + ' ' + Math.round(b.getBoundingClientRect().width) + 'x' + Math.round(b.getBoundingClientRect().height)); return { scrollW: document.documentElement.scrollWidth, over: out.slice(0, 5), small: small.slice(0, 8) }; });
const which = process.argv[2] || 'laptop';
if (which === 'laptop') {
  for (const [w, h] of [[1280, 800], [1920, 1080]]) {
    const L = await T.laptop({ size: { width: w, height: h }, profile: 'prof-' + T.PORT + w }), H = L.page, n = w + '-';
    await H.goto(T.BASE + '/tv/home/'); await sleep(700); await shot(H, n + '1start'); await T.begin(H); await sleep(900); await shot(H, n + '2home');
    await H.evaluate(() => UI.go('command')); await sleep(900); await shot(H, n + '3command');
    await H.evaluate(() => UI.cmd({ t: 'key', k: 'back' })); await sleep(500); await H.evaluate(() => { UI.kit.S.settings.sec = 5; UI.go('settings'); }); await sleep(800); await shot(H, n + '4settings');
    await H.evaluate(() => UI.cmd({ t: 'key', k: 'home' })); await sleep(500); await H.evaluate(() => UI.go('jarvis')); await sleep(900); await shot(H, n + '5jarvis');
    await H.evaluate(() => UI.cmd({ t: 'key', k: 'home' })); await sleep(400); await H.evaluate(() => UI.go('player')); await sleep(700); await shot(H, n + '6videos');
    if (w === 1280) { await H.goto(T.BASE + '/tv/home/setup.html'); await sleep(900); await shot(H, n + '7setup', { fullPage: true }); }
    await L.ctx.close();
  }
} else {
  const L = await T.laptop(), H = L.page, P = await T.phone(), p = P.page;
  await H.goto(T.BASE + '/tv/home/'); await T.begin(H); await p.goto(T.BASE + '/tv/'); await until('direct', async () => /direct/.test(await p.textContent('#statusText')), 12000);
  const w = L.ctx.waitForEvent('page'); await H.evaluate((u) => UI.cmd({ t: 'open', url: u }), T.BASE + '/sites/small.html'); const W = await w; await W.waitForLoadState('load'); await sleep(500); await W.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 22; v.play().catch(() => {}); }); await until('playing', async () => p.locator('#now').isVisible(), 9000);
  for (const [x, y] of [[360, 740], [412, 890]]) {
    await p.setViewportSize({ width: x, height: y }); await sleep(500);
    for (const t of ['remote', 'jarvis', 'apps', 'setup']) { await p.evaluate((t) => document.querySelector('.tabs [data-t=' + t + ']').click(), t); await sleep(350); await p.evaluate(() => scrollTo(0, 0)); await shot(p, 'ph' + x + '-' + t); console.log(x, t, JSON.stringify(await wide(p))); }
  }
  await L.ctx.close(); await P.browser.close();
}
T.stop(); process.exit(0);
