/**
 * MOHANA TRADERS — CORE STATE, SESSION STORAGE, SECURITY & SHOP KEY ENGINE
 * Domain module: Configuration, storage/session persistence, XSS/CSV sanitization,
 * currency/integer helpers, flexible date/clock sync, and Shop ID generation/matching.
 */

// Default Deployed Google Apps Script Web App Endpoint for Mohana Traders
const LEGACY_GOOGLE_SHEET_URLS = [
  'https://script.google.com/macros/s/AKfycbw0kfwIfaJHrCfp2tkouZfoajizVHPmqq-qDhAzBy_LNaY4nS47-HZkXWIc9AblBnaxdg/exec',
  'https://script.google.com/macros/s/AKfycbwnRVIw27pE6du9gkbwbjc2ViaCGcAEjnbpANbISAKYEcXEOzvfdVp1KwNsXXPUWkAG/exec',
  'https://script.google.com/macros/s/AKfycbwHeP1zW2FpxpYFueytddvieBp_lISUCrK2Q3XsEGlaCuiZzxL89UenIudNW9KQzepvIA/exec',
  'https://script.google.com/macros/s/AKfycbyjAcHv7CWQmhOKPUk4bjLGkAUB8B1Ohu9_iUGc-aJRXsF8__VxNY7dXypPP2rLKzZlhw/exec',
  'https://script.google.com/macros/s/AKfycbzPPGeviqUR5pLtX4zEjMbeWS7_Ntb8gIZ2Uvsgtk7PyPxb2uQiMLR3O04WEDsu3jnxyA/exec',
  'https://script.google.com/macros/s/AKfycbxe5kH84Jfub_b98pXH2KHHGzg3CKjn4Mz1f_N7JTDovTBby5zvdHLCwvQ-SDltVRWoNw/exec',
  'https://script.google.com/macros/s/AKfycbwA9QIAQ5p5m0QucJr6OeF8tDeCOUhAeEhR09LPKUudEYImphUPvRv8gxiAAvOR2xQjcg/exec',
  'https://script.google.com/macros/s/AKfycbxThW8GZr5_p6cNgxf6q-Y4Ca8H3amu0uvJ__ddhXt1i8AXgTLfe8yNeGKQeI8jETZgzw/exec',
  'https://script.google.com/macros/s/AKfycbzXUyBlBHNgQMGPe1zllcBG0WidCkFr9Eoe3Jl7mKUfx1U6rc7a2Wc-gqjFuXahl4175g/exec',
  'https://script.google.com/macros/s/AKfycbzldatPsGZmANebDscCo8AspTaF1dIopxp2IdG2sbPtT_uYg0Dt8Ip98dcjTzrktOXHKA/exec'
];
const DEFAULT_GOOGLE_SHEET_URL = 'https://script.google.com/macros/s/AKfycbzTd_ZdC8-njFDYqhE_sVPfVKiYLcdkMQ81xi0HBXzo5RTkqAVyzW0u1JtqQFX67y8uqQ/exec';

const DEFAULT_SHOP_PHONE = '9092941154';
const LEGACY_SHOP_PHONES = ['9677353982'];
const STORAGE_KEY = 'mohan_traders_store_v1';
const DASHBOARD_META_STORAGE_KEY = 'mohan_traders_dashboard_meta_v1';

