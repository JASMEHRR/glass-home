// Prime Video, Netflix and JioHotstar each have a player with habits of its own. These pages stand in for them, built after
// the real players (looked at without signing in, 25 December 2026). Nothing here clicks a page: as from the phone alone.
import * as T from './lib.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const { ok, step, until, sleep } = T;
await T.start();
const L = await T.laptop(), H = await until('Glass Home', () => L.ctx.pages().find((x) => /\/tv\/home\//.test(x.url())), 8000);
await T.begin(H);
const sites = path.join(import.meta.dirname, 'sites'), tiny = T.SCRATCH + '/media/tiny.mp4'; // four minutes in few bytes: it travels through the test's own hands
if (!fs.existsSync(tiny)) execFileSync('ffmpeg', ['-v', 'error', '-i', T.SCRATCH + '/media/film.mp4', '-vf', 'scale=320:-2', '-r', '5', '-g', '10', '-c:v', 'libx264', '-crf', '38', '-c:a', 'aac', '-b:a', '24k', '-movflags', '+faststart', tiny]);
await L.ctx.route('https://www.netflix.com/**', (r) => (/film\.mp4/.test(r.request().url()) ? r.fulfill({ path: tiny, contentType: 'video/mp4' }) : /\/title\//.test(r.request().url()) ? r.fulfill({ path: sites + '/netflix.html', contentType: 'text/html' }) : r.fulfill({ status: 404, body: '' })));
const cmd = (c) => H.evaluate((c) => window.UI.cmd(c), c), st = () => H.evaluate(() => window.Laptop.state()), media = async () => (await st()).media || {}, key = (k) => cmd({ t: 'key', k }), film = (a, more) => cmd({ t: 'media', a, ...more });
/** What the page itself knows; asked by the add-on's background, which is not a click. */
const page = (func = () => ({ ...window.STATE(), log: window.LOG })) => L.sw.evaluate(async (f) => { await load(); return (await chrome.scripting.executeScript({ target: { tabId: S.cur }, world: 'MAIN', func: new Function('return (' + f + ')()') }))[0].result; }, String(func)).catch(() => null);
const spot = (id) => L.sw.evaluate(async (id) => { await load(); return (await chrome.scripting.executeScript({ target: { tabId: S.cur }, world: 'MAIN', args: [id], func: (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height, innerWidth]; } }))[0].result; }, id);
const point = async (x, y, W) => { const k = 460 / W; await cmd({ t: 'ptr', dx: -9999, dy: -9999 }); await cmd({ t: 'ptr', dx: x * k, dy: y * k }); await sleep(120); };
const tap = async (id, part = 0.5) => { const r = await until('#' + id, () => spot(id), 4000); await point(r[0] + r[2] * part, r[1] + r[3] / 2, r[4]); await cmd({ t: 'ptr', a: 'tap' }); };
const open = async (url, has) => { await cmd({ t: 'open', url }); await until('open ' + url, async () => (await page(new Function('return !!document.getElementById("' + has + '")'))), 8000); await sleep(700); };

await step('Prime Video', async () => {
  await open(T.BASE + '/sites/prime.html', 'play');
  await tap('more'); await until('panel', async () => (await page()).panel, 3000); await sleep(600); await key('back'); await sleep(1500);
  let p = await page(); ok('Back lets a panel slide shut and leaves it shut', !p.panel && p.log.filter((x) => x === 'panel true').length === 1 && (await st()).front === 'watch', p.log);
  await tap('play'); await until('advert', async () => (await media()).ad > 0, 6000); const m = await media();
  ok('an advert: says so, with the film at its start', m.ad <= 6 && m.t === 0 && m.title === 'True Stand-in' && /S1 E1/.test(m.artist), m);
  await film('by', { s: 30 }); await sleep(400); p = await page(); ok('no skipping inside an advert', p.raw < 6 && !p.log.includes('Video Unavailable'), p);
  await until('film', async () => { const x = await media(); return !x.ad && x.t > 0.3; }, 12000); const f = await media();
  ok('then the film, by its own clock', f.t < 4 && f.d === 234 && !f.paused && !(await page()).muted, f);
  await film('to', { s: 180 }); await sleep(900); p = await page(); ok('a big jump goes through the player', Math.abs(p.t - 181) < 3 && !p.log.includes('Video Unavailable'), p);
  await film('by', { s: -30 }); await sleep(700); p = await page(); ok('and a small one', Math.abs(p.t - 152) < 4 && !p.log.includes('Video Unavailable'), p);
  await key('ok'); await sleep(500); const a = (await page()).paused; await key('ok'); await sleep(500); ok('OK pauses and plays the film, not the trailer behind it', a && !(await page()).paused);
  await film('cc'); await sleep(500); const on = (await page()).sub; await film('cc'); await sleep(500); ok('subtitles on and off', on === 'en' && (await page()).sub === 'off');
  await sleep(3200); ok('its buttons are gone', (await page()).buttons === 0); await cmd({ t: 'ptr', dx: 40, dy: 5 }); await cmd({ t: 'ptr', dx: 5, dy: 5 }); await sleep(300); ok("and come for the phone's pointer", (await page()).buttons > 0);
  await tap('bar', 0.25); await sleep(700); p = await page(); ok('a tap on its time bar jumps', Math.abs(p.t - 58.5) < 6 && !p.log.includes('Video Unavailable'), p);
  await sleep(3300); ok('there is a next episode', (await media()).next); await film('next'); await sleep(1200); ok('and it starts', (await page()).ep === 2 && /S1 E2/.test((await media()).artist), await media());
  await key('back'); await sleep(900); p = await page(); ok('Back closes the player', !p.open && (await st()).front === 'watch', p); await key('back'); await sleep(900); ok('and once more leaves the page', (await st()).front === 'home');
});
await step('Netflix', async () => {
  await open('https://www.netflix.com/in/title/1', 'go'); await until('film ready', async () => (await page(() => document.getElementById('film').duration)) > 200, 8000);
  await tap('go'); await until('plays', async () => { const x = await page(); return !x.paused && x.t > 0.5; }, 9000); let p = await page(); ok('starts from a tap, with sound', !p.muted, p); ok('and its player knows it plays', p.thinks, p);
  await film('by', { s: 10 }); await sleep(900); p = await page(); ok('skipping goes through its player and plays on', p.t > 10 && !p.paused && !p.log.includes('M7375'), p);
  await film('to', { s: 200 }); await sleep(900); p = await page(); ok('a big jump too', Math.abs(p.t - 201) < 3 && !p.paused && !p.log.includes('M7375'), p);
  await film('pause'); await sleep(700); const a = await page(); await film('play'); await sleep(700); p = await page(); ok('pause and play', a.paused && !a.thinks && !p.paused && p.thinks, [a, p]);
  await film('pause'); await film('play'); await sleep(900); ok('quickly one after the other', !(await page()).paused);
  ok('"Off" is not a subtitle', (await media()).cc === false, await media()); await film('cc'); await sleep(500); p = await page(); ok('subtitles come on in English', p.sub === 'English' && (await media()).cc, p); await film('cc'); await sleep(400); ok('and go off', (await page()).sub === 'Off');
});
await step('JioHotstar', async () => {
  await open(T.BASE + '/sites/hotstar.html', 'clip'); await tap('clip'); await until('plays', async () => { const x = await page(); return x && x.where && !x.paused && x.t > 0.5; }, 9000); ok('starts from a tap, with sound', !(await page()).muted);
  await film('cc'); await sleep(1100); let p = await page(); ok('one button switches its subtitle menu to English', p.sub === 'English', p); await film('cc'); await sleep(1100); ok('and off again', (await page()).sub === 'Off');
  await sleep(3000); await key('back'); await until('left', async () => (await page())?.where === '', 5000).catch(() => {}); p = await page(); ok('Back leaves a player that swallows the key', p.where === '' && (await st()).front === 'watch', p);
});
console.log('errors seen:', [...new Set(L.errors)]);
const bad = T.done(); await L.ctx.close(); T.stop(); process.exit(bad ? 1 : 0);
