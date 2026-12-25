/* On Glass Home's own page only: passes messages between that page and the add-on's background, both ways. */
(() => {
  'use strict';
  if (window.__glassHomeLink) return;
  window.__glassHomeLink = true;
  const toPage = (m) => window.postMessage({ glassExt: m }, location.origin);
  const send = (m) => {
    try {
      chrome.runtime.sendMessage({ g: 'page', m }).then((r) => { if (m.id) toPage({ m: 'reply', id: m.id, r: r === undefined ? null : r }); }, () => { if (m.id) toPage({ m: 'reply', id: m.id, r: null }); });
    } catch (e) { toPage({ m: 'gone' }); } // the add-on was updated or removed: a reload of the page connects the new one
  };
  window.addEventListener('message', (e) => { if (e.source === window && e.origin === location.origin && e.data && e.data.glassPage) send(e.data.glassPage); });
  chrome.runtime.onMessage.addListener((m) => { if (m && m.g === 'ext') toPage(m.m); });
  send({ m: 'hi' });
  const sight = () => send({ m: 'sight', hidden: document.hidden }); // the laptop may rest when nobody can see it (bg.js)
  document.addEventListener('visibilitychange', sight); sight();
})();
