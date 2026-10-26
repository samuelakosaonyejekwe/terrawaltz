/* TerraWaltz service worker: offline app shell, bounded caches for NISAR imagery and map tiles,
   background refresh of watched places. API data is not cached here — the page keeps its own
   timestamped copy (js/core.js getJSON), so offline data is always labelled with its real age. */
'use strict';
importScripts('js/release.js', 'js/idb.js', 'js/shared.js');

/* BUILD is a hash of every file in ASSETS, written by `node tools/build.js`. Any change to the app
   changes this file's bytes, which is what makes browsers install the update. */
var BUILD = 'd1ff2db0bec4';
var ASSETS = [
  './', 'index.html', 'css/app.css',
  'js/theme.js', 'js/release.js', 'js/idb.js', 'js/shared.js', 'js/core.js', 'js/nisar.js', 'js/views.js', 'js/learn.js', 'js/app.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-shadow.png',
  'vendor/qrcode.js', 'manifest.webmanifest',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'
];
var SHELL = 'tw-shell-' + BUILD;
/* Runtime caches and their entry limits (browse images are 0.3–3 MB each, thumbnails ~2 KB, tiles ~20 KB). */
var LIMITS = { 'tw-browse': 60, 'tw-thumbs': 800, 'tw-tiles': 2500 };
var SAVED = 'tw-saved'; /* places the user saved for offline: never trimmed */

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); }));
});
self.addEventListener('activate', function (e) {
  var keep = [SHELL, SAVED].concat(Object.keys(LIMITS));
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return keep.indexOf(k) < 0; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) {
  if (!e.data) return;
  if (e.data.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data.type === 'GET_RELEASE' && e.ports && e.ports[0]) e.ports[0].postMessage(self.TW_RELEASE);
});

var puts = {};
function trim(name) {
  return caches.open(name).then(function (c) {
    return c.keys().then(function (k) {
      var over = k.length - LIMITS[name];
      return over > 0 ? Promise.all(k.slice(0, over).map(function (r) { return c.delete(r); })) : null;
    });
  });
}
/* Cache-first for immutable cross-origin content. Only CORS responses are stored: opaque responses
   are padded to several MB each by browsers and would exhaust storage. */
function cacheFirst(e, name) {
  var req = e.request;
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res && res.ok && res.type === 'cors') {
        var cl = res.clone();
        e.waitUntil(caches.open(name).then(function (c) { return c.put(req, cl); }).then(function () {
          puts[name] = (puts[name] || 0) + 1;
          if (puts[name] % 25 === 0) return trim(name);
        }).catch(function () { /* quota: skip */ }));
      }
      return res;
    });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var u = new URL(req.url);
  if (u.origin === self.location.origin) {
    /* The shell is versioned by BUILD, so serve it from the device: instant start, works offline. */
    if (req.mode === 'navigate') {
      e.respondWith(caches.match('index.html', { cacheName: SHELL }).then(function (h) { return h || fetch(req); }));
      return;
    }
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (h) { return h || fetch(req); }));
    return;
  }
  if (u.hostname === 'nisar.asf.earthdatacloud.nasa.gov' && /\.png$/.test(u.pathname)) {
    e.respondWith(cacheFirst(e, /_thumbnail\.png$/.test(u.pathname) ? 'tw-thumbs' : 'tw-browse'));
    return;
  }
  if (/(^|\.)arcgisonline\.com$|^gibs\.earthdata\.nasa\.gov$|(^|\.)tile\.openstreetmap\.org$/.test(u.hostname)) e.respondWith(cacheFirst(e, 'tw-tiles'));
});

/* Background refresh (installed Chromium apps): same new-pass logic as the page (js/shared.js). */
function refresh() {
  return KV.get('watch').then(function (w) {
    w = w || []; var found = 0;
    return w.reduce(function (p, place) {
      return p.then(function () {
        return fetch(TWS.cmrUrl({ products: TWS.PRODUCT_KEYS, point: [place.lat, place.lon], limit: 60 }))
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
          .then(function (d) { found += TWS.checkPlace(place, ((d.feed && d.feed.entry) || []).map(TWS.parseGranule)); })
          .catch(function () { /* offline or CMR error: try next time */ });
      });
    }, Promise.resolve()).then(function () {
      return KV.set('watch', w).then(function () {
        var total = w.reduce(function (a, p) { return a + (p.newCount || 0); }, 0);
        if (self.navigator && self.navigator.setAppBadge) (total ? self.navigator.setAppBadge(total) : self.navigator.clearAppBadge()).catch(function () { /* unsupported */ });
        if (!found) return;
        return self.clients.matchAll({ type: 'window' }).then(function (cs) {
          cs.forEach(function (c) { c.postMessage({ type: 'NEW_PASSES', count: found }); });
          if (self.Notification && Notification.permission === 'granted') {
            return self.registration.showNotification('New NISAR radar passes', { body: found + ' new acquisition' + (found > 1 ? 's' : '') + ' over your watched places.', icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', tag: 'tw-new' });
          }
        });
      });
    });
  });
}
self.addEventListener('periodicsync', function (e) { if (e.tag === 'nisar-refresh') e.waitUntil(refresh()); });
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  var target = new URL('./#/watch', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    if (cs.length) return cs[0].focus().then(function (c) { return c && c.navigate ? c.navigate(target) : c; });
    return self.clients.openWindow(target);
  }));
});
