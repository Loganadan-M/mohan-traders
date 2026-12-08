/**
 * MOHANA TRADERS — PURE CORE DOMAIN, EVENT BUS, STORAGE & IST ENGINE
 * Strictly logic-only: contains zero DOM manipulation or UI markup.
 */

const MTLogic = (typeof globalThis !== 'undefined' ? (globalThis.MTLogic = globalThis.MTLogic || {}) : {});
const MTUI = (typeof globalThis !== 'undefined' ? (globalThis.MTUI = globalThis.MTUI || {}) : {});

const MTEventListeners = new Map();

function onEvent(eventName, handler) {
  if (!eventName || typeof handler !== 'function') return () => {};
  if (!MTEventListeners.has(eventName)) MTEventListeners.set(eventName, new Set());
  const set = MTEventListeners.get(eventName);
  set.add(handler);
  return () => set.delete(handler);
}

function emitEvent(eventName, payload) {
  const listeners = MTEventListeners.get(eventName);
  if (!listeners) return;
  listeners.forEach(fn => {
    try {
      fn(payload);
    } catch (err) {
      if (typeof console !== 'undefined' && console.error) {
        console.error(`Event listener error [${eventName}]:`, err);
      }
    }
  });
}

// Default Deployed Google Apps Script Web App Endpoint for Mohana Traders
const LEGACY_GOOGLE_SHEET_URLS = [
  'https://script.google.com/macros/s/AKfycbw0kfwIfaJHrCfp2tkouZfoajizVHPmqq-qDhAzBy_LNaY4nS47-HZkXWIc9AblBnaxdg/exec',
  'https://script.google.com/macros/s/AKfycbwnRVIw27pE6du9gkbwbjc2ViaCGcAEjnbpANbISAKYEcXEOzvfdVp1KwNsXXPUWkAG/exec',
  'https://script.google.com/macros/s/AKfycbwHeP1zW2FpxpYFueytddvieBp_lISUCrK2Q3XsEGlaCuiZzxL89UenIudNW9KQzepvIA/exec',
  'https://script.google.com/macros/s/AKfycbyjAcHv7CWQmhOKPUk4bjLGkAUB8B1Ohu9_iUGc-aJRXsF8__VxNY7dXypPP2rLKzZlhw/exec',
  'https://script.google.com/macros/s/AKfycbzPPGeviqUR5pLtX4zEjMbeWS7_Ntb8gIZ2Uvsgtk7PyPxb2uQiMLR3O04WEDsu3jnxyA/exec',
  'https://script.google.com/macros/s/AKfycbxe5kH84Jfub_b98pXH2KHHGzg3CKjn4Mz1f_N7JTDovTBby5zvdHLCwvQ-SDltVRWoNw/exec',
  'https://script.google.com/macros/s/AKfycbwA9QIAQ5p5m0QucJr6OeF8tDeCOUhAeEhR09LPKUudEYImphUPvRv8gxiAAvOR2xQjcg/exec',
  'https://script.google.com/macros/s/AKfycbxThW8GZr5_p6cNgxf6q-Y4Ca8H3amu0uvJ__ddhXt1i8AXgTLfe8yNeGKQeI8jETZgzw/exec'
];
const DEFAULT_GOOGLE_SHEET_URL = 'https://script.google.com/macros/s/AKfycbzXUyBlBHNgQMGPe1zllcBG0WidCkFr9Eoe3Jl7mKUfx1U6rc7a2Wc-gqjFuXahl4175g/exec';

const DEFAULT_SHOP_PHONE = '9092941154';
const LEGACY_SHOP_PHONES = ['9677353982'];
const STORAGE_KEY = 'mohan_traders_store_v1';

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
  salesLogRoute: 'All',
  salesLogQuery: '',
  currentShopId: '',
  currentShopKey: '',
  cart: [],
  products: [],
  shops: [],
  dailyTaken: [],
  sales: [],
  salesLog: [],
  payments: [],
  suppliers: [],
  pendingSyncQueue: [],
  syncStatus: 'offline', // 'offline' | 'syncing' | 'online' | 'error'
  lastSyncError: null,
  backendUnsupportedAction: null,
  settings: {
    googleSheetUrl: DEFAULT_GOOGLE_SHEET_URL,
    liveSheetUrl: '',
    liveSheetId: '',
    liveSheetName: '',
    sheetSyncVersion: '',
    backendVersion: 8,
    sharedSessionEnabled: false,
    sharedSessionSeq: 0,
    sharedSessionDirtyCount: 0,
    lastSheetFlushAt: null,
    lastSessionOpAt: null,
    backendSupportsSharedSession: true,
    clientId: '',
    shopName: 'Mohana Traders',
    phone: DEFAULT_SHOP_PHONE,
    dailyListResetAt: null,
    recentListResetAt: null,
    lastSync: null,
    serverTimeOffsetMs: 0
  }
};

