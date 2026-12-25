// Shared by the tests: a real Chrome with the add-on loaded (the laptop) and a second one shaped like a phone.
import { createRequire } from 'node:module';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('E:/imp/projects/watch-party/package.json');
const { chromium, devices } = require('playwright-core');
export const SCRATCH = 'E:/imp/scratch/glass', CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const PORT = +(process.env.PORT || { addon: 8799, frames: 8801, phone: 8802, player: 8803, looks: 8804, pair: 8805, appwin: 8806, hidden: 8807, volume: 8808, flows: 8809, untouched: 8811, services: 8812 }[path.basename(process.argv[1], '.mjs')] || 8810), BASE = 'http://localhost:' + PORT; // each test on its own, so they can run side by side
const SITE = SCRATCH + '/site-' + PORT;

let server = null;
export async function start() {
  execFileSync(process.execPath, [path.join(import.meta.dirname, '../build.mjs'), '--out', SITE, '--origin', BASE], { stdio: ['ignore', 'ignore', 'inherit'] });
  server = spawn(process.execPath, [path.join(import.meta.dirname, 'server.mjs'), String(PORT)], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, SITE } });
  await new Promise((ok) => server.stdout.once('data', ok));
}
export function stop() { if (server) server.kill(); }
const watch = (page, name, errors) => {
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(name + ': ' + m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push(name + ' THROWN: ' + String(e.stack || e).slice(0, 600)));
};
export async function laptop({ addon = true, headless = true, size = { width: 1280, height: 720 }, profile = 'prof-' + PORT, keep = false, drm = false, args = [] } = {}) { // drm: Netflix and Prime need Chrome's copy protection part, which Playwright switches off
  const prof = SCRATCH + '/' + profile;
  if (!keep) fs.rmSync(prof, { recursive: true, force: true });
  fs.mkdirSync(prof, { recursive: true });
  const ctx = await chromium.launchPersistentContext(prof, { executablePath: CHROME, headless, viewport: size, chromiumSandbox: true, ignoreDefaultArgs: ['--disable-extensions', '--enable-automation', '--disable-popup-blocking', ...(drm ? ['--disable-component-update'] : [])], // a normal Chrome blocks pop-ups
    args: [...(headless ? ['--screen-info={1280x720}{1920x1080}'] : []), '--enable-unsafe-extension-debugging', '--no-first-run', '--mute-audio', '--autoplay-policy=document-user-activation-required', ...args] /* as in a normal Chrome: a page needs one real click before it may play sound */ });
  const errors = [];
  // Playwright makes every tab count as the visible one. On a real laptop Glass Home is hidden while a site covers it,
  // and Chrome treats hidden pages differently: be like the real one.
  const real = (p) => p._connection.toImpl(p).delegate._mainFrameSession._client.send('Emulation.setFocusEmulationEnabled', { enabled: false }).catch(() => {});
  ctx.on('page', real); ctx.pages().forEach(real);
  ctx.on('page', (p) => watch(p, 'laptop', errors));
  ctx.pages().forEach((p) => watch(p, 'laptop', errors));
  let sw = null;
  if (addon) {
    const cdp = await ctx.browser().newBrowserCDPSession();
    await cdp.send('Extensions.loadUnpacked', { path: path.resolve(SITE + '/addon') });
    sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent('serviceworker', { timeout: 15000 });
    sw.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push('bg: ' + m.text().slice(0, 300)); });
  }
  const page = ctx.pages()[0] || await ctx.newPage();
  return { ctx, page, sw, errors };
}
/** Glass Home is up, the add-on (if any) has said hello, and the start panel is gone. */
export async function begin(H, addon = true) {
  if (addon) await until('hello', () => H.evaluate(() => GH.ext.on), 6000); else await sleep(900);
  if (await H.evaluate(() => document.getElementById('lapStart').classList.contains('on'))) await H.keyboard.press('Enter');
  await until('started', () => H.evaluate(() => !document.getElementById('lapStart').classList.contains('on')), 4000); await sleep(150);
}
export async function phone({ headless = true } = {}) {
  const browser = await chromium.launch({ executablePath: CHROME, headless, args: ['--mute-audio'] });
  const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width: 412, height: 890 } });
  const page = await ctx.newPage(), errors = [];
  watch(page, 'phone', errors);
  return { browser, ctx, page, errors };
}
export async function until(what, fn, ms = 8000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await fn(); if (last) return last; } catch (e) { last = String(e).slice(0, 200); } await sleep(120); }
  throw new Error('waited ' + ms / 1000 + ' s for: ' + what + (last !== undefined ? ' (last: ' + JSON.stringify(last).slice(0, 200) + ')' : ''));
}
let passed = 0; const failed = [];
export function ok(name, cond, extra = '') { if (cond) { passed++; console.log('  ok   ' + name); } else { failed.push(name); console.log('  FAIL ' + name + (extra !== '' ? '  -> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra)).slice(0, 400) : '')); } }
export async function step(name, fn) { try { await fn(); } catch (e) { failed.push(name); console.log('  FAIL ' + name + '  -> ' + String(e.message || e).slice(0, 500)); } }
export function done() { console.log('\n' + passed + ' passed, ' + failed.length + ' failed' + (failed.length ? ': ' + failed.join('; ') : '')); return failed.length; }
