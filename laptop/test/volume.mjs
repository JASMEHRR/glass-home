// The games sites play with sound: their own remembered volume, silent trailers, a film that starts silent.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop(), H = L.page;
await H.goto(T.BASE + '/tv/home/'); await T.begin(H);
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state());
const go = async (q) => { const wait = L.ctx.waitForEvent('page', { timeout: 6000 }); await H.evaluate(([u, q]) => GH.openRaw({ id: 'vol' + q, label: 'Vol ' + q, url: u, mode: 'web' }), [T.BASE + '/sites/small.html?' + q + '=1', q]); const P = await wait; await until('in front', async () => (await st()).appId === 'vol' + q); await sleep(900); return P; };
const v = (P) => P.evaluate(() => { const v = document.querySelector('video'); return { vol: Math.round(v.volume * 100), muted: v.muted, paused: v.paused }; });
await cmd({ t: 'vol', v: 80 });
await step('its own volume', async () => {
  const P = await go('own'); await cmd({ t: 'media', a: 'play' }); await until('plays', async () => !(await v(P)).paused, 9000); await sleep(900);
  ok('a site that puts its own volume back does not win', (await v(P)).vol === 80, await v(P));
});
await step('a silent trailer', async () => {
  const P = await go('trailer'); await until('runs', async () => !(await v(P)).paused, 5000);
  ok('stays silent, and keeps running', (await v(P)).muted && !(await v(P)).paused, await v(P));
  await cmd({ t: 'vol', v: 60 }); await until('sound', async () => { const x = await v(P); return !x.muted && !x.paused && x.vol === 60; }, 9000);
  ok('until you ask for sound', true);
  await cmd({ t: 'key', k: 'mute' }); await until('muted', async () => (await v(P)).muted); await cmd({ t: 'key', k: 'mute' }); await until('unmuted', async () => { const x = await v(P); return !x.muted && !x.paused; });
  ok('mute and back keeps it running', true);
});
await step('a whole film that starts silent', async () => {
  const P = await go('silent'); await until('sound', async () => { const x = await v(P); return !x.muted && !x.paused; }, 9000);
  ok('gets its sound by itself', (await v(P)).vol === 60, await v(P));
});
const bad = T.done(); await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
