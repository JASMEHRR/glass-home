/* Glass Home's live link to the phone page on Ascend (ascend.../tv).
   The page writes commands to Firestore users/{uid}/tvs/{tvId}/cmds; this listens live, hands each one to
   app.js and deletes it, and keeps users/{uid}/tvs/{tvId} up to date (apps, screen, Jarvis log).
   The TV signs in with a custom token from Ascend's /api/tv/session (claims tv:true and its tvId), which Ascend's
   Firestore rules limit to that TV's own documents. Before pairing it shows a 6-digit code instead.
   The laptop version (laptop/) also passes app, a name for its own Firebase app: the page shares its address with
   Ascend, and signing in as a TV must not sign Ascend out in that browser. It can pair itself (R.selfPair) when
   Ascend is signed in there, and adds a direct link to the phone (link.js). */
(function (root) {
  'use strict';
  // Ascend's public web config (not secret: the same values Ascend's own site ships).
  var CFG = {"apiKey": "AIzaSyCD72xKQAPXBJl3uO783CL-sbRCScK77fE", "authDomain": "ascend-57d4e.firebaseapp.com", "projectId": "ascend-57d4e", "storageBucket": "ascend-57d4e.firebasestorage.app", "messagingSenderId": "632580482199", "appId": "1:632580482199:web:3f071f1be50afcfb1db5d2"};
  var R = { state: 'off', code: '', uid: '' };
  var db = null, stateRef = null, unsub = null, pending = null, pushT = 0, retryT = 0, opts = null, soon = false;

  function post(path, body) {
    return root.Data.get(opts.url.replace(/\/+$/, '') + path, JSON.stringify(body), 0).then(function (t) { return JSON.parse(t); });
  }

  /** A Firebase app by name, made once. No name: the default one, as on the TV. */
  function appOf(name) {
    var want = name || '[DEFAULT]', f = root.firebase;
    return f.apps.filter(function (a) { return a.name === want; })[0] || (name ? f.initializeApp(CFG, name) : f.initializeApp(CFG));
  }

  /** Who is signed in to Ascend in this browser (the laptop version), or null. */
  R.owner = function () {
    return new Promise(function (done) {
      if (!root.firebase) { done(null); return; }
      var t = setTimeout(function () { done(null); }, 8000);
      var off = appOf('').auth().onAuthStateChanged(function (u) { clearTimeout(t); setTimeout(function () { off(); }, 0); done(u); }, function () { clearTimeout(t); done(null); });
    });
  };
  /** Links this browser's own key to the account signed in to Ascend here: no code to type. Resolves true when linked. */
  R.selfPair = function (url, key) {
    var base = url.replace(/\/+$/, '');
    function call(path, body, token) {
      var h = { 'Content-Type': 'application/json' };
      if (token) h.Authorization = 'Bearer ' + token;
      return fetch(base + path, { method: 'POST', headers: h, body: JSON.stringify(body) }).then(function (r) { return r.json(); });
    }
    return R.owner().then(function (u) {
      if (!u) return false;
      return call('/api/tv/pair-code', { key: key }).then(function (p) {
        if (p.paired) return true;
        if (!p.code) return false;
        return u.getIdToken().then(function (t) { return call('/api/tv/pair', { code: p.code }, t); }).then(function (j) { return !!j.ok; });
      });
    }).catch(function (e) { console.warn('self pairing failed: ' + e); return false; });
  };

  /** opts: {url, key, cfg?, app?, onCmd(cmd), onChange()} */
  R.start = function (o) {
    opts = o;
    if (o.cfg) CFG = o.cfg;
    clearTimeout(retryT);
    if (!o.url || !o.key || !root.firebase) { R.state = 'off'; o.onChange(); return; }
    if (R.state !== 'pair') R.state = 'connecting';
    post('/api/tv/session', { key: o.key }).then(function (s) {
      if (s.paired && s.token) return signIn(s.uid, s.token, s.tvId);
      // Not paired: keep showing one code for 9 minutes (codes last 10), checking every 8 s.
      if (R.code && Date.now() - R.codeAt < 9 * 60000) {
        if (R.state !== 'pair') { R.state = 'pair'; o.onChange(); }
        retryT = setTimeout(function () { R.start(o); }, 8000);
        return;
      }
      return post('/api/tv/pair-code', { key: o.key }).then(function (p) {
        R.state = p.paired ? 'connecting' : 'pair';
        R.code = p.code || ''; R.codeAt = Date.now();
        o.onChange();
        retryT = setTimeout(function () { R.start(o); }, p.paired ? 3000 : 8000);
      });
    }).catch(function () {
      R.state = 'offline';
      o.onChange();
      retryT = setTimeout(function () { R.start(o); }, 30000);
    });
  };

  function signIn(uid, token, tvId) {
    var app = appOf(opts.app), auth = app.auth();
    return auth.setPersistence(root.firebase.auth.Auth.Persistence.NONE).then(function () {
      return auth.signInWithCustomToken(token);
    }).then(function () {
      R.uid = uid; R.code = '';
      db = app.firestore();
      var me = db.collection('users').doc(uid), cmds;
      // one account, several TVs: each has its own state document and command inbox (Ascend tv-routes.ts)
      if (tvId) { stateRef = me.collection('tvs').doc(tvId); cmds = stateRef.collection('cmds'); }
      else { stateRef = me.collection('tvState').doc('main'); cmds = me.collection('tvCmds'); }
      R.tvId = tvId || '';
      if (unsub) unsub();
      // Commands more than a minute old were meant for a TV that was off: drop them. Their time is the server's, so
      // this clock may be off: best is the shortest delay seen so far, and later ones are judged against it.
      var first = true, best = Infinity;
      unsub = cmds.onSnapshot(function (snap) {
        // several can come in one delivery, in the order of their random names: back to the order they were sent in
        var list = snap.docChanges().filter(function (ch) { return ch.type === 'added'; }).map(function (ch) { return { doc: ch.doc, d: ch.doc.data() }; });
        var sent = function (x) { return x.d.at && x.d.at.toMillis ? x.d.at.toMillis() + (x.d.at.nanoseconds || 0) % 1e6 / 1e6 : 9e15; };
        list.sort(function (a, b) { return sent(a) - sent(b); });
        list.forEach(function (x) {
          var d = x.d, late = d.at && d.at.toMillis ? Date.now() - d.at.toMillis() : 0;
          var ok = late < 60000 || (!first && late - best < 60000);
          best = Math.min(best, late);
          x.doc.ref.delete().catch(function () { /* someone else cleaned it */ });
          if (ok) { try { opts.onCmd(d); } catch (e) { console.warn('relay command failed: ' + e); } }
        });
        first = false;
      }, function (e) {
        console.warn('relay listen failed: ' + e);
        R.state = 'offline'; opts.onChange();
        retryT = setTimeout(function () { R.start(opts); }, 15000);
      });
      R.state = 'paired';
      opts.onChange();
      R.push(pending || {});
    }).catch(function (e) {
      console.warn('relay sign-in failed: ' + e);
      R.state = 'offline'; opts.onChange();
      retryT = setTimeout(function () { R.start(opts); }, 30000);
    });
  }

  /** Lets go of the phone (another Glass Home window in this browser took over). */
  R.stop = function () { clearTimeout(retryT); clearTimeout(pushT); if (unsub) unsub(); unsub = null; stateRef = null; R.state = 'off'; R.onPush = null; if (opts) opts.onChange = function () {}; };

  /** Sends the TV's state to the phone page (merged, at most twice a second). */
  R.push = function (s) {
    if (R.onPush) R.onPush(s); // the laptop's direct link gets it at once
    pending = Object.assign(pending || {}, s);
    if (!stateRef) return;
    // The laptop's page is hidden while a film covers it, and Chrome may sit on a hidden page's timers for a minute:
    // there it goes out at once (whatever this same moment still adds goes along), waiting timer or not.
    if (opts.app && document.hidden) { if (!soon) { soon = true; Promise.resolve().then(write); } return; }
    if (!pushT) pushT = setTimeout(write, 500);
  };
  function write() {
    clearTimeout(pushT); pushT = 0; soon = false;
    if (!pending || !stateRef) return;
    var out = pending; pending = null;
    out.seen = root.firebase.firestore.FieldValue.serverTimestamp();
    stateRef.set(out, { merge: true }).catch(function (e) { console.warn('relay state failed: ' + e); });
  }

  root.Relay = R;
})(window);
