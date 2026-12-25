/* Plays Jarvis's answers when Chrome will not let the page itself make sound yet. */
'use strict';
let now = null;
const stop = () => { if (now) { now.a.pause(); now.done(false); now = null; } };
chrome.runtime.onMessage.addListener((m, from, answer) => {
  if (!m) return false;
  if (m.g === 'hush') { stop(); return false; }
  if (m.g !== 'sound' || !/^data:audio\//.test(m.data)) return false;
  stop();
  const a = new Audio(m.data), me = { a, done: answer };
  now = me;
  const end = (ok) => { if (now === me) { now = null; answer(ok); } };
  a.onended = () => end(true); a.onerror = () => end(false);
  a.play().catch(() => end(false));
  return true;
});
