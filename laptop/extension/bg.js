/* Glass Home remote, the add-on's background: opens sites in tabs next to Glass Home, puts the two scripts that act
   as the phone's hands into those tabs only (remote.js, main.js), passes commands to them and what is playing back.
   It listens to one page, Glass Home on Ascend (home.js), and to its own scripts in the tabs it opened. Your other
   tabs are never touched. */
'use strict';
const HOMES = chrome.runtime.getManifest().content_scripts[0].matches;
const HOME_URL = HOMES[0].replace(/\*$/, '');
const TV_UA = 'Mozilla/5.0 (PS4; Leanback Shell) Cobalt/26.lts.0-qa; compatible; GlassHome';
const UA_RULE = 1000; // + tab id modulo: one rule per YouTube tab

// ---- memory: the worker sleeps after 30 quiet seconds, so what matters is kept in session storage ----------------
let S = null, loading = null;
const media = new Map(); // tabId -> Map(frameId -> {s, at})
function load() {
  if (S) return Promise.resolve(S);
  if (!loading) loading = Promise.all([chrome.storage.session.get('S'), chrome.storage.local.get(['vol', 'fill', 'autoTv'])]).then(([a, b]) => {
    S = a.S || { home: 0, watch: {}, cur: 0, front: 'home', muted: false, field: null };
    S.vol = b.vol == null ? 100 : b.vol; S.fill = b.fill !== false; S.autoTv = !!b.autoTv;
    return S;
  });
  return loading;
}
function save() { chrome.storage.session.set({ S }); }
const quiet = (p) => Promise.resolve(p).catch(() => undefined);
let commandAt = 0; // the last thing the phone asked for

