/* TerraWaltz bootstrap. */
(function () {
  'use strict';
  var TW = window.TW;
  /* Hide broken thumbnails (CSP forbids inline onerror handlers). */
  document.addEventListener('error', function (e) {
    var t = e.target; if (t && t.tagName === 'IMG' && !t.dataset.keep) t.style.visibility = 'hidden';
  }, true);
  if (typeof L === 'undefined') {
    document.getElementById('main').innerHTML = '<div class="page"><div class="empty">The map engine failed to load. Please reload.</div></div>';
    return;
  }
  TW.initTheme();
  TW.initNet();
  TW.initInstall();
  TW.startRouter();
  TW.initSW();
  TW.trimCache().catch(function () { /* storage unavailable */ });
  /* Fresh data on every open: check watched places shortly after start-up and whenever we come back online. */
  setTimeout(function () { TW.checkWatch(false).catch(function () { /* offline */ }); }, 4000);
  window.addEventListener('online', function () { TW.checkWatch(false).catch(function () { /* noop */ }); });
  /* Catch up whenever the user returns to the app (iOS resumes suspended web apps instead of reloading them). */
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && TW.online() && Date.now() - (TW.lastWatchCheck || 0) > 10 * 60 * 1000) TW.checkWatch(false).catch(function () { /* noop */ });
  });
  TW.onBackgroundData = function (d) { if (d && d.count) TW.toast('★ ' + d.count + ' new NISAR pass' + (d.count > 1 ? 'es' : '') + ' over your watched places'); };
})();
