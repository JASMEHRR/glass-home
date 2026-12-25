/* Glass Home in a browser (the laptop version): window.GH, the part that Bridge.java plays on the TV.
   Settings live in this browser (localStorage gh.prefs, the same keys as on the TV). Apps are web addresses. With the
   Chrome add-on (laptop/extension) they open in tabs the phone can run; without it they open in a plain new tab, and
   YouTube links and videos from this laptop play inside Glass Home (player.js). */
(function () {
  'use strict';
  if (window.GH) return; // inside the TV app

  // ---- settings ----------------------------------------------------------------------------------
  var store = {};
  try { store = JSON.parse(localStorage.getItem('gh.prefs') || '{}') || {}; } catch (e) { store = {}; }
  function save() { try { localStorage.setItem('gh.prefs', JSON.stringify(store)); } catch (e) { /* private window: this visit only */ } }
  function hex(n) {
    return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(n)), function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join('');
  }
  // This laptop's own key: Ascend knows it only by its hash, once the owner has linked it (tv-routes.ts).
  if (!store['ascend.key'] || store['ascend.key'].length < 32) store['ascend.key'] = hex(24);
  store['ascend.url'] = location.origin;
  if (!store['tv.name']) store['tv.name'] = 'Laptop';
  save();

  // ---- apps --------------------------------------------------------------------------------------
  // Same ids as on the TV where there is one, so Jarvis and the dock's icons know them. mode 'tv': the site is made
  // for a remote and gets the arrow keys as they are; 'web': the add-on moves a highlight around the page.
  var APPS = [
    { id: 'org.smarttube.stable', label: 'YouTube', url: 'https://www.youtube.com/tv', mode: 'tv' },
    { id: 'com.stremio.one', label: 'Stremio', url: 'https://web.stremio.com/', mode: 'web' },
    { id: 'com.netflix.ninja', label: 'Netflix', url: 'https://www.netflix.com/browse', mode: 'web' },
    { id: 'in.startv.hotstar', label: 'JioHotstar', url: 'https://www.hotstar.com/in/home', mode: 'web' },
    { id: 'com.amazon.firebat', label: 'Prime Video', url: 'https://www.primevideo.com/', mode: 'web' },
    { id: 'com.fancode.tv', label: 'FanCode', url: 'https://www.fancode.com/', mode: 'web' },
    { id: 'com.spotify.music', label: 'Spotify', url: 'https://open.spotify.com/', mode: 'web', music: 1 },
    { id: 'app.earthrise.visualizer', label: 'Earthrise', url: 'https://jasmehrr.github.io/earthrise-web/', mode: 'tv', music: 1 },
    { id: 'gh.files', label: 'My videos', screen: 'player' },
    { id: 'local.sendtotv', label: 'Browser', url: 'https://www.google.com/', mode: 'web' },
    { id: 'web.crunchyroll', label: 'Crunchyroll', url: 'https://www.crunchyroll.com/', mode: 'web', off: 1 },
    { id: 'web.sonyliv', label: 'SonyLIV', url: 'https://www.sonyliv.com/', mode: 'web', off: 1 },
    { id: 'web.zee5', label: 'ZEE5', url: 'https://www.zee5.com/', mode: 'web', off: 1 },
    { id: 'web.f1tv', label: 'F1 TV', url: 'https://f1tv.formula1.com/', mode: 'web', off: 1 },
    { id: 'web.appletv', label: 'Apple TV', url: 'https://tv.apple.com/', mode: 'web', off: 1 }
  ];
  function appById(id) { return APPS.filter(function (a) { return a.id === id; })[0] || null; }
  /** Hidden apps: the ones switched off by default, until the list is changed in Home settings. */
  function hidden() {
    return store['apps.hide'] != null ? String(store['apps.hide']).split(',').filter(Boolean)
      : APPS.filter(function (a) { return a.off; }).map(function (a) { return a.id; });
  }

  // ---- the add-on ----------------------------------------------------------------------------------
  // home.js (the add-on's script on this page) and this page talk with window messages. Ext.on says it is there.
  var Ext = { on: false, version: '', front: 'home', app: '', label: '', media: null, tabs: [], display: null, waits: {}, seq: 0 };
  function toExt(m) { window.postMessage({ glassPage: m }, location.origin); }
  function ask(m, ms) {
    if (!Ext.on) return Promise.resolve(null);
    return new Promise(function (done) {
      var id = 'r' + (++Ext.seq);
      m.id = id;
      Ext.waits[id] = done;
      toExt(m);
      setTimeout(function () { if (Ext.waits[id]) { delete Ext.waits[id]; done(null); } }, ms || 6000);
    });
  }
  window.addEventListener('message', function (e) {
    if (e.source !== window || e.origin !== location.origin || !e.data || !e.data.glassExt) return;
    var m = e.data.glassExt;
    if (m.m === 'reply') { var w = Ext.waits[m.id]; delete Ext.waits[m.id]; if (w) w(m.r); return; }
    if (m.m === 'gone') { Ext.on = false; }
    if (m.m === 'hello') { Ext.on = true; Ext.version = m.version || ''; }
    if (m.m === 'hello' || m.m === 'state') {
      ['front', 'app', 'label', 'mode', 'media', 'tabs', 'display', 'full', 'autoTv'].forEach(function (k) { if (k in m) Ext[k] = m[k]; });
    }
    if (window.Laptop) window.Laptop.ext(m);
  });
  toExt({ m: 'hi' });
  document.addEventListener('visibilitychange', function () { if (!Ext.on) toExt({ m: 'hi' }); });

  /** Opens a web address where the phone can run it: a watch tab (add-on), else the player, else a plain new tab.
      o.go: go to this address even when the app is open already (a title, a search), not just back to its tab. */
  function openUrl(o) {
    if (Ext.on) { if (window.Laptop) window.Laptop.leaving(); toExt({ m: 'open', app: o }); return true; }
    if (window.Laptop && window.Laptop.playUrl(o.url)) return true;
    var w = null;
    try { w = window.open(/youtube\.com\/tv/.test(o.url) ? 'https://www.youtube.com/' : o.url, 'glasswatch'); } catch (e) { w = null; }
    if (window.Laptop) window.Laptop.plainTab(w, o);
    return !!w;
  }

  // ---- fetch with a cache (Data.get asks for a max age in seconds) --------------------------------------
  var MEM = {};
  function cached(url, body, age) {
    if (!age) return null;
    var k = url + '|' + (body || ''), hit = MEM[k];
    if (!hit) { try { hit = JSON.parse(localStorage.getItem('gh.c.' + k) || 'null'); } catch (e) { hit = null; } }
    return hit && Date.now() - hit.at < age * 1000 ? hit.t : null;
  }
  function keep(url, body, age, text) {
    if (!age) return;
    var k = url + '|' + (body || ''), v = { at: Date.now(), t: text };
    MEM[k] = v;
    if (text.length > 60000 || body) return; // big lists stay in memory; answers about an account are not written down
    try { localStorage.setItem('gh.c.' + k, JSON.stringify(v)); } catch (e) {
      Object.keys(localStorage).forEach(function (n) { if (n.indexOf('gh.c.') === 0) localStorage.removeItem(n); });
    }
  }

  // ---- Jarvis's voice: Ascend's (the same as on the TV), else this computer's own ----------------------------
  var voice = { audio: null, url: '', n: 0 };
  function voiceEvent(ev) { if (window.UI && window.UI.voice) window.UI.voice(ev); }
  function systemVoice(text, n) {
    if (n !== voice.n) return; // the next answer is already on its way
    if (!window.speechSynthesis) { voiceEvent('done'); return; }
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-GB'; u.rate = 1.05;
    u.onstart = function () { voiceEvent('start'); };
    u.onend = u.onerror = function () { if (n === voice.n) voiceEvent('done'); };
    speechSynthesis.speak(u);
  }
  function stopVoice() {
    voice.n++;
    if (voice.audio) { voice.audio.pause(); voice.audio = null; }
    if (voice.url) { URL.revokeObjectURL(voice.url); voice.url = ''; }
    if (window.speechSynthesis) speechSynthesis.cancel();
    if (Ext.on) toExt({ m: 'hush' });
  }
  function speak(text) {
    stopVoice();
    var n = voice.n;
    var stop = new AbortController(), late = setTimeout(function () { stop.abort(); }, 7000);
    fetch(location.origin + '/api/tv/speak', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: stop.signal,
      body: JSON.stringify({ key: store['ascend.key'], text: String(text).slice(0, 400) }) })
      .then(function (r) { if (!r.ok) throw new Error('voice ' + r.status); return r.blob(); })
      .then(function (b) {
        clearTimeout(late);
        if (n !== voice.n) return;
        voice.url = URL.createObjectURL(b);
        var a = voice.audio = new Audio(voice.url);
        a.onplay = function () { voiceEvent('start'); };
        a.onended = function () { if (n === voice.n) voiceEvent('done'); };
        return a.play().catch(function (e) {
          // Chrome wants one click on the page before it plays sound; the add-on may always play it
          if (!Ext.on || n !== voice.n) throw e;
          return b.arrayBuffer().then(function (buf) {
            var s = '', u8 = new Uint8Array(buf);
            for (var i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192));
            voiceEvent('start');
            return ask({ m: 'say', data: 'data:audio/mpeg;base64,' + btoa(s) }, 40000).then(function () { if (n === voice.n) voiceEvent('done'); });
          });
        });
      })
      .catch(function () { clearTimeout(late); systemVoice(text, n); });
    return true;
  }

  // ---- window.GH -------------------------------------------------------------------------------------
  var stremio = function (type, id, video) {
    return openUrl({ id: 'com.stremio.one', label: 'Stremio', mode: 'web', go: 1,
      url: 'https://web.stremio.com/#/detail/' + encodeURIComponent(type) + '/' + encodeURIComponent(id) + (video ? '/' + encodeURIComponent(video) : type === 'movie' ? '/' + encodeURIComponent(id) : '') });
  };
  function media() { return (window.Laptop ? window.Laptop.nowMedia() : Ext.media) || null; }

  window.GH = {
    kind: 'laptop',
    apps: function () {
      var hide = hidden();
      return JSON.stringify(APPS.filter(function (a) { return hide.indexOf(a.id) < 0; }).map(function (a) { return { id: a.id, label: a.label }; }));
    },
    allApps: function () { var hide = hidden(); return APPS.map(function (a) { return { id: a.id, label: a.label, hidden: hide.indexOf(a.id) >= 0 }; }); },
    icon: function () { return ''; },
    launch: function (id) {
      var a = appById(id);
      if (!a) return false;
      if (a.screen) { if (Ext.on && Ext.front === 'watch') toExt({ m: 'home' }); window.UI.go(a.screen); return true; }
      openUrl({ id: a.id, label: a.label, url: a.url, mode: a.mode, music: a.music || 0 });
      return true;
    },
    openUrl: function (url, label) {
      var a = APPS.filter(function (x) { return x.url && new URL(x.url).hostname.replace(/^www\./, '') === new URL(url).hostname.replace(/^www\./, ''); })[0];
      return openUrl({ go: 1, id: a ? a.id : 'link', label: label || (a ? a.label : new URL(url).hostname.replace(/^www\./, '')), url: url, mode: a ? a.mode : 'web', music: a && a.music || 0 });
    },
    openRaw: openUrl,
    /** OnePieceIt in a tab of its own when the add-on is there: the phone runs it better than a frame. */
    openParty: function () { return Ext.on && openUrl({ id: 'gh.onepiece', label: 'OnePieceIt', url: 'https://onepieceit.vercel.app/tv.html', mode: 'tv' }); },
    openStremio: function (type, id) { return stremio(type, id, ''); },
    openStremioVideo: function (type, id, video) { return stremio(type, id, video); },
    searchIn: function (app, q) {
      q = String(q || '');
      if (app === 'youtube') return openUrl({ id: 'org.smarttube.stable', label: 'YouTube', mode: 'tv', go: 1, url: 'https://www.youtube.com/tv#/search?q=' + encodeURIComponent(q) });
      if (app === 'stremio') return openUrl({ id: 'com.stremio.one', label: 'Stremio', mode: 'web', go: 1, url: 'https://web.stremio.com/#/search?search=' + encodeURIComponent(q) });
      if (app === 'spotify') return openUrl({ id: 'com.spotify.music', label: 'Spotify', mode: 'web', music: 1, go: 1, url: 'https://open.spotify.com/search/' + encodeURIComponent(q.replace(/^(shuffle|search) /, '')) });
      return false;
    },
    settings: function () { window.UI.go('settings'); return true; },
    status: function () { return JSON.stringify({ wifi: navigator.onLine, sleepAt: store['sleep.at'] || '', lastSpeed: store['speed.last'] || '' }); },
    freeMemory: function (id) { window.GH_done(id, true, '{"freedMb":0}'); },
    speedTest: function (id) {
      // a 5 MB file from Ascend's own address would cost it bandwidth: Cloudflare's public speed test instead
      var t0 = performance.now();
      fetch('https://speed.cloudflare.com/__down?bytes=8000000', { cache: 'no-store' }).then(function (r) { return r.arrayBuffer(); }).then(function (b) {
        var mbps = Math.round(b.byteLength * 8 / (performance.now() - t0) / 100) / 10;
        store['speed.last'] = String(mbps); save();
        window.GH_done(id, true, JSON.stringify({ mbps: mbps }));
      }).catch(function (e) { window.GH_done(id, false, String(e)); });
    },
    fetch: function (id, url, body, age) {
      var hit = cached(url, body, age);
      if (hit != null) { setTimeout(function () { window.GH_done(id, true, hit); }, 0); return; }
      fetch(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body } : undefined)
        .then(function (r) { return r.text().then(function (t) { if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + t.slice(0, 120)); return t; }); })
        .then(function (t) { keep(url, body, age, t); window.GH_done(id, true, t); })
        .catch(function (e) { window.GH_done(id, false, String(e && e.message || e)); });
    },
    prefs: function () { return JSON.stringify(store); },
    setPref: function (k, v) { if (v) store[k] = v; else delete store[k]; save(); },
    /** Unlike setPref, keeps an empty value (an empty hidden-apps list means "show them all"). */
    keepPref: function (k, v) { store[k] = String(v); save(); },
    guardOn: function () { return true; },
    sleep: function () { if (window.Laptop) window.Laptop.off(true); return true; },
    sleepTimer: function (m) {
      var at = m > 0 ? String(Date.now() + m * 60000) : '';
      if (at) store['sleep.at'] = at; else delete store['sleep.at'];
      save();
      return at;
    },
    nowPlaying: function () {
      var m = media();
      if (!m) return JSON.stringify({ access: true });
      return JSON.stringify({ access: true, title: m.title, artist: m.artist || '', app: m.app || '', duration: Math.round((m.d || 0) * 1000), position: Math.round((m.t || 0) * 1000), playing: !m.paused });
    },
    playing: function () { var m = media(); return !!m && !m.paused; },
    media: function (a) { if (window.Laptop) window.Laptop.media(a); },
    remote: function (k, text) { if (window.Laptop) window.Laptop.remote(k, text); return true; },
    speak: speak,
    stopSpeaking: stopVoice,
    phone: function () { return JSON.stringify({ url: location.origin + '/tv/', pin: '' }); },
    qr: function (text) {
      try {
        var q = window.qrcode(0, 'M');
        q.addData(String(text)); q.make();
        return q.createDataURL(8, 0);
      } catch (e) { return ''; }
    },
    front: function () { return Ext.on ? Ext.front === 'home' : !document.hidden; },
    showMe: function () { if (Ext.on) toExt({ m: 'home' }); },
    panel: function (kind, text) { if (!Ext.on || Ext.front !== 'watch') return false; toExt({ m: 'panel', kind: kind, text: text }); return true; },
    installed: function () { return '[]'; },
    uninstall: function () {},
    apkPage: function () { return ''; },
    bundled: function () { return '[]'; },
    tvState: function () { return ''; },
    jarvisLog: function () {},
    takeHeard: function () { return ''; },
    wifiStatus: function () { return JSON.stringify({ connected: navigator.onLine }); },
    wifiScan: function () { return '[]'; },
    wifiAdd: function () { return false; }
  };
  window.GH.ext = Ext;
  window.GH.toExt = toExt;
  window.GH.askExt = ask;
  window.GH.appById = appById;
})();
