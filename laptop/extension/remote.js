/* The phone's hands on a web page: a pointer, clicks, scrolling, a highlight the arrows move from button to button,
   typing, and small notes over the picture (volume, Jarvis). The add-on puts it in every frame of the tab being
   watched (bg.js); Glass Home itself loads it too, for the pointer (laptop/web). Video controls are in main.js.
   Everything here is ordinary page events: no debugger bar. A site that insists on a real click gets one from bg.js. */
(() => {
  'use strict';
  if (window.__glassRemote) return;
  const EXT = typeof chrome !== 'undefined' && !!(chrome.runtime && chrome.runtime.id);
  const TOP = window === window.top;
  let cfg = { mode: 'web', fill: true, music: false };
  const tell = (m) => { if (EXT) { try { chrome.runtime.sendMessage(m).catch(() => {}); } catch (e) { /* the add-on was reloaded: this copy is on its own */ } } };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- what is drawn over the page -------------------------------------------------------------------
  const CSS = `
    :host { all: initial; --u: calc(100vw / 1920); }
    * { box-sizing: border-box; font-family: 'Plus Jakarta Sans', 'Segoe UI', system-ui, sans-serif; }
    .cur { position: absolute; left: 0; top: 0; width: calc(36 * var(--u)); height: calc(36 * var(--u)); min-width: 22px; min-height: 22px; border-radius: 50%;
      border: calc(3.5 * var(--u)) solid #fff; background: rgba(103,232,249,.4); box-shadow: 0 0 0 1.5px rgba(0,0,0,.6), 0 4px 18px rgba(0,0,0,.55);
      opacity: 0; translate: -50% -50%; transition: opacity .25s, scale .12s; will-change: transform; }
    .cur.on { opacity: 1; } .cur.press { scale: .66; background: #fff; }
    .ring { position: absolute; left: 0; top: 0; border-radius: calc(16 * var(--u)); opacity: 0; will-change: transform, width, height;
      box-shadow: 0 0 0 calc(4 * var(--u)) #fff, 0 0 0 calc(6 * var(--u)) rgba(0,0,0,.55), 0 0 calc(44 * var(--u)) calc(6 * var(--u)) rgba(103,232,249,.5);
      transition: transform .17s cubic-bezier(.2,.8,.2,1), width .17s cubic-bezier(.2,.8,.2,1), height .17s cubic-bezier(.2,.8,.2,1), opacity .2s; }
    .ring.on { opacity: 1; }
    .glass { background: rgba(14,16,24,.86); border: 1px solid rgba(255,255,255,.2); color: #fff; box-shadow: 0 calc(18 * var(--u)) calc(50 * var(--u)) rgba(0,0,0,.45); }
    .note { position: absolute; left: 50%; top: calc(46 * var(--u)); transform: translate(-50%, calc(-24 * var(--u))); padding: calc(14 * var(--u)) calc(30 * var(--u)); border-radius: 999px;
      font-weight: 700; font-size: calc(25 * var(--u)); opacity: 0; transition: opacity .2s, transform .25s cubic-bezier(.34,1.45,.5,1); white-space: nowrap; max-width: 80vw; overflow: hidden; text-overflow: ellipsis; }
    .note.on { opacity: 1; transform: translate(-50%, 0); }
    .osd { position: absolute; left: 50%; bottom: calc(90 * var(--u)); transform: translate(-50%, calc(20 * var(--u))); width: calc(560 * var(--u)); padding: calc(18 * var(--u)) calc(30 * var(--u)); border-radius: calc(34 * var(--u));
      opacity: 0; transition: opacity .2s, transform .25s cubic-bezier(.34,1.45,.5,1); }
    .osd.on { opacity: 1; transform: translate(-50%, 0); }
    .osd b { display: flex; justify-content: space-between; font-weight: 700; font-size: calc(24 * var(--u)); }
    .osd b span:last-child { font-weight: 500; color: rgba(255,255,255,.75); font-variant-numeric: tabular-nums; }
    .osd i { display: block; height: calc(7 * var(--u)); margin-top: calc(14 * var(--u)); border-radius: 9px; background: rgba(255,255,255,.22); overflow: hidden; }
    .osd i u { display: block; height: 100%; width: 0; border-radius: 9px; background: #fff; transition: width .15s; }
    .jar { position: absolute; right: calc(60 * var(--u)); bottom: calc(50 * var(--u)); display: flex; align-items: flex-end; gap: calc(18 * var(--u)); opacity: 0; transform: translateY(calc(30 * var(--u))) scale(.8); transform-origin: 100% 100%;
      transition: opacity .25s, transform .4s cubic-bezier(.34,1.45,.5,1); }
    .jar.on { opacity: 1; transform: none; }
    .jar canvas { width: calc(150 * var(--u)); height: calc(150 * var(--u)); flex: none; }
    .jar p { margin: 0 0 calc(34 * var(--u)); max-width: calc(620 * var(--u)); padding: calc(20 * var(--u)) calc(30 * var(--u)); border-radius: calc(30 * var(--u)) calc(30 * var(--u)) calc(8 * var(--u)) calc(30 * var(--u));
      font-weight: 600; font-size: calc(27 * var(--u)); line-height: 1.45; }
    .jar p:empty { display: none; }`;
  let ui = null;
  function layer() {
    if (ui && ui.host.isConnected) return ui;
    const host = document.createElement('glass-remote');
    const imp = { position: 'fixed', inset: '0', width: '100vw', height: '100vh', 'max-width': 'none', 'max-height': 'none', margin: '0', padding: '0', border: '0', background: 'transparent',
      overflow: 'hidden', 'pointer-events': 'none', 'z-index': '2147483647', display: 'block', opacity: '1', visibility: 'visible', transform: 'none', filter: 'none' };
    for (const k in imp) host.style.setProperty(k, imp[k], 'important');
    host.setAttribute('aria-hidden', 'true');
    const root = host.attachShadow({ mode: 'closed' });
    try { const s = new CSSStyleSheet(); s.replaceSync(CSS); root.adoptedStyleSheets = [s]; } catch (e) { const s = document.createElement('style'); s.textContent = CSS; root.append(s); }
    const mk = (cls, tag = 'div') => { const d = document.createElement(tag); if (cls) d.className = cls; return d; };
    const ring = mk('ring'), cur = mk('cur'), note = mk('note glass'), osd = mk('osd glass'), jar = mk('jar'), say = mk('glass', 'p'), orb = mk('', 'canvas');
    const line = mk('', 'b'), l1 = mk('', 'span'), l2 = mk('', 'span'), bar = mk('', 'i'), fill = mk('', 'u');
    line.append(l1, l2); bar.append(fill); osd.append(line, bar); jar.append(say, orb);
    root.append(ring, osd, note, jar, cur);
    (document.documentElement || document).append(host);
    ui = { host, ring, cur, note, osd, l1, l2, fill, bar, jar, say, orb };
    raise();
    return ui;
  }
  // Above everything, also a page in full screen or a dialog: the browser's top layer, newest on top.
  function raise() {
    if (!ui || !ui.host.showPopover) return;
    try {
      ui.host.setAttribute('popover', 'manual');
      if (ui.host.matches(':popover-open')) ui.host.hidePopover();
      ui.host.showPopover();
    } catch (e) { /* plain z-index then */ }
  }
  document.addEventListener('fullscreenchange', () => setTimeout(raise, 60));
  let scrollT = 0; // the highlight stays on its button when the page moves under it
  addEventListener('scroll', () => { if (!scrollT) scrollT = requestAnimationFrame(() => { scrollT = 0; if (spot && ui && ui.ring.classList.contains('on')) drawRing(); }); }, { capture: true, passive: true });
  let noteT = 0, osdT = 0, curT = 0, ringT = 0;
  function note(text, ms = 2200) { if (!TOP) return; const u = layer(); raise(); u.note.textContent = text; u.note.classList.add('on'); clearTimeout(noteT); noteT = setTimeout(() => u.note.classList.remove('on'), ms); }
  const time = (s) => { s = Math.max(0, Math.floor(s || 0)); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(x).padStart(2, '0'); };
  function osd(left, right, part) {
    if (!TOP) return;
    const u = layer(); raise();
    u.l1.textContent = left; u.l2.textContent = right || '';
    u.bar.style.display = part == null ? 'none' : 'block';
    if (part != null) u.fill.style.width = clamp(part * 100, 0, 100) + '%';
    u.osd.classList.add('on'); clearTimeout(osdT); osdT = setTimeout(() => u.osd.classList.remove('on'), 1600);
  }

  // ---- finding things ----------------------------------------------------------------------------------
  const shadow = (el) => { try { return EXT && chrome.dom ? chrome.dom.openOrClosedShadowRoot(el) : el.shadowRoot; } catch (e) { return el.shadowRoot; } };
  let hosts = [], hostsAt = 0;
  /** Shadow roots in the page (web components), looked up at most every 2 seconds. */
  function roots() {
    if (Date.now() - hostsAt > 2000) {
      hostsAt = Date.now(); hosts = [document];
      for (let i = 0; i < hosts.length && hosts.length < 200; i++) {
        for (const el of hosts[i].querySelectorAll('*')) if (el.localName.includes('-') || el.shadowRoot) { const s = el.localName !== 'glass-remote' && shadow(el); if (s) hosts.push(s); }
      }
    }
    return hosts;
  }
  const all = (sel) => { const out = []; for (const r of roots()) { try { out.push(...r.querySelectorAll(sel)); } catch (e) { /* a root that went away */ } } return out; };
  function at(x, y) {
    let el = document.elementFromPoint(x, y);
    for (let i = 0; el && i < 8; i++) { const s = shadow(el), in_ = s && s.elementFromPoint && s.elementFromPoint(x, y); if (!in_ || in_ === el) break; el = in_; }
    return el;
  }
  const up = (el) => el.parentElement || (el.getRootNode && el.getRootNode().host) || null;
  function active() {
    let el = document.activeElement;
    for (let i = 0; el && i < 8; i++) { const s = shadow(el); if (!s || !s.activeElement) break; el = s.activeElement; }
    return el;
  }
  const TEXT = /^(text|search|email|password|tel|url|number|)$/i;
  const editable = (el) => !!el && ((el.tagName === 'INPUT' && TEXT.test(el.getAttribute('type') || '') && !el.readOnly && !el.disabled) || (el.tagName === 'TEXTAREA' && !el.readOnly && !el.disabled) || el.isContentEditable);
  function shown(el) {
    if (el.checkVisibility && !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 6 && r.height >= 6 ? r : false;
  }
  /** The film: the biggest video that has something to show and does not lie behind another one (Prime Video's trailer). */
  function film() {
    let best = null, top = 0;
    for (const v of all('video')) {
      const r = v.getBoundingClientRect(), a = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (!a || !(v.readyState > 0 || v.currentSrc || v.srcObject)) continue;
      const over = document.elementsFromPoint((Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2).find((e) => e.tagName === 'VIDEO');
      const s = a * (v.paused ? 1 : 3) * (over && over !== v && (over.readyState > 0 || over.currentSrc) ? 0.01 : 1);
      if (s > top) { top = s; best = v; }
    }
    return best;
  }
  function covers(el) { if (!el) return 0; const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)) / (innerWidth * innerHeight); }

  // ---- mouse events --------------------------------------------------------------------------------------
  let px = innerWidth / 2, py = innerHeight / 2, overEl = null, held = null;
  function fire(el, type, x, y, o = {}) {
    if (!el || !el.isConnected) return true;
    const enterLeave = /enter$|leave$/.test(type);
    const init = { bubbles: !enterLeave, cancelable: !enterLeave, composed: true, view: window, clientX: x, clientY: y, screenX: x, screenY: y, movementX: o.mx || 0, movementY: o.my || 0, button: o.button || 0, buttons: o.buttons || 0, detail: o.detail || 0, relatedTarget: o.rel || null };
    let ev;
    if (type.startsWith('pointer')) ev = new PointerEvent(type, { ...init, pointerId: 1, width: 1, height: 1, pressure: init.buttons ? 0.5 : 0, pointerType: 'mouse', isPrimary: true });
    else if (type === 'wheel') ev = new WheelEvent(type, { ...init, deltaX: o.dx || 0, deltaY: o.dy || 0, deltaMode: 0 });
    else ev = new MouseEvent(type, init);
    return el.dispatchEvent(ev);
  }
  function chain(el) { const c = []; for (let e = el; e; e = up(e)) c.push(e); return c; }
  /** Moves the hover to el the way a mouse would: sites open cards and show controls on these events. */
  let hx = 0, hy = 0; // where the mouse was: players show their buttons only for one that really travels (Prime Video)
  function hover(el, x, y, buttons = 0) {
    const mx = x - hx, my = y - hy; hx = x; hy = y;
    if (el !== overEl) {
      const old = overEl && overEl.isConnected ? chain(overEl) : [], now = el ? chain(el) : [];
      if (overEl && overEl.isConnected) { fire(overEl, 'pointerout', x, y, { rel: el }); fire(overEl, 'mouseout', x, y, { rel: el }); }
      for (const e of old) if (!now.includes(e)) { fire(e, 'pointerleave', x, y, { rel: el }); fire(e, 'mouseleave', x, y, { rel: el }); }
      if (el) { fire(el, 'pointerover', x, y, { rel: overEl }); fire(el, 'mouseover', x, y, { rel: overEl }); }
      for (const e of now.slice().reverse()) if (!old.includes(e)) { fire(e, 'pointerenter', x, y, { rel: overEl }); fire(e, 'mouseenter', x, y, { rel: overEl }); }
      overEl = el;
    }
    if (el) { fire(el, 'pointermove', x, y, { buttons, mx, my }); fire(el, 'mousemove', x, y, { buttons, mx, my }); }
  }
  const FOCUS = 'a[href],button,input,select,textarea,summary,[tabindex],[contenteditable=""],[contenteditable="true"],iframe';
  function press(el, x, y, button = 0) {
    const go = fire(el, 'pointerdown', x, y, { button, buttons: 1, detail: 1 });
    const ok = fire(el, 'mousedown', x, y, { button, buttons: 1, detail: 1 });
    if (ok && go) { // what a real press does: focus what can have it
      let f = el; while (f && !(f.matches && f.matches(FOCUS))) f = up(f);
      const a = active();
      if (f) f.focus({ preventScroll: true }); else if (a && a !== document.body && a.blur) a.blur();
    }
  }
  function release(el, x, y, button = 0) {
    fire(el, 'pointerup', x, y, { button, detail: 1 });
    fire(el, 'mouseup', x, y, { button, detail: 1 });
  }
  /** The link under el if it opens a new tab: Chrome does that only for a real click, so the add-on opens it (bg.js). */
  function nextTab(el) {
    let a = el; while (a && a.localName !== 'a') a = up(a);
    if (!EXT || !a || !/^https?:/.test(a.href) || a.hasAttribute('download') || navigator.userActivation.isActive) return null;
    const to = a.target || (document.querySelector('base[target]') || {}).target || '';
    return to && !/^_(self|top|parent)$/i.test(to) && ![...document.querySelectorAll('iframe[name],frame[name]')].some((f) => f.name === to) ? a : null;
  }
  let tapAt = 0; // what the page does right after a tap may need a real click too: a window, full screen (main.js notices)
  function click(el, x, y, blind) {
    if (!el) return;
    tapAt = blind ? 0 : Date.now();
    if (isSlider(el)) { press(el, x, y); slide(el, x); release(el, x, y); slid(el); fire(el, 'click', x, y, { detail: 1 }); return; } // the whole press: Prime Video's bar jumps when it is let go
    press(el, x, y);
    release(el, x, y);
    const tgt = el.isConnected ? el : at(x, y);
    const next = tgt && nextTab(tgt);
    let free = false; const last = (e) => { free = !e.defaultPrevented; e.preventDefault(); }; // after the page's own handlers
    if (next) addEventListener('click', last);
    const went = tgt && fire(tgt, 'click', x, y, { detail: 1 });
    if (next) { removeEventListener('click', last); if (free || went) tell({ g: 'next', url: next.href }); }
    // the browser's own player: its buttons are out of reach, a press anywhere plays or pauses
    if (tgt && tgt.tagName === 'VIDEO' && tgt.controls) { if (tgt.paused) tgt.play().catch(() => {}); else tgt.pause(); }
    if (tgt && tgt.tagName === 'SELECT') { try { tgt.showPicker(); } catch (e) { note('Use up and down to choose'); } }
    if (editable(tgt)) caretEnd(tgt);
  }
  const isSlider = (el) => el.tagName === 'INPUT' && el.type === 'range', slid = (el) => el.dispatchEvent(new Event('change', { bubbles: true }));
  function slide(el, x) {
    const r = el.getBoundingClientRect(), min = +(el.min || 0), max = +(el.max || 100), step = el.step === 'any' ? 0 : +(el.step || 1) || 1;
    let v = min + (max - min) * clamp((x - r.left) / r.width, 0, 1);
    if (step) v = Math.round((v - min) / step) * step + min;
    setValue(el, String(v));
  }
  function setValue(el, v) {
    const p = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(p, 'value').set.call(el, v);
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  }
  function caretEnd(el) { try { if (el.setSelectionRange && el.value != null) el.setSelectionRange(el.value.length, el.value.length); } catch (e) { /* email and number fields have no caret */ } }

  // ---- pointer --------------------------------------------------------------------------------------------
  const isFrame = (el) => !!el && (el.tagName === 'IFRAME' || el.tagName === 'FRAME');
  /* A frame inside this page (another site's player) has its own copy of this script. Commands for it, and what it says
     back, go through the add-on's background, where no page can listen or join in. Only a question with a random number
     goes to the frame's window directly: the copy in there answers it through the background, which is how this page
     learns the number the browser knows that frame by. */
  const numbers = new WeakMap(), waiting = new WeakMap(), asked = new Map(), askedAt = new WeakMap();
  function toFrame(f, c) {
    const w = f.contentWindow, id = w && numbers.get(w);
    if (id) { tell({ g: 'to', id, c }); return; }
    if (w && EXT) { waiting.set(w, c); askFrame(w); }
  }
  function askFrame(w) {
    if (Date.now() - (askedAt.get(w) || 0) < 300) return;
    askedAt.set(w, Date.now());
    const q = Array.from(crypto.getRandomValues(new Uint32Array(3)), (n) => n.toString(36)).join('');
    asked.set(q, w); if (asked.size > 60) asked.delete(asked.keys().next().value);
    try { w.postMessage({ glassWho: q }, '*'); } catch (e) { /* gone */ }
  }
  function inFrame(f, x, y) { const r = f.getBoundingClientRect(); return { x: (x - r.left - f.clientLeft) * (f.clientWidth ? f.offsetWidth / r.width : 1), y: (y - r.top - f.clientTop) * (f.clientHeight ? f.offsetHeight / r.height : 1) }; }
  function showCur() { const u = layer(); u.cur.style.transform = `translate(${px}px, ${py}px)`; if (!u.cur.classList.contains('on')) { raise(); u.cur.classList.add('on'); } clearTimeout(curT); curT = setTimeout(() => u.cur.classList.remove('on'), 5000); }
  function pointer(c) {
    if (c.a === 'at') { px = c.x; py = c.y; act(c.do); return; } // from the page around this frame
    if (c.dx || c.dy) {
      const k = innerWidth / 460; // a swipe across the phone crosses most of the screen
      px = clamp(px + (c.dx || 0) * k, 0, innerWidth - 1); py = clamp(py + (c.dy || 0) * k, 0, innerHeight - 1);
    }
    if (TOP) showCur();
    act(c);
    function act(c) {
      const el = at(px, py);
      if (isFrame(el)) { if (overEl && overEl !== el) hover(el, px, py); toFrame(el, { t: 'ptr', a: 'at', ...inFrame(el, px, py), do: { a: c.a, sx: c.sx, sy: c.sy, dx: c.dx, dy: c.dy } }); if (c.a === 'tap') blip(); return; }
      if (c.a === 'scroll') { scrollAt(el, -(c.sx || 0) * 2.4, -(c.sy || 0) * 2.4); return; }
      if (c.a === 'tap') { blip(); hideRing(); hover(el, px, py); click(el, px, py); afterClick(); return; }
      if (c.a === 'right') { blip(); fire(el, 'contextmenu', px, py, { button: 2 }); return; }
      if (c.a === 'down') { held = el; press(el, px, py); if (TOP) layer().cur.classList.add('press'); return; }
      if (c.a === 'up') { release(held && held.isConnected ? held : el, px, py); if (held && held.isConnected && isSlider(held)) slid(held); if (held === el && el) fire(el, 'click', px, py, { detail: 1 }); held = null; if (ui) ui.cur.classList.remove('press'); return; }
      if (held) { if (isSlider(held)) slide(held, px); fire(held, 'pointermove', px, py, { buttons: 1 }); fire(document, 'mousemove', px, py, { buttons: 1 }); return; }
      hover(el, px, py);
    }
  }
  function blip() { if (!TOP) return; const u = layer(); u.cur.classList.add('press'); setTimeout(() => u.cur.classList.remove('press'), 140); }
  function scroller(el, dx, dy) {
    for (let e = el; e; e = up(e)) {
      if (e === document.body || e === document.documentElement) break;
      const s = getComputedStyle(e);
      if (dy && e.scrollHeight > e.clientHeight + 4 && /(auto|scroll|overlay)/.test(s.overflowY) && (dy > 0 ? e.scrollTop + e.clientHeight < e.scrollHeight - 2 : e.scrollTop > 0)) return e;
      if (dx && e.scrollWidth > e.clientWidth + 4 && /(auto|scroll|overlay)/.test(s.overflowX) && (dx > 0 ? e.scrollLeft + e.clientWidth < e.scrollWidth - 2 : e.scrollLeft > 0)) return e;
    }
    return document.scrollingElement || document.documentElement;
  }
  function scrollAt(el, dx, dy, smooth) {
    if (Math.abs(dx) > Math.abs(dy) * 1.6) dy = 0; else if (Math.abs(dy) > Math.abs(dx) * 1.6) dx = 0;
    if (el && !fire(el, 'wheel', px, py, { dx, dy })) return; // the page scrolls by itself
    scroller(el, dx, dy).scrollBy({ left: dx, top: dy, behavior: smooth ? 'smooth' : 'instant' });
  }
  function afterClick() { spot = null; setTimeout(field, 250); }

  // ---- arrows: a highlight that moves from button to button -----------------------------------------------------
  const PICK = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=menuitem],[role=menuitemradio],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=slider],[role=combobox],[tabindex]:not([tabindex="-1"]),[contenteditable=""],[contenteditable="true"],[onclick],iframe';
  const REAL = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=menuitem],[role=menuitemradio],[role=option],[role=tab],[role=checkbox],[role=radio],[role=switch],[role=slider],[role=combobox],[contenteditable=""],[contenteditable="true"],iframe';
  let spot = null, navAt = 0, ringF = 0;
  function picks(margin) {
    const seen = new Map(), out = [], mw = innerWidth * margin, mh = innerHeight * margin;
    for (const el of all(PICK)) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[inert],[aria-hidden="true"]')) continue;
      const r = shown(el);
      if (!r || r.bottom < -mh || r.top > innerHeight + mh || r.right < -mw || r.left > innerWidth + mw) continue;
      if (r.width > innerWidth * 0.96 && r.height > innerHeight * 0.9 && !isFrame(el)) continue; // a whole-page wrapper
      if (isFrame(el) && (r.width < 160 || r.height < 90)) continue; // ads and trackers
      seen.set(el, r);
    }
    for (const el of [...seen.keys()]) { // something that only takes the focus: a card counts, a row of cards does not
      if (el.matches(REAL)) continue;
      let inside = 0;
      for (const o of seen.keys()) if (o !== el && el.contains(o) && ++inside > 1) { seen.delete(el); break; }
    }
    for (const [el, r] of seen) {
      // a link inside a button-like card of the same size: keep the outer one only
      let dup = false;
      for (let p = up(el), i = 0; p && i < 6; p = up(p), i++) { const q = seen.get(p); if (q && q.width * q.height < r.width * r.height * 1.5) { dup = true; break; } }
      if (!dup) out.push({ el, r });
    }
    return out;
  }
  /** Really on top at its middle (not under a dialog or a header). Things off screen count: they get scrolled to. */
  function onTop(p) {
    const x = (Math.max(p.r.left, 0) + Math.min(p.r.right, innerWidth)) / 2, y = (Math.max(p.r.top, 0) + Math.min(p.r.bottom, innerHeight)) / 2;
    if (x <= 0 || y <= 0 || x >= innerWidth || y >= innerHeight) return true;
    const hit = at(x, y);
    if (!hit || hit === p.el) return true;
    for (let e = hit; e; e = up(e)) if (e === p.el) return true;
    for (let e = p.el; e; e = up(e)) if (e === hit) return !['BODY', 'HTML'].includes(hit.tagName);
    return false;
  }
  function score(a, b, dir) {
    const horiz = dir === 'left' || dir === 'right';
    const gap = dir === 'right' ? b.left - a.right : dir === 'left' ? a.left - b.right : dir === 'down' ? b.top - a.bottom : a.top - b.bottom;
    const mid = dir === 'right' ? (b.left + b.right) - (a.left + a.right) : dir === 'left' ? (a.left + a.right) - (b.left + b.right) : dir === 'down' ? (b.top + b.bottom) - (a.top + a.bottom) : (a.top + a.bottom) - (b.top + b.bottom);
    if (mid <= 2 || gap < -Math.min(horiz ? Math.min(a.width, b.width) : Math.min(a.height, b.height), 40)) return Infinity;
    const side = horiz ? Math.max(0, b.top - a.bottom, a.top - b.bottom) : Math.max(0, b.left - a.right, a.left - b.right);
    const off = horiz ? Math.abs((b.top + b.bottom) - (a.top + a.bottom)) / 2 : Math.abs((b.left + b.right) - (a.left + a.right)) / 2;
    if (horiz && side > innerHeight * 0.12) return Infinity; // left and right stay in the row
    return Math.max(0, gap) + side * (horiz ? 6 : 2.2) + off * (horiz ? 0.5 : 0.18);
  }
  function drawRing() {
    if (!spot || !spot.isConnected || isFrame(spot)) { hideRing(); return; }
    const r = spot.getBoundingClientRect();
    if (TOP) ringAt(r); else tellUp({ ring: { x: r.left, y: r.top, w: r.width, h: r.height } });
  }
  function ringAt(r) {
    const u = layer(), pad = 4;
    if (!u.ring.classList.contains('on')) { raise(); u.ring.style.transition = 'none'; requestAnimationFrame(() => { u.ring.style.transition = ''; }); }
    u.ring.style.transform = `translate(${r.left - pad}px, ${r.top - pad}px)`; u.ring.style.width = r.width + pad * 2 + 'px'; u.ring.style.height = r.height + pad * 2 + 'px';
    u.ring.classList.add('on');
  }
  function hideRing() { clearInterval(ringF); if (ui) ui.ring.classList.remove('on'); if (!TOP) tellUp({ ring: null }); }
  function tellUp(d) { tell({ g: 'up', d }); }
  function focusOn(p, dir) {
    spot = p.el; navAt = Date.now();
    clearTimeout(ringT); ringT = setTimeout(hideRing, 9000);
    if (isFrame(spot)) { hideRing(); toFrame(spot, { t: 'key', k: 'enter-frame', dir }); return; }
    const r = p.r, edge = innerHeight * 0.12;
    if (r.top < edge || r.bottom > innerHeight - edge || r.left < 0 || r.right > innerWidth) spot.scrollIntoView({ block: r.height > innerHeight * 0.7 ? 'nearest' : 'center', inline: r.left < 0 || r.right > innerWidth ? 'center' : 'nearest', behavior: 'smooth' });
    if (!editable(spot)) { try { spot.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }
    drawRing();
    clearInterval(ringF); ringF = setInterval(() => { if (spot === p.el && shown(spot)) drawRing(); else clearInterval(ringF); }, 250); // boxes that slide or bounce
    let n = 0; const follow = () => { if (spot === p.el && n++ < 40) { drawRing(); requestAnimationFrame(follow); } else if (spot === p.el) enterSpot(); };
    requestAnimationFrame(follow);
  }
  function enterSpot() { const r = spot.getBoundingClientRect(); px = clamp(r.left + r.width / 2, 0, innerWidth - 1); py = clamp(r.top + r.height / 2, 0, innerHeight - 1); hover(at(px, py), px, py); drawRing(); }
  function startSpot() {
    // where to begin: what already has the focus, else the pointer if it was just used, else the first big thing in the page
    const a = active(), list = picks(0).filter(onTop);
    if (a && a !== document.body && list.some((p) => p.el === a)) return list.find((p) => p.el === a);
    const v = film(), big = covers(v) > 0.55;
    const want = big ? { x: innerWidth / 2, y: innerHeight * 0.88 } : { x: innerWidth * 0.12, y: innerHeight * 0.4 };
    const good = list.filter((p) => big || p.r.width * p.r.height > 1600);
    return (good.length ? good : list).sort((p, q) => dist(p.r, want) - dist(q.r, want))[0] || null;
  }
  const dist = (r, w) => Math.hypot(clamp(w.x, r.left, r.right) - w.x, clamp(w.y, r.top, r.bottom) - w.y);
  function move(dir) {
    navAt = Date.now();
    if (!spot || !spot.isConnected || !shown(spot)) { const s = startSpot(); if (s) focusOn(s, dir); else scrollBy({ top: dir === 'down' ? innerHeight * 0.6 : dir === 'up' ? -innerHeight * 0.6 : 0, left: dir === 'right' ? innerWidth * 0.6 : dir === 'left' ? -innerWidth * 0.6 : 0, behavior: 'smooth' }); return; }
    if (spot.tagName === 'SELECT' && (dir === 'up' || dir === 'down')) { const i = clamp(spot.selectedIndex + (dir === 'down' ? 1 : -1), 0, spot.options.length - 1); if (i !== spot.selectedIndex) { spot.selectedIndex = i; spot.dispatchEvent(new Event('input', { bubbles: true })); spot.dispatchEvent(new Event('change', { bubbles: true })); return; } }
    if (spot.tagName === 'INPUT' && spot.type === 'range' && (dir === 'left' || dir === 'right')) { const s = (+(spot.max || 100) - +(spot.min || 0)) / 20; setValue(spot, String(+spot.value + (dir === 'right' ? s : -s))); spot.dispatchEvent(new Event('change', { bubbles: true })); return; }
    const from = spot.getBoundingClientRect();
    const list = picks(1).filter((p) => p.el !== spot && !spot.contains(p.el) && !p.el.contains(spot)).map((p) => ({ ...p, s: score(from, p.r, dir) })).filter((p) => p.s < Infinity).sort((a, b) => a.s - b.s);
    const next = list.slice(0, 12).find(onTop);
    if (next) { focusOn(next, dir); return; }
    if (!TOP) { hideRing(); tellUp({ edge: dir }); spot = null; return; }
    // nothing that way: scroll on, there may be more
    const box = scroller(spot, dir === 'right' ? 1 : dir === 'left' ? -1 : 0, dir === 'down' ? 1 : dir === 'up' ? -1 : 0);
    box.scrollBy({ top: dir === 'down' ? innerHeight * 0.6 : dir === 'up' ? -innerHeight * 0.6 : 0, left: dir === 'right' ? innerWidth * 0.6 : dir === 'left' ? -innerWidth * 0.6 : 0, behavior: 'smooth' });
    setTimeout(drawRing, 350);
  }
  function pressSpot() {
    if (!spot || !spot.isConnected || !shown(spot)) { const s = startSpot(); if (s) focusOn(s); return; }
    const r = spot.getBoundingClientRect(), x = clamp(r.left + r.width / 2, 0, innerWidth - 1), y = clamp(r.top + r.height / 2, 0, innerHeight - 1), hit = at(x, y);
    let el = spot; for (let e = hit; e; e = up(e)) if (e === spot) { el = hit; break; } // press what is really there, inside the card
    const was = spot;
    px = x; py = y;
    hover(el, x, y); click(el, x, y, !TOP); // only the page itself knows where its pointer is on the screen
    setTimeout(() => { field(); if (spot === was && !was.isConnected) hideRing(); else drawRing(); }, 300);
  }

  // ---- keys ---------------------------------------------------------------------------------------------------
  const KEYS = { up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39], ok: ['Enter', 13], back: ['Escape', 27], enter: ['Enter', 13], esc: ['Escape', 27], space: [' ', 32, 'Space'], tab: ['Tab', 9],
    backspace: ['Backspace', 8], menu: ['ContextMenu', 93], f: ['f', 70, 'KeyF'], c: ['c', 67, 'KeyC'], m: ['m', 77, 'KeyM'] };
  function send(k, target) {
    const d = KEYS[k];
    if (!d) return true;
    const el = target || active() || document.body || document.documentElement;
    const init = { key: d[0], code: d[2] || d[0], keyCode: d[1], which: d[1], bubbles: true, cancelable: true, composed: true, view: window };
    const ok = el.dispatchEvent(new KeyboardEvent('keydown', init));
    if (ok && d[1] === 13) el.dispatchEvent(new KeyboardEvent('keypress', { ...init, charCode: 13 }));
    (el.isConnected ? el : document.body).dispatchEvent(new KeyboardEvent('keyup', init));
    return ok;
  }
  let escAt = 0;
  /** Looks at these parts now; afterwards goes on once the page has stopped moving them: a panel needs half a second to
      slide away, and pressing its ✕ on the way out would bring it back. */
  function settled(els, wait, most) {
    const look = () => document.documentElement.clientWidth + els.map((e) => {
      if (!e || !e.isConnected) return 'gone';
      const r = e.getBoundingClientRect(); let s = [r.left, r.top, r.width, r.height].map(Math.round).join();
      for (let p = e, i = 0; p && i < 25; p = up(p), i++) { const c = getComputedStyle(p); s += c.opacity + c.visibility + c.transform; }
      return s;
    }).join('|');
    const before = look();
    return (then) => {
      const t0 = Date.now(); let last = before;
      const step = () => { const now = look(), same = now === last, ms = Date.now() - t0; last = now; if ((same && (now !== before || ms >= wait)) || ms >= most) then(); else setTimeout(step, 80); };
      setTimeout(step, 80);
    };
  }
  /** The ✕ of a player laid over the page (Prime Video), which Escape does not close. It exists only while its buttons show. */
  const closer = () => all('button,[role=button]').find((b) => { const r = shown(b); return r && (/^(close|exit)( the)?( video| web)? player$/i.test((b.getAttribute('aria-label') || '').trim()) || (r.left < innerWidth * 0.08 && r.top < innerHeight * 0.1 && b.closest('.atvwebplayersdk-player-container'))); });
  /** What lies where, all over the window: tells whether Escape did anything. */
  function lay() { const out = []; for (let y = 1; y < 10; y++) for (let x = 1; x < 14; x++) out.push(at(innerWidth * x / 14, innerHeight * y / 10)); return out; }
  function back() {
    navAt = 0;
    const v = film(), a = active();
    if (editable(a)) { a.blur(); field(); hideRing(); return; }
    if (document.fullscreenElement) { document.exitFullscreen().catch(() => {}); unfill(); return; }
    if (filled) { if (isFrame(filled)) toFrame(filled, { t: 'unfill' }); unfill(); return; }
    // an open dialog or menu closes first
    const pop = all('dialog[open],[role=dialog],[aria-modal="true"],[role=menu],[role=listbox]').filter((d) => { const r = shown(d); return r && r.width * r.height > 8000 && onTop({ el: d, r }); });
    const before = pop.length;
    if (before) {
      const after = settled(pop, 300, 1200);
      send('esc');
      after(() => {
        const still = pop.filter((d) => d.isConnected && shown(d));
        if (!still.length) return;
        const x = still.flatMap((d) => [...d.querySelectorAll('button,[role=button],a')]).find((b) => /^(close|dismiss|cancel|not now|no thanks|×|✕|x)$/i.test((b.getAttribute('aria-label') || b.textContent || '').trim()));
        if (x) x.click(); else leave();
      });
      return;
    }
    if (covers(v) > 0.55) { wake(v); setTimeout(() => { const x = closer(); if (x) { x.click(); hideRing(); spot = null; } else plain(); }, 180); } else plain();
    function plain() {
      // many pages close what is open on Escape without calling it a dialog: see whether that did something
      const url = location.href, pts = [[.5, .5], [.5, .3], [.3, .5], [.7, .5], [.5, .7]].map(([x, y]) => at(innerWidth * x, innerHeight * y)), was = lay(), after = settled(pts, 200, 700), taken = !send('esc'), again = Date.now() - escAt < 1500;
      escAt = Date.now();
      after(() => {
        // a page that says it took the key may just swallow it (JioHotstar's player): then something has to be different, too
        const did = location.href !== url || pts.filter((e) => e && (!e.isConnected || !shown(e))).length >= 3 || (taken && !again && lay().some((e, i) => e !== was[i] && was[i] && (!was[i].isConnected || !shown(was[i]) || !(e && (e.contains(was[i]) || was[i].contains(e))))));
        if (did) { hideRing(); spot = null; } else leave();
      });
    }
    function leave() {
      unfill(); hideRing(); spot = null;
      tell({ g: 'back', can: window.navigation ? navigation.canGoBack : history.length > 1, href: location.href });
    }
  }
  function key(k, c) {
    if (k === 'enter-frame') { spot = null; const from = { left: c.dir === 'right' ? -10 : c.dir === 'left' ? innerWidth + 10 : 0, top: c.dir === 'down' ? -10 : c.dir === 'up' ? innerHeight + 10 : 0 }; const s = picks(0).filter(onTop).sort((p, q) => dist(p.r, { x: from.left || innerWidth / 2, y: from.top || innerHeight / 2 }) - dist(q.r, { x: from.left || innerWidth / 2, y: from.top || innerHeight / 2 }))[0]; if (s) focusOn(s); else tellUp({ edge: c.dir || 'down' }); return; }
    const whole = k !== 'back' && (isFrame(filled) ? filled : all('iframe').find((f) => covers(f) > 0.86 && onTop({ el: f, r: f.getBoundingClientRect() })));
    if (whole) { toFrame(whole, { t: 'key', k }); return; } // a player in a frame, over the whole screen
    if (isFrame(spot) && /^(up|down|left|right|ok|back|enter|del)$/.test(k)) { toFrame(spot, { t: 'key', k }); return; }
    if (k === 'del') { erase(); return; }
    if (cfg.mode === 'tv' || k === 'space' || k === 'tab' || k === 'f' || k === 'c' || k === 'm') { send(k); return; }
    const a = active();
    if (k === 'enter' || (k === 'ok' && editable(a) && (!spot || spot === a) && String(a.value != null ? a.value : a.textContent).length)) { submit(a); return; }
    if (k === 'back') { back(); return; }
    const v = film(), big = covers(v) > 0.55, busy = Date.now() - navAt < 5000;
    if (big && !busy) { // watching: left and right skip, OK plays and pauses, up and down go to the player's own buttons
      if (k === 'left' || k === 'right') { media({ a: 'by', s: k === 'right' ? 10 : -10 }); return; }
      if (k === 'ok') { media({ a: 'toggle' }); return; }
      wake(v);
      spot = null;
      setTimeout(() => move(k), 160);
      return;
    }
    if (big) wake(v);
    if (k === 'ok') pressSpot(); else move(k);
  }
  /** Shows a player's buttons: they hide until the mouse moves over the picture. */
  function wake(v) { const r = v.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height * 0.6; hover(at(x, y), x, y); hover(at(x + 6, y + 6), x + 6, y + 6); }

  // ---- typing -------------------------------------------------------------------------------------------------
  function box() {
    const a = active();
    if (editable(a)) return a;
    if (spot && editable(spot)) { spot.focus(); return spot; }
    const list = all('input,textarea,[contenteditable="true"],[contenteditable=""]').filter((e) => editable(e) && shown(e));
    const s = list.find((e) => /search/i.test([e.type, e.name, e.id, e.placeholder, e.getAttribute('aria-label'), e.getAttribute('role')].join(' '))) || list[0];
    if (s) { const r = s.getBoundingClientRect(); click(s, r.left + r.width / 2, r.top + r.height / 2); s.focus(); }
    return s || null;
  }
  function put(el, text) {
    el.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok && el.value != null) setValue(el, el.value + text);
  }
  function selectAll(el) { if (el.select) el.select(); else { const s = getSelection(), r = document.createRange(); r.selectNodeContents(el); s.removeAllRanges(); s.addRange(r); } }
  /** The whole line as it stands on the phone replaces what is in the box, so corrections made there carry over. */
  function text(v, enter) {
    const f = active();
    if (isFrame(f)) { toFrame(f, { t: 'text', v, enter }); return; }
    const el = box();
    if (!el) { if (cfg.mode === 'tv') { typeKeys(v); if (enter) send('enter'); } else note('Pick a text box first'); return; }
    const now = el.value != null ? el.value : el.textContent;
    if (now !== v) {
      if (v.startsWith(now)) { caretEnd(el); put(el, v.slice(now.length)); }
      else { el.focus(); selectAll(el); if (v) put(el, v); else { try { if (!document.execCommand('delete')) throw 0; } catch (e) { if (el.value != null) setValue(el, ''); } } }
    }
    if (enter) submit(el);
  }
  function typeKeys(v) {
    for (const ch of v) { const el = active() || document.body, o = { key: ch, code: /[a-z]/i.test(ch) ? 'Key' + ch.toUpperCase() : ch === ' ' ? 'Space' : '', keyCode: ch.toUpperCase().charCodeAt(0), which: ch.toUpperCase().charCodeAt(0), bubbles: true, cancelable: true, composed: true }; el.dispatchEvent(new KeyboardEvent('keydown', o)); el.dispatchEvent(new KeyboardEvent('keypress', { ...o, charCode: ch.charCodeAt(0) })); el.dispatchEvent(new KeyboardEvent('keyup', o)); }
  }
  function erase() { const f = active(); if (isFrame(f)) { toFrame(f, { t: 'key', k: 'del' }); return; } const el = editable(f) ? f : null; if (!el) { send('backspace'); return; } try { if (!document.execCommand('delete')) throw 0; } catch (e) { if (el.value) setValue(el, el.value.slice(0, -1)); } }
  function submit(el) {
    if (isFrame(el)) { toFrame(el, { t: 'key', k: 'enter' }); return; }
    const ok = send('enter', el && el !== document.body ? el : null);
    if (ok && el && el.form && el.tagName === 'INPUT') { try { el.form.requestSubmit(); } catch (e) { /* the page refused it */ } }
    setTimeout(field, 300);
  }
  // Tells the phone when a text box is open on screen, so it can offer its keyboard.
  let fieldWas = '';
  function field() {
    const a = active(), on = editable(a);
    const f = on ? { on: true, pw: a.type === 'password', label: (a.getAttribute('aria-label') || a.placeholder || (a.labels && a.labels[0] && a.labels[0].textContent) || a.name || '').trim().slice(0, 40), v: a.type === 'password' ? '' : String(a.value != null ? a.value : a.textContent).slice(0, 200) } : { on: false };
    const s = JSON.stringify(f);
    if (s === fieldWas) return;
    fieldWas = s; tell({ g: 'field', f });
  }
  addEventListener('focusin', () => setTimeout(field, 30), true);
  addEventListener('focusout', () => setTimeout(field, 60), true);

  // ---- the film over the whole screen ----------------------------------------------------------------------------
  const FILL = `[data-glass-fill]{position:fixed!important;inset:0!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;transform:none!important;z-index:2147483646!important;background:#000!important}
    [data-glass-in]{position:absolute!important;inset:0!important;width:100%!important;height:100%!important;min-width:0!important;min-height:0!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;transform:none!important;contain:none!important;clip-path:none!important}
    video[data-glass-in],video[data-glass-fill]{object-fit:contain!important}
    [data-glass-up]{transform:none!important;filter:none!important;perspective:none!important;contain:none!important;will-change:auto!important;clip-path:none!important;backdrop-filter:none!important;container-type:normal!important;content-visibility:visible!important;z-index:2147483646!important;overflow:visible!important}
    html.glass-filled,html.glass-filled body{overflow:hidden!important}`;
  let fillSheet = null, filled = null, marked = [], picture = null, fillAt = 0;
  function mark(el, as) {
    el.setAttribute(as, ''); marked.push(el);
    const r = el.getRootNode(); // a player inside a web component needs the rules in there too
    try { if (!r.adoptedStyleSheets.includes(fillSheet)) r.adoptedStyleSheets = [...r.adoptedStyleSheets, fillSheet]; } catch (e) { /* not a tree that takes them */ }
  }
  function fill(el) {
    el = el || film();
    if (!el) return false;
    unfill();
    if (covers(el) > 0.86) { // it has this page to itself: in a frame, the frame is what has to grow
      if (!TOP) { filled = el; tellUp({ fill: true }); media({ a: 'again' }); }
      return true;
    }
    if (!fillSheet) { fillSheet = new CSSStyleSheet(); fillSheet.replaceSync(FILL); }
    // widen to the player around the picture (its buttons and subtitles): the biggest box still about the picture's size
    let boxEl = el; const v = el.getBoundingClientRect();
    if (!isFrame(el)) for (let p = up(el); p && p !== document.body && p !== document.documentElement; p = up(p)) { const r = p.getBoundingClientRect(); if (r.width <= v.width * 1.12 && r.height <= v.height * 1.2 && r.height > 20) boxEl = p; else if (r.height > 20) break; }
    mark(boxEl, 'data-glass-fill');
    // the picture and every box around it up to the player grow with it: YouTube's has no height of its own
    for (let p = el; p && p !== boxEl; p = up(p)) mark(p, 'data-glass-in');
    for (let p = up(boxEl); p && p !== document.documentElement; p = up(p)) mark(p, 'data-glass-up');
    document.documentElement.classList.add('glass-filled');
    filled = boxEl; picture = el; fillAt = Date.now();
    if (!TOP) tellUp({ fill: true });
    media({ a: 'again' });
    setTimeout(() => dispatchEvent(new Event('resize')), 60); // players measure themselves again
    return true;
  }
  function unfill() {
    if (!filled) return;
    filled = picture = null;
    for (const e of marked.splice(0)) for (const a of ['data-glass-fill', 'data-glass-in', 'data-glass-up']) e.removeAttribute(a);
    document.documentElement.classList.remove('glass-filled');
    if (!TOP) tellUp({ fill: false });
    media({ a: 'again' });
    setTimeout(() => dispatchEvent(new Event('resize')), 60);
  }
  // A film that has been playing with sound for a few seconds in a small box is what you came for: make it big, once.
  let autoDone = new WeakMap();
  function autoFill() {
    if (!cfg.fill || cfg.mode === 'tv' || cfg.music || document.hidden) return;
    const v = film();
    if (filled) { // the next episode may come with a new player, or a new picture in the same one
      if (!filled.isConnected) unfill();
      else if (v && v !== picture && !isFrame(filled) && !v.paused && covers(v) < 0.8 && Date.now() - fillAt > 3000) fill(v);
      return;
    }
    if (!v || v.paused || v.muted || v.volume === 0 || !(v.duration > 90 || v.duration === Infinity) || (TOP && covers(v) > 0.86) || covers(v) < 0.12) return;
    const src = v.currentSrc || 'x';
    if (autoDone.get(v) === src || v.currentTime < 0.5 || document.fullscreenElement) return;
    if (!v.__glassSince) { v.__glassSince = Date.now(); return; }
    if (Date.now() - v.__glassSince < 2500) return;
    autoDone.set(v, src); v.__glassSince = 0;
    if (fill(v)) note('Full screen. Back makes it small again', 2600);
  }

  // ---- video controls: done in the page itself (main.js), this passes them on ----------------------------------------
  function media(c) { document.dispatchEvent(new CustomEvent('glass:do', { detail: JSON.stringify(c) })); }
  document.addEventListener('glass:state', (e) => {
    let s; try { s = JSON.parse(e.detail); } catch (x) { return; }
    if (s.osd) { showSeek(s.osd); return; }
    if (s.menu) { const a = active(), r = a && shown(a); if (r) focusOn({ el: a, r }); return; } // it opened a menu: the arrows go on in there
    if (s.note) { if (TOP) note(s.note); else tell({ g: 'note', text: s.note }); return; }
    if (s.blocked) { tell({ g: 'blocked' }); return; }
    if (s.full) { if (Date.now() - tapAt < 1500) { tapAt = 0; if (filled) unfill(); else fill(); } return; }
    if (s.popup) {
      if (Date.now() - tapAt > 1500) return;
      tapAt = 0;
      if (wanted(String(s.popup))) tell({ g: 'real' }); else tell({ g: 'note', text: 'Pop-up blocked. If you wanted it, use \u201cPress it harder\u201d on the phone' });
      return;
    }
    const v = film();
    s.big = covers(v) > 0.55 || !!filled; s.area = Math.round(covers(v) * 100); s.filled = !!filled;
    tell({ g: 'media', s });
  });
  /** A window worth a real click: the site's own, or a sign-in page. The rest are mostly ads, which stay blocked. */
  function wanted(url) {
    let u; try { u = new URL(url, location.href); } catch (e) { return false; }
    const own = (h) => h.split('.').slice(/\.(co|com|net|org|gov|ac)\.[a-z]{2}$/.test(h) ? -3 : -2).join('.');
    return u.protocol === 'about:' || own(u.hostname) === own(location.hostname) || /(^|[/._-])(o?auth2?|accounts?|sign-?in|log-?in|sso)([/._-]|$)/i.test(u.hostname + u.pathname);
  }
  function showSeek(o) { if (TOP) osd(o.label, o.live ? 'Live' : time(o.t) + ' / ' + time(o.d), o.live ? null : o.t / (o.d || 1)); else tell({ g: 'osd', o }); }

  // ---- Jarvis, small, in the corner -------------------------------------------------------------------------------
  let orb = null, jarT = 0;
  function panel(kind, words) {
    if (!TOP) return;
    if (kind === 'note') { note(words); return; }
    const u = layer(); raise();
    if (!orb && window.Orb) orb = new window.Orb(u.orb, 200, { points: 120, neighbours: 2, state: 'listening' });
    clearTimeout(jarT);
    const hide = (ms) => { jarT = setTimeout(() => { u.jar.classList.remove('on'); setTimeout(() => { if (orb && !u.jar.classList.contains('on')) orb.stop(); u.say.textContent = ''; }, 450); }, ms); };
    if (kind === 'done') { hide(words ? 0 : 2600); return; }
    if (kind === 'close') { hide(0); return; }
    if (orb) { orb.start(); orb.set(kind === 'you' ? 'thinking' : kind === 'state' ? words : 'speaking'); }
    if (kind === 'you') u.say.textContent = '“' + words + '”';
    if (kind === 'jarvis') u.say.textContent = words;
    u.jar.classList.add('on');
    hide(45000);
  }

  // ---- commands -------------------------------------------------------------------------------------------------
  function run(c) {
    if (!c || typeof c !== 'object') return;
    if (c.t === 'ptr') pointer(c);
    else if (c.t === 'key') key(String(c.k), c);
    else if (c.t === 'text') text(String(c.v || ''), !!c.enter);
    else if (c.t === 'type') { const f = active(); if (isFrame(f)) toFrame(f, c); else { const el = box(); if (el) put(el, String(c.text || '')); else if (cfg.mode === 'tv') typeKeys(String(c.text || '')); else note('Pick a text box first'); } }
    else if (c.t === 'media' && c.a === 'fill') { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (filled) { unfill(); note('Small again'); } else if (!fill()) note('No video on this page yet'); }
    else if (c.t === 'unfill') unfill();
    else if (c.t === 'goback') history.back();
    else if (c.t === 'media' || c.t === 'vol') media(c.t === 'vol' ? { a: 'vol', v: c.v } : c);
    else if (c.t === 'panel') panel(c.kind, String(c.text || ''));
    else if (c.t === 'osd') osd(c.l, c.r, c.p);
    else if (c.t === 'seek') showSeek(c.o);
    else if (c.t === 'child') { const w = asked.get(c.q); if (!w) return; asked.delete(c.q); numbers.set(w, c.from); const todo = waiting.get(w); if (todo) { waiting.delete(w); tell({ g: 'to', id: c.from, c: todo }); } }
    else if (c.t === 'up') fromFrame(c.from, c.d || {});
    else if (c.t === 'cfg') { cfg = { ...cfg, ...c.cfg }; media({ a: 'cfg', ...c.cfg }); }
  }
  window.addEventListener('message', (e) => {
    const d = e.data, w = e.source;
    if (!EXT || !d || typeof d !== 'object' || !w) return;
    if (typeof d.glassWho === 'string' && w === window.parent && !TOP) tell({ g: 'me', q: d.glassWho.slice(0, 60) });
    else if (d.glassHere && w !== window && w.parent === window) askFrame(w);
  });
  function fromFrame(number, d) {
    const list = all('iframe,frame'), f = list.find((x) => x.contentWindow && numbers.get(x.contentWindow) === number);
    if (!f) { list.forEach((x) => x.contentWindow && !numbers.has(x.contentWindow) && askFrame(x.contentWindow)); return; }
    const r = f.getBoundingClientRect();
    if ('ring' in d) { if (d.ring) { const q = { left: r.left + f.clientLeft + d.ring.x, top: r.top + f.clientTop + d.ring.y, width: d.ring.w, height: d.ring.h }; if (TOP) ringAt(q); else tellUp({ ring: { x: q.left, y: q.top, w: q.width, h: q.height } }); } else if (TOP) { if (ui) ui.ring.classList.remove('on'); } else tellUp({ ring: null }); }
    if (d.edge) { spot = f; const list = picks(1).filter((p) => p.el !== f).map((p) => ({ ...p, s: score(r, p.r, d.edge) })).filter((p) => p.s < Infinity).sort((a, b) => a.s - b.s).slice(0, 12).find(onTop); if (list) focusOn(list, d.edge); else if (!TOP) tellUp({ edge: d.edge }); }
    if ('fill' in d) { if (d.fill) fill(f); else unfill(); }
  }

  window.__glassRemote = { run, note, osd, panel, back };
  if (EXT) {
    chrome.runtime.onMessage.addListener((m, from, answer) => {
      if (!m || m.g !== 'cmd') return;
      if (m.c && m.c.t === 'where') { if (TOP) answer({ x: px, y: py }); return; } // for a real click (bg.js)
      run(m.c);
    });
    if (!TOP) window.parent.postMessage({ glassHere: 1 }, '*'); // the page around this one asks for the number
    const hi = () => chrome.runtime.sendMessage({ g: 'hi', top: TOP }).then((r) => { if (r && r.cfg) run({ t: 'cfg', cfg: r.cfg }); }).catch(() => {});
    const sight = () => tell({ g: 'sight', hidden: document.hidden });
    hi(); if (TOP) { document.addEventListener('visibilitychange', sight); sight(); }
    addEventListener('pageshow', (e) => { if (e.persisted) { hi(); if (TOP) sight(); media({ a: 'again' }); } }); // Back brought it to life as it was: the volume may have changed
    setInterval(autoFill, 1000);
    if (TOP) addEventListener('pagehide', () => tell({ g: 'media', s: null }));
  }
})();
