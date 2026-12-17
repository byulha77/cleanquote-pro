/* ============================================================
   CleanQuote Pro — storage layer
   IndexedDB first (survives iOS Safari 7-day ITP cleanup),
   transparent localStorage fallback for private mode / blocked IDB.
   ============================================================ */
(function (global) {
  'use strict';

  var DB_NAME = 'cleanquote-pro';
  var DB_VERSION = 1;
  var STORES = ['settings', 'clients', 'quotes'];
  var FB_PREFIX = 'cqp:';

  var db = null;
  var mode = 'indexeddb';

  /* ---------- localStorage fallback ---------- */
  function fbRead(store) {
    try {
      var raw = localStorage.getItem(FB_PREFIX + store);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  }
  function fbWrite(store, map) {
    try {
      localStorage.setItem(FB_PREFIX + store, JSON.stringify(map));
    } catch (e) {
      /* storage full or blocked — nothing else to fall back to */
    }
  }
  function fbKey(store, rec) {
    return store === 'settings' ? rec.key : rec.id;
  }

  /* ---------- IndexedDB ---------- */
  function openDB() {
    return new Promise(function (resolve) {
      if (!('indexedDB' in global)) { mode = 'localstorage'; resolve(null); return; }
      var req;
      try {
        req = global.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        mode = 'localstorage';
        resolve(null);
        return;
      }
      req.onupgradeneeded = function () {
        var d = req.result;
        if (!d.objectStoreNames.contains('settings')) {
          d.createObjectStore('settings', { keyPath: 'key' });
        }
        if (!d.objectStoreNames.contains('clients')) {
          var cs = d.createObjectStore('clients', { keyPath: 'id' });
          cs.createIndex('name', 'name', { unique: false });
        }
        if (!d.objectStoreNames.contains('quotes')) {
          var qs = d.createObjectStore('quotes', { keyPath: 'id' });
          qs.createIndex('clientId', 'clientId', { unique: false });
        }
      };
      req.onsuccess = function () { db = req.result; resolve(db); };
      req.onerror = function () { mode = 'localstorage'; resolve(null); };
      req.onblocked = function () { mode = 'localstorage'; resolve(null); };
    });
  }

  function tx(store, modeName) {
    return db.transaction(store, modeName).objectStore(store);
  }

  function reqPromise(request) {
    return new Promise(function (resolve, reject) {
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  /* ---------- public ---------- */
  var ready = openDB();

  function getSettings() {
    return ready.then(function () {
      if (mode === 'localstorage') {
        var m = fbRead('settings');
        return m.app ? m.app.value : null;
      }
      return reqPromise(tx('settings', 'readonly').get('app')).then(function (rec) {
        return rec ? rec.value : null;
      });
    }).catch(function (err) {
      console.warn('[CleanQuote] settings read failed', err);
      return null;
    });
  }

  function saveSettings(value) {
    return ready.then(function () {
      if (mode === 'localstorage') {
        var m = fbRead('settings');
        m.app = { key: 'app', value: value };
        fbWrite('settings', m);
        return true;
      }
      return reqPromise(tx('settings', 'readwrite').put({ key: 'app', value: value })).then(function () { return true; });
    }).catch(function (err) {
      console.warn('[CleanQuote] settings write failed', err);
      return false;
    });
  }

  function getAll(store) {
    return ready.then(function () {
      if (mode === 'localstorage') {
        var m = fbRead(store);
        return Object.keys(m).map(function (k) { return m[k]; });
      }
      return reqPromise(tx(store, 'readonly').getAll());
    }).catch(function (err) {
      console.warn('[CleanQuote] ' + store + ' read failed', err);
      return [];
    });
  }

  function put(store, record) {
    return ready.then(function () {
      if (mode === 'localstorage') {
        var m = fbRead(store);
        m[fbKey(store, record)] = record;
        fbWrite(store, m);
        return record;
      }
      return reqPromise(tx(store, 'readwrite').put(record)).then(function () { return record; });
    }).catch(function (err) {
      console.warn('[CleanQuote] ' + store + ' write failed', err);
      return null;
    });
  }

  function remove(store, key) {
    return ready.then(function () {
      if (mode === 'localstorage') {
        var m = fbRead(store);
        delete m[key];
        fbWrite(store, m);
        return true;
      }
      return reqPromise(tx(store, 'readwrite').delete(key)).then(function () { return true; });
    }).catch(function (err) {
      console.warn('[CleanQuote] ' + store + ' delete failed', err);
      return false;
    });
  }

  function clearAll() {
    return ready.then(function () {
      if (mode === 'localstorage') {
        STORES.forEach(function (s) {
          try { localStorage.removeItem(FB_PREFIX + s); } catch (e) { /* noop */ }
        });
        return true;
      }
      return Promise.all(STORES.map(function (s) {
        return reqPromise(tx(s, 'readwrite').clear());
      })).then(function () { return true; });
    }).catch(function (err) {
      console.warn('[CleanQuote] clear failed', err);
      return false;
    });
  }

  /* Import: replace or merge a full snapshot */
  function replaceAll(snapshot, merge) {
    return ready.then(function () {
      var jobs = [];
      if (!merge) {
        STORES.forEach(function (s) { jobs.push(clearAll()); });
      }
      return Promise.all(jobs).then(function () {
        var seq = Promise.resolve();
        STORES.forEach(function (store) {
          var list = snapshot[store] || [];
          list.forEach(function (rec) {
            if (!rec) return;
            if (store === 'settings') {
              seq = seq.then(function () { return saveSettings(rec.value); });
            } else {
              seq = seq.then(function () { return put(store, rec); });
            }
          });
        });
        return seq.then(function () { return true; });
      });
    });
  }

  global.DB = {
    ready: ready,
    mode: function () { return mode; },
    getSettings: getSettings,
    saveSettings: saveSettings,
    getAll: getAll,
    put: put,
    remove: remove,
    clearAll: clearAll,
    replaceAll: replaceAll
  };
})(window);
