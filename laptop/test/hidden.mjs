// A film has covered Glass Home for a long time. Chrome then runs a hidden page's timers once a minute, which must not
// slow the phone down. The other tests cannot see this (their pages always count as visible), so this one talks to
// Chrome directly; the five minutes Chrome waits before slowing down are five seconds here.
import * as T from './lib.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
const { ok, step, until, sleep, BASE, SCRATCH } = T;
await T.start();
const prof = SCRATCH + '/prof-' + T.PORT, DEV = 'http://127.0.0.1:' + (T.PORT + 600);
fs.rmSync(prof, { recursive: true, force: true }); fs.mkdirSync(prof, { recursive: true });
const chrome = spawn(T.CHROME, ['--headless=new', '--remote-debugging-port=' + (T.PORT + 600), '--user-data-dir=' + prof, '--no-first-run', '--mute-audio', '--window-size=1280,720', '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/5', 'about:blank'], { stdio: 'ignore' });
await until('Chrome', async () => (await fetch(DEV + '/json/version')).ok, 12000);
async function tab(url, before) {
  const t = await (await fetch(DEV + '/json/new?about:blank', { method: 'PUT' })).json(), ws = new WebSocket(t.webSocketDebuggerUrl), wait = {}; let n = 0;
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (wait[m.id]) { wait[m.id](m); delete wait[m.id]; } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; wait[id] = r; ws.send(JSON.stringify({ id, method, params })); });
  await send('Page.enable'); if (before) await send('Page.addScriptToEvaluateOnNewDocument', { source: before });
  await send('Page.navigate', { url });
  return { send, ev: async (expression) => { const m = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }); if (m.result.exceptionDetails) throw new Error(m.result.exceptionDetails.exception?.description || m.result.exceptionDetails.text); return m.result.result.value; } };
}
const H = await tab(BASE + '/tv/home/');
await until('linked', () => H.ev("window.Relay && Relay.state === 'paired' && !!window.Laptop"), 12000);
await H.ev('Laptop.begin(true)');
// Glass Home's heartbeat, every 3 seconds instead of every minute: what it sets off is what gets stuck
await H.ev('window.beat = 0; setInterval(() => { beat = performance.now(); UI.kit.pushAll(); }, 3000); 1');
// the phone page in front of it, first without any direct link: Ascend carries everything
const behind = await H.ev('performance.now()');
const F = await tab(BASE + '/tv/', "if (!sessionStorage.direct) window.RTCPeerConnection = undefined;");
await until('the phone sees it', () => F.ev("/Laptop/.test(document.getElementById('statusText').textContent)"), 12000);
const laptop = async () => Object.entries((await (await fetch(BASE + '/fake/docs')).json()).docs).find(([p]) => /\/tvs\/[^/]+$/.test(p))[1];
await step('behind a film for a long time', async () => {
  ok('Glass Home is really hidden', await H.ev('document.hidden'));
  await sleep(9000); await until('a heartbeat after that', async () => (await H.ev('beat')) > behind + 8000, 66000); // up to a minute when it is slowed down
  const took = [];
  for (const v of [31, 62, 43, 74, 55]) {
    const t = Date.now(); await F.ev(`(() => { const s = document.getElementById('vol'); s.value = ${v}; s.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await until('the volume to come back', async () => (await laptop()).vol === v, 9000).then(() => took.push(Date.now() - t), () => took.push(9999));
    if (took.at(-1) === 9999) break;
    await sleep(1200);
  }
  ok('the phone hears back quickly: ' + took.join(', ') + ' ms', took.every((x) => x < 2500));
});
await step('the phone wakes up during the film', async () => {
  await F.ev("sessionStorage.direct = '1'; location.reload(); 1"); const t = Date.now(); await sleep(500);
  await until('direct link', () => F.ev("/direct/.test(document.getElementById('statusText').textContent)"), 11000);
  ok('the direct link is there in ' + (Date.now() - t) + ' ms', true);
});
const bad = T.done(); chrome.kill(); T.stop(); process.exit(bad ? 1 : 0);
