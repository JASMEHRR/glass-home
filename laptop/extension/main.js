/* Video controls, run in the page's own world so they reach what the page's scripts reach: the player's API, the
   media keys it registered, and players that are not in the page at all (Spotify's). remote.js (same frame) sends
   commands as 'glass:do' events and gets the state back as 'glass:state'; the page could read or fake those, which
   would only tell the phone something about that page itself. */
(() => {
  'use strict';
  if (window.__glassMain) return;
  Object.defineProperty(window, '__glassMain', { value: true });
  const host = location.hostname.replace(/^www\./, '');
  const NETFLIX = /(^|\.)netflix\.com$/.test(host), YT = /(^|\.)youtube(-nocookie)?\.com$/.test(host);
  let want = 100, muted = false, told = false, cfg = {}, lastSent = '', sentAt = 0;
  const say = (s) => document.dispatchEvent(new CustomEvent('glass:state', { detail: JSON.stringify(s) }));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---- the page's players: everything that ever played, in the page or not ---------------------------------
  const known = new Set();
  function meet(el) {
    if (known.has(el)) return;
    known.add(el);
    for (const t of ['playing', 'pause', 'seeked', 'ratechange', 'durationchange', 'ended', 'emptied']) el.addEventListener(t, () => { if (t === 'playing') loud(el); soon(); });
    let from = 0, times = 0; // many sites put the volume they remember back just after a film starts
    el.addEventListener('playing', () => { from = Date.now(); times = 0; });
    el.addEventListener('volumechange', () => { if (Date.now() - from < 4000 && times++ < 6 && !muted && Math.abs(el.volume - want / 100) > 0.01) el.volume = want / 100; });
    if (told && !el.paused) loud(el); // it was playing before this script got in
  }
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    meet(this);
    const p = play.apply(this, arguments);
    if (p && p.catch) p.catch((e) => { if (e && e.name === 'NotAllowedError' && !this.muted) { refused = this; say({ blocked: 1 }); } });
    return p;
  };
  const open = window.open;
  window.open = function () {
    const real = navigator.userActivation.isActive, w = open.apply(this, arguments);
    if (!w && !real) say({ popup: String(arguments[0] || 'about:blank') }); // Chrome blocked it: a tap from the phone is not a click to Chrome
    return w;
  };
  // the page's own full screen button wants a real click as well: the phone's tap fills the screen the add-on's way
  for (const [on, name] of [[Element, 'requestFullscreen'], [Element, 'webkitRequestFullscreen'], [Element, 'webkitRequestFullScreen'], [HTMLVideoElement, 'webkitEnterFullscreen']]) {
    const was = on.prototype[name];
    if (was) on.prototype[name] = function () { if (!navigator.userActivation.isActive) say({ full: 1 }); return was.apply(this, arguments); };
  }
  let refused = null; // Chrome wants a click first: bg.js gives it one, then this plays
  const keys = {}; // the media-key handlers the page set (next track, seek, skip ad)
  if (window.MediaSession) {
    const set = MediaSession.prototype.setActionHandler;
    MediaSession.prototype.setActionHandler = function (a, h) { keys[a] = h; return set.apply(this, arguments); };
  }
  const press = (a, extra) => { const h = keys[a]; if (typeof h !== 'function') return false; try { h({ action: a, ...extra }); return true; } catch (e) { return false; } };
  /** Sets the phone's volume on a player. One that the site runs silently is a trailer, and stays that way unless it is
      a whole film or you asked for sound (force). Without a click Chrome would stop it for being unmuted: get that first. */
  function loud(el, force) {
    if (Math.abs(el.volume - want / 100) > 0.01) el.volume = want / 100;
    if (el.muted === muted) return;
    if (!muted && !el.paused) {
      if (!force && !((el.duration > 600 || el.duration === Infinity) && area(el) > innerWidth * innerHeight * 0.5)) return;
      if (!navigator.userActivation.hasBeenActive) { refused = el; say({ blocked: 1 }); return; }
    }
    el.muted = muted;
  }

  function area(el) { if (!el.isConnected) return 0; const r = el.getBoundingClientRect(); return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0)); }
  function main() {
    document.querySelectorAll('video,audio').forEach(meet);
    let best = null, top = 0;
    for (const el of known) {
      if (!el.isConnected && el.paused && !el.currentTime) { if (!el.currentSrc) known.delete(el); continue; }
      if (!(el.readyState > 0 || el.currentSrc || el.srcObject)) continue;
      const a = area(el), video = el.tagName === 'VIDEO';
      if (video && el.isConnected && !a && el.paused) continue;
      const s = (a + (video ? 0 : 4000) + 1000) * (el.paused ? 1 : 4) * (el.muted && !muted && !el.controls ? 0.3 : 1) * (el.duration > 60 || el.duration === Infinity ? 2 : 1);
      if (s > top) { top = s; best = el; }
    }
    return best;
  }

  // ---- players that need asking nicely ---------------------------------------------------------------------------
  function netflix() {
    try {
      const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer, ids = vp.getAllPlayerSessionIds();
      const id = ids.find((i) => /^watch/.test(i)) || ids[0];
      return id ? vp.getVideoPlayerBySessionId(id) : null;
    } catch (e) { return null; }
  }
  const ytp = () => { const p = document.querySelector('.html5-video-player'); return p && typeof p.getPlayerState === 'function' ? p : document.getElementById('movie_player'); };

  // ---- buttons on the page: skip intro, next episode, captions -------------------------------------------------------
  const SKIP = /^(skip( the)?( (intro|introduction|recap|opening|credits|ads?|preview|titles?))?|skip ad(s)?( ▶.*)?|watch credits|next episode( in \d+.*)?|play next( episode)?( now)?|continue watching|yes,? (i'?m|still) (still )?(watching|here)|resume)$/i;
  const SKIP_SEL = '[data-uia="player-skip-intro"],[data-uia="player-skip-recap"],[data-uia="player-skip-preplay"],[data-uia="next-episode-seamless-button"],[data-uia="next-episode-seamless-button-draining"],[data-uia="interrupt-autoplay-continue"],.atvwebplayersdk-skipelement-button,.atvwebplayersdk-nextupcard-button,.ytp-skip-ad-button,.ytp-ad-skip-button-modern,.ytp-ad-skip-button';
  const words = (b) => (b.getAttribute('aria-label') || b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
  const seen = (b) => { const r = b.getBoundingClientRect(); return r.width > 10 && r.height > 10 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && (!b.checkVisibility || b.checkVisibility({ opacityProperty: true, visibilityProperty: true })); };
  let skipBtn = null, skipAt = 0;
  function findSkip() {
    if (Date.now() - skipAt < 900) return skipBtn && skipBtn.isConnected && seen(skipBtn) ? skipBtn : null;
    skipAt = Date.now();
    skipBtn = [...document.querySelectorAll(SKIP_SEL)].find(seen) || null;
    if (!skipBtn) {
      const list = document.querySelectorAll('button,[role=button],a[class*="skip" i],div[class*="skip" i],ytlr-skip-button-renderer');
      for (let i = 0; i < list.length && i < 400; i++) if (SKIP.test(words(list[i])) && seen(list[i])) { skipBtn = list[i]; break; }
    }
    return skipBtn;
  }
  function named(re, sel) {
    const list = document.querySelectorAll(sel || 'button,[role=button],a');
    for (let i = 0; i < list.length && i < 1500; i++) { const b = list[i], t = [b.getAttribute('aria-label'), b.title, b.getAttribute('data-uia'), b.getAttribute('data-testid')].filter(Boolean).join(' | ') || words(b); if (t.length < 90 && re.test(t)) return b; }
    return null;
  }
  const NEXT = /\bnext[ -_]?(episode|video|track|song|title|up)?\b(?!.*(page|slide|month))/i, PREV = /\b(previous|prev)[ -_]?(episode|video|track|song|title)?\b(?!.*(page|slide|month))/i;
  const findNext = () => document.querySelector('[data-uia="control-next"],.ytp-next-button:not([aria-disabled=true]),.atvwebplayersdk-nexttitle-button,[data-testid="control-button-skip-forward"]');

  // ---- state for the phone ------------------------------------------------------------------------------------------
  function title() {
    const m = navigator.mediaSession && navigator.mediaSession.metadata;
    const pick = (s) => { const e = document.querySelector(s); return e ? e.textContent.replace(/\s+/g, ' ').trim() : ''; };
    if (NETFLIX) { const t = document.querySelector('[data-uia="video-title"]'); if (t) { const p = [...t.children].map((c) => c.textContent.trim()).filter(Boolean); if (p.length) return { title: p[0], artist: p.slice(1).join(' ') }; } }
    const pv = pick('.atvwebplayersdk-title-text');
    if (pv) return { title: pv, artist: pick('.atvwebplayersdk-subtitle-text') };
    if (m && m.title) return { title: m.title, artist: [m.artist, m.album].filter(Boolean)[0] || '' };
    return { title: document.title.replace(/^\(\d+\)\s*/, '').replace(/\s*\|\s*[^|]{2,24}$/, '').replace(/\s*[|\-–:•]\s*(YouTube( on TV)?|Netflix|Prime Video|JioHotstar|Hotstar|Stremio.*|SonyLIV|ZEE5|FanCode|Crunchyroll)\s*$/i, '').trim(), artist: '' };
  }
  function read() {
    const el = main();
    if (!el) return null;
    const live = el.duration === Infinity || (el.seekable.length && el.duration > 86400), t = title(), sk = findSkip(), n = netflix();
    const art = navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.artwork, end = live && el.seekable.length ? el.seekable.end(el.seekable.length - 1) : 0;
    return { title: t.title.slice(0, 120), artist: t.artist.slice(0, 120), site: host, video: el.tagName === 'VIDEO' && area(el) > 0,
      t: Math.round((n ? n.getCurrentTime() / 1000 : el.currentTime) * 10) / 10, d: live ? 0 : Math.round((n ? n.getDuration() / 1000 : el.duration || 0) * 10) / 10, live: !!live, behind: live && end ? Math.max(0, Math.round(end - el.currentTime)) : 0,
      paused: el.paused || el.ended, rate: el.playbackRate, vol: muted ? 0 : want, muted, art: art && art.length ? art[art.length - 1].src : '',
      skip: sk ? words(sk).slice(0, 40) || 'Skip' : '', next: !!keys.nexttrack || !!findNext(), prev: !!keys.previoustrack, cc: captions() };
  }
  let timer = 0, last = null; // what the phone was told last
  function soon() { clearTimeout(timer); timer = setTimeout(push, 120); }
  function push() {
    const s = read(), k = s ? JSON.stringify({ ...s, t: 0, behind: 0 }) : '';
    // the phone counts the seconds itself: only changes, jumps and a check every few seconds
    const jump = s && last && Math.abs(s.t - last.t - (last.paused ? 0 : (Date.now() - sentAt) / 1000 * last.rate)) > 2;
    if (k === lastSent && !jump && Date.now() - sentAt < (s && !s.paused ? 4000 : 20000)) return;
    lastSent = k; sentAt = Date.now(); last = s;
    say(s || { none: 1 });
  }
  setInterval(push, 1000);

  // ---- captions ---------------------------------------------------------------------------------------------------------
  const tracks = (el) => (el ? [...el.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions') : []);
  function captions() {
    const el = main();
    if (YT) { const p = ytp(); try { if (p && p.getOption) { const t = p.getOption('captions', 'track'); return !!(t && t.languageCode); } } catch (e) { /* not loaded yet */ } }
    return tracks(el).some((t) => t.mode === 'showing');
  }
  function setCaptions(on) {
    const el = main(), n = netflix();
    if (n) {
      try {
        const list = n.getTimedTextTrackList(), now = n.getTimedTextTrack(), off = list.find((t) => t.isNoneTrack), first = list.find((t) => !t.isNoneTrack && /^en/.test(t.bcp47)) || list.find((t) => !t.isNoneTrack);
        const isOn = now && !now.isNoneTrack, to = on == null ? !isOn : on;
        n.setTimedTextTrack(to ? first : off); note(to ? 'Subtitles: ' + (first.displayName || 'on') : 'Subtitles off'); return;
      } catch (e) { /* fall through to the page's button */ }
    }
    if (YT) { const p = ytp(); if (p && p.toggleSubtitles) { const was = captions(); if (on == null || on !== was) p.toggleSubtitles(); note(was ? 'Subtitles off' : 'Subtitles on'); return; } }
    const list = tracks(el);
    if (list.length) {
      const now = list.find((t) => t.mode === 'showing'), to = on == null ? !now : on;
      list.forEach((t) => { t.mode = 'disabled'; });
      if (to) { const t = list.find((x) => /^en/.test(x.language)) || list[0]; t.mode = 'showing'; note('Subtitles: ' + (t.label || t.language || 'on')); } else note('Subtitles off');
      return;
    }
    const b = named(/\b(subtitles?|captions?|cc|audio (&|and) subtitles?)\b/i);
    if (b) { b.click(); return; }
    const k = { key: 'c', code: 'KeyC', keyCode: 67, which: 67, bubbles: true };
    (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', k));
  }
  const note = (t) => say({ note: t });

  // ---- commands ----------------------------------------------------------------------------------------------------------
  function seek(el, to, label) {
    const n = netflix(), live = el.duration === Infinity;
    if (live && el.seekable.length) to = clamp(to, el.seekable.start(0), el.seekable.end(el.seekable.length - 1) - 1);
    else to = clamp(to, 0, Math.max(0, (el.duration || 1e9) - 0.5));
    if (n) n.seek(to * 1000);
    else if (keys.seekto && !el.isConnected) press('seekto', { seekTime: to });
    else el.currentTime = to;
    aim = to; aimAt = Date.now();
    say({ osd: { label, t: to, d: el.duration || 0, live } });
    soon();
  }
  let aim = 0, aimAt = 0;
  const here = (el) => { const n = netflix(); return Date.now() - aimAt < 900 ? aim : n ? n.getCurrentTime() / 1000 : el.currentTime; }; // quick taps add up
  function start(el) { const n = netflix(); if (n) n.play(); else { const p = play.call(el); if (p && p.catch) p.catch((e) => { if (e.name === 'NotAllowedError') { refused = el; say({ blocked: 1 }); } else if (!press('play')) note('This page did not let it play'); }); } }
  function stop(el) { const n = netflix(); if (n) n.pause(); else el.pause(); }
  function run(c) {
    if (c.a === 'cfg') { cfg = { ...cfg, ...c }; if (c.vol != null) { want = clamp(+c.vol, 0, 100); } if (c.muted != null) muted = !!c.muted; told = true; main(); known.forEach((el) => { if (!el.paused) loud(el); }); return; }
    if (c.a === 'vol') { want = clamp(+c.v, 0, 100); muted = false; const el = main(); known.forEach((x) => loud(x, x === el)); soon(); return; }
    if (c.a === 'mute') { muted = !!c.on; const el = main(); known.forEach((x) => loud(x, x === el)); soon(); return; }
    if (c.a === 'again') { lastSent = ''; soon(); return; } // remote.js changed something about the picture
    if (c.a === 'retry') { if (refused) { const el = refused; refused = null; el.muted = muted; play.call(el).catch(() => note('Press play once on the laptop')); } return; }
    if (c.a === 'skip') { skipAt = 0; const b = findSkip(); if (b) { b.click(); note(words(b).slice(0, 40) || 'Skipped'); soon(); } else if (!press('skipad')) note('Nothing to skip right now'); return; }
    if (c.a === 'cc') { setCaptions(c.on == null ? null : !!c.on); soon(); return; }
    if (c.a === 'next') { if (press('nexttrack')) return; const b = findNext() || named(NEXT); if (b) b.click(); else note('No next one here'); return; }
    if (c.a === 'previous') { if (press('previoustrack')) return; const b = named(PREV); if (b) b.click(); else { const el = main(); if (el) seek(el, 0, 'From the start'); } return; }
    const el = main();
    if (!el) { if (c.a === 'toggle' || c.a === 'play') { const b = named(/^(play|resume)( |$)/i); if (b) { b.click(); return; } } if (c.a !== 'pause') note('Nothing is playing here'); return; }
    if (c.a === 'toggle') { if (el.paused || el.ended) start(el); else stop(el); }
    else if (c.a === 'play') { if (el.paused) start(el); }
    else if (c.a === 'pause') { if (!el.paused) stop(el); }
    else if (c.a === 'by') { const s = clamp(+c.s || 0, -36000, 36000); seek(el, here(el) + s, (s < 0 ? '− ' : '+ ') + (Math.abs(s) >= 60 ? Math.round(Math.abs(s) / 6) / 10 + ' min' : Math.abs(s) + ' s')); }
    else if (c.a === 'to') seek(el, +c.s || 0, 'Jump');
    else if (c.a === 'live') { if (el.seekable.length) seek(el, el.seekable.end(el.seekable.length - 1), 'Live'); }
    else if (c.a === 'rate') { el.playbackRate = clamp(+c.v || 1, 0.25, 4); note('Speed ' + el.playbackRate + '×'); }
    soon();
  }
  document.addEventListener('glass:do', (e) => { let c; try { c = JSON.parse(e.detail); } catch (x) { return; } try { run(c); } catch (x) { console.warn('Glass Home remote:', x); } });
})();
