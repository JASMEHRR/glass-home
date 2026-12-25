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
  /** Another film lies over the middle of this one: Prime Video lets its trailer run on, silently, behind the film. */
  function behind(el) {
    const r = el.getBoundingClientRect(), x = (Math.max(r.left, 0) + Math.min(r.right, innerWidth)) / 2, y = (Math.max(r.top, 0) + Math.min(r.bottom, innerHeight)) / 2;
    const top = document.elementsFromPoint(x, y).find((e) => e.tagName === 'VIDEO');
    return !!top && top !== el && (top.readyState > 0 || !!top.currentSrc);
  }
  function main() {
    document.querySelectorAll('video,audio').forEach(meet);
    let best = null, top = 0;
    for (const el of known) {
      if (!el.isConnected && el.paused && !el.currentTime) { if (!el.currentSrc) known.delete(el); continue; }
      if (!(el.readyState > 0 || el.currentSrc || el.srcObject)) continue;
      const a = area(el), video = el.tagName === 'VIDEO';
      if (video && el.isConnected && !a && el.paused) continue;
      const s = (a + (video ? 0 : 4000) + 1000) * (el.paused ? 1 : 4) * (el.muted && !muted && !el.controls ? 0.3 : 1) * (el.duration > 60 || el.duration === Infinity ? 2 : 1) * (a && video && behind(el) ? 0.01 : 1);
      if (s > top) { top = s; best = el; }
    }
    return best;
  }

  // ---- players that need asking nicely ---------------------------------------------------------------------------
  const NF = /(^|\.)netflix\.com$/.test(location.hostname), ofNetflix = (el) => NF && !!el.closest('[data-uia="player"],.watch-video,.nf-player-container');
  const nfHad = new WeakMap();
  /** Netflix: only its own player may jump. Setting the picture's seconds by hand ends the film with an error. The site offers an
      interface on its watch page; elsewhere the page's parts hand the player around. Both count in thousandths of a second. */
  function netflix(el) {
    if (!NF) return null;
    if (/\/watch\//.test(location.pathname)) {
      try {
        const vp = window.netflix.appContext.state.playerApp.getAPI().videoPlayer, ids = vp.getAllPlayerSessionIds(), id = ids.find((i) => /^watch/.test(i)) || ids[0], p = id && vp.getVideoPlayerBySessionId(id);
        if (p && p.getDuration() > 0) return p;
      } catch (e) { /* the site changed: look at the page's parts */ }
    }
    if (!el || !ofNetflix(el)) return null;
    const had = nfHad.get(el);
    if (had && Date.now() - had.at < 4000) return had.p;
    let p = null;
    try {
      for (let d = el, hop = 0; d && hop < 14 && !p; d = d.parentElement, hop++) {
        const k = Object.keys(d).find((x) => /^__react(Fiber|InternalInstance)\$/.test(x));
        for (let f = k && d[k], i = 0; f && i < 14 && !p; i++, f = f.return) {
          const q = f.memoizedProps || {};
          p = [q.cadPlayerInstance, q.videoPlayer, q.player, q.value].find((c) => c && ['seek', 'getCurrentTime', 'getDuration', 'play', 'pause'].every((m) => typeof c[m] === 'function') && c.getDuration() > el.duration * 500) || null;
        }
      }
    } catch (e) { p = null; }
    nfHad.set(el, { p, at: Date.now() });
    return p;
  }
  /** Prime Video's player. It stitches adverts into the film, so the picture's own seconds are not the film's: a big jump
      by those lands between the pieces and ends in "Video Unavailable". The page's own parts lead to the player, which knows. */
  function prime(el) {
    const box = document.querySelector('.atvwebplayersdk-player-container');
    if (!box || !area(box) || !box.parentElement.contains(el)) return null; // closed: what plays is the trailer behind the page
    try {
      const k = Object.keys(box).find((x) => /^__react(Fiber|InternalInstance)\$/.test(x));
      for (let f = k && box[k], i = 0; f && i < 60; i++, f = f.return) {
        const v = f.memoizedProps && f.memoizedProps.value;
        if (!v || !v.playback || !v.timeline || !v.timeline.getTimelineInfo) continue;
        const t = v.timeline.getTimelineInfo(), from = t.startPositionMs || 0, p = v.playbackControlsPolicy || {}, about = (v.title && v.title.titleInfo) || {}, up = v.nextTitle && v.nextTitle.nextTitleInfo;
        if (!(t.endPositionMs > from)) return null;
        const ad = p.isPlayingAd && v.adPlayback ? v.adPlayback.getAdPlaybackInfo() : null, no = [about.seasonNumber && 'S' + about.seasonNumber, about.episodeNumber && 'E' + about.episodeNumber].filter(Boolean).join(' ');
        return { prime: true, getCurrentTime: () => v.timeline.getTimelineInfo().positionMs - from, getDuration: () => t.endPositionMs - from, seek: (ms) => v.playback.seek(ms + from),
          live: !!(v.timeline.isLive && v.timeline.isLive()), first: ((t.earliestPlayablePositionMs || from) - from) / 1000, last: ((t.lastPlayablePositionMs || t.endPositionMs) - from) / 1000,
          ad: p.isPlayingAd ? Math.max(1, Math.ceil(((ad && ad.endPositionMs - ad.positionMs) || 1000) / 1000)) : 0, fixed: !!p.isSeekingDisabled, next: !!up, subs: v.captions,
          title: about.seriesTitle || about.title || '', artist: about.seriesTitle ? [no, about.title].filter(Boolean).join(' ') : '' };
      }
    } catch (e) { /* the site changed: the picture's own seconds then */ }
    return null;
  }
  const player = (el) => netflix(el) || prime(el);
  /** Shows a player's buttons: they come when the mouse moves over the picture, and some do not exist before that. */
  function nudge(el) {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height * 0.6;
    for (const d of [0, 8]) (document.elementFromPoint(x + d, y + d) || el).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, composed: true, view: window, clientX: x + d, clientY: y + d, movementX: 8, movementY: 8 }));
  }
  const ytp = () => { const p = document.querySelector('.html5-video-player'); return p && typeof p.getPlayerState === 'function' ? p : document.getElementById('movie_player'); };

  // ---- buttons on the page: skip intro, next episode, captions -------------------------------------------------------
  const SKIP = /^(skip( the)?( (intro|introduction|recap|opening|credits|ads?|preview|titles?))?|skip ad(s)?( ▶.*)?|watch credits|next episode( in \d+.*)?|play next( episode)?( now)?|continue watching|yes,? (i'?m|still) (still )?(watching|here)|resume)$/i;
  const SKIP_SEL = '[data-uia="player-skip-intro"],[data-uia="player-skip-recap"],[data-uia="player-skip-preplay"],[data-uia="next-episode-seamless-button"],[data-uia="next-episode-seamless-button-draining"],[data-uia="interrupt-autoplay-continue"],.atvwebplayersdk-skipelement-button,.atvwebplayersdk-nextupcard-button,.ytp-skip-ad-button,.ytp-ad-skip-button-modern,.ytp-ad-skip-button';
  const words = (b) => (b.getAttribute('aria-label') || b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
  const seen = (b) => { const r = b.getBoundingClientRect(); return r.width > 10 && r.height > 10 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && (!b.checkVisibility || b.checkVisibility({ opacityProperty: true, visibilityProperty: true })); };
  /** Not under something else: behind Prime Video's player the page keeps its own Resume button. */
  const above = (b) => { const r = b.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !hit || b.contains(hit) || hit.contains(b) || hit.shadowRoot; };
  let skipBtn = null, skipAt = 0;
  function findSkip() {
    if (Date.now() - skipAt < 900) return skipBtn && skipBtn.isConnected && seen(skipBtn) ? skipBtn : null;
    skipAt = Date.now();
    skipBtn = [...document.querySelectorAll(SKIP_SEL)].find(seen) || null;
    if (!skipBtn) {
      const list = document.querySelectorAll('button,[role=button],a[class*="skip" i],div[class*="skip" i],ytlr-skip-button-renderer');
      for (let i = 0; i < list.length && i < 400; i++) if (SKIP.test(words(list[i])) && seen(list[i]) && above(list[i])) { skipBtn = list[i]; break; }
    }
    return skipBtn;
  }
  /** A button of the page by its name: one you could press yourself, or with any = true also one that hides. */
  function named(re, any) {
    const list = document.querySelectorAll('button,[role=button],a');
    for (let i = 0; i < list.length && i < 1500; i++) { const b = list[i], t = [b.title, b.getAttribute('data-uia'), b.getAttribute('data-testid'), words(b).slice(0, 90)].filter(Boolean).join(' | '); if (t.length < 150 && re.test(t) && (any || (seen(b) && above(b)))) return b; }
    return null;
  }
  /** Presses it. Players hide their buttons, or have none, until the mouse moves over the picture. */
  function pressNamed(re, none, own, then) {
    const go = (any) => { const b = (own && own()) || named(re, any); if (b) { b.click(); if (then) then(); } return !!b; }, el = main();
    if (go()) return;
    if (el && area(el)) nudge(el);
    setTimeout(() => { if (!go() && !go(true)) none(); }, 350);
  }
  const NEXT = /\bnext[ -_]?(episode|video|track|song|title|up)?\b(?!.*(page|slide|month))/i, PREV = /\b(previous|prev)[ -_]?(episode|video|track|song|title)?\b(?!.*(page|slide|month))/i;
  const findNext = () => document.querySelector('[data-uia="control-next"],.ytp-next-button:not([aria-disabled=true]),.atvwebplayersdk-nexttitle-button,[data-testid="control-button-skip-forward"]');

  // ---- state for the phone ------------------------------------------------------------------------------------------
  function title(own) {
    if (own && own.title) return own; // Prime Video's player says it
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
    const n = player(el), pv = n && n.prime ? n : null, live = pv ? pv.live : el.duration === Infinity || (el.seekable.length && el.duration > 86400), t = title(pv), sk = findSkip();
    if (findNext()) nextAt = location.href; // the button goes away with the player's others, the next episode does not
    const art = navigator.mediaSession && navigator.mediaSession.metadata && navigator.mediaSession.metadata.artwork, end = pv ? pv.last : live && el.seekable.length ? el.seekable.end(el.seekable.length - 1) : 0, now = pv ? pv.getCurrentTime() / 1000 : el.currentTime;
    return { title: t.title.slice(0, 120), artist: t.artist.slice(0, 120), site: host, video: el.tagName === 'VIDEO' && area(el) > 0,
      t: Math.round((n ? n.getCurrentTime() / 1000 : el.currentTime) * 10) / 10, d: live ? 0 : Math.round((n ? n.getDuration() / 1000 : el.duration || 0) * 10) / 10, live: !!live, behind: live && end ? Math.max(0, Math.round(end - now)) : 0,
      paused: el.paused || el.ended, rate: el.playbackRate, vol: muted ? 0 : want, muted, art: art && art.length ? art[art.length - 1].src : '',
      skip: sk ? words(sk).slice(0, 40) || 'Skip' : '', next: !!keys.nexttrack || !!(pv && pv.next) || nextAt === location.href, ad: pv ? pv.ad : 0, prev: !!keys.previoustrack, cc: captions() };
  }
  let nextAt = '', timer = 0, last = null; // what the phone was told last
  function soon() { clearTimeout(timer); timer = setTimeout(push, 120); }
  function push() {
    const s = read(), k = s ? JSON.stringify({ ...s, t: 0, behind: 0, ad: s.ad && Math.round((Date.now() / 1000 + s.ad) / 4) }) : ''; // an advert counts down: only when its end moves
    // the phone counts the seconds itself: only changes, jumps and a check every few seconds
    const jump = s && last && Math.abs(s.t - last.t - (last.paused || last.ad ? 0 : (Date.now() - sentAt) / 1000 * last.rate)) > 2;
    if (k === lastSent && !jump && Date.now() - sentAt < (s && !s.paused ? 4000 : 20000)) return;
    lastSent = k; sentAt = Date.now(); last = s;
    say(s || { none: 1 });
  }
  setInterval(push, 1000);

  // ---- captions ---------------------------------------------------------------------------------------------------------
  const tracks = (el) => (el ? [...el.textTracks].filter((t) => t.kind === 'subtitles' || t.kind === 'captions') : []);
  /** Netflix has two ways to say "off": no track at all, or one that only translates signs. */
  const noText = (t) => !t || t.isNoneTrack || t.isForcedNarrative || /^off$/i.test(t.displayName || '');
  let nfText = null; // the language that was on before you switched it off
  function captions() {
    const el = main(), pv = el && prime(el), n = el && netflix(el);
    if (n && n.getTimedTextTrack) { try { return !noText(n.getTimedTextTrack()); } catch (e) { return false; } }
    if (pv && pv.subs) { try { return pv.subs.getCurrentCaptionsStream().id !== 'off'; } catch (e) { return false; } }
    if (YT) { const p = ytp(); try { if (p && p.getOption) { const t = p.getOption('captions', 'track'); return !!(t && t.languageCode); } } catch (e) { /* not loaded yet */ } }
    return tracks(el).some((t) => t.mode === 'showing');
  }
  function setCaptions(on) {
    const el = main(), n = el && netflix(el);
    if (n && n.getTimedTextTrackList) {
      try {
        const list = n.getTimedTextTrackList(), now = n.getTimedTextTrack(), off = list.find(noText), some = list.filter((t) => !noText(t));
        const to = on == null ? noText(now) : on, t = to ? (nfText && some.find((x) => x.trackId === nfText)) || some.find((x) => /^en/.test(x.bcp47)) || some[0] : off;
        if (!t) { note(to ? 'No subtitles here' : 'Subtitles cannot be switched off here'); return; }
        if (!to && !noText(now)) nfText = now.trackId;
        n.setTimedTextTrack(t); note(to ? 'Subtitles: ' + (t.displayName || 'on') : 'Subtitles off'); return;
      } catch (e) { /* the page's own button then */ }
    }
    const pv = el && prime(el);
    if (pv && pv.subs) {
      try {
        const c = pv.subs, to = on == null ? c.getCurrentCaptionsStream().id === 'off' : on;
        if (to && !c.getStreamList().length) { note('No subtitles here'); return; }
        if (to) c.enableLastUsedCaptionsOrDefault(); else c.disableStream();
        setTimeout(() => { const now = c.getCurrentCaptionsStream(); note(now.id === 'off' ? 'Subtitles off' : 'Subtitles: ' + now.label); soon(); }, 300); return;
      } catch (e) { /* the page's button then */ }
    }
    if (YT) { const p = ytp(); if (p && p.toggleSubtitles) { const was = captions(); if (on == null || on !== was) p.toggleSubtitles(); note(was ? 'Subtitles off' : 'Subtitles on'); return; } }
    const list = tracks(el);
    if (list.length) {
      const now = list.find((t) => t.mode === 'showing'), to = on == null ? !now : on;
      list.forEach((t) => { t.mode = 'disabled'; });
      if (to) { const t = list.find((x) => /^en/.test(x.language)) || list[0]; t.mode = 'showing'; note('Subtitles: ' + (t.label || t.language || 'on')); } else note('Subtitles off');
      return;
    }
    if (fromMenu(on)) return; // it is still open
    pressNamed(/\b(subtitles?|captions?|cc|audio (&|and) subtitles?)\b/i, () => (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', keyCode: 67, which: 67, bubbles: true })), null, () => setTimeout(() => fromMenu(on, true), 350));
  }
  /** Players that keep subtitles in a menu (JioHotstar): picks there what one button should do, or leaves the choice to the arrows. */
  function fromMenu(on, opened) {
    const head = [...document.querySelectorAll('p,span,div,li,h2,h3,h4,h5')].filter((e) => !e.children.length && /^(subtitles?|captions?)( ?\(?cc\)?)?$/i.test(e.textContent.trim()) && seen(e) && !e.closest('button,[role=button]')).pop();
    let box = head, list = [];
    for (let i = 0; box && i < 6 && !list.length; i++) { box = box.parentElement; list = box ? [...box.querySelectorAll('button,[role=button],[role=menuitem],[role=menuitemradio],[role=option],[role=radio]')].filter(seen) : []; }
    if (!list.length) return false; // no menu: the button itself did it
    const name = (b) => words(b).replace(/ ?\(?selected\)?$/i, ''), off = list.find((b) => /^(off|none)$/i.test(name(b)));
    const has = (b) => /true/.test(b.getAttribute('aria-checked') || b.getAttribute('aria-selected') || b.getAttribute('aria-pressed') || '') || [...(b.closest('[data-testid=action],li') || b).querySelectorAll('img[alt*=check i],[class*=check i],[class*=tick i]')].some(seen);
    const now = list.find(has), others = list.filter((b) => b !== off);
    if (!off && !opened) return false; // only a page that lists its languages
    if (off && !others.length) { note('No subtitles here'); return true; }
    if (!off || !now) { (now || list[0]).focus(); say({ menu: 1 }); return true; }
    const to = on == null ? now === off : on, b = to ? (now !== off ? now : others.find((x) => /^english/i.test(name(x))) || others[0]) : off;
    if (b !== now) b.click();
    note(to ? 'Subtitles: ' + name(b) : 'Subtitles off');
    return true;
  }
  const note = (t) => say({ note: t });

  // ---- commands ----------------------------------------------------------------------------------------------------------
  function seek(el, to, label) {
    const n = player(el), pv = n && n.prime ? n : null, live = pv ? pv.live : el.duration === Infinity, end = n ? n.getDuration() / 1000 : el.duration || 0;
    if (pv && pv.ad) { note('Advert, goes on in ' + Math.floor(pv.ad / 60) + ':' + String(pv.ad % 60).padStart(2, '0')); return; }
    if (pv && pv.fixed) { note('No skipping in this one'); return; }
    if (pv) to = clamp(to, pv.first, Math.max(0, pv.last - 0.5));
    else if (live && el.seekable.length) to = clamp(to, el.seekable.start(0), el.seekable.end(el.seekable.length - 1) - 1);
    else to = clamp(to, 0, Math.max(0, (end || 1e9) - 0.5));
    if (n) n.seek(to * 1000);
    else if (ofNetflix(el)) { // its player did not turn up: press its own buttons, ten seconds each
      const d = to - el.currentTime, times = clamp(Math.round(Math.abs(d) / 10), 1, 30), by = () => document.querySelector(d > 0 ? '[data-uia="control-forward10"]' : '[data-uia="control-back10"]');
      nudge(el);
      setTimeout(() => { const b = by(); if (!b) { note('Use the player\u2019s own bar for this'); return; } for (let i = 0; i < times; i++) b.click(); }, 350);
    }
    else if (keys.seekto && !el.isConnected) press('seekto', { seekTime: to });
    else el.currentTime = to;
    aim = to; aimAt = Date.now();
    say({ osd: { label, t: to, d: end, live } });
    soon();
  }
  let aim = 0, aimAt = 0;
  const here = (el) => { const n = player(el); return Date.now() - aimAt < 900 ? aim : n ? n.getCurrentTime() / 1000 : el.currentTime; }; // quick taps add up
  let goal = 0; // counts start and stop, so that a late check never undoes a newer press
  function start(el, plain) { const n = !plain && netflix(el), g = ++goal; if (n) { n.play(); setTimeout(() => { if (g === goal && el.paused && !el.ended) start(el, true); }, 500); } else { const p = play.call(el); if (p && p.catch) p.catch((e) => { if (e.name === 'NotAllowedError') { refused = el; say({ blocked: 1 }); } else if (!press('play')) note('This page did not let it play'); }); } }
  function stop(el) { const n = netflix(el), g = ++goal; if (n) { n.pause(); setTimeout(() => { if (g === goal && !el.paused) el.pause(); }, 500); } else el.pause(); }
  function run(c) {
    if (c.a === 'cfg') { cfg = { ...cfg, ...c }; if (c.vol != null) { want = clamp(+c.vol, 0, 100); } if (c.muted != null) muted = !!c.muted; told = true; main(); known.forEach((el) => { if (!el.paused) loud(el); }); return; }
    if (c.a === 'vol') { want = clamp(+c.v, 0, 100); muted = false; const el = main(); known.forEach((x) => loud(x, x === el)); soon(); return; }
    if (c.a === 'mute') { muted = !!c.on; const el = main(); known.forEach((x) => loud(x, x === el)); soon(); return; }
    if (c.a === 'again') { lastSent = ''; soon(); return; } // remote.js changed something about the picture
    if (c.a === 'retry') { if (refused) { const el = refused, n = netflix(el); refused = null; el.muted = muted; if (n) n.play(); play.call(el).catch(() => note('Press play once on the laptop')); } return; } // Netflix's player has to know, or it stops at the next jump
    if (c.a === 'skip') { skipAt = 0; const b = findSkip(); if (b) { b.click(); note(words(b).slice(0, 40) || 'Skipped'); soon(); } else if (!press('skipad')) note('Nothing to skip right now'); return; }
    if (c.a === 'cc') { setCaptions(c.on == null ? null : !!c.on); soon(); return; }
    if (c.a === 'next') {
      if (!press('nexttrack')) pressNamed(NEXT, () => note('No next one here'), findNext);
      return;
    }
    if (c.a === 'previous') { if (!press('previoustrack')) pressNamed(PREV, () => { const el = main(); if (el) seek(el, 0, 'From the start'); }); return; }
    const el = main();
    if (!el) { if (c.a === 'toggle' || c.a === 'play') { const b = named(/^(play|resume)( |$)/i) || named(/^(play|resume)( |$)/i, true); if (b) { b.click(); return; } } if (c.a !== 'pause') note('Nothing is playing here'); return; }
    if (c.a === 'toggle') { if (el.paused || el.ended) start(el); else stop(el); }
    else if (c.a === 'play') { if (el.paused) start(el); }
    else if (c.a === 'pause') { if (!el.paused) stop(el); }
    else if (c.a === 'by') { const s = clamp(+c.s || 0, -36000, 36000); seek(el, here(el) + s, (s < 0 ? '− ' : '+ ') + (Math.abs(s) >= 60 ? Math.round(Math.abs(s) / 6) / 10 + ' min' : Math.abs(s) + ' s')); }
    else if (c.a === 'to') seek(el, +c.s || 0, 'Jump');
    else if (c.a === 'live') { const n = player(el); if (n && n.prime) seek(el, n.last, 'Live'); else if (el.seekable.length) seek(el, el.seekable.end(el.seekable.length - 1), 'Live'); }
    else if (c.a === 'rate') { const n = netflix(el), v = clamp(+c.v || 1, 0.25, 4); if (n && n.setPlaybackRate) n.setPlaybackRate(v); else el.playbackRate = v; note('Speed ' + v + '×'); }
    soon();
  }
  document.addEventListener('glass:do', (e) => { let c; try { c = JSON.parse(e.detail); } catch (x) { return; } try { run(c); } catch (x) { console.warn('Glass Home remote:', x); } });
})();