// ---- Glass Home's own tab ---------------------------------------------------------------------------------------------
const isHome = (url) => !!url && url.startsWith(HOME_URL) && /^(index\.html)?([?#]|$)/.test(url.slice(HOME_URL.length)); // not the setup page next to it
async function homeTab() {
  await load();
  if (S.home) { const t = await quiet(chrome.tabs.get(S.home)); if (t && isHome(t.url)) return t; }
  const list = (await chrome.tabs.query({ url: HOMES })).filter((t) => !t.discarded && isHome(t.url)).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  S.home = list[0] ? list[0].id : 0; save();
  return list[0] || null;
}
function toHome(m) { if (S.home) quiet(chrome.tabs.sendMessage(S.home, { g: 'ext', m }, { frameId: 0 })); }
async function tellHome(extra) {
  await load();
  const w = S.watch[S.cur], full = S.home ? await quiet(chrome.tabs.get(S.home).then((t) => chrome.windows.get(t.windowId))) : null;
  toHome({ m: 'state', front: S.front, app: w ? w.id : '', label: w ? w.label : '', mode: w ? w.mode : '', media: playing(), field: S.front === 'watch' ? S.field : null,
    tabs: Object.keys(S.watch).map((id) => ({ id: +id, app: S.watch[id].id, label: S.watch[id].label, on: +id === S.cur })), full: !!full && full.state === 'fullscreen', ...extra });
}

// ---- the laptop stays awake ----------------------------------------------------------------------------------------------
/** While Glass Home or a site it opened is in sight, and always with a TV connected. A tab forgotten behind your own work
    lets the laptop rest, a minute later (pages swap places now and then). S.hid: tabs that said nobody can see them. */
function stayOn() {
  const hid = S.hid || {}, on = !S.dark && !!S.home && (!!S.tv || !hid[S.home] || (S.front === 'watch' && !!S.watch[S.cur] && !hid[S.cur]));
  if (on || S.dark || !S.home) quiet(chrome.alarms.clear('rest')); else quiet(chrome.alarms.create('rest', { delayInMinutes: 1 }));
  if (on) chrome.power.requestKeepAwake('display'); else if (S.dark || !S.home) chrome.power.releaseKeepAwake();
  return on;
}
function sight(id, hidden) { S.hid = S.hid || {}; if (hidden) S.hid[id] = 1; else delete S.hid[id]; save(); stayOn(); }
chrome.alarms.onAlarm.addListener(async (a) => { await load(); if (a.name === 'rest' && !stayOn()) { chrome.alarms.clear('rest'); chrome.power.releaseKeepAwake(); } });

// ---- screens ------------------------------------------------------------------------------------------------------------
async function screens() {
  const list = await quiet(chrome.system.display.getInfo()) || [];
  const out = list.length > 1 ? list.filter((d) => d.isEnabled && !d.isInternal) : [];
  const tv = out.find((d) => !d.isPrimary) || out[0] || null, one = tv || list[0]; // a laptop that does not call its own screen its own: the main one is not the TV
  return { list, tv, info: one ? { tv: !!tv, name: tv ? tv.name || 'TV' : 'This screen', w: one.bounds.width, h: one.bounds.height } : null };
}
async function fullscreen(windowId, on = true) { return quiet(chrome.windows.update(windowId, { state: on ? 'fullscreen' : 'maximized', focused: true })); }
/** Puts a window on the TV (the screen that is not the laptop's own), over all of it. */
async function toTv(windowId) {
  const { tv } = await screens();
  if (tv) {
    const w = await quiet(chrome.windows.get(windowId)), b = tv.bounds;
    if (w && !(w.left >= b.left - 20 && w.left < b.left + b.width - 100 && w.top >= b.top - 20 && w.top < b.top + b.height - 100)) {
      if (w.state !== 'normal') await quiet(chrome.windows.update(windowId, { state: 'normal' }));
      await quiet(chrome.windows.update(windowId, { left: b.left + 40, top: b.top + 40, width: Math.min(1200, b.width - 80), height: Math.min(700, b.height - 80) }));
    }
  }
  await fullscreen(windowId);
}
async function openHome() {
  const t = await homeTab();
  if (t) { await quiet(chrome.tabs.update(t.id, { active: true })); S.front = 'home'; save(); await toTv(t.windowId); tellHome(); return; }
  const { tv } = await screens(), b = tv && tv.bounds;
  const w = await chrome.windows.create({ url: HOME_URL + '?tv=1', focused: true, ...(b ? { left: b.left + 40, top: b.top + 40, width: Math.min(1200, b.width - 80), height: Math.min(700, b.height - 80) } : {}) });
  S.home = w.tabs[0].id; S.front = 'home'; save();
  await toTv(w.id);
}
async function goHome(pause) {
  const t = await homeTab(), w = S.watch[S.cur];
  if (pause && w && !w.music) {
    command({ t: 'media', a: 'pause' });
    const b = best(S.cur); if (b) b.s.paused = true; // the page confirms in a moment; Play pressed before that has to bring the film back, too
  }
  S.front = 'home'; save();
  if (!t) return openHome();
  await quiet(chrome.tabs.update(t.id, { active: true }));
  await quiet(chrome.windows.update(t.windowId, { focused: true }));
  tellHome();
}

// ---- tabs being watched ------------------------------------------------------------------------------------------------------
async function open(a) {
  await load();
  if (!a || !/^https?:\/\//i.test(a.url || '')) return false;
  const home = await homeTab();
  if (!home) return false;
  const app = { id: String(a.id || 'link'), label: String(a.label || '').slice(0, 40), mode: a.mode === 'tv' ? 'tv' : 'web', music: a.music ? 1 : 0, url: a.url };
  commandAt = Date.now();
  const old = Object.keys(S.watch).map(Number).find((id) => S.watch[id].id === app.id);
  let tab = old ? await quiet(chrome.tabs.get(old)) : null;
  // the picture you leave stops; music goes on, unless this is something else to listen to or watch with sound
  if (S.cur && S.cur !== (tab && tab.id)) command({ t: 'media', a: 'pause' });
  if (tab) {
    if (a.go) { S.watch[tab.id] = { ...S.watch[tab.id], mode: app.mode, url: a.url, land: '', hops: 0 }; await ua(tab.id, a.url); await quiet(chrome.tabs.update(tab.id, { url: a.url })); }
  } else {
    tab = await place(home);
    S.watch[tab.id] = app; save();
    await ua(tab.id, a.url);
    await quiet(chrome.tabs.update(tab.id, { url: a.url, autoDiscardable: false }));
  }
  S.cur = tab.id; S.front = 'watch'; S.field = null; save();
  await quiet(chrome.tabs.update(tab.id, { active: true }));
  await fullscreen(tab.windowId);
  tellHome();
  return true;
}
/** An empty tab next to this one. Glass Home installed as an app has no tabs: a window of its own over it. */
async function place(next) {
  const win = await chrome.windows.get(next.windowId);
  if (win.type === 'normal') return chrome.tabs.create({ windowId: win.id, index: next.index + 1, url: 'about:blank', active: false });
  return (await chrome.windows.create({ url: 'about:blank', left: win.left, top: win.top, width: win.width, height: win.height })).tabs[0];
}
/** A link for a new tab: Chrome opens those only for a real click, so the add-on does it for the phone (remote.js). */
async function openNext(id, url) {
  const t = await quiet(chrome.tabs.get(id));
  if (!t || !/^https?:\/\//i.test(url || '') || Date.now() - commandAt > 5000) return;
  const tab = await place(t);
  follow(id, tab.id, url);
  await ua(tab.id, url);
  await quiet(chrome.tabs.update(tab.id, { url, active: true, autoDiscardable: false }));
  if (tab.windowId !== t.windowId) await fullscreen(tab.windowId);
  tellHome();
}
/** A tab that came out of one being watched is the one to run now. Closed again, it hands back to that one. */
function follow(from, id, url) { const w = S.watch[from]; S.watch[id] = { id: w.id, label: w.label, mode: w.mode, music: w.music, url, from }; S.cur = id; S.front = 'watch'; S.field = null; save(); }
/** YouTube's TV pages open only for a TV: this one tab says it is one. */
async function ua(tabId, url) {
  const id = UA_RULE + (tabId % 100000), tv = /^https:\/\/www\.youtube\.com\/tv/.test(url);
  await quiet(chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id], addRules: tv ? [{ id, priority: 1, condition: { tabIds: [tabId], requestDomains: ['youtube.com'], resourceTypes: ['main_frame', 'sub_frame', 'xmlhttprequest', 'script', 'other'] },
    action: { type: 'modifyHeaders', requestHeaders: [{ header: 'user-agent', operation: 'set', value: TV_UA }, ...['sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform', 'sec-ch-ua-full-version-list'].map((h) => ({ header: h, operation: 'remove' }))] } }] : [] }));
}
async function inject(tabId, frameId) {
  const target = { tabId, frameIds: [frameId] };
  await quiet(chrome.scripting.executeScript({ target, files: ['main.js'], world: 'MAIN', injectImmediately: true }));
  await quiet(chrome.scripting.executeScript({ target, files: frameId ? ['remote.js'] : ['orb.js', 'remote.js'], injectImmediately: true }));
}
chrome.webNavigation.onCommitted.addListener(async (d) => {
  await load();
  if (!S.watch[d.tabId] || !/^https?:/.test(d.url)) return;
  if (d.frameId === 0) { media.delete(d.tabId); step(S.watch[d.tabId], d); if (S.hid) delete S.hid[d.tabId]; if (d.tabId === S.cur) S.field = null; save(); if (d.tabId === S.cur) tellHome(); }
  inject(d.tabId, d.frameId);
});
/** Counts the pages of other sites one could go back to: a page itself only knows about its own site's. */
function step(w, d) {
  const site = new URL(d.url).origin, q = d.transitionQualifiers || [];
  if (!w.land) { w.land = d.url; w.hops = 0; } // where the app opened (Netflix may send you on from its address)
  else if (site !== w.site) w.hops = q.includes('forward_back') ? Math.max(0, (w.hops || 0) - 1) : (w.hops || 0) + 1;
  w.site = site; w.doc = d.documentId;
}
// went back further than the first page: that is Glass Home, and the site stays open where it was
chrome.webNavigation.onCommitted.addListener(async (d) => {
  if (d.frameId !== 0 || d.url !== 'about:blank' || !(d.transitionQualifiers || []).includes('forward_back')) return;
  await load();
  if (S.watch[d.tabId]) { S.watch[d.tabId].hops = 0; if (d.tabId === S.cur && S.front === 'watch') goHome(true); await quiet(chrome.tabs.goForward(d.tabId)); }
});
// a site opened a new tab from one you are watching
chrome.webNavigation.onCreatedNavigationTarget.addListener(async (d) => {
  await load();
  if (!S.watch[d.sourceTabId] || S.watch[d.tabId]) return;
  follow(d.sourceTabId, d.tabId, d.url);
  await quiet(chrome.tabs.update(d.tabId, { active: true, autoDiscardable: false }));
  inject(d.tabId, 0);
  tellHome();
});
chrome.tabs.onRemoved.addListener(async (id) => {
  await load();
  media.delete(id); wokeAt.delete(id); if (S.hid) delete S.hid[id];
  if (id === S.home) { S.home = 0; save(); stayOn(); return; }
  if (!S.watch[id]) return;
  const from = S.watch[id].from;
  delete S.watch[id];
  if (S.cur === id && S.front === 'watch' && S.watch[from]) { // a sign-in window, say: back to the page that opened it
    S.cur = from; S.field = null; save();
    const t = await quiet(chrome.tabs.update(from, { active: true })); if (t) await quiet(chrome.windows.update(t.windowId, { focused: true }));
    tellHome();
  } else if (S.cur === id) { S.cur = S.watch[from] ? from : Number(Object.keys(S.watch).pop() || 0); save(); if (S.front === 'watch') goHome(false); else tellHome(); } else { save(); tellHome(); }
});
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  await load();
  const was = S.front + S.cur;
  if (tabId === S.home) S.front = 'home'; else if (S.watch[tabId]) { S.front = 'watch'; S.cur = tabId; } else return;
  if (S.front + S.cur !== was) { save(); tellHome(); }
});

