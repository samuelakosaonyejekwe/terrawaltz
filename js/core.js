/* TerraWaltz core: helpers, storage, networking, router, history arrows, install + update flows. */
(function (g) {
  'use strict';
  var TW = g.TW = { version: g.TW_RELEASE.version, release: g.TW_RELEASE, views: {} };

  /* ---------- DOM helpers ---------- */
  TW.$ = function (sel, root) { return (root || document).querySelector(sel); };
  TW.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  var ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  TW.esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ESC[c]; }); };
  TW.el = function (tag, cls, htmlStr) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (htmlStr != null) e.innerHTML = htmlStr;
    return e;
  };
  TW.on = function (root, ev, sel, fn) {
    root.addEventListener(ev, function (e) {
      var t = e.target.closest ? e.target.closest(sel) : null;
      if (t && root.contains(t)) fn(e, t);
    });
  };
  TW.debounce = function (fn, ms) {
    var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms); };
  };

  /* ---------- formatting ---------- */
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  TW.fmtDate = function (d) { d = new Date(d); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + ' ' + d.getUTCFullYear(); };
  TW.fmtShort = function (d) { d = new Date(d); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + " '" + String(d.getUTCFullYear()).slice(2); };
  TW.fmtDT = function (d) { d = new Date(d); return TW.fmtDate(d) + ' ' + ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2) + ' UTC'; };
  TW.ago = function (d) {
    var s = (Date.now() - new Date(d).getTime()) / 1000;
    if (s < 0) return 'just now';
    if (s < 90) return Math.round(s) + ' s ago';
    if (s < 5400) return Math.round(s / 60) + ' min ago';
    if (s < 129600) return Math.round(s / 3600) + ' h ago';
    return Math.round(s / 86400) + ' days ago';
  };
  TW.num = function (n) { return n == null ? '—' : Number(n).toLocaleString('en-US'); };
  TW.days = function (a, b) { return Math.round((new Date(b) - new Date(a)) / 864e5); };
  TW.fmtLL = function (lat, lon) {
    return Math.abs(lat).toFixed(3) + '°' + (lat >= 0 ? 'N' : 'S') + ', ' + Math.abs(lon).toFixed(3) + '°' + (lon >= 0 ? 'E' : 'W');
  };

  /* ---------- preferences (localStorage, safe) ---------- */
  TW.pref = {
    get: function (k, d) { try { var v = localStorage.getItem('tw.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('tw.' + k, JSON.stringify(v)); } catch (e) { /* storage off */ } }
  };

  /* ---------- toasts & modal ---------- */
  TW.toast = function (msg, kind, ms) {
    var box = TW.$('#toasts'), t = TW.el('div', 'toast' + (kind === 'err' ? ' err' : ''));
    t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 320); }, ms || 3800);
  };
  TW.modal = function (innerHtml, opts) {
    opts = opts || {};
    var root = TW.$('#modalRoot'), bg = TW.el('div', 'modal-bg'), opener = document.activeElement;
    bg.setAttribute('role', 'dialog'); bg.setAttribute('aria-modal', 'true');
    if (opts.persist) bg.setAttribute('data-persist', '1');
    bg._close = function () { close(); };
    bg.innerHTML = '<div class="modal"><button class="x" aria-label="Close">✕</button>' + innerHtml + '</div>';
    function close() {
      bg.remove(); document.removeEventListener('keydown', key);
      if (opener && opener.focus && document.contains(opener)) opener.focus();
      if (opts.onClose) opts.onClose();
    }
    function key(e) { if (e.key === 'Escape') close(); }
    bg.addEventListener('click', function (e) { if (e.target === bg || e.target.closest('.x') || e.target.closest('[data-close]')) close(); });
    document.addEventListener('keydown', key);
    root.appendChild(bg);
    var f = bg.querySelector('.btn-primary, .btn-lime, .x'); if (f) f.focus();
    return { el: bg, close: close };
  };

  /* ---------- networking with offline cache ---------- */
  TW.online = function () { return navigator.onLine !== false; };
  function fetchT(url, ms, opts) {
    opts = opts || {};
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctl) opts.signal = ctl.signal;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, ms || 20000);
    return fetch(url, opts).then(function (r) { clearTimeout(timer); return r; }, function (e) { clearTimeout(timer); throw e; });
  }
  TW.fetchT = fetchT;
  /* Fetch JSON live; on success keep a timestamped copy, on failure (offline, server error) return that
     copy marked stale with its real age. This is the only offline store for API data. */
  var API_MAX = 160, writes = 0;
  TW.pinned = function (key) { return /^api:(watch:|saved:)/.test(key) || (TW._pins || {})[key]; };
  TW.getJSON = function (url, o) {
    o = o || {};
    var key = 'api:' + (o.key || url);
    return fetchT(url, o.timeout || 25000, { mode: 'cors', credentials: 'omit' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var hits = r.headers.get('CMR-Hits');
      return r.json().then(function (data) {
        var rec = { t: Date.now(), data: data, hits: hits == null ? null : +hits };
        KV.setCached(key, rec, rec.t).then(function () { if (++writes % 20 === 0) TW.trimCache(); });
        return { data: data, hits: rec.hits, time: rec.t, stale: false };
      });
    }).catch(function (err) {
      return KV.get(key).then(function (rec) {
        if (rec) return { data: rec.data, hits: rec.hits, time: rec.t, stale: true };
        throw err;
      });
    });
  };
  /* Keep the newest API_MAX cached responses; watched and saved-offline places are never dropped. */
  TW.trimCache = function () {
    return KV.get('pins').then(function (pins) {
      TW._pins = {}; (pins || []).forEach(function (k) { TW._pins[k] = 1; });
      return KV.trim(API_MAX, TW.pinned);
    });
  };
  TW.pin = function (keys) {
    return KV.get('pins').then(function (pins) {
      pins = pins || [];
      keys.forEach(function (k) { if (pins.indexOf(k) < 0) pins.push(k); });
      return KV.set('pins', pins);
    });
  };

  /* ---------- router + history arrows ---------- */
  var cur = 0, cleanup = null;
  function maxIdx() { try { return +(sessionStorage.getItem('tw.max') || 0); } catch (e) { return cur; } }
  function setMax(v) { try { sessionStorage.setItem('tw.max', String(v)); } catch (e) { /* noop */ } }
  TW.parseHash = function () {
    var h = (location.hash || '#/').slice(1), q = h.indexOf('?');
    var path = (q >= 0 ? h.slice(0, q) : h).replace(/^\/+|\/+$/g, '') || 'live';
    var params = {};
    if (q >= 0) h.slice(q + 1).split('&').forEach(function (kv) {
      if (!kv) return;
      var p = kv.split('=');
      try { params[decodeURIComponent(p[0])] = decodeURIComponent(p.slice(1).join('=')); } catch (e) { /* malformed %-escape: ignore */ }
    });
    return { name: path.split('/')[0], params: params };
  };
  TW.buildHash = function (name, params) {
    var q = Object.keys(params || {}).filter(function (k) { return params[k] != null && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return '#/' + (name === 'live' ? '' : name) + (q ? '?' + q : '');
  };
  TW.go = function (name, params) { location.hash = TW.buildHash(name, params); };
  /* Update the address bar without creating a history step (in-page state). */
  TW.setParams = function (params) {
    var r = TW.parseHash();
    try { history.replaceState({ idx: cur }, '', TW.buildHash(r.name, params)); } catch (e) { /* noop */ }
  };
  function updateArrows() {
    TW.$('#navBack').disabled = cur <= 0;
    TW.$('#navFwd').disabled = cur >= maxIdx();
  }
  function render() {
    var r = TW.parseHash(), view = TW.views[r.name] || TW.views.live;
    if (cleanup) { try { cleanup(); } catch (e) { /* noop */ } cleanup = null; }
    TW.$$('#modalRoot .modal-bg:not([data-persist])').forEach(function (m) { m._close(); });
    TW.$$('[data-route]').forEach(function (a) {
      var on = a.getAttribute('data-route') === r.name || (a.getAttribute('data-route') === 'more' && /^(watch|learn|about|install|more)$/.test(r.name));
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    var main = TW.$('#main');
    main.innerHTML = '';
    var page = TW.el('div', 'page');
    main.appendChild(page);
    document.title = (view.title ? view.title + ' · ' : '') + 'TerraWaltz — NISAR Surface Change Studio';
    try { cleanup = view.render(page, r.params) || null; }
    catch (e) { page.innerHTML = '<div class="empty">Something went wrong rendering this page. <br><span class="small mono">' + TW.esc(e.message) + '</span></div>'; }
    window.scrollTo(0, 0);
    updateArrows();
  }
  function onNav() {
    var st = history.state;
    if (st && typeof st.idx === 'number') cur = st.idx;
    else { cur = cur + 1; setMax(cur); try { history.replaceState({ idx: cur }, ''); } catch (e) { /* noop */ } }
    render();
  }
  TW.startRouter = function () {
    var st = history.state;
    if (st && typeof st.idx === 'number') cur = st.idx;
    else { cur = 0; setMax(0); try { history.replaceState({ idx: 0 }, ''); } catch (e) { /* noop */ } }
    if (cur > maxIdx()) setMax(cur);
    window.addEventListener('hashchange', onNav);
    TW.$('#navBack').addEventListener('click', function () { if (cur > 0) history.back(); });
    TW.$('#navFwd').addEventListener('click', function () { if (cur < maxIdx()) history.forward(); });
    document.addEventListener('keydown', function (e) {
      if (!e.altKey) return;
      if (e.key === 'ArrowLeft' && cur > 0) { e.preventDefault(); history.back(); }
      if (e.key === 'ArrowRight' && cur < maxIdx()) { e.preventDefault(); history.forward(); }
    });
    render();
  };

  /* ---------- theme ---------- */
  TW.initTheme = function () {
    /* js/theme.js already applied the theme before first paint; this wires the toggle. */
    function apply(t, save) {
      document.documentElement.setAttribute('data-theme', t);
      var m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = t === 'dark' ? '#120c2c' : '#ffffff';
      if (save) TW.pref.set('theme', t);
    }
    TW.$('#themeBtn').addEventListener('click', function () {
      apply(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true);
      TW.toast('Theme changed — maps use the matching style when you open the next page.');
    });
    if (window.matchMedia) {
      var mq = matchMedia('(prefers-color-scheme: light)'), follow = function (e) { if (!TW.pref.get('theme', null)) apply(e.matches ? 'light' : 'dark', false); };
      if (mq.addEventListener) mq.addEventListener('change', follow); else if (mq.addListener) mq.addListener(follow);
    }
  };

  /* ---------- connectivity ---------- */
  TW.initNet = function () {
    var n = TW.$('#netStatus');
    function upd(announce) {
      var on = TW.online();
      n.classList.toggle('off', !on);
      n.title = on ? 'Online — live NISAR data' : 'Offline — showing saved data';
      if (announce) TW.toast(on ? 'Back online — refreshing live NISAR data' : 'You are offline. TerraWaltz keeps working with saved data.', on ? '' : 'err');
      if (announce && on && TW.onReconnect) TW.onReconnect();
    }
    window.addEventListener('online', function () { upd(true); });
    window.addEventListener('offline', function () { upd(true); });
    upd(false);
  };

  /* ---------- install ---------- */
  var deferredPrompt = null;
  TW.isStandalone = function () {
    return (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  };
  TW.platform = function () {
    var ua = navigator.userAgent || '', p = navigator.platform || '';
    var iOS = /iPad|iPhone|iPod/.test(ua) || (p === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (iOS) return 'ios';
    if (/Android/i.test(ua)) return 'android';
    if (/Mac/i.test(p)) return 'mac';
    if (/Win/i.test(p)) return 'windows';
    if (/Linux|CrOS/i.test(p + ua)) return 'linux';
    return 'other';
  };
  TW.canPrompt = function () { return !!deferredPrompt; };
  TW.promptInstall = function () {
    if (!deferredPrompt) { TW.go('install'); return Promise.resolve(false); }
    var p = deferredPrompt; deferredPrompt = null;
    p.prompt();
    return p.userChoice.then(function (c) {
      if (c && c.outcome === 'accepted') TW.toast('Installing TerraWaltz… it will appear with your apps.');
      return c && c.outcome === 'accepted';
    });
  };
  TW.initInstall = function () {
    var btn = TW.$('#installBtn');
    window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); deferredPrompt = e; btn.classList.add('ready'); });
    window.addEventListener('appinstalled', function () { deferredPrompt = null; TW.toast('TerraWaltz installed! Works offline and in airplane mode.'); });
    if (TW.isStandalone()) { btn.querySelector('span').textContent = 'Offline ✓'; btn.setAttribute('aria-label', 'App installed — offline options'); }
    btn.addEventListener('click', function () {
      if (deferredPrompt) TW.promptInstall(); else TW.go('install');
    });
  };

  /* ---------- service worker + update popups ---------- */
  var swReg = null, userUpdate = false;
  function notesHtml(rel) {
    return rel && rel.notes ? '<ul>' + rel.notes.map(function (n) { return '<li>' + TW.esc(n) + '</li>'; }).join('') + '</ul>' : '';
  }
  /* Ask the waiting (new) service worker which release it carries — works offline, no extra request. */
  function releaseOf(worker) {
    return new Promise(function (res) {
      if (!worker || typeof MessageChannel === 'undefined') return res(null);
      var ch = new MessageChannel(), done = setTimeout(function () { res(null); }, 2000);
      ch.port1.onmessage = function (e) { clearTimeout(done); res(e.data || null); };
      worker.postMessage({ type: 'GET_RELEASE' }, [ch.port2]);
    });
  }
  function showUpdateModal(worker) {
    if (TW._updShown) return; TW._updShown = true;
    releaseOf(worker).then(function (rel) {
      var m = TW.modal('<div class="update-badge">● Update available' + (rel ? ' — v' + TW.esc(rel.version) : '') + '</div>' +
        '<h2>A new version of TerraWaltz is ready</h2><p class="muted">Update now to get the latest features and fixes. Your saved places and offline data are kept.</p>' + notesHtml(rel) +
        '<div class="btn-row" style="margin-top:12px"><button class="btn btn-lime" id="doUpdate">Update now</button><button class="btn btn-ghost" data-close>Later</button></div>',
        { persist: true, onClose: function () { TW._updShown = false; } });
      TW.$('#doUpdate', m.el).addEventListener('click', function () {
        userUpdate = true;
        TW.pref.set('justUpdated', true);
        worker.postMessage({ type: 'SKIP_WAITING' });
      });
    });
  }
  TW.initSW = function () {
    if (TW.pref.get('justUpdated', null)) {
      TW.pref.set('justUpdated', null);
      TW.modal('<div class="update-badge">✓ Updated</div><h2>TerraWaltz v' + TW.esc(TW.version) + '</h2><p class="muted">What\'s new:</p>' + notesHtml(TW.release) +
        '<div class="btn-row"><button class="btn btn-primary" data-close>Great!</button></div>', { persist: true });
    }
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    var hadController = !!navigator.serviceWorker.controller, reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      /* first install also fires this (clients.claim) — only an actual update should reload */
      if (!hadController || reloading) { hadController = true; return; }
      if (userUpdate) { reloading = true; location.reload(); return; }
      TW.modal('<h2>TerraWaltz was updated</h2><p class="muted">It was updated in another window. Reload to use the new version.</p><div class="btn-row"><button class="btn btn-lime" id="doReload">Reload</button><button class="btn btn-ghost" data-close>Later</button></div>', { persist: true })
        .el.querySelector('#doReload').addEventListener('click', function () { TW.pref.set('justUpdated', true); location.reload(); });
    });
    navigator.serviceWorker.addEventListener('message', function (e) {
      if (e.data && e.data.type === 'NEW_PASSES' && TW.onBackgroundData) TW.onBackgroundData(e.data);
    });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(function (reg) {
      swReg = reg;
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateModal(reg.waiting);
      reg.addEventListener('updatefound', function () {
        var w = reg.installing; if (!w) return;
        w.addEventListener('statechange', function () {
          if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdateModal(w);
        });
      });
      var check = function () { reg.update().catch(function () { /* offline */ }); };
      setInterval(check, 30 * 60 * 1000);
      document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
      TW.registerPeriodic();
    }).catch(function () { /* SW unsupported here */ });
  };
  /* Ask the browser to wake the app in the background to pull fresh NISAR passes (installed Chromium apps). */
  TW.registerPeriodic = function () {
    if (!swReg || !swReg.periodicSync) return Promise.resolve(false);
    return (navigator.permissions ? navigator.permissions.query({ name: 'periodic-background-sync' }) : Promise.resolve({ state: 'granted' }))
      .then(function (s) {
        if (s.state !== 'granted') return false;
        return swReg.periodicSync.register('nisar-refresh', { minInterval: 6 * 60 * 60 * 1000 }).then(function () { return true; });
      }).catch(function () { return false; });
  };
  /* Resolves with the active registration (or null), waiting briefly while it starts up. */
  TW.getReg = function () {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return Promise.resolve(null);
    return Promise.race([navigator.serviceWorker.ready, new Promise(function (r) { setTimeout(function () { r(swReg); }, 3000); })]);
  };
  TW.swReg = function () { return swReg; };
})(window);
