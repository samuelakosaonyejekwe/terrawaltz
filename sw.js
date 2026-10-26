/* TerraWaltz service worker: offline app shell, cached NISAR imagery and map tiles, background refresh. */
'use strict';
var VERSION = '1.1.0';
var SHELL = 'tw-shell-' + VERSION, IMG = 'tw-nisar-img', TILES = 'tw-tiles', DATA = 'tw-data';
var ASSETS = ['./', 'index.html', 'css/app.css', 'js/idb.js', 'js/core.js', 'js/nisar.js', 'js/views.js', 'js/learn.js', 'js/app.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'vendor/leaflet/images/marker-icon.png', 'vendor/leaflet/images/marker-icon-2x.png', 'vendor/leaflet/images/marker-shadow.png',
  'vendor/qrcode.js', 'manifest.webmanifest', 'version.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png',
  'icons/maskable-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png'];
importScripts('js/idb.js');

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(SHELL).then(function (c) { return c.addAll(ASSETS.map(function (u) { return new Request(u, { cache: 'reload' }); })); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tw-shell-') === 0 && k !== SHELL; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) { if (e.data && e.data.type === 'SKIP_WAITING') self.skipWaiting(); });

function trim(name, max) {
  caches.open(name).then(function (c) { c.keys().then(function (k) { if (k.length > max) Promise.all(k.slice(0, k.length - max).map(function (r) { return c.delete(r); })); }); });
}
function cacheFirst(req, name, max) {
  return caches.open(name).then(function (c) {
    return c.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) { c.put(req, res.clone()); if (Math.random() < 0.05) trim(name, max); }
        return res;
      });
    });
  });
}
/* Copy a response with extra headers (saved-at time, offline marker) so the page can label data age honestly. */
function withHeaders(res, extra) {
  return res.blob().then(function (b) {
    var h = new Headers(res.headers);
    Object.keys(extra).forEach(function (k) { h.set(k, extra[k]); });
    return new Response(b, { status: res.status, statusText: res.statusText, headers: h });
  });
}
function networkFirst(req, name) {
  return fetch(req).then(function (res) {
    if (res && res.ok) {
      var cl = res.clone();
      withHeaders(cl, { 'X-TW-Saved': String(Date.now()) }).then(function (s) { return caches.open(name).then(function (c) { return c.put(req, s); }); }).catch(function () { /* quota */ });
    }
    return res;
  }).catch(function () {
    return caches.match(req).then(function (h) { return h ? withHeaders(h, { 'X-TW-Offline': '1' }) : Response.error(); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request; if (req.method !== 'GET') return;
  var u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (u.pathname.slice(-12) === 'version.json') { e.respondWith(networkFirst(req, SHELL)); return; }
    if (req.mode === 'navigate') {
      e.respondWith(fetch(req).catch(function () { return caches.match('index.html'); }));
      return;
    }
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (h) { return h || fetch(req); }));
    return;
  }
  if (u.hostname === 'nisar.asf.earthdatacloud.nasa.gov' && /\.png$/.test(u.pathname)) { e.respondWith(cacheFirst(req, IMG, 400)); return; }
  if (/basemaps\.cartocdn\.com|arcgisonline\.com|gibs\.earthdata\.nasa\.gov|tile\.openstreetmap\.org/.test(u.hostname)) { e.respondWith(cacheFirst(req, TILES, 3000)); return; }
  if (/cmr\.earthdata\.nasa\.gov|eonet\.gsfc\.nasa\.gov|earthquake\.usgs\.gov/.test(u.hostname)) { e.respondWith(networkFirst(req, DATA)); return; }
});

/* Background refresh (installed Chromium PWAs): look for new NISAR passes over watched places. */
function refresh() {
  var base = 'https://cmr.earthdata.nasa.gov/search/granules.json?collection_concept_id=C2854338529-ASF&collection_concept_id=C2854335566-ASF&collection_concept_id=C2854341702-ASF&collection_concept_id=C2887502657-ASF&sort_key=-start_date&page_size=20';
  return KV.get('watch').then(function (w) {
    w = w || []; var found = 0;
    return w.reduce(function (p, place) {
      return p.then(function () {
        return fetch(base + '&point=' + place.lon.toFixed(4) + ',' + place.lat.toFixed(4)).then(function (r) { return r.json(); }).then(function (d) {
          var e = (d.feed && d.feed.entry) || []; if (!e.length) return;
          if (place.lastSeen) { var n = e.filter(function (x) { return x.time_start > place.lastSeen; }).length; if (n) { place.newCount = (place.newCount || 0) + n; found += n; } }
          if (!place.lastSeen || e[0].time_start > place.lastSeen) place.lastSeen = e[0].time_start;
        }).catch(function () { /* skip */ });
      });
    }, fetch(base, { cache: 'no-store' }).catch(function () { /* warm cache */ })).then(function () {
      return KV.set('watch', w).then(function () {
        var total = w.reduce(function (a, p) { return a + (p.newCount || 0); }, 0);
        if (self.navigator && self.navigator.setAppBadge && total) self.navigator.setAppBadge(total).catch(function () { /* unsupported */ });
        if (!found) return;
        self.clients.matchAll().then(function (cs) { cs.forEach(function (c) { c.postMessage({ type: 'NEW_PASSES', count: found }); }); });
        if (self.Notification && Notification.permission === 'granted') {
          return self.registration.showNotification('New NISAR radar passes', { body: found + ' new acquisition' + (found > 1 ? 's' : '') + ' over your watched places.', icon: 'icons/icon-192.png', badge: 'icons/favicon-32.png', tag: 'tw-new' });
        }
      });
    });
  });
}
self.addEventListener('periodicsync', function (e) { if (e.tag === 'nisar-refresh') e.waitUntil(refresh()); });
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(function (cs) { if (cs.length) return cs[0].focus(); return self.clients.openWindow('./#/watch'); }));
});
