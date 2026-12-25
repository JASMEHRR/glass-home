/* The fast link between the phone page and Glass Home on the laptop: a WebRTC data channel, phone to laptop, so the
   touchpad feels like one. The two sides find each other through the TV's documents in Firestore (only the signed-in
   owner and that TV can read them), which also carry every command when a network allows no direct connection.
   Used by both pages: Link.join on the phone (it calls), Link.host on the laptop (it answers).
   Messages are small JSON: commands as in relay.js, {s: state} from the laptop, {ping}/{pong} to know it is alive. */
(function (root) {
  'use strict';
  var ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  var Link = {};

  function id() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  /** Waits until the connection knows its own addresses (or ms passed): the offer then carries them all. */
  function gathered(pc, ms) {
    return new Promise(function (done) {
      if (pc.iceGatheringState === 'complete') { done(); return; }
      var t = setTimeout(done, ms);
      pc.addEventListener('icegatheringstatechange', function () { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
    });
  }
  function put(ch, o) {
    if (!ch || ch.readyState !== 'open') return false;
    // a stalled network: drop pointer moves instead of queueing seconds of them
    if (ch.label === 'fast' && ch.bufferedAmount > 4096) return true;
    try { ch.send(JSON.stringify(o)); return true; } catch (e) { return false; }
  }

  // ---- phone ---------------------------------------------------------------------------------------
  /** o: call(cmd) sends a command through Firestore, onState(partial), onUp(bool, ms). Returns {send, fast, answer, up, close, wake}. */
  Link.join = function (o) {
    var pc = null, ctl = null, fast = null, cur = '', up = false, retry = 0, wait = 2000, pingT = 0, heard = 0, sent = 0, closed = false, rtt = 0;
    function setUp(v) { if (v !== up) { up = v; o.onUp(v, rtt); } }
    function drop() {
      clearInterval(pingT); clearTimeout(retry);
      if (pc) { pc.onconnectionstatechange = null; try { pc.close(); } catch (e) { /* already closed */ } }
      pc = ctl = fast = null;
      setUp(false);
    }
    function again(ms) {
      drop();
      if (closed || document.hidden) return;
      retry = setTimeout(start, ms || wait);
      wait = Math.min(wait * 2, 60000); // a hotel that never allows it: ask less and less often
    }
    function start() {
      if (closed || !root.RTCPeerConnection) return;
      drop();
      cur = id();
      var mine = cur;
      try { pc = new RTCPeerConnection({ iceServers: ICE }); } catch (e) { return; }
      ctl = pc.createDataChannel('ctl');
      fast = pc.createDataChannel('fast', { ordered: false, maxRetransmits: 0 });
      ctl.onopen = function () {
        wait = 2000; heard = Date.now();
        setUp(true);
        pingT = setInterval(function () {
          if (Date.now() - heard > 9000) { again(500); return; }
          sent = performance.now(); put(ctl, { ping: 1 });
        }, 3000);
        sent = performance.now(); put(ctl, { ping: 1 });
      };
      ctl.onmessage = function (e) {
        heard = Date.now();
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (m.pong) { rtt = Math.round(performance.now() - sent); if (up) o.onUp(true, rtt); }
        if (m.s) o.onState(m.s);
      };
      ctl.onclose = function () { if (mine === cur) again(); };
      pc.onconnectionstatechange = function () { if (mine === cur && pc && pc.connectionState === 'failed') again(); };
      pc.createOffer().then(function (d) { return pc.setLocalDescription(d); }).then(function () { return gathered(pc, 1200); }).then(function () {
        if (mine !== cur || !pc) return;
        o.call({ t: 'rtc', id: mine, sdp: pc.localDescription.sdp });
        retry = setTimeout(function () { if (!up && mine === cur) again(); }, 12000);
      }).catch(function () { if (mine === cur) again(); });
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden || closed) return;
      if (up) { put(ctl, { ping: 1 }); setTimeout(function () { if (up && Date.now() - heard > 2500) { wait = 2000; start(); } }, 1500); }
      else { wait = 2000; start(); }
    });
    start();
    return {
      send: function (c) { return up && put(ctl, c); },
      fast: function (c) { return up && put(fast, c); },
      answer: function (a) {
        if (!a || a.id !== cur || !pc || pc.signalingState !== 'have-local-offer') return;
        pc.setRemoteDescription({ type: 'answer', sdp: a.sdp }).catch(function () { again(); });
      },
      up: function () { return up; },
      wake: function () { if (!up) { wait = 2000; start(); } },
      close: function () { closed = true; cur = ''; drop(); }
    };
  };

  // ---- laptop ----------------------------------------------------------------------------------------
  /** o: reply({id, sdp}) puts the answer where the phone reads it, onCmd(cmd), hello() is the full state, onUp(count). */
  Link.host = function (o) {
    var peers = {}; // one per phone (or per open phone page)
    function count() { return Object.keys(peers).filter(function (k) { return peers[k].open; }).length; }
    function end(k) {
      var p = peers[k];
      if (!p) return;
      delete peers[k];
      clearTimeout(p.t);
      try { p.pc.close(); } catch (e) { /* already closed */ }
      o.onUp(count());
    }
    function hear(k, text) {
      var m; try { m = JSON.parse(text); } catch (e) { return; }
      var p = peers[k];
      if (!p || !m || typeof m !== 'object') return;
      p.heard = Date.now();
      if (m.ping) { put(p.ctl, { pong: 1 }); return; }
      o.onCmd(m);
    }
    setInterval(function () { Object.keys(peers).forEach(function (k) { if (peers[k].open && Date.now() - peers[k].heard > 40000) end(k); }); }, 15000);
    return {
      offer: function (c) {
        if (!root.RTCPeerConnection || !c || typeof c.sdp !== 'string' || c.sdp.length > 20000 || !c.id || peers[c.id]) return;
        var ks = Object.keys(peers);
        if (ks.length >= 4) end(ks[0]);
        var k = String(c.id), pc;
        try { pc = new RTCPeerConnection({ iceServers: ICE }); } catch (e) { return; }
        var p = peers[k] = { pc: pc, ctl: null, open: false, heard: Date.now(), t: setTimeout(function () { if (peers[k] && !peers[k].open) end(k); }, 30000) };
        pc.ondatachannel = function (e) {
          var ch = e.channel;
          ch.onmessage = function (m) { hear(k, m.data); };
          if (ch.label !== 'ctl') return;
          p.ctl = ch;
          var ready = function () { p.open = true; p.heard = Date.now(); put(ch, { s: o.hello() }); o.onUp(count()); };
          if (ch.readyState === 'open') ready(); else ch.onopen = ready;
          ch.onclose = function () { end(k); };
        };
        pc.onconnectionstatechange = function () { if (pc.connectionState === 'failed' || pc.connectionState === 'closed') end(k); };
        pc.setRemoteDescription({ type: 'offer', sdp: c.sdp }).then(function () { return pc.createAnswer(); })
          .then(function (d) { return pc.setLocalDescription(d); }).then(function () { return gathered(pc, 1200); })
          .then(function () { if (peers[k]) o.reply({ id: k, sdp: pc.localDescription.sdp }); })
          .catch(function (e) { console.warn('fast link: ' + e); end(k); });
      },
      /** Sends state to every phone on the fast link; false when there is none. */
      state: function (s) { var any = false; Object.keys(peers).forEach(function (k) { if (peers[k].open && put(peers[k].ctl, { s: s })) any = true; }); return any; },
      count: count
    };
  };

  /** Keeps this page's timers running while something covers it: Chrome runs a hidden page's timers once a minute after
      five minutes, unless the page holds an open data channel. So it holds one, to itself; nothing leaves the laptop. */
  Link.awake = function () {
    var a = null, b = null, t = 0;
    function noop() { /* a late address, or a closed end */ }
    function end() { [a, b].forEach(function (p) { if (!p) return; p.onicecandidate = p.onconnectionstatechange = null; try { p.close(); } catch (e) { noop(); } }); a = b = null; }
    function again() { end(); clearTimeout(t); t = setTimeout(start, 10000); }
    function start() {
      clearTimeout(t); end();
      if (!root.RTCPeerConnection) return;
      try { a = new RTCPeerConnection(); b = new RTCPeerConnection(); } catch (e) { return; }
      var x = a, y = b, d = x.createDataChannel('self');
      x.onicecandidate = function (e) { if (e.candidate) y.addIceCandidate(e.candidate).catch(noop); };
      y.onicecandidate = function (e) { if (e.candidate) x.addIceCandidate(e.candidate).catch(noop); };
      x.onconnectionstatechange = function () { if (x === a && x.connectionState === 'failed') again(); };
      d.onclose = function () { if (x === a) again(); };
      x.createOffer().then(function (o) { return x.setLocalDescription(o); }).then(function () { return y.setRemoteDescription(x.localDescription); })
        .then(function () { return y.createAnswer(); }).then(function (o) { return y.setLocalDescription(o); }).then(function () { return x.setRemoteDescription(y.localDescription); })
        .catch(function () { if (x === a) again(); });
    }
    start();
    root.addEventListener('online', start); // another network: the old addresses are gone
  };

  root.Link = Link;
})(window);