// Application State (persisted across mobile reloads & cross-tab updates)
const state = {
  currentTab: 'overview',
  activeRoute: 'All', // 'All' | 'Tollgate' | 'Samayapuram' | 'Manachanallur'
  homeBillsView: 'daily', // 'daily' (Fresh List) | 'recent' (All Recent Bills)
  posCategory: 'All',
  posSearchQuery: '',
  posShopQuery: '',
  posPaymentMode: 'Cash', // 'Cash' | 'UPI' | 'Credit'
  dailyGoodsCategory: 'All',
  dailyGoodsQuery: '',
  prodCategory: 'All',
  prodQuery: '',
  shopsDueOnly: false,
  shopSearchQuery: '',
  salesLogQuery: '',
  salesLogRoute: 'All',
  products: [],
  shops: [],
  dailyTaken: [],
  sales: [],
  salesLog: [],
  payments: [],
  suppliers: [],
  cart: [],
  currentShopId: '',
  currentShopKey: '',
  pendingSyncQueue: [],
  lastSyncError: null,
  syncStatus: 'idle', // 'idle' | 'syncing' | 'online' | 'offline' | 'error'
  backendUnsupportedAction: null,
  settings: {
    googleSheetUrl: DEFAULT_GOOGLE_SHEET_URL,
    shopName: 'Mohana Traders',
    phone: DEFAULT_SHOP_PHONE,
    address: 'Wholesale Beverage & FMCG Distribution, Tollgate / Samayapuram',
    lastSync: null,
    dashboardClearedAt: null,
    dashboardClearedBillIds: [],
    dashboardClearedPaymentIds: [],
    globalDashboardClearedAt: null,
    globalDashboardClearedBillIds: [],
    globalDashboardClearedPaymentIds: [],
    globalDashboardUpdatedAt: null,
    localRestoreAfterGlobalAt: null,
    dailyListResetAt: null,
    recentListResetAt: null,
    hiddenBillIds: [],
    deletedBillIds: [],
    serverTimeOffsetMs: 0,
    liveSheetUrl: null,
    liveSheetId: null,
    liveSheetName: null,
    sheetSyncVersion: null,
    backendVersion: null,
    sharedSessionEnabled: false,
    sharedSessionSeq: 0,
    sharedSessionDirtyCount: 0,
    lastSheetFlushAt: null,
    lastSessionOpAt: null,
    clientId: ''
  }
};

let activeFlushPromise = null;
let currentAttemptedSyncIds = new Set();
let lastFlushNeedsFullPull = false;
let isPullingFromSheet = false;
let activePullPromise = null;
let backgroundPollCounter = 0;
let isSubmittingSale = false;
let isSubmittingPayment = false;
let toastHideTimer = null;

const IS_LOCALE_DAY_FIRST = (() => {
  try {
    return new Date(2026, 11, 25).toLocaleDateString().startsWith('25');
  } catch (e) {
    return true;
  }
})();

const VALID_TABS = new Set(['overview', 'pos', 'daily-goods', 'sales-log', 'products', 'shops', 'suppliers', 'settings']);

/**
 * Round monetary amount to exact 2 decimal places, eliminating binary float noise.
 */
function roundMoney(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  const rounded = Number((Math.round((num + Number.EPSILON) * 100) / 100).toFixed(2));
  return rounded === 0 ? 0 : rounded;
}

/**
 * Validate a strict positive integer quantity (returns null when invalid/fractional/non-positive).
 */
function parsePositiveInt(rawVal) {
  if (rawVal === '' || rawVal === null || rawVal === undefined) return null;
  const num = Number(rawVal);
  if (!Number.isFinite(num) || num <= 0 || !Number.isInteger(num)) return null;
  return num;
}

function normalizeTabName(tabName) {
  if (tabName === 'daily-load') return 'daily-goods';
  return VALID_TABS.has(tabName) ? tabName : 'overview';
}

function getTabFromHash() {
  if (typeof window === 'undefined' || !window.location || !window.location.hash) return 'overview';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return normalizeTabName(raw);
}

