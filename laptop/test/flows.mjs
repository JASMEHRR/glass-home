// What goes wrong on a real evening: the phone was left on another TV, Back after a link to another site, links and
// sign-in windows that Chrome only opens for a real click, the setup page next to Glass Home, a forgotten tab that keeps
// the laptop awake, commands that arrive together, and Enter pressed right after the last letter.
import * as T from './lib.mjs';
const { ok, step, until, sleep } = T;
await T.start();
const post = (path, b) => fetch(T.BASE + path, { method: 'POST', body: JSON.stringify(b) });
await post('/fake/write', { op: 'set', p: 'users/u1/tvs/bedroom', d: { label: 'Bedroom TV', apps: [], seen: { __ts: Date.now() - 3600e3 } } });
const P = await T.phone(), p = P.page;
let L, H; // the laptop comes on later
await P.ctx.addInitScript(() => { if (!localStorage.getItem('gh.tv')) localStorage.setItem('gh.tv', 'bedroom'); });
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state()), title = () => p.textContent('#statusText');
const urls = () => L.sw.evaluate(async () => { await load(); return (await chrome.tabs.query({})).map((t) => (t.id === S.home ? 'HOME ' : t.id === S.cur ? 'CUR ' : '') + (t.active ? '* ' : '') + t.url.replace(/^https?:\/\//, '')); });

await step('the phone was left on another TV', async () => {
  await p.goto(T.BASE + '/tv/'); await until('that TV is off', async () => /offline/.test(await title()));
  L = await T.laptop(); H = await until('the add-on opens Glass Home', () => L.ctx.pages().find((x) => /\/tv\/home\//.test(x.url())), 8000); await T.begin(H);
  await until('the laptop', async () => /Laptop/.test(await title()), 5000).catch(() => {});
  ok('the phone goes to the one that is on', /Laptop/.test(await title()), await title());
  await p.locator('#tvPick button', { hasText: 'Bedroom' }).tap(); await sleep(1500); await cmd({ t: 'vol', v: 64 }); await sleep(900);
  ok('but stays on the one you pick yourself', /offline/.test(await title()), await title());
  await p.locator('#tvPick button', { hasText: 'Laptop' }).tap(); await until('laptop', async () => /Laptop/.test(await title()));
  await until('direct', async () => /direct/.test(await title()), 12000);
});
let spots;
await step('back from another page', async () => {
  // where the buttons are, from a copy of the page: asking the real one would count as a click on it, and Chrome treats a
  // page that never had one differently (Back skips it, no new tabs). From the phone it never gets one.
  const X = await L.ctx.newPage(); await X.goto(T.BASE + '/sites/small.html');
  spots = await X.evaluate(() => Object.fromEntries(['newtab', 'signin', 'other', 'second', 'ad'].map((i) => { const r = document.getElementById(i).getBoundingClientRect(); return [i, [(r.left + r.width / 2) * 460 / innerWidth, (r.top + r.height / 2) * 460 / innerWidth]]; })));
  await X.close();
  await cmd({ t: 'open', url: T.BASE + '/sites/small.html' }); await until('watch', async () => (await st()).front === 'watch' && (await urls()).some((u) => /^CUR.*small\.html$/.test(u))); await sleep(900);
  await tap('second'); await until('second page', async () => (await urls()).some((u) => /^CUR.*second=1/.test(u)), 5000); await sleep(900);
  await cmd({ t: 'key', k: 'back' }); await sleep(1500);
  ok('Back returns to the page before', (await st()).front === 'watch' && (await urls()).some((u) => /^CUR \* localhost.*small\.html$/.test(u)), [(await st()).front, await urls()]);
  await tap('other'); await until('there', async () => (await urls()).some((u) => /^CUR.*127.*other=1/.test(u)), 5000); await sleep(900);
  await cmd({ t: 'key', k: 'back' }); await sleep(1500);
  ok('Back returns to the site you came from', (await st()).front === 'watch' && (await urls()).some((u) => /^CUR \* localhost.*small\.html$/.test(u)), [(await st()).front, await urls()]);
  await cmd({ t: 'key', k: 'back' }); await until('home', async () => (await st()).front === 'home', 3000).catch(() => {});
  ok('and from its first page to Home', (await st()).front === 'home' && (await urls()).some((u) => /localhost.*small\.html$/.test(u)), [(await st()).front, await urls()]);
  await cmd({ t: 'tab', a: 'focus' }); await until('watch', async () => (await st()).front === 'watch'); await sleep(400);
});
async function tap(id) { await cmd({ t: 'ptr', dx: -999, dy: -999 }); await cmd({ t: 'ptr', dx: spots[id][0], dy: spots[id][1] }); await sleep(120); await cmd({ t: 'ptr', a: 'tap' }); }
await step('a link that opens a new tab', async () => {
  await tap('newtab'); await until('new tab', async () => (await st()).tabs.length === 2, 4000).catch(() => {});
  ok('opens from the phone and is the one to run', (await st()).tabs.length === 2 && (await urls()).some((u) => /^CUR \*.*tab=1/.test(u)), await urls());
  await sleep(900); await cmd({ t: 'key', k: 'back' }); await sleep(1500);
  ok('Back closes it: the first page again', (await st()).front === 'watch' && (await st()).tabs.length === 1 && (await urls()).some((u) => /^CUR \*.*small\.html$/.test(u)), [(await st()).front, await urls()]);
});
await step('a sign-in window', async () => {
  await tap('signin'); await until('window', async () => (await urls()).some((u) => /^CUR.*login=1/.test(u)), 4000).catch(() => {});
  ok('opens from the phone', (await urls()).some((u) => /^CUR.*login=1/.test(u)), await urls());
  await until('it closed itself', async () => !(await urls()).some((u) => /login=1/.test(u)), 6000); await sleep(700);
  ok('then the page that asked is in front again', (await st()).front === 'watch' && (await urls()).some((u) => /^CUR \*.*small\.html$/.test(u)), [(await st()).front, await urls()]);
});
await step('a pop-up ad', async () => {
  await sleep(5200); await tap('ad'); await sleep(1500); // the real click of a moment ago has worn off
  ok('stays shut', (await st()).tabs.length === 1 && !(await urls()).some((u) => /ads/.test(u)), await urls());
});
await step('a page that sends you on to another site', async () => {
  await cmd({ t: 'tab', a: 'close' }); await until('closed', async () => !(await st()).tabs.length);
  await cmd({ t: 'open', url: T.BASE + '/sites/small.html?jump=1' }); await until('there', async () => (await urls()).some((u) => /^CUR.*127.*other=1/.test(u)), 6000); await sleep(1200);
  await cmd({ t: 'key', k: 'back' }); await until('home', async () => (await st()).front === 'home', 3000).catch(() => {}); await sleep(1200);
  ok('Back from it goes Home, not to an empty page', (await st()).front === 'home' && !(await urls()).some((u) => /^CUR.*blank/.test(u)), [(await st()).front, await urls()]);
  await cmd({ t: 'tab', a: 'focus' }); await until('watch', async () => (await st()).front === 'watch');
});
await step('Enter right after the last letter', async () => {
  await H.evaluate(() => { window.CMDS = []; const was = UI.cmd; UI.cmd = (c) => { CMDS.push(c); return was(c); }; });
  await p.evaluate(() => { const b = document.getElementById('kbI'); for (const v of ['d', 'du', 'dun', 'dune']) { b.value = v; b.dispatchEvent(new Event('input', { bubbles: true })); } document.getElementById('kbGo').click(); });
  await sleep(700); const got = (await H.evaluate(() => CMDS)).filter((c) => c.t === 'text');
  ok('nothing is typed after it', got.length >= 1 && got.at(-1).enter === 1 && got.at(-1).v === 'dune', got);
});
await step('commands that arrive together', async () => {
  const at = Date.now(), tv = Object.keys((await (await fetch(T.BASE + '/fake/docs')).json()).docs).find((k) => /\/tvs\/(?!bedroom)[^/]+$/.test(k)), c = (i, v) => ({ p: tv + '/cmds/' + i, d: { t: 'vol', v, at: { __ts: at + v } } });
  await post('/fake/together', { p: tv + '/cmds', list: [c('a', 30), c('b', 50), c('c', 10), c('d', 20), c('e', 40)] }); await sleep(500);
  ok('run in the order they were sent', (await st()).vol === 50, (await st()).vol);
});
await step('the setup page next to Glass Home', async () => {
  await cmd({ t: 'key', k: 'home' }); await until('home', async () => (await st()).front === 'home');
  const X = await L.ctx.newPage(); await X.goto(T.BASE + '/tv/home/setup.html');
  await until('green', () => X.evaluate(() => document.getElementById('state').className === 'state on'), 4000); await sleep(300);
  ok('is told the add-on is on, and is not taken for Glass Home', (await urls()).some((u) => /^HOME .*\/tv\/home\/$/.test(u)), await urls());
  await L.sw.evaluate(() => openHome()); await sleep(600);
  ok("the add-on's button goes to Glass Home", (await urls()).some((u) => /^HOME \* .*\/tv\/home\/$/.test(u)), await urls());
  await X.close();
});
await step('the laptop may rest', async () => {
  const power = () => L.sw.evaluate(async () => ({ on: typeof stayOn === 'function' && stayOn(), rest: !!(chrome.alarms && await chrome.alarms.get('rest')) }));
  ok('it stays awake with Glass Home in sight', (await power()).on === true, await power());
  const X = await L.ctx.newPage(); await X.goto(T.BASE + '/sites/tvkeys.html'); await sleep(500);
  const a = await power();
  ok('behind a tab of your own it may rest, a minute later', a.on === false && a.rest, a);
  await L.sw.evaluate(() => { self.screensTest.list = [self.screensTest.list[0], { id: '2', isEnabled: true, isInternal: false, name: 'HOTEL TV', bounds: { left: 1280, top: 0, width: 1920, height: 1080 } }]; self.screensTest.cbs.forEach((f) => f()); });
  await until('TV known', async () => /HOTEL TV/.test((await st()).tvOut || ''), 6000); await X.bringToFront(); await sleep(400);
  const b = await power();
  ok('with a TV connected it never does', b.on === true && !b.rest, b);
  await X.close();
});
console.log('errors seen:', [...new Set([...L.errors, ...P.errors])]);
const bad = T.done();
await Promise.all([L.ctx.close(), P.browser.close()]); T.stop(); process.exit(bad ? 1 : 0);
