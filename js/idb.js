/* Tiny IndexedDB key-value store shared by the page and the service worker.
   'kv' holds values; 'meta' holds the last-write time of cached API responses so they can be trimmed
   without reading the (large) values. Falls back to memory when IndexedDB is unavailable. */
(function (g) {
  'use strict';
  var DB = 'terrawaltz', STORE = 'kv', META = 'meta', dbp = null, mem = {}, memMeta = {};

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      try {
        var req = g.indexedDB.open(DB, 2);
        req.onupgradeneeded = function () {
          var db = req.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
          if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
          /* v1 cached responses had no timestamps, so they could never be trimmed: drop them once */
          var cur = req.transaction.objectStore(STORE).openCursor();
          cur.onsuccess = function () { var c = cur.result; if (!c) return; if (String(c.key).indexOf('api:') === 0) c.delete(); c.continue(); };
        };
        req.onsuccess = function () {
          var db = req.result;
          db.onversionchange = function () { db.close(); dbp = null; };
          res(db);
        };
        req.onerror = req.onblocked = function () { res(null); };
      } catch (e) { res(null); }
    });
    return dbp;
  }
  /* Run fn(stores) in one transaction; resolves with fn's value (or a request's result) once committed. */
  function tx(stores, mode, fn, fallback) {
    return open().then(function (db) {
      if (!db) return fallback();
      return new Promise(function (res) {
        try {
          var t = db.transaction(stores, mode), out = fn(stores.map(function (s) { return t.objectStore(s); }));
          t.oncomplete = function () { res(out && out.__r ? out.__r.result : out); };
          t.onerror = t.onabort = function () { res(undefined); };
        } catch (e) { res(fallback()); }
      });
    });
  }

  g.KV = {
    get: function (k) {
      return tx([STORE], 'readonly', function (s) { return { __r: s[0].get(k) }; }, function () { return mem[k]; });
    },
    set: function (k, v) {
      return tx([STORE], 'readwrite', function (s) { s[0].put(v, k); return true; }, function () { mem[k] = v; return true; });
    },
    del: function (k) {
      return tx([STORE, META], 'readwrite', function (s) { s[0].delete(k); s[1].delete(k); return true; }, function () { delete mem[k]; delete memMeta[k]; return true; });
    },
    /* Store a cached response and its timestamp atomically. */
    setCached: function (k, v, t) {
      return tx([STORE, META], 'readwrite', function (s) { s[0].put(v, k); s[1].put(t, k); return true; }, function () { mem[k] = v; memMeta[k] = t; return true; });
    },
    /* Delete the oldest cached responses beyond `max`, never touching keys for which keep(key) is true. */
    trim: function (max, keep) {
      return tx([META], 'readonly', function (s) {
        var out = { list: [] }, req = s[0].openCursor();
        req.onsuccess = function () { var c = req.result; if (c) { out.list.push([c.key, c.value]); c.continue(); } };
        return out;
      }, function () { return { list: Object.keys(memMeta).map(function (k) { return [k, memMeta[k]]; }) }; }).then(function (r) {
        var list = (r && r.list || []).filter(function (e) { return !keep(e[0]); }).sort(function (a, b) { return b[1] - a[1]; });
        var drop = list.slice(max);
        return Promise.all(drop.map(function (e) { return g.KV.del(e[0]); })).then(function () { return drop.length; });
      });
    }
  };
})(typeof self !== 'undefined' ? self : this);