function normalizeProductName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function formatCurrency(val) {
  const num = roundMoney(val);
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Escape HTML special characters including single quotes to prevent DOM/attribute XSS.
 */
function escapeHtml(str) {
  if (str === undefined || str === null || str === '') return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Safely encode a value used inside a single-quoted JS literal inside an HTML onclick attribute.
 */
function safeJsArg(val) {
  const jsEscaped = String(val === undefined || val === null ? '' : val)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/"/g, '\\"')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/</g, '\\x3c')
    .replace(/>/g, '\\x3e');
  return escapeHtml(jsEscaped);
}

/**
 * Format & neutralize a CSV cell against formula injection (=, +, -, @, tab, CR).
 */
function sanitizeCsvCell(val) {
  if (val === undefined || val === null) return '""';
  let str = String(val);
  if (typeof val === 'string' && /^[\t\r ]*[=+\-@]/.test(str)) {
    str = "'" + str;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

function isInputFocusedInMain() {
  const active = document.activeElement;
  const main = document.getElementById('main-content');
  if (active && main && main.contains(active) && /^(INPUT|SELECT|TEXTAREA)$/.test(active.tagName)) {
    return true;
  }
  const modal = document.getElementById('modal-container');
  if (modal && modal.innerHTML.trim() !== '') {
    return true;
  }
  const freshDialog = document.getElementById('fresh-list-dialog');
  const clearDailyDialog = document.getElementById('clear-daily-goods-dialog');
  if ((freshDialog && freshDialog.open) || (clearDailyDialog && clearDailyDialog.open)) {
    return true;
  }
  return false;
}

function updateNavCounts() {
  const navLabel = document.getElementById('nav-shops-label');
  if (navLabel) {
    navLabel.textContent = `Shops (${state.shops.length})`;
  }
}

/**
 * Load persisted workspace state & mobile session drafts safely, recovering cleanly on JSON corruption.
 */
function loadFromStorage(options = {}) {
  let hasStoredRoute = false;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        state.products = Array.isArray(parsed.products) ? parsed.products : [];
        state.shops = Array.isArray(parsed.shops) ? parsed.shops : [];
        state.dailyTaken = Array.isArray(parsed.dailyTaken) ? parsed.dailyTaken : [];
        state.sales = Array.isArray(parsed.sales) ? parsed.sales : [];
        state.salesLog = Array.isArray(parsed.salesLog) ? parsed.salesLog : [];
        state.payments = Array.isArray(parsed.payments) ? parsed.payments : [];
        state.suppliers = Array.isArray(parsed.suppliers) ? parsed.suppliers : [];
        state.cart = Array.isArray(parsed.cart) ? parsed.cart : [];
        state.currentShopId = typeof parsed.currentShopId === 'string' ? parsed.currentShopId : '';
        state.currentShopKey = typeof parsed.currentShopKey === 'string' ? parsed.currentShopKey : '';
        state.posPaymentMode = ['Cash', 'UPI', 'Credit'].includes(parsed.posPaymentMode) ? parsed.posPaymentMode : 'Cash';
        if (['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].includes(parsed.activeRoute)) {
          state.activeRoute = parsed.activeRoute;
          hasStoredRoute = true;
        }
        if (parsed.currentTab && VALID_TABS.has(normalizeTabName(parsed.currentTab))) {
          state.currentTab = normalizeTabName(parsed.currentTab);
        }
        state.homeBillsView = parsed.homeBillsView === 'recent' ? 'recent' : 'daily';
        state.pendingSyncQueue = Array.isArray(parsed.pendingSyncQueue) ? parsed.pendingSyncQueue : [];
        state.settings = { ...state.settings, ...(parsed.settings || {}) };
      }
    }
  } catch (err) {
    console.error('Failed to parse local storage:', err);
  }

  if (!hasStoredRoute) state.activeRoute = 'All';

  // Ensure default Google Sheet Web App URL is active (migrate legacy deployment URLs)
  const savedSheetUrl = state.settings.googleSheetUrl ? state.settings.googleSheetUrl.trim() : '';
  if (!savedSheetUrl || LEGACY_GOOGLE_SHEET_URLS.includes(savedSheetUrl)) {
    state.settings.googleSheetUrl = DEFAULT_GOOGLE_SHEET_URL;
  }
  state.settings.shopName = 'Mohana Traders';
  const savedPhone = state.settings.phone ? String(state.settings.phone).trim() : '';
  if (!savedPhone || LEGACY_SHOP_PHONES.includes(savedPhone)) {
    state.settings.phone = DEFAULT_SHOP_PHONE;
  }

  loadDashboardMeta();

  // Fallback to seedData if empty or corrupted
  if (!state.shops || state.shops.length === 0) {
    state.shops = typeof INITIAL_SHOPS !== 'undefined' ? INITIAL_SHOPS.map(s => ({ ...s })) : [];
  }
  ensureAllShopKeys(state.shops);

  // Reconcile persisted currentShopKey -> currentShopId cleanly across reloads
  if (state.currentShopKey) {
    const matchedShop = state.shops.find(s => normalizeShopKey(s.shopKey) === normalizeShopKey(state.currentShopKey));
    if (matchedShop) state.currentShopId = matchedShop.id;
  } else if (state.currentShopId) {
    const byId = state.shops.find(s => s.id === state.currentShopId);
    if (byId) state.currentShopKey = normalizeShopKey(byId.shopKey);
    else state.currentShopId = '';
  }

  if (!state.products || state.products.length === 0) {
    state.products = typeof INITIAL_PRODUCTS !== 'undefined' ? INITIAL_PRODUCTS.map(p => ({ ...p })) : [];
  }
  if (!state.dailyTaken || state.dailyTaken.length === 0) {
    state.dailyTaken = typeof INITIAL_DAILY_TAKEN !== 'undefined' ? INITIAL_DAILY_TAKEN.map(d => ({ ...d })) : [];
  }
  if (!state.suppliers || state.suppliers.length === 0) {
    state.suppliers = typeof INITIAL_SUPPLIERS !== 'undefined' ? INITIAL_SUPPLIERS.map(sup => ({ ...sup })) : [];
  }

  if (!options || !options.skipSave) {
    saveToStorage();
  }
}

function saveToStorage() {
  try {
    const payload = {
      currentTab: state.currentTab,
      activeRoute: state.activeRoute,
      homeBillsView: state.homeBillsView,
      posPaymentMode: state.posPaymentMode,
      currentShopId: state.currentShopId,
      currentShopKey: state.currentShopKey,
      cart: state.cart,
      products: state.products,
      shops: state.shops,
      dailyTaken: state.dailyTaken,
      sales: state.sales,
      salesLog: state.salesLog,
      payments: state.payments,
      suppliers: state.suppliers,
      pendingSyncQueue: state.pendingSyncQueue,
      settings: state.settings
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    saveDashboardMeta();
    return true;
  } catch (err) {
    console.error('Failed to save to local storage:', err);
    return false;
  }
}

function getDashboardMetaPayload() {
  return {
    dashboardClearedAt: state.settings.dashboardClearedAt || null,
    dashboardClearedBillIds: Array.isArray(state.settings.dashboardClearedBillIds)
      ? Array.from(new Set(state.settings.dashboardClearedBillIds.filter(Boolean).map(String))).slice(-300)
      : [],
    dashboardClearedPaymentIds: Array.isArray(state.settings.dashboardClearedPaymentIds)
      ? Array.from(new Set(state.settings.dashboardClearedPaymentIds.filter(Boolean).map(String))).slice(-300)
      : [],
    globalDashboardClearedAt: state.settings.globalDashboardClearedAt || null,
    globalDashboardClearedBillIds: Array.isArray(state.settings.globalDashboardClearedBillIds)
      ? Array.from(new Set(state.settings.globalDashboardClearedBillIds.filter(Boolean).map(String))).slice(-300)
      : [],
    globalDashboardClearedPaymentIds: Array.isArray(state.settings.globalDashboardClearedPaymentIds)
      ? Array.from(new Set(state.settings.globalDashboardClearedPaymentIds.filter(Boolean).map(String))).slice(-300)
      : [],
    globalDashboardUpdatedAt: state.settings.globalDashboardUpdatedAt || null,
    localRestoreAfterGlobalAt: state.settings.localRestoreAfterGlobalAt || null,
    dailyListResetAt: state.settings.dailyListResetAt || null,
    recentListResetAt: state.settings.recentListResetAt || null,
    hiddenBillIds: Array.isArray(state.settings.hiddenBillIds)
      ? Array.from(new Set(state.settings.hiddenBillIds.filter(Boolean).map(String))).slice(-250)
      : [],
    deletedBillIds: Array.isArray(state.settings.deletedBillIds)
      ? Array.from(new Set(state.settings.deletedBillIds.filter(Boolean).map(String))).slice(-250)
      : []
  };
}

function saveDashboardMeta() {
  try {
    localStorage.setItem(DASHBOARD_META_STORAGE_KEY, JSON.stringify(getDashboardMetaPayload()));
    return true;
  } catch (err) {
    console.error('Failed to save dashboard meta:', err);
    return false;
  }
}

function loadDashboardMeta() {
  try {
    const raw = localStorage.getItem(DASHBOARD_META_STORAGE_KEY);
    if (!raw) return false;
    const meta = JSON.parse(raw);
    if (!meta || typeof meta !== 'object') return false;
    if ('dashboardClearedAt' in meta) state.settings.dashboardClearedAt = meta.dashboardClearedAt || null;
    if (Array.isArray(meta.dashboardClearedBillIds)) {
      state.settings.dashboardClearedBillIds = Array.from(new Set(meta.dashboardClearedBillIds.filter(Boolean).map(String)));
    }
    if (Array.isArray(meta.dashboardClearedPaymentIds)) {
      state.settings.dashboardClearedPaymentIds = Array.from(new Set(meta.dashboardClearedPaymentIds.filter(Boolean).map(String)));
    }
    if ('globalDashboardClearedAt' in meta) state.settings.globalDashboardClearedAt = meta.globalDashboardClearedAt || null;
    if (Array.isArray(meta.globalDashboardClearedBillIds)) {
      state.settings.globalDashboardClearedBillIds = Array.from(new Set(meta.globalDashboardClearedBillIds.filter(Boolean).map(String)));
    }
    if (Array.isArray(meta.globalDashboardClearedPaymentIds)) {
      state.settings.globalDashboardClearedPaymentIds = Array.from(new Set(meta.globalDashboardClearedPaymentIds.filter(Boolean).map(String)));
    }
    if ('globalDashboardUpdatedAt' in meta) state.settings.globalDashboardUpdatedAt = meta.globalDashboardUpdatedAt || null;
    if ('localRestoreAfterGlobalAt' in meta) state.settings.localRestoreAfterGlobalAt = meta.localRestoreAfterGlobalAt || null;
    if ('dailyListResetAt' in meta) state.settings.dailyListResetAt = meta.dailyListResetAt || null;
    if ('recentListResetAt' in meta) state.settings.recentListResetAt = meta.recentListResetAt || null;
    if (Array.isArray(meta.hiddenBillIds)) {
      state.settings.hiddenBillIds = Array.from(new Set(meta.hiddenBillIds.filter(Boolean).map(String)));
    }
    if (Array.isArray(meta.deletedBillIds)) {
      state.settings.deletedBillIds = Array.from(new Set(meta.deletedBillIds.filter(Boolean).map(String)));
    }
    return true;
  } catch (err) {
    console.error('Failed to parse dashboard meta:', err);
    return false;
  }
}

function syncServerClockFromResponse(result) {
  if (!result || !result.timestamp) return;
  const serverMs = Date.parse(result.timestamp);
  if (!Number.isNaN(serverMs)) {
    state.settings.serverTimeOffsetMs = serverMs - Date.now();
  }
}

function getSyncedNow() {
  const offset = Number(state.settings && state.settings.serverTimeOffsetMs) || 0;
  return new Date(Date.now() + offset);
}

const IST_OFFSET_MS = 19800000; // Asia/Kolkata is fixed UTC+05:30 (no DST)
const IST_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_MONTH_INDEX = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

function parseFlexibleDate(dateVal) {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return Number.isNaN(dateVal.getTime()) ? null : dateVal;
  const str = String(dateVal).trim();
  if (!str) return null;

  // Named-month IST timestamps without timezone offset (e.g. "08 Dec 2026, 11:26:30 pm")
  const namedMonthMatch = str.match(
    /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?)?$/i
  );
  if (namedMonthMatch) {
    const mIdx = IST_MONTH_INDEX[namedMonthMatch[2].toLowerCase()];
    if (mIdx !== undefined) {
      const dNum = Number(namedMonthMatch[1]);
      const yNum = Number(namedMonthMatch[3]);
      let hh = Number(namedMonthMatch[4] || 0);
      const mm = Number(namedMonthMatch[5] || 0);
      const ss = Number(namedMonthMatch[6] || 0);
      const mer = namedMonthMatch[7] ? namedMonthMatch[7].toLowerCase() : '';
      if (mer === 'pm' && hh < 12) hh += 12;
      else if (mer === 'am' && hh === 12) hh = 0;
      const dtIst = new Date(Date.UTC(yNum, mIdx, dNum, hh, mm, ss) - IST_OFFSET_MS);
      if (!Number.isNaN(dtIst.getTime())) return dtIst;
    }
  }

  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(.+))?$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yNum = Number(slashMatch[3]);
    let timeStr = (slashMatch[4] || '').trim();
    const hasExplicitIst = /\bIST$/i.test(timeStr);
    if (hasExplicitIst) timeStr = timeStr.replace(/\s*IST$/i, '').trim();

    let dayFirst = IS_LOCALE_DAY_FIRST;
    if (p1 > 12) dayFirst = true;
    else if (p2 > 12) dayFirst = false;
    else if (hasExplicitIst) dayFirst = true;
    else if (/\b(?:am|pm)$/i.test(timeStr) && timeStr === timeStr.toLowerCase()) dayFirst = true;

    const dNum = dayFirst ? p1 : p2;
    const mNum = dayFirst ? p2 : p1;
    let hh = 0;
    let mm = 0;
    let ss = 0;
    if (timeStr) {
      const tm = timeStr.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
      if (tm) {
        hh = Number(tm[1]);
        mm = Number(tm[2]);
        ss = Number(tm[3] || 0);
        const mer = tm[4] ? tm[4].toLowerCase() : '';
        if (mer === 'pm' && hh < 12) hh += 12;
        else if (mer === 'am' && hh === 12) hh = 0;
      }
    }
    if (hasExplicitIst || (dayFirst && /\b(?:am|pm)$/i.test(timeStr) && timeStr === timeStr.toLowerCase())) {
      const candidateIst = new Date(Date.UTC(yNum, mNum - 1, dNum, hh, mm, ss) - IST_OFFSET_MS);
      if (!Number.isNaN(candidateIst.getTime())) return candidateIst;
    }
    const candidate = new Date(yNum, mNum - 1, dNum, hh, mm, ss);
    if (!Number.isNaN(candidate.getTime())) return candidate;
  }

  const direct = new Date(str);
  if (!Number.isNaN(direct.getTime())) return direct;
  return null;
}

