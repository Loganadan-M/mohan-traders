const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..', '..');

const FRONTEND_FILES = [
  'seedData.js',
  path.join('src', 'logic', 'core.js'),
  path.join('src', 'logic', 'pdf.js'),
  path.join('src', 'logic', 'session.js'),
  path.join('src', 'logic', 'sync.js'),
  path.join('src', 'logic', 'ledger.js'),
  path.join('src', 'logic', 'inventory.js'),
  path.join('src', 'logic', 'pos.js'),
  path.join('src', 'logic', 'customers.js'),
  path.join('src', 'ui', 'components.js'),
  path.join('src', 'ui', 'receiptCanvas.js'),
  path.join('src', 'ui', 'navigation.ui.js'),
  path.join('src', 'ui', 'overview.ui.js'),
  path.join('src', 'ui', 'saleslog.ui.js'),
  path.join('src', 'ui', 'inventory.ui.js'),
  path.join('src', 'ui', 'pos.ui.js'),
  path.join('src', 'ui', 'customers.ui.js'),
  path.join('src', 'ui', 'settings.ui.js'),
  'app.js'
];

function createMockSheet(name, initialRows = [], initialFormulas = {}, gid = 100) {
  const rows = initialRows.map(r => [...r]);
  const formulas = { ...initialFormulas };
  const sheetObj = {
    _name: name,
    _gid: gid,
    _rows: rows,
    getName() { return name; },
    getSheetId() { return gid; },
    getMaxRows() { return Math.max(rows.length, 10); },
    getLastRow() { return rows.length; },
    getLastColumn() { return rows.reduce((m, r) => Math.max(m, r.length), 0); },
    clearContents() { rows.length = 0; },
    getDataRange() {
      return {
        getValues() { return rows.map(r => [...r]); }
      };
    },
    getRange(row1, col1, numRows = 1, numCols = 1) {
      return {
        getSheet() { return sheetObj; },
        getRow() { return row1; },
        getColumn() { return col1; },
        getValue() {
          if (!rows[row1 - 1]) return '';
          const v = rows[row1 - 1][col1 - 1];
          return v === undefined ? '' : v;
        },
        getValues() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const srcRow = rows[row1 - 1 + r] || [];
            const rowOut = [];
            for (let c = 0; c < numCols; c++) {
              const v = srcRow[col1 - 1 + c];
              rowOut.push(v === undefined ? '' : v);
            }
            out.push(rowOut);
          }
          return out;
        },
        setValue(val) {
          while (rows.length < row1) rows.push([]);
          rows[row1 - 1][col1 - 1] = val;
        },
        setValues(vals) {
          for (let r = 0; r < numRows; r++) {
            while (rows.length < row1 + r) rows.push([]);
            for (let c = 0; c < numCols; c++) {
              rows[row1 - 1 + r][col1 - 1 + c] = vals[r][c];
            }
          }
        },
        getFormula() { return formulas[`${row1}:${col1}`] || ''; },
        getFormulas() {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const rowOut = [];
            for (let c = 0; c < numCols; c++) {
              rowOut.push(formulas[`${row1 + r}:${col1 + c}`] || '');
            }
            out.push(rowOut);
          }
          return out;
        },
        setFontWeight() {}
      };
    },
    insertRowBefore(row1) { rows.splice(row1 - 1, 0, []); },
    insertRowAfter(row1) { rows.splice(row1, 0, []); },
    deleteRow(row1) { rows.splice(row1 - 1, 1); },
    appendRow(arr) { rows.push([...arr]); }
  };
  return sheetObj;
}

