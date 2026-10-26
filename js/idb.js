/* Tiny IndexedDB key-value store shared by the page and the service worker.
   Falls back to memory when IndexedDB is unavailable (private mode, old browsers). */
(function (g) {
  'use strict';
  var DB = 'terrawaltz', STORE = 'kv', dbp = null, mem = {};

  function open() {
    if (dbp) return dbp;
    dbp = new Promise(function (res) {
      try {
        var req = g.indexedDB.open(DB, 1);
        req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
        req.onsuccess = function () { res(req.result); };
        req.onerror = function () { res(null); };
        req.onblocked = function () { res(null); };
      } catch (e) { res(null); }
    });
    return dbp;
  }

  function tx(mode, fn) {
    return open().then(function (db) {
      if (!db) return fn(null);
      return new Promise(function (res) {
        try {
          var t = db.transaction(STORE, mode), s = t.objectStore(STORE), out = fn(s);
          t.oncomplete = function () { res(out && out.__r ? out.__r.result : out); };
          t.onerror = t.onabort = function () { res(undefined); };
        } catch (e) { res(fn(null)); }
      });
    });
  }

  g.KV = {
    get: function (k) {
      return tx('readonly', function (s) {
        if (!s) return mem[k];
        return { __r: s.get(k) };
      });
    },
    set: function (k, v) {
      return tx('readwrite', function (s) {
        if (!s) { mem[k] = v; return true; }
        s.put(v, k); return true;
      });
    },
    del: function (k) {
      return tx('readwrite', function (s) {
        if (!s) { delete mem[k]; return true; }
        s.delete(k); return true;
      });
    }
  };
})(typeof self !== 'undefined' ? self : this);