function getISTParts(dateVal) {
  const dt = parseFlexibleDate(dateVal);
  if (!dt) return null;
  const ist = new Date(dt.getTime() + IST_OFFSET_MS);
  const year = ist.getUTCFullYear();
  const monthIdx = ist.getUTCMonth();
  const day = ist.getUTCDate();
  const hours24 = ist.getUTCHours();
  const mins = ist.getUTCMinutes();
  const secs = ist.getUTCSeconds();
  const pad2 = n => (n < 10 ? '0' + n : String(n));
  const ampm = hours24 >= 12 ? 'pm' : 'am';
  const hours12 = (hours24 % 12) || 12;
  return {
    year,
    monthIdx,
    monthName: IST_MONTH_NAMES[monthIdx],
    day,
    day2: pad2(day),
    month2: pad2(monthIdx + 1),
    hours12,
    hours12Pad: pad2(hours12),
    mins2: pad2(mins),
    secs2: pad2(secs),
    ampm
  };
}

function getISTDateKey(dateVal) {
  const p = getISTParts(dateVal);
  return p ? `${p.year}-${p.month2}-${p.day2}` : '';
}

function formatDateIST(dateVal) {
  if (!dateVal) return '';
  const p = getISTParts(dateVal);
  if (!p) return String(dateVal);
  return `${p.day2} ${p.monthName} ${p.year}`;
}