function makeGasContext(sheetsMap) {
  const scriptProps = {};
  const scriptCache = {};
  let lockAcquireCount = 0;
  let lockReleaseCount = 0;

  const ctx = {
    PropertiesService: {
      getScriptProperties() {
        return {
          getProperty(k) {
            return Object.prototype.hasOwnProperty.call(scriptProps, k) ? scriptProps[k] : null;
          },
          setProperty(k, v) { scriptProps[k] = String(v); },
          deleteProperty(k) { delete scriptProps[k]; },
          getKeys() { return Object.keys(scriptProps); }
        };
      }
    },
    CacheService: {
      getScriptCache() {
        return {
          get(k) {
            return Object.prototype.hasOwnProperty.call(scriptCache, k) ? scriptCache[k] : null;
          },
          getAll(keys) {
            const out = {};
            (keys || []).forEach(k => {
              if (Object.prototype.hasOwnProperty.call(scriptCache, k)) out[k] = scriptCache[k];
            });
            return out;
          },
          put(k, v) { scriptCache[k] = String(v); },
          putAll(map) {
            Object.keys(map || {}).forEach(k => { scriptCache[k] = String(map[k]); });
          },
          remove(k) { delete scriptCache[k]; },
          removeAll(keys) {
            (keys || []).forEach(k => { delete scriptCache[k]; });
          }
        };
      }
    },
    LockService: {
      getScriptLock() {
        return {
          waitLock() { lockAcquireCount++; },
          releaseLock() { lockReleaseCount++; }
        };
      }
    },
    SpreadsheetApp: {
      getActiveSpreadsheet() {
        return {
          getId() { return 'mock-sheet-id'; },
          getName() { return 'Mohana traders'; },
          getUrl() { return 'https://docs.google.com/spreadsheets/d/mock/edit'; },
          getSheets() { return Object.values(sheetsMap); },
          getSheetByName(n) { return sheetsMap[n] || null; },
          insertSheet(n) {
            const s = createMockSheet(n, [], {}, 100 + Object.keys(sheetsMap).length);
            sheetsMap[n] = s;
            return s;
          }
        };
      },
      flush() {}
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(str) {
        return {
          _str: str,
          setMimeType() { return this; }
        };
      }
    },
    Date, Math, JSON, Number, String, Array, Object, Error, RegExp, parseInt, parseFloat, isNaN
  };

  ctx.__getLockCounts = () => ({ acquire: lockAcquireCount, release: lockReleaseCount });
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'google-apps-script', 'Code.gs'), 'utf8'), ctx);
  return { ctx, sheetsMap, scriptProps, scriptCache };
}

function callGasGet(ctx, params = {}) {
  const out = ctx.doGet({ parameter: params });
  return JSON.parse(out._str);
}

function callGasPost(ctx, payload) {
  const out = ctx.doPost({ postData: { contents: JSON.stringify(payload) } });
  return JSON.parse(out._str);
}

