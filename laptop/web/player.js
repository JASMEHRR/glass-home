/* Glass Home's own player, on the laptop: videos from a folder on this laptop (they never leave it), and YouTube links
   or video addresses when the add-on is not there. The phone runs it like any other: play, seek, volume, subtitles. */
(function () {
  'use strict';
  var kit = null, L = null, P = { idx: 0, items: [], view: 'list' };
  var $ = function (id) { return document.getElementById(id); };
  var now = null; // {kind: 'file'|'url'|'yt', title, el or yt, key}
  var VIDEO = /\.(mp4|m4v|webm|mkv|mov|avi|ogv|ts)$/i, SUBS = /\.(srt|vtt)$/i;
  function esc(s) { return kit.esc(s); }
  function clean(n) { return n.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/[._]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function time(s) { s = Math.max(0, Math.floor(s || 0)); var h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = s % 60; return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (x < 10 ? '0' : '') + x; }

  // ---- the folder: remembered by the browser (IndexedDB keeps the permission handle, not the videos) ---------
  function idb(mode, fn) {
    return new Promise(function (ok, no) {
      var r = indexedDB.open('glass-home', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
      r.onerror = function () { no(r.error); };
      r.onsuccess = function () { var t = r.result.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = function () { r.result.close(); ok(q && q.result); }; t.onerror = function () { no(t.error); }; };
    });
  }
  var folder = null, state = 'none'; // none | ask | open
  function remember(h) { return idb('readwrite', function (s) { return s.put(h, 'folder'); }).catch(function () { /* this visit only */ }); }
  function recall() {
    return idb('readonly', function (s) { return s.get('folder'); }).then(function (h) {
      if (!h) return;
      folder = h; state = 'ask';
      return h.queryPermission({ mode: 'read' }).then(function (p) { if (p === 'granted') return scan(); });
    }).catch(function () { folder = null; state = 'none'; });
  }
  function scan() {
    state = 'open';
    var vids = [], subs = {};
    function walk(dir, path, depth) {
      return (async function () {
        for await (var e of dir.values()) {
          if (vids.length > 600) return;
          if (e.kind === 'directory') { if (depth < 3 && !/^[.$]/.test(e.name)) { try { await walk(e, path + e.name + '/', depth + 1); } catch (x) { /* a folder we may not read */ } } }
          else if (VIDEO.test(e.name)) vids.push({ h: e, name: e.name, path: path });
          else if (SUBS.test(e.name)) subs[(path + e.name).replace(SUBS, '').toLowerCase()] = e;
        }
      })();
    }
    return walk(folder, '', 0).then(function () {
      vids.sort(function (a, b) { return (a.path + a.name).localeCompare(b.path + b.name, undefined, { numeric: true, sensitivity: 'base' }); });
      P.items = vids.map(function (v) {
        var base = (v.path + v.name).replace(VIDEO, '').toLowerCase(), s = Object.keys(subs).filter(function (k) { return k === base || k.indexOf(base + '.') === 0; });
        return { title: clean(v.name), sub: v.path ? v.path.replace(/\/$/, '') : folder.name, h: v.h, key: v.path + v.name, subs: s.map(function (k) { return subs[k]; }) };
      });
      P.render();
    }).catch(function () { state = 'ask'; P.render(); });
  }
  function choose() {
    if (!window.showDirectoryPicker) { pickFiles(); return; }
    window.showDirectoryPicker({ id: 'glass-videos', startIn: 'videos' }).then(function (h) { folder = h; remember(h); return scan(); })
      .catch(function (e) { if (e && e.name === 'SecurityError') kit.toast('Press OK or click here on the laptop itself: Chrome only opens a folder for a real key press', 6000); });
  }
  function reopen() {
    folder.requestPermission({ mode: 'read' }).then(function (p) { if (p === 'granted') return scan(); }).catch(function () { kit.toast('Press OK or click here on the laptop itself, once', 6000); });
  }
  function pickFiles() {
    var i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = 'video/*,.mkv,.srt,.vtt';
    i.onchange = function () { take(Array.prototype.slice.call(i.files)); };
    i.click();
  }
  function take(files) {
    var subs = files.filter(function (f) { return SUBS.test(f.name); });
    P.items = files.filter(function (f) { return VIDEO.test(f.name); }).map(function (f) { return { title: clean(f.name), sub: 'Picked now', file: f, key: f.name, subs: subs.filter(function (s) { return subs.length === 1 || s.name.toLowerCase().indexOf(f.name.replace(VIDEO, '').toLowerCase()) === 0; }) }; });
    state = 'open'; P.render();
    if (P.items.length === 1) playItem(0);
  }

  // ---- playing ---------------------------------------------------------------------------------------------------
  function saved(key) { try { return +(JSON.parse(localStorage.getItem('gh.pos') || '{}')[key] || 0); } catch (e) { return 0; } }
  function save(key, t, d) {
    if (!key) return;
    try { var o = JSON.parse(localStorage.getItem('gh.pos') || '{}'); if (d && t > d - 60) delete o[key]; else o[key] = Math.floor(t); localStorage.setItem('gh.pos', JSON.stringify(o)); } catch (e) { /* no resume then */ }
  }
  function srt(text) { return 'WEBVTT\n\n' + text.replace(/\r/g, '').replace(/^\d+\n(?=\d\d:)/gm, '').replace(/(\d\d:\d\d:\d\d),(\d{3})/g, '$1.$2'); }
  function stop() {
    if (!now) return;
    if (now.el) { save(now.key, now.el.currentTime, now.el.duration); now.el.pause(); now.el.removeAttribute('src'); now.el.load(); }
    if (now.url) URL.revokeObjectURL(now.url);
    if (now.yt && now.yt.destroy) { try { now.yt.destroy(); } catch (e) { /* not ready yet */ } }
    clearInterval(now.t);
    now = null;
    $('plStage').textContent = '';
    L.changed();
  }
  function begin(o) {
    stop();
    now = o; P.view = 'play';
    $('player').classList.add('playing');
    bar(true);
    now.t = setInterval(function () { if (now && now.el) save(now.key, now.el.currentTime, now.el.duration); paintBar(); L.changed(); }, 5000);
  }
  function video(src, title, key, subs) {
    var v = document.createElement('video');
    v.autoplay = true; v.playsInline = true;
    begin({ kind: 'file', el: v, title: title, key: key });
    v.src = src;
    var at = saved(key), s = L.volume();
    v.volume = s.v / 100; v.muted = s.muted;
    v.addEventListener('loadedmetadata', function () { if (at > 30 && at < v.duration - 60) { v.currentTime = at; kit.toast('Carrying on from ' + time(at)); } });
    ['play', 'pause', 'seeked', 'loadedmetadata', 'ratechange'].forEach(function (e) { v.addEventListener(e, function () { bar(v.paused); L.changed(); }); });
    v.addEventListener('ended', function () { save(key, 0, 0); if (!P.next()) { stop(); P.view = 'list'; P.enter(); } });
    v.addEventListener('error', function () { if (!now || now.el !== v) return; kit.toast(/\.(mkv|avi|ts)$/i.test(key || '') ? 'Chrome cannot play this file type. An MP4 of it will work.' : 'This video would not play', 6000); stop(); P.view = 'list'; P.enter(); });
    (subs || []).forEach(function (f, i) {
      (f.getFile ? f.getFile() : Promise.resolve(f)).then(function (file) { return file.text().then(function (t) {
        var tr = document.createElement('track');
        tr.kind = 'subtitles'; tr.label = (file.name.match(/\.([a-z]{2,3})\.(srt|vtt)$/i) || [])[1] || 'Subtitles'; tr.srclang = 'en';
        tr.src = URL.createObjectURL(new Blob([/\.vtt$/i.test(file.name) ? t : srt(t)], { type: 'text/vtt' }));
        v.appendChild(tr);
        if (!i) tr.addEventListener('load', function () { tr.track.mode = 'showing'; });
        tr.track.mode = i ? 'disabled' : 'showing';
      }); }).catch(function () { /* plays without them */ });
    });
    $('plStage').appendChild(v);
    v.play().catch(function (e) { if (e.name === 'NotAllowedError') { v.muted = true; v.play().catch(function () {}); kit.toast('Click once on the laptop for sound: Chrome asks for that the first time', 6000); document.addEventListener('pointerdown', function un() { document.removeEventListener('pointerdown', un); if (now && now.el === v) v.muted = L.volume().muted; }); } });
  }
  function playItem(i) {
    var it = P.items[i];
    if (!it) return false;
    P.idx = i;
    (it.file ? Promise.resolve(it.file) : it.h.getFile()).then(function (f) { var u = URL.createObjectURL(f); video(u, it.title, it.key, it.subs); now.url = u; now.i = i; }).catch(function () { kit.toast('That file is gone. The list is out of date.'); scan(); });
    return true;
  }
  var ytReady = null;
  function youtube(id, t) {
    var div = document.createElement('div');
    begin({ kind: 'yt', title: 'YouTube', key: '' });
    $('plStage').appendChild(div);
    var me = now;
    if (!ytReady) ytReady = new Promise(function (ok, no) { window.onYouTubeIframeAPIReady = ok; var s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; s.onerror = no; document.head.appendChild(s); });
    ytReady.then(function () {
      if (now !== me) return;
      me.yt = new window.YT.Player(div, { width: '1920', height: '1080', videoId: id, playerVars: { autoplay: 1, controls: 0, rel: 0, playsinline: 1, iv_load_policy: 3, start: t || 0, origin: location.origin },
        events: { onReady: function (e) { var s = L.volume(); e.target.setVolume(s.v); if (s.muted) e.target.mute(); e.target.playVideo(); },
          onStateChange: function (e) { var d = e.target.getVideoData && e.target.getVideoData(); if (d && d.title) me.title = d.title; if (e.data === 0) { stop(); P.view = 'list'; P.enter(); return; } bar(e.data === 2); L.changed(); },
          onError: function () { if (now === me) { kit.toast('YouTube does not let this video play outside its own site. With the add-on it plays.', 7000); stop(); P.view = 'list'; P.enter(); } } } });
    }).catch(function () { ytReady = null; kit.toast('Could not reach YouTube'); stop(); });
  }

  // ---- what the phone sees and sends --------------------------------------------------------------------------------
  P.playing = function () { return !!now; };
  P.state = function () {
    if (!now) return null;
    var v = now.el, y = now.yt, ok = y && y.getCurrentTime;
    if (now.kind === 'yt') return { title: now.title, app: 'YouTube', t: ok ? y.getCurrentTime() : 0, d: ok ? y.getDuration() : 0, paused: ok ? y.getPlayerState() === 2 : false, rate: 1, video: true, big: true };
    var tr = v ? Array.prototype.filter.call(v.textTracks, function (t) { return t.mode === 'showing'; }) : [];
    return { title: now.title, app: 'My videos', t: v.currentTime, d: isFinite(v.duration) ? v.duration : 0, live: v.duration === Infinity, paused: v.paused, rate: v.playbackRate, cc: !!tr.length, next: now.i != null && now.i < P.items.length - 1, prev: now.i > 0, video: true, big: true };
  };
  P.volume = function (v, m) { if (!now) return; if (now.el) { now.el.volume = v / 100; now.el.muted = m; } else if (now.yt && now.yt.setVolume) { now.yt.setVolume(v); if (m) now.yt.mute(); else now.yt.unMute(); } };
  P.next = function () { return now && now.i != null && now.i < P.items.length - 1 ? playItem(now.i + 1) : false; };
  P.media = function (c) {
    if (!now) return;
    var v = now.el, y = now.yt, s = P.state();
    var to = function (t) { t = Math.max(0, Math.min(s.d ? s.d - 1 : t, t)); if (v) v.currentTime = t; else if (y) y.seekTo(t, true); bar(true); };
    if (c.a === 'toggle') c = { a: s.paused ? 'play' : 'pause' };
    if (c.a === 'play') { if (v) v.play().catch(function () {}); else if (y) y.playVideo(); }
    else if (c.a === 'pause') { if (v) v.pause(); else if (y) y.pauseVideo(); }
    else if (c.a === 'by') to(s.t + (+c.s || 0));
    else if (c.a === 'to') to(+c.s || 0);
    else if (c.a === 'rate') { if (v) v.playbackRate = +c.v || 1; else if (y) y.setPlaybackRate(+c.v || 1); kit.toast('Speed ' + (+c.v || 1) + '\u00d7'); }
    else if (c.a === 'next') { if (!P.next()) kit.toast('That was the last one'); }
    else if (c.a === 'previous') { if (s.t > 8 || !(now.i > 0)) to(0); else playItem(now.i - 1); }
    else if (c.a === 'cc' && v) {
      var tr = Array.prototype.slice.call(v.textTracks), on = tr.filter(function (t) { return t.mode === 'showing'; })[0], i = on ? tr.indexOf(on) + 1 : 0;
      if (!tr.length) { kit.toast('No subtitles next to this file (same name, .srt)'); return; }
      tr.forEach(function (t) { t.mode = 'disabled'; });
      if (tr[i]) { tr[i].mode = 'showing'; kit.toast('Subtitles: ' + tr[i].label); } else kit.toast('Subtitles off');
    }
    setTimeout(L.changed, 150);
  };

  // ---- the bar over the picture --------------------------------------------------------------------------------------------
  function bar(stay) { var b = $('plBar'); b.classList.add('on'); paintBar(); clearTimeout(bar.t); if (!stay || !P.state() || !P.state().paused) bar.t = setTimeout(function () { b.classList.remove('on'); }, 3500); clearInterval(bar.i); bar.i = setInterval(function () { if (b.classList.contains('on') && now) paintBar(); else clearInterval(bar.i); }, 500); }
  function paintBar() {
    var s = P.state();
    if (!s) return;
    $('plTitle').textContent = s.title; $('plTime').textContent = (s.paused ? 'Paused \u00b7 ' : '') + time(s.t) + (s.d ? ' / ' + time(s.d) : '');
    $('plFill').style.width = (s.d ? 100 * s.t / s.d : 0) + '%';
  }

  // ---- the screen -----------------------------------------------------------------------------------------------------------------
  function rows() {
    var r = state === 'open' ? [{ b: 'Another folder', s: folder ? 'Now: ' + folder.name : 'Pick where your videos are', a: choose }] : state === 'ask' ? [{ b: 'Open \u201c' + folder.name + '\u201d again', s: 'Press OK on the laptop itself once: Chrome asks again after a restart', a: reopen }, { b: 'Another folder', s: '', a: choose }]
      : [{ b: 'Choose a folder', s: 'Movies or downloads on this laptop. They play from here: nothing is uploaded', a: choose }, { b: 'Pick a video', s: 'Just one, or a few', a: pickFiles }];
    return P.items.map(function (it, i) { var at = saved(it.key); return { b: it.title, s: it.sub + (at > 30 ? ' \u00b7 carry on from ' + time(at) : ''), a: function () { playItem(i); } }; }).concat(r);
  }
  P.render = function () {
    if (P.view !== 'list') return;
    var r = rows();
    P.idx = Math.max(0, Math.min(P.idx, r.length - 1));
    $('plList').innerHTML = r.map(function (x, i) { return '<div class="opt' + (i === P.idx ? ' focus' : '') + '"><span><b>' + esc(x.b) + '</b>' + (x.s ? '<small>' + esc(x.s) + '</small>' : '') + '</span></div>'; }).join('');
    $('plHint').textContent = P.items.length ? P.items.length + (P.items.length === 1 ? ' video' : ' videos') : 'Or drop a video on this window. From the phone, Watch, paste a YouTube link.';
    var f = $('plList').querySelector('.focus');
    $('plList').style.transform = 'translateY(' + -Math.max(0, f ? f.offsetTop + f.offsetHeight - 560 : 0) + 'px)';
  };
  P.enter = function (o) {
    if (o && o.yt) { youtube(o.yt, o.t); return; }
    if (o && o.url) { video(o.url, clean(decodeURIComponent(o.url.split(/[?#]/)[0].split('/').pop() || 'Video')), o.url, []); return; }
    if (now) { bar(true); return; }
    P.view = 'list'; $('player').classList.remove('playing');
    P.render();
  };
  P.resume = P.enter;
  P.leave = function () { stop(); $('player').classList.remove('playing'); P.view = 'list'; };
  P.back = function () { if (!now) return false; var listed = now.i != null; stop(); $('player').classList.remove('playing'); P.view = 'list'; if (!listed) return false; P.render(); return true; };
  P.key = function (k) {
    if (now) {
      if (k === 'left' || k === 'right') P.media({ a: 'by', s: k === 'right' ? 10 : -10 });
      else if (k === 'ok') P.media({ a: 'toggle' });
      else bar(true);
      return;
    }
    var r = rows();
    if (k === 'up') P.idx = Math.max(0, P.idx - 1); else if (k === 'down') P.idx = Math.min(r.length - 1, P.idx + 1); else if (k === 'ok') { if (r[P.idx]) r[P.idx].a(); return; }
    P.render();
  };
  P.hit = function (t) {
    if (now) return $('plStage').contains(t) || $('plBar').contains(t);
    var o = t.closest && t.closest('#plList .opt');
    if (!o) return false;
    var i = Array.prototype.indexOf.call($('plList').children, o);
    if (i !== P.idx) { P.idx = i; P.render(); }
    return true;
  };
  P.init = function (k, lap) {
    kit = k; L = lap;
    recall().then(P.render, P.render);
    document.addEventListener('dragover', function (e) { e.preventDefault(); });
    document.addEventListener('drop', function (e) { e.preventDefault(); var f = Array.prototype.slice.call(e.dataTransfer.files || []); if (f.length) { window.UI.go('player'); take(f); } });
    document.addEventListener('mousemove', function (e) { if (now && e.isTrusted) bar(false); });
  };
  window.GHScreens = { player: P };
})();