function formatTimeIST(dateVal) {
  if (!dateVal) return '';
  const p = getISTParts(dateVal);
  if (!p) return '';
  return `${p.hours12Pad}:${p.mins2} ${p.ampm}`;
}

function formatShortDateTimeIST(dateVal) {
  if (!dateVal) return '';
  const str = typeof dateVal === 'string' ? dateVal.trim() : '';
  if (str && /^\d{4}-\d{2}-\d{2}$/.test(str)) return formatDateIST(str);
  const p = getISTParts(dateVal);
  if (!p) return String(dateVal);
  return `${p.day2} ${p.monthName}, ${p.hours12Pad}:${p.mins2} ${p.ampm}`;
}

function formatDateTimeIST(dateVal) {
  if (!dateVal) return '';
  const str = typeof dateVal === 'string' ? dateVal.trim() : '';
  if (str && /^\d{4}-\d{2}-\d{2}$/.test(str)) return formatDateIST(str);
  const p = getISTParts(dateVal);
  if (!p) return String(dateVal);
  return `${p.day2} ${p.monthName} ${p.year}, ${p.hours12Pad}:${p.mins2}:${p.secs2} ${p.ampm}`;
}

function isSameCalendarDay(dateA, dateB) {
  const ka = getISTDateKey(dateA);
  const kb = getISTDateKey(dateB);
  return Boolean(ka && kb && ka === kb);
}

