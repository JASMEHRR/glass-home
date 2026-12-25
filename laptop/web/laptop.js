/* What only the laptop version of Glass Home does: the start panel, the phone's commands (pointer, volume, seeking,
   links), the link itself (this laptop signs itself up when Ascend is signed in here), black screen, and its own
   tiles and settings. Loaded before app.js, which calls Laptop.start(kit) once its screens exist. */
(function () {
  'use strict';
  var GH = window.GH, Ext = GH.ext, L = window.Laptop = {}, kit = null, host = null, full = {}, opts = null;
  var $ = function (id) { return document.getElementById(id); };
  var prefs = function () { return JSON.parse(GH.prefs()); };
  var vol = +(prefs().volume || 100), muted = false, isOff = false, phones = 0, plain = null;
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function player() { return (window.GHScreens || {}).player; }
  function watching() { return Ext.on && Ext.front === 'watch'; }
  function playerOn() { return kit && !watching() && kit.top() === 'player' && player().playing(); }
  function isFull() { return Ext.on && Ext.full || !!document.fullscreenElement || (window.innerHeight >= screen.height - 2 && window.innerWidth >= screen.width - 2); }

  // ---- state for the phone ---------------------------------------------------------------------------------
  function mediaNow() {
    var m = L.nowMedia();
    if (!m) return null;
    return { at: m.at || Date.now(), title: m.title || '', artist: m.artist || '', app: m.app || '', t: m.t || 0, d: m.d || 0, live: !!m.live, behind: m.behind || 0, paused: !!m.paused, rate: m.rate || 1, ad: m.ad || 0, cc: !!m.cc,
      skip: m.skip || '', next: !!m.next, prev: !!m.prev, video: m.video !== false, art: /^https:/.test(m.art || '') ? m.art : '', filled: !!m.filled, big: !!m.big };
  }
  L.state = function () {
    return { now: Date.now(), ext: Ext.on, extV: Ext.version || '', front: watching() ? 'watch' : kit ? kit.top() : 'home', app: watching() ? Ext.label : '', appId: watching() ? Ext.app : '', mode: watching() ? Ext.mode || 'web' : '', media: mediaNow(), vol: vol, muted: muted, off: isOff,
      tabs: Ext.tabs || [], field: watching() ? Ext.field || null : null, tvOut: Ext.display && Ext.display.tv ? Ext.display.name + ' ' + Ext.display.w + 'x' + Ext.display.h : '', full: isFull(), batt: batt,
      set: { fill: fillPref, autoTv: autoTv, voice: prefs().voice !== 'off' }, hidden: GH.allApps().filter(function (a) { return a.hidden; }).map(function (a) { return a.id; }) };
  };
  /** The parts that hardly ever change: sent with the full state only (app.js, every minute and on changes). */
  L.more = function () { return { all: GH.allApps().map(function (a) { return { id: a.id, label: a.label }; }) }; };
  // The direct link gets every change at once. Firestore gets the ones worth writing down: what is playing, not
  // each second of it (the phone counts those itself).
  var wrote = '', wroteAt = 0, writeT = 0, writeAt = 0;
  function gist(s) {
    var m = s.media, b = s.batt;
    return JSON.stringify([s.front, s.app, s.vol, s.muted, s.off, s.ext, s.tabs, s.field, s.full, s.tvOut, b && [b.on, b.p <= 30 && Math.ceil(b.p / 5)], m && [m.title, m.paused, m.skip, m.next, m.cc, m.rate, m.live, m.d, !!m.ad]]);
  }
  function tellPhone() {
    if (!kit) return;
    var s = L.state(), m = s.media;
    if (host) host.state(s);
    var due = gist(s) !== wrote ? 250 : m && !m.paused && !phones ? Math.max(1000, 20000 - (Date.now() - wroteAt)) : 0;
    if (!due) { clearTimeout(writeT); writeT = 0; return; }
    if (document.hidden && Date.now() - wroteAt > 900 && (due === 250 || (writeT && Date.now() >= writeAt))) { write(); return; } // hidden: do not count on a timer
    // One on its way stays on its way and takes the newest state along. Starting over with every change would put it
    // off for good: behind a site this page is hidden, its timers run once a second, and so do the news of a film.
    if (writeT && writeAt <= Date.now() + due) return;
    clearTimeout(writeT); writeAt = Date.now() + due; writeT = setTimeout(write, due);
  }
  function write() {
    var now = L.state();
    clearTimeout(writeT); writeT = 0; wrote = gist(now); wroteAt = Date.now();
    if (window.Relay) { L.quiet = true; Relay.push(now); L.quiet = false; }
  }

  // ---- battery: a socket next to a hotel TV is rare --------------------------------------------------------------
  var batt = null;
  /** A line on whatever is on the TV now: Glass Home, or the site over it. */
  function note(text) { if (watching()) GH.toExt({ m: 'panel', kind: 'note', text: text }); else if (kit) kit.toast(text, 6000); }
  if (navigator.getBattery) navigator.getBattery().then(function (b) {
    function now() {
      var was = batt;
      batt = { p: Math.round(b.level * 100), on: b.charging };
      if (!batt.on && batt.p <= 15 && was && (was.on || was.p > 15 || (was.p > 7 && batt.p <= 7))) note('The laptop is at ' + batt.p + '%. Plug it in.');
      tellPhone();
    }
    b.addEventListener('levelchange', now); b.addEventListener('chargingchange', now); now();
  }).catch(function () { /* a computer without one */ });

  // ---- the add-on speaking (bridge.js keeps Ext up to date) ------------------------------------------------------
  L.ext = function (m) {
    if (m.vol != null) { vol = m.vol; GH.setPref('volume', String(vol)); }
    if (m.muted != null) muted = !!m.muted;
    if ('field' in m) Ext.field = m.field;
    if (!kit) return; // the screens are not there yet: start() reads all of this
    if (m.m === 'plugged') kit.toast('TV connected: Glass Home moved to it');
    if (m.m === 'hello') {
      fetch('version.json', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (v) { Ext.old = v.addon && v.addon !== Ext.version ? v.addon : ''; if (Ext.old) kit.toast('A newer add-on is out: Command Center, Add-on', 6000); }).catch(function () { /* offline */ });
    }
    if (m.m === 'hello') { fillPref = m.fill !== false; autoTv = !!m.autoTv; paintStart(); kit.pushAll(); if (kit.top() === 'settings') kit.S.settings.render(); }
    if ((m.m === 'hello' || 'front' in m) && kit.top() === 'command') { kit.status(); kit.S.command.render(); }
    tellPhone();
  };
  var fillPref = true, autoTv = false;

  // ---- volume, black screen -------------------------------------------------------------------------------------------
  function osd(label, value, part) {
    var o = $('lapOsd');
    o.querySelector('b').textContent = label;
    o.querySelector('span').textContent = value;
    o.querySelector('u').style.width = Math.round(part * 100) + '%';
    o.classList.add('show');
    clearTimeout(osd.t); osd.t = setTimeout(function () { o.classList.remove('show'); }, 1600);
  }
  function setVol(v, by) {
    if (Ext.on) { GH.toExt({ m: 'cmd', c: by ? { t: 'vol', by: by } : { t: 'vol', v: v } }); }
    vol = clamp(Math.round(by ? vol + by : v), 0, 100); muted = false;
    GH.setPref('volume', String(vol));
    player().volume(vol, muted);
    if (!watching()) osd('Volume', String(vol), vol / 100);
    tellPhone();
  }
  function mute() {
    if (Ext.on) GH.toExt({ m: 'cmd', c: { t: 'key', k: 'mute' } });
    muted = !muted;
    player().volume(vol, muted);
    if (!watching()) osd(muted ? 'Muted' : 'Volume', muted ? '' : String(vol), muted ? 0 : vol / 100);
    tellPhone();
  }
  L.volume = function () { return { v: vol, muted: muted }; };
  L.off = function (on) {
    if (on === isOff) return;
    isOff = on;
    $('lapOff').classList.toggle('on', on);
    if (on) { L.media('pause'); if (watching()) GH.toExt({ m: 'home' }); GH.setPref('sleep.at', ''); if (lock) lock.release().catch(function () {}); }
    else awake();
    if (Ext.on) GH.toExt({ m: 'awake', on: !on });
    tellPhone();
  };

  // ---- the screen stays on ----------------------------------------------------------------------------------------------
  var lock = null;
  function awake() {
    if (!navigator.wakeLock || document.hidden || isOff) return;
    navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { if (lock === l) lock = null; }); }).catch(function () { /* on battery saver: the add-on keeps it on */ });
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) awake(); });

  // ---- commands ------------------------------------------------------------------------------------------------------------
  L.media = function (a) {
    var map = { play_pause: { a: 'toggle' }, play: { a: 'play' }, pause: { a: 'pause' }, next: { a: 'next' }, previous: { a: 'previous' }, rewind: { a: 'by', s: -10 }, fast_forward: { a: 'by', s: 10 } };
    var c = typeof a === 'string' ? map[a] : a;
    if (!c) return;
    c = Object.assign({ t: 'media' }, c);
    if (playerOn()) player().media(c); else if (Ext.on) GH.toExt({ m: 'cmd', c: c });
  };
  L.remote = function (k, text) {
    if (isOff) { L.off(false); if (/^power/.test(k) || k === 'ok') return; }
    if (k === 'power' || k === 'power_off') { L.off(true); return; }
    if (k === 'volup' || k === 'voldown') { setVol(0, k === 'volup' ? 5 : -5); return; }
    if (k === 'mute') { mute(); return; }
    if (watching()) {
      if (k === 'menu') { GH.toExt({ m: 'home' }); setTimeout(function () { window.UI.go('command'); }, 150); return; }
      GH.toExt({ m: 'cmd', c: k === 'type' ? { t: 'type', text: text } : { t: 'key', k: k } });
      return;
    }
    if (plain && k === 'home') { closePlain(); return; }
    if (k === 'home') window.UI.home();
    else if (k === 'back') window.UI.back();
    else if (k === 'type') window.UI.heard(text);
    else window.UI.key(k);
  };
  /** Commands only the laptop has. They come from the phone page (Firestore or the direct link) and from Jarvis. */
  L.cmd = function (c) {
    if (!c || typeof c !== 'object') return;
    if (c.t === 'rtc') { if (host) host.offer(c); return; }
    if (isOff) L.off(false);
    if (c.t === 'vol') setVol(+c.v || 0, +c.by || 0);
    else if (c.t === 'media') {
      if (c.a === 'fill' && !watching()) { L.full(); return; }
      L.media(c);
    } else if (c.t === 'ptr' || c.t === 'text') {
      if (watching()) GH.toExt({ m: 'cmd', c: c });
      else if (c.t === 'ptr') window.__glassRemote.run(c.a === 'real' ? { t: 'ptr', a: 'tap' } : c);
      else if (c.enter && c.v) window.UI.heard(String(c.v).slice(0, 300)); // typed on Home: Jarvis takes it
    } else if (c.t === 'press') { if (watching()) GH.toExt({ m: 'cmd', c: { t: 'key', k: String(c.k) } }); }
    else if (c.t === 'open') { openLink(String(c.url || '')); }
    else if (c.t === 'search') { GH.searchIn(c.app === 'stremio' ? 'stremio' : 'youtube', String(c.q || '').slice(0, 200)); }
    else if (c.t === 'tab') { if (Ext.on) GH.toExt({ m: 'cmd', c: { t: 'tab', a: c.a === 'close' ? 'close' : 'focus', id: +c.id || 0 } }); }
    else if (c.t === 'full') L.full();
    else if (c.t === 'tv') { if (Ext.on) GH.toExt({ m: 'tv' }); }
    else if (c.t === 'go') { if (watching()) GH.toExt({ m: 'home' }); window.UI.go(String(c.name), c.arg); }
    else if (c.t === 'key') L.remote(String(c.k), '');
    else if (c.t === 'setting' && /^(tv\.name|voice|fill|autoTv|apps\.hide)$/.test(c.key)) setting(c.key, String(c.value == null ? '' : c.value).slice(0, 400));
  };
  function setting(k, v) {
    if (k === 'fill' || k === 'autoTv') { if (k === 'fill') fillPref = v === 'on'; else autoTv = v === 'on'; var m = { m: 'set' }; m[k] = v === 'on'; GH.toExt(m); }
    else if (k === 'apps.hide') { GH.keepPref(k, v); kit.S.home.build(); }
    else { GH.setPref(k, v || (k === 'tv.name' ? 'Laptop' : '')); }
    kit.loadPrefs(); kit.pushAll();
    if (kit.top() === 'settings') kit.S.settings.render();
  }

  /** A link sent from the phone. A YouTube video opens on YouTube's normal page, made full screen: its TV version
      asks who is watching first and then forgets the link. */
  function youtubeId(url) {
    var u; try { u = new URL(url); } catch (e) { return null; }
    var h = u.hostname.replace(/^(www|m|music)\./, ''), id = '';
    if (h === 'youtu.be') id = u.pathname.slice(1);
    else if (h === 'youtube.com' || h === 'youtube-nocookie.com') { var p = u.pathname.split('/'); id = u.searchParams.get('v') || (/^(shorts|live|embed|v)$/.test(p[1]) ? p[2] : ''); }
    if (!/^[\w-]{11}$/.test(id || '')) return null;
    var t = String(u.searchParams.get('t') || u.searchParams.get('start') || '').match(/^(?:(\d+)h)?(?:(\d+)m)?(\d+)?s?$/);
    return { id: id, t: t ? (+t[1] || 0) * 3600 + (+t[2] || 0) * 60 + (+t[3] || 0) : 0 };
  }
  function openLink(text) {
    var m = text.match(/https?:\/\/[^\s"'<>]+/i) || (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(text.trim()) ? ['https://' + text.trim()] : null);
    if (!m) { kit.toast('That was not a link'); return; }
    var y = youtubeId(m[0]);
    if (y && Ext.on) { GH.openRaw({ id: 'youtube.video', label: 'YouTube', mode: 'web', go: 1, url: 'https://www.youtube.com/watch?v=' + y.id + (y.t ? '&t=' + y.t + 's' : '') }); return; }
    try { GH.openUrl(m[0]); } catch (e) { kit.toast('Could not open that link'); }
  }
  /** Without the add-on: what Glass Home can play by itself. */
  L.playUrl = function (url) {
    var y = youtubeId(url);
    if (y) { window.UI.go('player', { yt: y.id, t: y.t }); return true; }
    if (/\.(mp4|m4v|webm|mkv|mov|ogv|m3u8)(\?|#|$)/i.test(url)) { window.UI.go('player', { url: url }); return true; }
    return false;
  };
  L.plainTab = function (w, o) {
    if (!w) { kit.toast('Chrome blocked the new tab. Allow pop-ups for this page once (right end of the address bar), or add the Glass Home add-on: Command Center, Add-on.', 9000); return; }
    plain = w;
    kit.toast(o.label + ' is open in a new tab. The phone can only close it (Home): the add-on gives it full control.', 7000);
  };
  function closePlain() { try { plain.close(); } catch (e) { /* closed already */ } plain = null; }
  L.playerMedia = function () { return player() ? player().state() : null; };
  /** What the phone's buttons are about: the picture in front, else what still plays in a tab. */
  L.nowMedia = function () { return playerOn() ? L.playerMedia() : Ext.media || L.playerMedia(); };
  /** A site is about to cover Glass Home: its own player must not go on behind it. */
  L.leaving = function () { if (playerOn()) player().media({ a: 'pause' }); };
  L.changed = tellPhone;
  L.full = function () {
    if (Ext.on) { GH.toExt({ m: 'full' }); return; }
    if (document.fullscreenElement) { document.exitFullscreen(); return; }
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(function () { kit.toast('Press F on the laptop, or click once: Chrome wants that for full screen'); });
  };

  // ---- the phone link -----------------------------------------------------------------------------------------------------------
  /** Anything but the power button also lights a black screen up again. */
  function fromPhone(c) { if (isOff && c.t !== 'rtc' && c.t !== 'key' && c.t !== 'setting') L.off(false); window.UI.cmd(c); }
  L.link = function (o) {
    opts = o; o.app = 'gh-tv'; // its own sign-in: Ascend in this browser stays signed in as you
    o.onCmd = fromPhone;
    if (!host && window.Link) {
      Link.awake();
      host = Link.host({ reply: function (a) { a.at = Date.now(); Relay.push({ rtc: a }); }, onCmd: fromPhone, hello: function () { return Object.assign({}, full, L.state()); },
        onUp: function (n) { phones = n; paintStart(); if (kit.top() === 'command') kit.S.command.render(); } });
      Relay.onPush = function (s) { if (!s.rtc) { Object.assign(full, s); if (!L.quiet) host.state(s); } };
    }
    (prefs()['linked'] ? Promise.resolve(true) : Relay.selfPair(o.url, o.key)).then(function () { Relay.start(o); });
  };
  var tried = false;
  L.linkChanged = function () {
    if (Relay.state === 'paired') { if (!prefs()['linked']) GH.setPref('linked', '1'); }
    if (Relay.state === 'pair') {
      GH.setPref('linked', '');
      if (!tried) { tried = true; Relay.selfPair(opts.url, opts.key).then(function (ok) { if (ok) Relay.start(opts); }); } // Ascend may be signed in after all
    }
    paintStart();
  };
  function linkText() { return !window.Relay || Relay.state === 'off' ? 'Off' : Relay.state === 'paired' ? (phones ? 'Phone connected' : 'Linked') : Relay.state === 'pair' ? 'Code ' + Relay.code : navigator.onLine ? 'Connecting' : 'No internet'; }

  // ---- start panel --------------------------------------------------------------------------------------------------------------------
  // Chrome wants one click or key before a page may fill the screen and make sound, so it starts with a button.
  var started = false, selfAt = 0;
  function paintStart() {
    if (!$('lapStart')) return;
    var pair = window.Relay && Relay.state === 'pair', on = window.Relay && Relay.state === 'paired';
    $('stPhone').className = on ? 'ok' : pair ? 'todo' : '';
    $('stPhone').querySelector('span').textContent = on ? (phones ? 'Connected to your phone right now.' : 'Linked. On your phone open Ascend\u2019s TV page and pick \u201c' + prefs()['tv.name'] + '\u201d.')
      : pair ? 'Scan the code with your phone to link it.' : navigator.onLine ? 'Linking to your Ascend account\u2026' : 'No internet yet. Join the Wi-Fi on this laptop.';
    $('stAddon').className = Ext.on ? 'ok' : 'todo';
    $('stAddon').querySelector('span').innerHTML = Ext.on ? 'On. Your phone can run any site Glass Home opens.' : 'Not added yet: YouTube links and your own videos play, but Netflix, Stremio and the rest need it. <a href="setup.html">Add it (1 minute)</a>';
    var q = $('stQr');
    q.hidden = !pair;
    if (pair && q.getAttribute('data-c') !== Relay.code) { q.setAttribute('data-c', Relay.code); q.querySelector('img').src = GH.qr(location.origin + '/tv/?pair=' + Relay.code); q.querySelector('b').textContent = Relay.code; }
  }
  function begin(quietly) {
    if (started) return;
    started = true; if (quietly) selfAt = Date.now();
    $('lapStart').classList.remove('on');
    awake();
    if (!quietly && !isFull()) { if (Ext.on) GH.toExt({ m: 'tv' }); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(function () { /* stays in the window */ }); }
    kit.resetIdle();
    tellPhone();
  }
  L.begin = begin;

  // ---- one Glass Home at a time -----------------------------------------------------------------------------------------------------------
  function single() {
    if (!navigator.locks) return;
    navigator.locks.request('glass-home', { steal: true }, function () { return new Promise(function () {}); }).catch(function () {
      // opened again in another tab or window: that one has the phone now
      $('lapElse').classList.add('on');
      if (window.Relay && Relay.stop) Relay.stop();
    });
  }

  // ---- tiles and settings that differ from the TV --------------------------------------------------------------------------------------------
  L.start = function (k) {
    kit = k;
    var S = kit.S, I = kit.I, ico = kit.ico;
    var speaker = '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/><path d="M19 6a9 9 0 0 1 0 12"/>', screenI = '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>', fullI = '<path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/>',
      phoneI = '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>', plug = '<path d="M20 7h-3a2 2 0 0 1-2-2V4a2 2 0 1 0-4 0v1a2 2 0 0 1-2 2H6a1 1 0 0 0-1 1v3a2 2 0 0 1-2 2 2 2 0 1 0 0 4 2 2 0 0 1 2 2v1a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1Z"/>';
    var C = S.command, tv = C.defs;
    C.defs = function () {
      var was = tv(), by = function (t) { return was.filter(function (d) { return d.t === t; })[0]; };
      return [
        { t: 'Phone', s: linkText(), i: ico(phoneI, 44, '#1d7cf2'), a: function () { window.UI.go('jarvis'); } },
        { t: 'Volume', s: muted ? 'Muted' : 'OK mutes', bar: muted ? 0 : vol, i: ico(speaker, 44), a: function () { mute(); C.render(); } },
        { t: 'Full screen', s: isFull() ? 'On' : 'Off', i: ico(fullI, 44), a: function () { L.full(); setTimeout(C.render, 700); } },
        { t: 'TV', s: Ext.display && Ext.display.tv ? Ext.display.name : Ext.on ? 'Not plugged in' : 'Needs the add-on', i: ico(screenI, 44, '#5eead4'), a: function () { if (Ext.display && Ext.display.tv) GH.toExt({ m: 'tv' }); else kit.toast(Ext.on ? 'Plug the TV in by HDMI and Glass Home moves to it' : 'With the add-on Glass Home moves to the TV by itself'); } },
        by('Speed test'), by('Sleep Timer'), by('Ambient Mode'),
        { t: 'Screen off', s: 'Black, paused', i: ico(I.power, 44, '#ef4444'), a: function () { L.off(true); } }
      ];
    };
    C.squares[1] = { label: 'Apps', i: ico(I.grid, 46), a: function () { S.settings.sec = 4; window.UI.go('settings'); } };
    C.squares[2] = { label: 'Add-on', i: ico(plug, 46), a: function () { if (Ext.on && !Ext.old) kit.toast('The add-on is on (version ' + Ext.version + ')'); else location.href = 'setup.html'; } };

    var secs = S.settings.sections, find = function (n) { return secs.filter(function (s) { return s.name === n; })[0]; };
    var onOff = function (v) { return v ? 'On' : 'Off'; };
    var saver = find('Screensaver'), saverRows = saver.rows;
    saver.rows = function () { return saverRows().map(function (r) { if (r.b === 'Turn the TV off after') { r.b = 'Black screen after'; r.s = 'More time idle on the screensaver'; } return r; }); };
    find('Jarvis').rows = function () {
      var v = kit.cyc('voice', ['on', 'off'], ['On', 'Off'], 'on');
      return [{ lbl: 'VOICE' }, { b: 'Spoken replies', s: 'Jarvis answers out loud', val: v.val, a: v.a },
        { lbl: 'PHONE' }, { b: 'Talk from your phone', s: location.host + '/tv', val: linkText(), a: function () { window.UI.go('jarvis'); } }];
    };
    find('Apps').rows = function () {
      return [{ lbl: 'ON THE DOCK' }].concat(GH.allApps().map(function (app) {
        return { b: app.label, val: app.hidden ? 'Hidden' : 'Shown', a: function () {
          setting('apps.hide', GH.allApps().filter(function (x) { return x.id === app.id ? !x.hidden : x.hidden; }).map(function (x) { return x.id; }).join(','));
        } };
      }));
    };
    find('About').rows = function () { return [{ lbl: 'GLASS HOME' }, { b: 'Made for JasMehr', s: 'The laptop version: any TV with HDMI, your phone as the remote', val: '' }, { b: 'Credits', s: 'dumbtv (MIT), tvOS Launcher (Apache-2.0), halo-tv (MIT), qrcode-generator (MIT), photo by Takayuki Suzuki (CC BY-SA 2.0)', val: '' }]; };
    secs.splice(5, 0, { name: 'This laptop', icon: screenI, rows: function () {
      return [{ lbl: 'ADD-ON' },
        { b: 'Glass Home add-on', s: Ext.on ? 'Your phone runs every site Glass Home opens' : 'Lets your phone run Netflix, Stremio, YouTube and any site', val: Ext.old ? 'Update it' : Ext.on ? 'On' : 'Add it', a: function () { if (!Ext.on || Ext.old) location.href = 'setup.html'; } },
        { b: 'Videos fill the screen', s: 'A video that starts small is made big by itself', val: Ext.on ? onOff(fillPref) : 'Needs the add-on', a: function () { if (Ext.on) setting('fill', fillPref ? 'off' : 'on'); } },
        { b: 'Open when a TV is plugged in', s: 'Glass Home comes up on the TV by itself (Chrome must be running)', val: Ext.on ? onOff(autoTv) : 'Needs the add-on', a: function () { if (Ext.on) setting('autoTv', autoTv ? 'off' : 'on'); } },
        { lbl: 'THIS SCREEN' },
        { b: 'Full screen', s: 'Also the F key on the laptop', val: onOff(isFull()), a: function () { L.full(); setTimeout(function () { S.settings.render(); }, 700); } },
        { b: 'Name on the phone', s: 'Change it on the phone page, Setup', val: prefs()['tv.name'] }];
    } });

    // leftovers of a click by the phone or mouse outside the stage
    $('lapStart').addEventListener('click', function (e) { if (!e.target.closest('a')) begin(); });
    $('lapOff').addEventListener('click', function () { L.off(false); });
    $('lapElse').addEventListener('click', function () { location.reload(); });
    document.addEventListener('keydown', function (e) {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (isOff) { e.stopImmediatePropagation(); e.preventDefault(); L.off(false); return; }
      if (Date.now() - selfAt < 1200) { e.stopImmediatePropagation(); e.preventDefault(); return; } // it just started by itself: this key was meant for Start
      if (!started) { if (e.key === 'Tab' || /^(Shift|Control|Alt|Meta|F\d+|Escape)$/.test(e.key)) return; e.stopImmediatePropagation(); e.preventDefault(); begin(); return; }
      if (e.key === 'f' || e.key === 'F') { e.stopImmediatePropagation(); L.full(); }
    }, true);
    document.addEventListener('dblclick', function (e) { if (started && e.isTrusted && e.target.closest('#stage') && kit.top() === 'home' && !e.target.closest('button,.dock')) L.full(); });
    document.addEventListener('fullscreenchange', function () { tellPhone(); });
    addEventListener('online', function () { if (opts && Relay.state !== 'paired') Relay.start(opts); paintStart(); });
    addEventListener('offline', paintStart);

    setInterval(function () { var at = +(prefs()['sleep.at'] || 0); if (at && Date.now() > at) { GH.setPref('sleep.at', ''); L.off(true); } }, 5000);
    player().init(kit, L);
    single();
    paintStart();
    // opened by the add-on's button on the TV: it is full screen already, nothing to press
    var q = new URLSearchParams(location.search);
    if (q.get('tv') === '1') setTimeout(function () { if (Ext.on) begin(true); }, 900);
    if (q.get('addon') === '1') setTimeout(function () { kit.toast('The add-on is on. Press Start.'); }, 800);
    setTimeout(function () { if (Ext.on && isFull() && !started) begin(true); }, 1500);
    if (location.search) history.replaceState(null, '', location.pathname);
  };
})();