const VALID_APP_TABS = new Set(['overview', 'daily-goods', 'pos', 'sales-log', 'products', 'shops', 'suppliers', 'settings']);
const IST_OFFSET_MS = 19800000;
const IST_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_MONTH_INDEX = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

const IS_LOCALE_DAY_FIRST = (() => {
  try {
    return new Date(2026, 11, 25).toLocaleDateString().startsWith('25');
  } catch (e) {
    return false;
  }
})();

function roundMoney(val) {
  const rounded = Math.round((Number(val) + Number.EPSILON) * 100) / 100;
  return Object.is(rounded, -0) || Math.abs(rounded) < 0.0005 ? 0 : rounded;
}

function parsePositiveInt(rawVal) {
  if (rawVal === null || rawVal === undefined || String(rawVal).trim() === '') return null;
  const num = Number(rawVal);
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) return null;
  return num;
}

function normalizeTabName(tabName) {
  const clean = String(tabName || '').replace(/^#/, '').trim().toLowerCase();
  if (clean === 'daily-load') return 'daily-goods';
  return VALID_APP_TABS.has(clean) ? clean : 'overview';
}

function normalizeProductName(name) {
  return String(name || '').trim().toUpperCase();
}

function formatCurrency(val) {
  const num = Number(val) || 0;
  const safe = Math.abs(num) < 0.005 ? 0 : num;
  return safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsArg(val) {
  return escapeHtml(
    String(val === null || val === undefined ? '' : val)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\r/g, '')
      .replace(/\n/g, ' ')
  );
}

function sanitizeCsvCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  const needsPrefix = /^[=+\-@]/.test(s) || /^[\t\r]/.test(s);
  const safe = needsPrefix ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

function loadFromStorage(options = {}) {
  const preserveNavigation = Boolean(options && options.preserveNavigation);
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
        state.pendingSyncQueue = Array.isArray(parsed.pendingSyncQueue) ? parsed.pendingSyncQueue : [];
        state.settings = { ...state.settings, ...(parsed.settings || {}) };

        if (!preserveNavigation) {
          state.cart = Array.isArray(parsed.cart) ? parsed.cart : [];
          state.currentShopId = typeof parsed.currentShopId === 'string' ? parsed.currentShopId : '';
          state.currentShopKey = typeof parsed.currentShopKey === 'string' ? parsed.currentShopKey : '';
          state.posPaymentMode = ['Cash', 'UPI', 'Credit'].includes(parsed.posPaymentMode) ? parsed.posPaymentMode : 'Cash';
          if (['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].includes(parsed.activeRoute)) {
            state.activeRoute = parsed.activeRoute;
            hasStoredRoute = true;
          }
          if (parsed.currentTab && VALID_APP_TABS.has(normalizeTabName(parsed.currentTab))) {
            state.currentTab = normalizeTabName(parsed.currentTab);
          }
          state.homeBillsView = parsed.homeBillsView === 'recent' ? 'recent' : 'daily';
        }
      }
    }
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('Failed to parse local storage:', err);
    }
  }

  if (!hasStoredRoute && !preserveNavigation) state.activeRoute = 'All';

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
  if (!state.settings.clientId) {
    state.settings.clientId = 'DEV-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }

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
      products: state.products,
      shops: state.shops,
      dailyTaken: state.dailyTaken,
      sales: state.sales,
      salesLog: state.salesLog,
      payments: state.payments,
      suppliers: state.suppliers,
      pendingSyncQueue: state.pendingSyncQueue,
      currentTab: state.currentTab,
      activeRoute: state.activeRoute,
      currentShopId: state.currentShopId,
      currentShopKey: state.currentShopKey,
      cart: state.cart,
      posPaymentMode: state.posPaymentMode,
      homeBillsView: state.homeBillsView,
      settings: state.settings
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    return true;
  } catch (err) {
    if (typeof console !== 'undefined' && console.error) {
      console.error('Failed to save to local storage:', err);
    }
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

function parseFlexibleDate(dateVal) {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return Number.isNaN(dateVal.getTime()) ? null : dateVal;
  const str = String(dateVal).trim();
  if (!str) return null;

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

Object.assign(MTLogic, {
  on: onEvent,
  emit: emitEvent,
  onEvent,
  emitEvent,
  state,
  loadFromStorage,
  saveToStorage,
  roundMoney,
  parsePositiveInt,
  formatCurrency,
  formatDateTimeIST,
  formatShortDateTimeIST,
  formatDateIST,
  formatTimeIST,
  parseFlexibleDate,
  isSameCalendarDay,
  buildShopKey,
  resolveMatchingShop,
  billMatchesShop,
  buildWhatsAppChatUrl,
  formatWhatsAppPhone
});