// ---- what is playing -------------------------------------------------------------------------------------------------------------
function best(tabId) {
  let top = null, frame = 0, score = -1;
  for (const [f, v] of media.get(tabId) || []) { const s = v.s, n = (s.paused ? 0 : 1000) + (s.video ? 100 : 0) + (s.area || 0) + (s.d > 60 || s.live ? 50 : 0); if (n > score) { score = n; top = v; frame = f; } }
  return top && { ...top, frame };
}
function playing() {
  // the tab in front; with Home in front, whatever still plays (music) or was left paused last
  const ids = [S.cur, ...Object.keys(S.watch).map(Number)], found = ids.map((id) => ({ id, b: best(id) })).filter((x) => x.b);
  const one = S.front === 'watch' ? found.find((x) => x.id === S.cur) : found.find((x) => !x.b.s.paused) || found[0];
  if (!one) return null;
  const w = S.watch[one.id];
  return { ...one.b.s, app: w ? w.label : '', at: one.b.at, tab: one.id };
}

// ---- commands from the phone (through Glass Home) ------------------------------------------------------------------------------------
const send = (tabId, c, frameId) => quiet(chrome.tabs.sendMessage(tabId, { g: 'cmd', c }, frameId == null ? {} : { frameId }));
async function command(c) {
  await load();
  if (!c || typeof c !== 'object') return;
  commandAt = Date.now();
  const id = S.cur, w = S.watch[id];
  if (c.t === 'vol' || (c.t === 'key' && c.k === 'mute')) {
    if (c.t === 'vol') { S.vol = Math.max(0, Math.min(100, Math.round(c.v != null ? +c.v : S.vol + (+c.by || 0)))) || 0; S.muted = false; } else S.muted = !S.muted;
    chrome.storage.local.set({ vol: S.vol }); save();
    for (const t of Object.keys(S.watch)) send(+t, S.muted ? { t: 'media', a: 'mute', on: 1 } : { t: 'vol', v: S.vol });
    if (S.front === 'watch') send(id, { t: 'osd', l: S.muted ? 'Muted' : 'Volume', r: S.muted ? '' : String(S.vol), p: S.muted ? 0 : S.vol / 100 }, 0);
    toHome({ m: 'state', vol: S.vol, muted: S.muted });
    return;
  }
  if (c.t === 'tab') {
    const t = Number(c.id || id);
    if (!S.watch[t]) return;
    if (c.a === 'close') await quiet(chrome.tabs.remove(t));
    else { if (t !== S.cur) command({ t: 'media', a: 'pause' }); S.cur = t; S.front = 'watch'; S.field = null; save(); const x = await quiet(chrome.tabs.update(t, { active: true })); if (x) await fullscreen(x.windowId); tellHome(); }
    return;
  }
  if (!w) return;
  if (c.t === 'key' && c.k === 'home') return goHome(true);
  if (c.t === 'ptr' && c.a === 'real') { const at = await send(id, { t: 'where' }, 0); if (at) realClick(id, at.x, at.y); return; }
  if (c.t === 'media' && c.a !== 'fill') {
    const p = S.front === 'home' ? playing() : null, t = p ? p.tab : id, b = best(t); // from Home: what is still playing
    if (p && p.paused && !(S.watch[t] || {}).music && /^(play|toggle|retry)$/.test(c.a)) { await command({ t: 'tab', a: 'focus', id: t }); c = { t: 'media', a: 'play' }; } // a film comes back on screen
    return send(t, c, b ? b.frame : 0);
  }
  return send(id, c, 0);
}

