/* The few Firebase calls Glass Home and the phone page make, kept by laptop/test/server.mjs. Tests only. */
(function () {
  'use strict';
  function Ts(ms) { this.ms = ms; } Ts.prototype.toMillis = function () { return this.ms; };
  function live(v) { if (Array.isArray(v)) return v.map(live); if (v && typeof v === 'object') { if (v.__ts) return new Ts(v.__ts); var o = {}; Object.keys(v).forEach(function (k) { o[k] = live(v[k]); }); return o; } return v; }
  function write(b) { return fetch('/fake/write', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then(function (r) { if (!r.ok) throw new Error('write'); }); }
  function snap(p, d) { return { id: p.split('/').pop(), exists: !!d, data: function () { return d ? live(d) : undefined; }, ref: doc(p) }; }
  function watch(p, cb) { var es = new EventSource('/fake/watch?p=' + encodeURIComponent(p)); es.onmessage = function (e) { cb(JSON.parse(e.data)); }; return function () { es.close(); }; }
  function doc(p) {
    return { id: p.split('/').pop(), collection: function (n) { return col(p + '/' + n); }, delete: function () { return write({ op: 'delete', p: p }); },
      set: function (d, o) { return write({ op: 'set', p: p, d: d, merge: !!(o && o.merge) }); },
      onSnapshot: function (cb) { return watch(p, function (m) { if (m.all) { var x = m.all.filter(function (y) { return y.p === p; })[0]; cb(snap(p, x && x.d)); } else if (m.p === p) cb(snap(p, m.d)); }); } };
  }
  function col(p) {
    return { doc: function (id) { return doc(p + '/' + id); },
      add: function (d) { return write({ op: 'set', p: p + '/' + Math.random().toString(36).slice(2, 14), d: d }); },
      onSnapshot: function (cb) {
        var have = {};
        return watch(p, function (m) {
          var ch = [];
          (m.all || [{ p: m.p, d: m.d }]).forEach(function (x) { if (x.p === p) return; ch.push({ type: x.d === null ? 'removed' : have[x.p] ? 'modified' : 'added', doc: snap(x.p, x.d) }); if (x.d === null) delete have[x.p]; else have[x.p] = x.d; });
          var docs = Object.keys(have).map(function (k) { return snap(k, have[k]); });
          cb({ docs: docs, size: docs.length, empty: !docs.length, forEach: function (f) { docs.forEach(f); }, docChanges: function () { return ch; } });
        });
      } };
  }
  function App(name) { this.name = name; this.user = name === '[DEFAULT]' && !/signedout/.test(localStorage.getItem('fake') || '') ? { uid: 'u1', getIdToken: function () { return Promise.resolve('fake-u1'); } } : null; this.cbs = []; }
  App.prototype.auth = function () {
    var a = this;
    return { get currentUser() { return a.user; }, onAuthStateChanged: function (cb) { a.cbs.push(cb); setTimeout(function () { cb(a.user); }, 30); return function () { a.cbs = a.cbs.filter(function (x) { return x !== cb; }); }; },
      setPersistence: function () { return Promise.resolve(); }, signInWithCustomToken: function (t) { a.user = { uid: t }; return Promise.resolve({ user: a.user }); },
      signInWithPopup: function () { localStorage.setItem('fake', ''); a.user = { uid: 'u1', getIdToken: function () { return Promise.resolve('fake-u1'); } }; a.cbs.forEach(function (cb) { cb(a.user); }); return Promise.resolve(); } };
  };
  App.prototype.firestore = function () { return { collection: function (n) { return col(n); } }; };
  var fb = window.firebase = { apps: [], initializeApp: function (cfg, name) { var a = new App(name || '[DEFAULT]'); fb.apps.push(a); return a; }, app: function (n) { return fb.apps.filter(function (a) { return a.name === (n || '[DEFAULT]'); })[0]; } };
  fb.auth = function () { return fb.app().auth(); }; fb.auth.Auth = { Persistence: { NONE: 'none' } }; fb.auth.GoogleAuthProvider = function () {};
  fb.firestore = function () { return fb.app().firestore(); }; fb.firestore.FieldValue = { serverTimestamp: function () { return { __now: 1 }; }, delete: function () { return null; } };
})();