function makeAppContext(options = {}) {
  const localStore = {};
  let setItemCalls = 0;
  if (options.initialStorage !== undefined && options.initialStorage !== null) {
    localStore['mohan_traders_store_v1'] =
      typeof options.initialStorage === 'string'
        ? options.initialStorage
        : JSON.stringify(options.initialStorage);
  }

  const elements = new Map();
  const docListeners = {};
  const windowListeners = {};

  function makeEl(id) {
    const listeners = {};
    return {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      returnValue: '',
      className: '',
      open: false,
      checked: false,
      disabled: false,
      dataset: {},
      style: {},
      classList: { add() {}, remove() {}, toggle() {} },
      setAttribute() {},
      getAttribute() { return ''; },
      showModal() { this.open = true; },
      close(rv) {
        this.open = false;
        if (rv !== undefined) this.returnValue = rv;
        if (listeners.close) listeners.close.forEach(fn => fn({ type: 'close', target: this }));
      },
      addEventListener(ev, fn) {
        (listeners[ev] = listeners[ev] || []).push(fn);
      },
      dispatchEvent(ev) {
        const type = typeof ev === 'string' ? ev : ev.type;
        (listeners[type] || []).forEach(fn => fn(typeof ev === 'string' ? { type, target: this } : ev));
      },
      querySelectorAll() { return []; },
      focus() {},
      setSelectionRange() {},
      getBoundingClientRect() { return { left: 0, right: 100, top: 0, bottom: 100 }; },
      contains() { return false; },
      click() {}
    };
  }

  [
    'main-content',
    'modal-container',
    'fresh-list-dialog',
    'clear-daily-goods-dialog',
    'live-sync-pill',
    'nav-shops-label',
    'manual-refresh-icon',
    'toast-notification',
    'pos-amount-paid',
    'pos-remaining-bal-text'
  ].forEach(id => elements.set(id, makeEl(id)));

  const alerts = [];
  let lastOpenedUrl = null;
  let lastBlobParts = null;

  const doc = {
    body: {
      appendChild(el) {
        if (el && el.id) elements.set(el.id, el);
      }
    },
    activeElement: null,
    visibilityState: 'visible',
    getElementById(id) { return elements.get(id) || null; },
    createElement(tag) { return makeEl(`${tag}-${Math.random().toString(36).slice(2, 6)}`); },
    querySelectorAll(sel) {
      if (ctx._querySelectorAllHandler) return ctx._querySelectorAllHandler(sel);
      return [];
    },
    querySelector() { return null; },
    getElementsByName(name) {
      if (name === 'pos-payment-mode') return ctx._paymentModeRadios || [];
      return [];
    },
    addEventListener(ev, fn) {
      (docListeners[ev] = docListeners[ev] || []).push(fn);
    }
  };

  const navObj = {
    onLine: options.online !== undefined ? options.online : true,
    sendBeacon: options.sendBeacon || null
  };

  const ctx = {
    window: {
      location: { hash: '' },
      addEventListener(ev, fn) {
        (windowListeners[ev] = windowListeners[ev] || []).push(fn);
      },
      open(u) { lastOpenedUrl = u; },
      print() {},
      lucide: { createIcons() {} }
    },
    navigator: navObj,
    document: doc,
    localStorage: {
      getItem(k) { return Object.prototype.hasOwnProperty.call(localStore, k) ? localStore[k] : null; },
      setItem(k, v) {
        setItemCalls++;
        localStore[k] = String(v);
      },
      removeItem(k) { delete localStore[k]; }
    },
    Blob: class MockBlob {
      constructor(parts, opts) {
        lastBlobParts = parts;
        this.parts = parts;
        this.type = opts && opts.type ? opts.type : '';
        this.size = parts.reduce((acc, p) => acc + (p && p.byteLength !== undefined ? p.byteLength : String(p || '').length), 0);
      }
    },
    File: class MockFile {
      constructor(parts, name, opts) {
        lastBlobParts = parts;
        this.parts = parts;
        this.name = name;
        this.type = opts && opts.type ? opts.type : '';
        this.size = parts.reduce((acc, p) => acc + (p && p.byteLength !== undefined ? p.byteLength : String(p || '').length), 0);
      }
    },
    TextEncoder,
    TextDecoder,
    URLSearchParams,
    structuredClone: typeof structuredClone === 'function' ? structuredClone : undefined,
    AbortSignal: typeof AbortSignal !== 'undefined' ? AbortSignal : undefined,
    URL: { createObjectURL() { return 'blob:qa-test'; } },
    HTMLDialogElement: { prototype: { closedBy: 'any' } },
    AbortController: global.AbortController,
    alert(m) { alerts.push(String(m)); },
    confirm(msg) {
      ctx._lastConfirm = msg;
      if (ctx._confirmHandler) return ctx._confirmHandler(msg);
      return options.confirmResult !== undefined ? options.confirmResult : true;
    },
    fetch: options.fetchImpl || (async () => { throw new Error('Network disabled in offline unit test'); }),
    setInterval() { return 1; },
    setTimeout() { return 1; },
    clearTimeout() {},
    console: { log() {}, warn() {}, error() {} },
    Date, Math, JSON, Set, Map, RegExp, Number, String, Array, Object, Error, Boolean, Promise,
    encodeURIComponent, decodeURIComponent, parseInt, parseFloat, isNaN
  };

  ctx._alerts = alerts;
  ctx._elements = elements;
  ctx._localStore = localStore;
  ctx._makeEl = makeEl;
  ctx._getLastOpenedUrl = () => lastOpenedUrl;
  ctx._getLastBlobParts = () => lastBlobParts;
  ctx._getSetItemCalls = () => setItemCalls;
  ctx._resetSetItemCalls = () => { setItemCalls = 0; };
  ctx._dispatchWindowEvent = (ev, payload = {}) => {
    (windowListeners[ev] || []).forEach(fn => fn({ type: ev, ...payload }));
  };
  ctx._dispatchDocEvent = (ev, payload = {}) => {
    (docListeners[ev] || []).forEach(fn => fn({ type: ev, ...payload }));
  };
  ctx._paymentModeRadios = [
    { value: 'Cash', checked: true },
    { value: 'UPI', checked: false },
    { value: 'Credit', checked: false }
  ];

  vm.createContext(ctx);
  vm.runInContext(
    FRONTEND_FILES.map(f => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n'),
    ctx
  );
  vm.runInContext(
    'this.__stateRef = state; this.__consts = { STORAGE_KEY, DEFAULT_GOOGLE_SHEET_URL, DEFAULT_SHOP_PHONE };',
    ctx
  );
  if (!options.skipInit) {
    ctx.initApp();
  }
  return ctx;
}

async function drainMicrotasks(rounds = 8) {
  for (let i = 0; i < rounds; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
}

module.exports = {
  ROOT,
  FRONTEND_FILES,
  createMockSheet,
  makeGasContext,
  callGasGet,
  callGasPost,
  makeAppContext,
  drainMicrotasks
};
