// The add-on in real Chrome: Glass Home opens test pages in watch tabs and runs them with the commands the phone sends.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop();
const H = L.page;
await H.goto(T.BASE + '/tv/home/');
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c);
const st = () => H.evaluate(() => window.Laptop.state());
const media = async () => (await st()).media;
let W = null; // the watch tab
const log = () => W.evaluate(() => window.LOG || []);
const vid = () => W.evaluate(() => { const v = document.querySelector('video'); return { t: v.currentTime, p: v.paused, vol: Math.round(v.volume * 100), muted: v.muted, w: v.getBoundingClientRect().width }; });
const shot = (n) => W.screenshot({ path: T.SCRATCH + '/b-' + n + '.png' });

await step('the page finds the add-on', async () => {
  await until('hello', () => H.evaluate(() => GH.ext.on), 5000);
  ok('add-on says hello with its version', (await H.evaluate(() => GH.ext.version)) === (await (await fetch(T.BASE + '/tv/home/version.json')).json()).addon);
  await H.keyboard.press('Enter'); await sleep(400);
  ok('start panel closes on a key', !(await H.evaluate(() => document.getElementById('lapStart').classList.contains('on'))));
});
await step('opens a site in a watch tab', async () => {
  const wait = L.ctx.waitForEvent('page');
  await cmd({ t: 'open', url: T.BASE + '/sites/small.html' });
  W = await wait; await W.waitForLoadState('load');
  await until('front is watch', async () => (await st()).front === 'watch');
  ok('phone state says what is in front', /localhost/.test((await st()).app), await st());
  await until('remote.js is there', () => W.evaluate(() => !!document.querySelector('glass-remote') || document.readyState === 'complete'));
  await sleep(500);
});
await step('pointer', async () => {
  // the pointer starts in the middle; go to card 1 (find it, move by the right amount: a swipe unit is innerWidth/460)
  const to = async (sel) => { const p = await W.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, k: innerWidth / 460 }; }, sel); const d = { x: (p.x - to.x) / p.k, y: (p.y - to.y) / p.k }; await cmd({ t: 'ptr', dx: d.x, dy: d.y }); to.x = p.x; to.y = p.y; await sleep(80); };
  to.x = 640; to.y = 360;
  await to('#c6'); await sleep(200); await shot('pointer');
  await cmd({ t: 'ptr', a: 'tap' });
  await until('card 6', async () => (await log()).includes('card 6'));
  ok('tap clicks what is under the pointer', true);
  const y0 = await W.evaluate(() => scrollY);
  await cmd({ t: 'ptr', a: 'scroll', sx: 0, sy: -120 }); await sleep(200);
  ok('two fingers scroll the page', (await W.evaluate(() => scrollY)) > y0 + 100);
  await cmd({ t: 'ptr', a: 'scroll', sx: 0, sy: 400 }); await sleep(200);
  await to('#q'); await cmd({ t: 'ptr', a: 'tap' });
  await until('field on', async () => { const f = (await st()).field; return f && f.on; });
  ok('a tapped search box tells the phone', (await st()).field.label === 'Search films', (await st()).field);
  await cmd({ t: 'text', v: 'dune' }); await sleep(120); await cmd({ t: 'text', v: 'dune par' }); await sleep(120); await cmd({ t: 'text', v: 'dune 2' }); await sleep(120);
  ok('text on the phone lands in the box, corrected', (await W.evaluate(() => document.getElementById('q').value)) === 'dune 2', await W.evaluate(() => document.getElementById('q').value));
  await cmd({ t: 'text', v: 'dune 2', enter: 1 });
  await until('search sent', async () => (await log()).includes('search dune 2'));
  ok('enter searches', true);
});
await step('arrows', async () => {
  await cmd({ t: 'key', k: 'back' }); await sleep(200);
  ok('back leaves the text box first', (await st()).front === 'watch' && !(await st()).field?.on);
  for (const k of ['down', 'down']) { await cmd({ t: 'key', k }); await sleep(900); }
  await shot('ring');
  const at = () => W.evaluate(() => document.activeElement.id || document.activeElement.tagName);
  const a = await at();
  await cmd({ t: 'key', k: 'right' }); await sleep(900);
  const b = await at();
  ok('arrows move from button to button', a !== b, [a, b]);
  await cmd({ t: 'key', k: 'ok' }); await sleep(500);
  ok('OK presses it', (await log()).length > 0, [await at(), await log()]);
});
await step('playing', async () => {
  await W.evaluate(() => { scrollTo(0, 0); document.getElementById('v').play().catch((e) => LOG.push('refused ' + e.name)); });
  const t0 = Date.now();
  await until('playing (Chrome wanted a click: the add-on gave it)', async () => !(await vid()).p && (await vid()).t > 0.2, 9000);
  console.log('       started after ' + (Date.now() - t0) + ' ms', (await log()).slice(-2));
  const m = await until('media on the phone', async () => { const x = await media(); return x && !x.paused && x.d > 200 && x; });
  ok('the phone sees title, length and that it plays', m.title === 'Small Film' && Math.round(m.d) === 240, m);
  await cmd({ t: 'media', a: 'by', s: 10 }); await cmd({ t: 'media', a: 'by', s: 10 }); await sleep(300);
  ok('two quick skips add up', (await vid()).t > 19.5, await vid());
  await shot('seek');
  await until('skip button on the phone', async () => (await media())?.skip === 'Skip Intro', 5000);
  await cmd({ t: 'media', a: 'skip' }); await sleep(300);
  ok('Skip Intro works', (await log()).includes('skipped') && (await vid()).t >= 60);
  await cmd({ t: 'media', a: 'pause' }); await until('paused', async () => (await vid()).p); await until('phone sees the pause', async () => (await media()).paused);
  ok('pause', true);
  await cmd({ t: 'key', k: 'play' }); await until('plays', async () => !(await vid()).p);
  ok('the play key toggles', true);
  await cmd({ t: 'vol', v: 35 }); await until('volume 35', async () => (await vid()).vol === 35);
  await cmd({ t: 'key', k: 'volup' }); await until('volume 40', async () => (await vid()).vol === 40);
  ok('volume by number and by step', (await st()).vol === 40);
  await cmd({ t: 'key', k: 'mute' }); await until('muted', async () => (await vid()).muted);
  await cmd({ t: 'key', k: 'mute' }); await until('unmuted', async () => !(await vid()).muted);
  ok('mute and back', true);
  await cmd({ t: 'media', a: 'to', s: 120 }); await sleep(300);
  ok('the seek bar jumps', Math.abs((await vid()).t - 120) < 2, await vid());
  await cmd({ t: 'media', a: 'cc' }); await sleep(200);
  ok('subtitles button', (await W.evaluate(() => document.querySelector('video').textTracks[0].mode)) === 'disabled' && (await media()) != null);
});
await step('fills the screen by itself', async () => {
  await until('filled', async () => (await vid()).w > 1200, 9000);
  ok('a small film grows to the whole screen', true); await sleep(300); await shot('filled');
  ok('the phone knows', (await media()).filled === true, await media());
  await cmd({ t: 'key', k: 'right' }); await sleep(300);
  ok('left and right skip while watching', (await vid()).t > 128, await vid());
  await cmd({ t: 'key', k: 'back' }); await sleep(300);
  ok('back makes it small again', (await vid()).w < 700 && (await st()).front === 'watch', await vid());
});
await step("a player built like YouTube's", async () => {
  await W.goto(T.BASE + '/sites/small.html?yt=1'); await sleep(700);
  await W.evaluate(() => { const v = document.getElementById('v'); v.currentTime = 30; v.play().catch(() => {}); });
  await until('plays', async () => !(await vid()).p && (await media()) && !(await media()).paused, 9000);
  await cmd({ t: 'media', a: 'fill' }); await sleep(400);
  const r = () => W.evaluate(() => { const q = document.querySelector('video').getBoundingClientRect(); return [q.left, q.top, q.width, q.height, document.elementFromPoint(640, 300).id].join(); });
  ok('its picture fills the screen, seen and not just heard', (await r()) === '0,0,1280,720,v', await r());
  await cmd({ t: 'media', a: 'pause' }); await until('paused', async () => (await vid()).p); await sleep(400);
  ok('paused, it stays on the phone', (await media()) !== null && (await media()).paused === true, await media());
  await cmd({ t: 'media', a: 'fill' }); await sleep(300);
  ok('small again, exactly as it was', /,640,360,/.test(await r()) && !(await W.evaluate(() => document.querySelector('[data-glass-fill],[data-glass-in],[data-glass-up]'))), await r());
});
await step('leaving and coming back', async () => {
  await cmd({ t: 'key', k: 'home' });
  await until('home in front', async () => (await st()).front === 'home');
  ok('home pauses the film', (await vid()).p);
  const n = L.ctx.pages().length;
  await cmd({ t: 'open', url: T.BASE + '/sites/tvkeys.html' }); await until('watch', async () => (await st()).front === 'watch'); await sleep(700);
  ok('the same site opens in its own tab again, not a new one', L.ctx.pages().length === n, L.ctx.pages().map((p) => p.url()));
});
await step('new tabs and closing', async () => {
  await cmd({ t: 'open', url: T.BASE + '/sites/small.html' }); await sleep(900);
  const wait = L.ctx.waitForEvent('page');
  await W.evaluate(() => {}); const p = await W.evaluate(() => { const r = document.querySelector('#newtab').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, k: innerWidth / 460 }; });
  await cmd({ t: 'ptr', dx: -999, dy: -999 }); await cmd({ t: 'ptr', dx: p.x / p.k, dy: p.y / p.k }); await cmd({ t: 'ptr', a: 'tap' });
  const N = await wait; await N.waitForLoadState('load'); await until('two tabs', async () => (await st()).tabs.length === 2);
  ok('a tab the site opens is taken over', (await st()).tabs[1].on === true, (await st()).tabs);
  await cmd({ t: 'media', a: 'play' }); await until('it plays there', () => N.evaluate(() => !document.querySelector('video').paused), 9000);
  ok('and can be played from the phone', true);
  await cmd({ t: 'tab', a: 'close' }); await until('one tab', async () => (await st()).tabs.length === 1);
  await cmd({ t: 'tab', a: 'close' }); await until('home', async () => (await st()).front === 'home' && !(await st()).tabs.length);
  ok('closing the last one goes home', true);
});
console.log('errors seen:', L.errors);
const bad = T.done();
await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