function normalizeAreaName(area) {
  const s = String(area || '').trim().toUpperCase();
  if (s.includes('SAMAYA')) return 'Samayapuram';
  if (s.includes('MANACHA')) return 'Manachanallur';
  return 'Tollgate';
}

function slugShopPart(val) {
  let raw = String(val || '').trim();
  if (typeof raw.normalize === 'function') {
    raw = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  const slug = raw.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'NA';
}

function normalizeShopKey(key) {
  return String(key || '').trim().toUpperCase();
}

/**
 * Build a deterministic, human-readable Shop ID based on Name + Area + Landmark,
 * appending __2, __3 only if two distinct branches share the exact same key.
 */
function buildShopKey(name, area, landmark, usedKeys) {
  const nameSlug = slugShopPart(name);
  const areaSlug = slugShopPart(normalizeAreaName(area));
  const lmStr = String(landmark || '').trim();
  const lmSlug = lmStr ? slugShopPart(lmStr) : '';
  let base = `${nameSlug}__${areaSlug}`;
  if (lmSlug && lmSlug !== 'NA' && lmSlug !== areaSlug) {
    base += `__${lmSlug}`;
  }
  if (!usedKeys) return base;
  let candidate = base;
  let n = 2;
  while (usedKeys.has(candidate)) {
    candidate = `${base}__${n}`;
    n++;
  }
  usedKeys.add(candidate);
  return candidate;
}

function ensureAllShopKeys(shops) {
  if (!Array.isArray(shops)) return;
  const usedKeys = new Set();
  shops.forEach(s => {
    if (!s) return;
    const k = normalizeShopKey(s.shopKey);
    if (k && !usedKeys.has(k)) {
      s.shopKey = k;
      usedKeys.add(k);
    } else if (k) {
      s.shopKey = '';
    }
  });
  shops.forEach(s => {
    if (!s) return;
    s.landmark = (s.landmark === undefined || s.landmark === null) ? '' : String(s.landmark).trim();
    if (!s.shopKey) {
      s.shopKey = buildShopKey(s.name, s.area, s.landmark, usedKeys);
    }
  });
}

function getShopDuplicateNameSet(shops) {
  const counts = new Map();
  (shops || []).forEach(s => {
    const n = normalizeProductName(s && s.name);
    if (n) counts.set(n, (counts.get(n) || 0) + 1);
  });
  const dupSet = new Set();
  counts.forEach((c, n) => {
    if (c > 1) dupSet.add(n);
  });
  return dupSet;
}

/**
 * Format customer-facing location & branch hints without exposing raw technical shopKey tokens.
 */
function formatShopDisplayMeta(shop, dupNameSet) {
  const area = normalizeAreaName((shop && shop.area) || 'Tollgate');
  const landmark = String((shop && shop.landmark) || '').trim();
  const keyMatch = String((shop && shop.shopKey) || '').match(/__(\d+)$/);
  const isDup = dupNameSet && shop && shop.name && dupNameSet.has(normalizeProductName(shop.name));
  const branchTag = (!landmark && keyMatch && isDup) ? `Branch #${keyMatch[1]}` : '';
  const locParts = [area];
  if (landmark) locParts.push(landmark);
  else if (branchTag) locParts.push(branchTag);
  const subParts = [];
  if (landmark) subParts.push(landmark);
  else if (branchTag) subParts.push(branchTag);
  return {
    area,
    landmark,
    branchTag,
    locationLabel: locParts.join(' • '),
    subLabel: subParts.join(' • '),
    optionLabel: `${String((shop && shop.name) || '').trim()} (${locParts.join(' • ')})`
  };
}

/**
 * Normalize Indian mobile numbers for direct ₹0 wa.me chat links (returns '' when missing/invalid).
 */
function formatWhatsAppPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.length === 10) return '91' + digits;
  if (digits.length === 11 && digits.startsWith('0')) return '91' + digits.slice(1);
  if (digits.length === 12 && digits.startsWith('91')) return digits;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return '';
}

