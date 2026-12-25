/* YouTube's TV pages ask the browser what it is, besides the header bg.js sets: answer the same there. Runs only on
   www.youtube.com/tv, before the page's own scripts. */
(() => {
  const ua = 'Mozilla/5.0 (PS4; Leanback Shell) Cobalt/26.lts.0-qa; compatible; GlassHome';
  const set = (k, v) => Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true });
  set('userAgent', ua); set('appVersion', ua.replace(/^Mozilla\//, '')); set('vendor', ''); set('userAgentData', undefined);
})();