// ---- a real click, when a page takes nothing less ------------------------------------------------------------------------------------------
// Chrome shows a bar at the top while this runs, so it is over in a moment and only used when it has to be.
async function real(tabId, work) {
  const t = { tabId };
  if (!(await quiet(chrome.debugger.attach(t, '1.3').then(() => true)))) return false;
  try { await work((m, p) => chrome.debugger.sendCommand(t, m, p || {})); } catch (e) { /* the tab changed under it */ }
  await quiet(chrome.debugger.detach(t));
  return true;
}
const realClick = (tabId, x, y) => real(tabId, async (cmd) => {
  // the bar pushes the page down by its height: aim after it has settled
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await cmd('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 });
});
const wokeAt = new Map(); // tab -> when it last got one
/** A page may ask for this only when you just did something (once more within 2 1/2 minutes: slow Wi-Fi), or (the next
    episode) once a minute where it was allowed before. */
function mayWake(w, top) {
  let site = ''; try { site = new URL(top).origin; } catch (e) { return false; }
  const now = Date.now();
  const late = now - commandAt < 150000 && (w.wokeAt || 0) < commandAt; // a film you started that took long to load
  if (now - commandAt > 30000 && !late && !(w.woke === site && now - (w.wokeAt || 0) > 60000)) return false;
  w.woke = site; w.wokeAt = now; save();
  return true;
}
/** Chrome would not start sound without a click on the page: stand in for that click in every frame, then play again.
    A frame from another site is a debugging target of its own (a session under the tab's). */
async function wake(tabId, frameId) {
  if (Date.now() - (wokeAt.get(tabId) || 0) < 4000) return;
  wokeAt.set(tabId, Date.now());
  const kids = [], heard = (src, method, p) => { if (src.tabId === tabId && method === 'Target.attachedToTarget' && p.targetInfo.type === 'iframe') kids.push(p.sessionId); };
  chrome.debugger.onEvent.addListener(heard);
  const press = async (sessionId) => {
    const on = sessionId ? { tabId, sessionId } : { tabId }, run = (m, p) => chrome.debugger.sendCommand(on, m, p || {});
    await quiet(run('Runtime.evaluate', { expression: '1', userGesture: true }));
    if (!frameId) return;
    const all = [], tree = await quiet(run('Page.getFrameTree')), walk = (n) => { for (const c of n.childFrames || []) { all.push(c.frame.id); walk(c); } };
    if (tree) walk(tree.frameTree);
    for (const id of all.slice(0, 30)) { const w = await quiet(run('Page.createIsolatedWorld', { frameId: id })); if (w) await quiet(run('Runtime.evaluate', { expression: '1', userGesture: true, contextId: w.executionContextId })); }
  };
  await real(tabId, async (cmd) => {
    if (frameId) { await cmd('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }); await new Promise((r) => setTimeout(r, 120)); }
    await press();
    for (let i = 0; i < kids.length && i < 12; i++) { if (i < 6) await quiet(chrome.debugger.sendCommand({ tabId, sessionId: kids[i] }, 'Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true })); await press(kids[i]); }
  });
  chrome.debugger.onEvent.removeListener(heard);
  await send(tabId, { t: 'media', a: 'retry' }, frameId);
}

// ---- Jarvis's voice when Glass Home may not play sound yet ------------------------------------------------------------------------------------
async function sound(data) {
  if (!(await quiet(chrome.offscreen.hasDocument()))) await quiet(chrome.offscreen.createDocument({ url: 'sound.html', reasons: ['AUDIO_PLAYBACK'], justification: 'Jarvis answers out loud' }));
  return quiet(chrome.runtime.sendMessage({ g: 'sound', data }));
}

// ---- messages ------------------------------------------------------------------------------------------------------------------------------------
async function fromPage(m, sender) {
  await load();
  if (m.m === 'sight') { if (sender.tab.id === S.home && sender.documentId === S.homeDoc) sight(S.home, m.hidden); return true; }
  if (sender.tab.id !== S.home) { S.home = sender.tab.id; save(); quiet(chrome.tabs.update(S.home, { autoDiscardable: false })); }
  if (m.m === 'hi') {
    if (sender.documentId !== S.homeDoc) { S.homeDoc = sender.documentId; S.dark = false; } // loaded anew: its screen is on
    save(); stayOn();
    const d = await screens();
    toHome({ m: 'hello', version: chrome.runtime.getManifest().version, display: d.info, vol: S.vol, muted: S.muted, fill: S.fill, autoTv: S.autoTv });
    tellHome();
    return true;
  }
  if (m.m === 'open') return open(m.app);
  if (m.m === 'home') { await goHome(true); return true; }
  if (m.m === 'cmd') { await command(m.c); return true; }
  if (m.m === 'panel') { if (S.cur) send(S.cur, { t: 'panel', kind: m.kind, text: m.text }, 0); return true; }
  if (m.m === 'tv') { await toTv(sender.tab.windowId); tellHome(); return true; }
  if (m.m === 'full') { const w = await chrome.windows.get(sender.tab.windowId); await fullscreen(w.id, w.state !== 'fullscreen'); tellHome(); return true; }
  if (m.m === 'awake') { S.dark = !m.on; save(); stayOn(); return true; }
  if (m.m === 'set') { for (const k of ['fill', 'autoTv']) if (k in m) { S[k] = !!m[k]; chrome.storage.local.set({ [k]: S[k] }); } for (const t of Object.keys(S.watch)) send(+t, { t: 'cfg', cfg: { fill: S.fill } }); save(); return true; }
  if (m.m === 'say') return sound(String(m.data || ''));
  if (m.m === 'hush') { quiet(chrome.runtime.sendMessage({ g: 'hush' })); return true; }
  return null;
}
/** The setup page next to Glass Home only wants to know that the add-on is there. */
async function setup(m, sender) { if (m.m === 'hi') quiet(chrome.tabs.sendMessage(sender.tab.id, { g: 'ext', m: { m: 'hello', version: chrome.runtime.getManifest().version } }, { frameId: 0 })); return true; }
const parents = new Map(); // a frame never moves to another page: remembered
async function parentOf(tabId, frameId) {
  if (!Number.isInteger(frameId) || frameId <= 0) return null;
  const k = tabId + ':' + frameId;
  if (!parents.has(k)) { const f = await quiet(chrome.webNavigation.getFrame({ tabId, frameId })); if (!f) return null; if (parents.size > 500) parents.clear(); parents.set(k, f.parentFrameId); }
  return parents.get(k);
}
async function fromTab(m, sender) {
  await load();
  const id = sender.tab.id, w = S.watch[id];
  if (!w) return null;
  if (m.g === 'sight') { if (sender.frameId === 0 && (!w.doc || sender.documentId === w.doc)) sight(id, m.hidden); return null; } // a page on its way out is hidden too
  if (m.g === 'hi') return { cfg: { mode: w.mode, fill: S.fill, music: !!w.music, vol: S.vol, muted: S.muted } };
  // between a page and the frames in it: only from a page to its own frame, or from a frame to the page around it
  if (m.g === 'to') { if (await parentOf(id, m.id) === sender.frameId) send(id, m.c, m.id); return null; }
  if (m.g === 'up' || m.g === 'me') { const p = await parentOf(id, sender.frameId); if (p != null && p >= 0) send(id, m.g === 'up' ? { t: 'up', from: sender.frameId, d: m.d } : { t: 'child', from: sender.frameId, q: m.q }, p); return null; }
  if (m.g === 'media') {
    if (!media.has(id)) media.set(id, new Map());
    if (m.s && !m.s.none) media.get(id).set(sender.frameId, { s: m.s, at: Date.now() }); else media.get(id).delete(sender.frameId);
    toHome({ m: 'state', media: playing() });
  } else if (m.g === 'field') { if (id === S.cur && JSON.stringify(m.f) !== JSON.stringify(S.field)) { S.field = m.f; save(); toHome({ m: 'state', field: m.f }); } }
  else if (m.g === 'blocked') { if (mayWake(w, sender.tab.url)) wake(id, sender.frameId); }
  else if (m.g === 'next') quiet(openNext(id, m.url));
  else if (m.g === 'real') { const at = Date.now() - commandAt < 5000 && await send(id, { t: 'where' }, 0); if (at) realClick(id, at.x, at.y); } // a window Chrome opens only for a real click
  else if (m.g === 'note') send(id, { t: 'panel', kind: 'note', text: m.text }, 0);
  else if (m.g === 'osd') send(id, { t: 'seek', o: m.o }, 0);
  else if (m.g === 'back') {
    const t = await quiet(chrome.tabs.get(id));
    // back to where the app opened, then home; a page with nowhere to go back to is home too
    // (or one that sends you straight back to itself)
    const stuck = w.backUrl === m.href && Date.now() - (w.backAt || 0) < 4000;
    w.backUrl = m.href; w.backAt = Date.now(); save();
    if (t && !stuck && t.url !== w.url && t.url !== w.land && (m.can || w.hops > 0)) send(id, { t: 'goback' }, 0); // the page does it: chrome.tabs.goBack skips pages that never had a real click
    else if (S.watch[w.from]) await quiet(chrome.tabs.remove(id)); // it came out of another tab: close it, that one is next
    else goHome(true);
  }
  return null;
}
chrome.runtime.onMessage.addListener((m, sender, answer) => {
  if (!m || !sender.tab) return false;
  const work = m.g !== 'page' ? fromTab(m, sender) : sender.frameId !== 0 ? null : isHome(sender.url) ? fromPage(m.m || {}, sender) : setup(m.m || {}, sender);
  if (!work) return false;
  work.then(answer, () => answer(null));
  return true;
});

// ---- the toolbar button, a shortcut, a TV being plugged in -----------------------------------------------------------------------------------------------
chrome.action.onClicked.addListener(() => { load().then(openHome); });
chrome.commands.onCommand.addListener(async (c) => { await load(); if (c === 'home') { if (S.front === 'watch') goHome(true); else openHome(); } });
let shownT = 0;
chrome.system.display.onDisplayChanged.addListener(() => {
  clearTimeout(shownT);
  shownT = setTimeout(async () => { // Windows reports several changes while it sorts the screens out
    await load();
    const d = await screens(), t = await homeTab(), had = S.tv; S.tv = !!d.tv; save(); stayOn();
    if (d.tv && !had) {
      if (t) {
        // whatever else was open in that window (your mail) stays off the TV
        const [on] = await quiet(chrome.tabs.query({ active: true, windowId: t.windowId })) || [];
        if (!on || (on.id !== t.id && !S.watch[on.id])) await quiet(chrome.tabs.update(t.id, { active: true }));
        await toTv(t.windowId);
        const w = S.front === 'watch' ? await quiet(chrome.tabs.get(S.cur)) : null;
        if (w && w.windowId !== t.windowId) await toTv(w.windowId); // Glass Home as an installed app: sites are windows of their own
        toHome({ m: 'plugged', on: true });
      } else if (S.autoTv) await openHome();
    }
    tellHome({ display: d.info });
  }, 1800);
});
async function ready() {
  await load();
  S.tv = !!(await screens()).tv; save();
  const have = await quiet(chrome.scripting.getRegisteredContentScripts({ ids: ['ytua'] })) || [];
  if (!have.length) await quiet(chrome.scripting.registerContentScripts([{ id: 'ytua', matches: ['https://www.youtube.com/tv*'], js: ['ua.js'], runAt: 'document_start', world: 'MAIN', allFrames: true, persistAcrossSessions: true }]));
}
chrome.runtime.onStartup.addListener(ready);
chrome.runtime.onInstalled.addListener(async (d) => {
  await ready();
  // pages opened before the add-on was there: connect them, no reload needed
  const tabs = await chrome.tabs.query({ url: HOMES });
  for (const t of tabs) quiet(chrome.scripting.executeScript({ target: { tabId: t.id }, files: ['home.js'] }));
  if (d.reason === 'install' && !tabs.length) chrome.tabs.create({ url: HOME_URL + '?addon=1' });
});