function buildWhatsAppChatUrl(rawPhone, text) {
  const waPhone = formatWhatsAppPhone(rawPhone);
  const encoded = encodeURIComponent(String(text || ''));
  return waPhone ? `https://wa.me/${waPhone}?text=${encoded}` : `https://api.whatsapp.com/send?text=${encoded}`;
}

function resolveMatchingShop(shopName, area, shopKey, landmark) {
  const shops = state.shops || [];
  const normKey = normalizeShopKey(shopKey);
  if (normKey) {
    const exactByKey = shops.find(s => normalizeShopKey(s.shopKey) === normKey);
    if (exactByKey) return exactByKey;
  }
  const normShop = normalizeProductName(shopName);
  if (!normShop) return null;
  const matches = shops.filter(s => normalizeProductName(s.name) === normShop);
  if (matches.length === 0) return null;
  if (matches.length === 1) return matches[0];
  let pool = matches;
  if (area) {
    const stdArea = normalizeAreaName(area);
    const areaMatches = matches.filter(s => normalizeAreaName(s.area) === stdArea);
    if (areaMatches.length > 0) pool = areaMatches;
  }
  if (landmark) {
    const normLm = normalizeProductName(landmark);
    const lmMatch = pool.find(s => normalizeProductName(s.landmark) === normLm);
    if (lmMatch) return lmMatch;
  }
  return pool[0];
}

