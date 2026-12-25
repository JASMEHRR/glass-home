// Videos from this laptop: dropped on Glass Home, run from the phone, with subtitles and picking up where you left.
// First without the add-on, then with it (a site in front, then "My videos" from the phone).
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const drop = (H, names) => H.evaluate(async (names) => {
  const dt = new DataTransfer();
  for (const [url, name] of names) dt.items.add(new File([await (await fetch(url)).arrayBuffer()], name, { type: /mp4$/.test(name) ? 'video/mp4' : '' }));
  document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
}, names);
const tools = (H) => ({ cmd: (c) => H.evaluate((c) => window.UI.cmd(c), c), st: () => H.evaluate(() => window.Laptop.state()), vid: () => H.evaluate(() => { const v = document.querySelector('#plStage video'); return v && { t: v.currentTime, p: v.paused, vol: Math.round(v.volume * 100), muted: v.muted, sub: [...v.textTracks].map((x) => x.mode).join() }; }) });

const run = async () => {
  const L = await T.laptop({ addon: false }), H = L.page, { cmd, st, vid } = tools(H);
  await H.goto(T.BASE + '/tv/home/'); await T.begin(H, false);
  await step('dropping videos', async () => {
    await drop(H, [['/media/film.mp4', 'Big.Film.2026.mp4'], ['/media/film.srt', 'Big.Film.2026.en.srt'], ['/media/film.mp4', 'Small_Film.mp4']]);
    await until('player', async () => (await st()).front === 'player'); await sleep(300);
    const names = await H.evaluate(() => [...document.querySelectorAll('#plList .opt b')].map((b) => b.textContent));
    ok('they are listed with clean names', names[0] === 'Big Film 2026' && names[1] === 'Small Film', names);
    await H.screenshot({ path: T.SCRATCH + '/v-list.png' });
    await cmd({ t: 'key', k: 'ok' }); await until('plays', async () => { const v = await vid(); return v && !v.p && v.t > 0.3; });
    ok('OK plays it, with sound', !(await vid()).muted, await vid());
    await until('subtitles', async () => (await vid()).sub === 'showing', 3000).catch(() => {}); ok('its .srt comes along', (await vid()).sub === 'showing', await vid());
    const m = (await st()).media; ok('the phone sees it', m.title === 'Big Film 2026' && Math.round(m.d) === 240 && m.next && m.cc, m);
    await sleep(500); await H.screenshot({ path: T.SCRATCH + '/v-play.png' });
  });
  await step('running it', async () => {
    await cmd({ t: 'media', a: 'to', s: 100 }); await sleep(250); await cmd({ t: 'key', k: 'right' }); await sleep(250); ok('seek and skip', Math.abs((await vid()).t - 110.4) < 1.5, await vid());
    await cmd({ t: 'media', a: 'cc' }); await sleep(100); ok('subtitles off', (await vid()).sub === 'disabled');
    await cmd({ t: 'media', a: 'cc' }); await sleep(100); ok('and on', (await vid()).sub === 'showing');
    await cmd({ t: 'vol', v: 40 }); await sleep(100); ok('volume', (await vid()).vol === 40, await vid());
    await cmd({ t: 'key', k: 'ok' }); await until('paused', async () => (await vid()).p); ok('OK pauses', true);
    await cmd({ t: 'key', k: 'power' }); await sleep(200); ok('screen off', await H.evaluate(() => document.getElementById('lapOff').classList.contains('on')));
    await cmd({ t: 'key', k: 'power' }); await sleep(200); ok('screen on', !(await H.evaluate(() => document.getElementById('lapOff').classList.contains('on'))));
    await cmd({ t: 'key', k: 'back' }); await sleep(300); ok('back returns to the list', (await st()).front === 'player' && (await st()).media === null);
    const line = await H.evaluate(() => document.querySelector('#plList .opt small').textContent); ok('the list remembers where you were', /carry on from 1:5\d/.test(line), line);
    await cmd({ t: 'key', k: 'ok' }); await until('resumed', async () => { const v = await vid(); return v && v.t > 100; }, 4000); ok('and carries on from there', true);
    await cmd({ t: 'media', a: 'next' }); await until('second', async () => (await st()).media?.title === 'Small Film', 4000); ok('next video', true);
    await cmd({ t: 'media', a: 'to', s: 238 }); await until('the end', async () => (await st()).media === null, 9000); ok('at the end it goes back to the list', (await st()).front === 'player');
    await cmd({ t: 'key', k: 'home' }); await sleep(300); ok('home', (await st()).front === 'home');
  });
  await L.ctx.close(); return L.errors;
};
const mixed = async () => {
  const L = await T.laptop({ profile: 'prof-' + T.PORT + 'b' }), H = L.page, { cmd, st } = tools(H);
  await H.goto(T.BASE + '/tv/home/'); await T.begin(H);
  await step('from a site to your own videos', async () => {
    const w = L.ctx.waitForEvent('page'); await cmd({ t: 'open', url: T.BASE + '/sites/small.html' }); const W = await w; await W.waitForLoadState('load'); await sleep(500);
    await W.evaluate(() => document.getElementById('v').play().catch(() => {})); await until('plays', async () => (await st()).media && !(await st()).media.paused, 9000);
    await cmd({ t: 'launch', id: 'gh.files' }); await until('player in front', async () => (await st()).front === 'player', 4000);
    ok('My videos comes to the front', !(await H.evaluate(() => document.hidden)));
    ok('and the site stops playing', await W.evaluate(() => document.getElementById('v').paused));
    await drop(H, [['/media/film.mp4', 'One.mp4']]); await until('plays at once', async () => (await st()).media?.title === 'One' && !(await st()).media.paused, 6000); ok('one dropped video plays at once', true);
    ok('the phone shows this one, not the site', (await st()).media.app === 'My videos', (await st()).media);
    await cmd({ t: 'media', a: 'pause' }); await until('paused', () => H.evaluate(() => document.querySelector('#plStage video').paused), 3000); ok('and pauses this one', true);
    await cmd({ t: 'open', url: T.BASE + '/sites/small.html' }); await until('site in front', async () => (await st()).front === 'watch', 4000);
    ok('a link leaves the player, which stops', await H.evaluate(() => document.querySelector('#plStage video').paused));
  });
  await L.ctx.close(); return L.errors;
};
const errors = (await Promise.all([run(), mixed()])).flat();
console.log('errors seen:', [...new Set(errors)]);
const bad = T.done(); T.stop(); process.exit(bad ? 1 : 0);