function billMatchesShop(sale, shop) {
  if (!sale || !shop) return false;
  const saleKey = normalizeShopKey(sale.shopKey);
  const targetKey = normalizeShopKey(shop.shopKey);
  if (saleKey && targetKey) {
    return saleKey === targetKey;
  }
  const normShop = normalizeProductName(shop.name);
  const normSaleShop = normalizeProductName(sale.shopName);
  if (normSaleShop && normSaleShop !== normShop) return false;
  if (sale.shopId && shop.id) {
    return sale.shopId === shop.id;
  }
  if (normSaleShop) {
    const sameArea = !sale.area || normalizeAreaName(sale.area) === normalizeAreaName(shop.area);
    if (!sameArea) return false;
    const sameAreaDups = (state.shops || []).filter(
      s => normalizeProductName(s.name) === normShop && normalizeAreaName(s.area) === normalizeAreaName(shop.area)
    );
    if (sameAreaDups.length > 1) {
      if (sale.landmark && shop.landmark) {
        return normalizeProductName(sale.landmark) === normalizeProductName(shop.landmark);
      }
      return sameAreaDups[0].id === shop.id;
    }
    return true;
  }
  return false;
}

function nextEntityId(list, prefix) {
  let maxNum = 0;
  (list || []).forEach(item => {
    const m = String((item && item.id) || '').match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]) || 0);
  });
  return `${prefix}-${String(Math.max(maxNum, (list || []).length) + 1).padStart(3, '0')}`;
}

function openQuickSale() {
  switchTab('pos');
}

function closeModal() {
  const container = document.getElementById('modal-container');
  if (container) container.innerHTML = '';
}

function closeAllDialogsAndModals() {
  closeModal();
  const freshDialog = document.getElementById('fresh-list-dialog');
  if (freshDialog && freshDialog.open && typeof freshDialog.close === 'function') {
    freshDialog.close('cancel');
  }
  const clearDailyDialog = document.getElementById('clear-daily-goods-dialog');
  if (clearDailyDialog && clearDailyDialog.open && typeof clearDailyDialog.close === 'function') {
    clearDailyDialog.close('cancel');
  }
}

const UI_ICONS = {
  pencil: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
  eye: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  message: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
  printer: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>',
  share: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>',
  trash: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/></svg>',
  info: '<svg class="w-4 h-4 shrink-0 text-emerald-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  alertCircle: '<svg class="w-4 h-4 shrink-0 text-rose-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
};

function showToast(msg, isError = false) {
  let toast = document.getElementById('toast-notification');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.className = 'fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 z-50 bg-slate-900 text-white px-4 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 transform transition duration-300 translate-y-10 opacity-0 pointer-events-none sm:max-w-sm';
    document.body.appendChild(toast);
  }
  toast.className = `fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 z-50 ${isError ? 'bg-rose-950 border border-rose-700' : 'bg-slate-900'} text-white px-4 py-3 rounded-xl shadow-xl text-xs font-semibold flex items-center gap-2 transform transition duration-300 sm:max-w-sm`;
  toast.innerHTML = `${isError ? UI_ICONS.alertCircle : UI_ICONS.info}<span>${escapeHtml(msg)}</span>`;
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    toast.classList.add('translate-y-10', 'opacity-0', 'pointer-events-none');
  }, isError ? 5500 : 3500);
}
