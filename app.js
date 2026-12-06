/**
 * MOHANA TRADERS - SHOP & INVENTORY MANAGEMENT SYSTEM
 * Single Page Application Controller (Vanilla JS + LocalStorage + Google Sheets Sync)
 */

// Default Deployed Google Apps Script Web App Endpoint for Mohana Traders
const LEGACY_GOOGLE_SHEET_URLS = [
  'https://script.google.com/macros/s/AKfycbw0kfwIfaJHrCfp2tkouZfoajizVHPmqq-qDhAzBy_LNaY4nS47-HZkXWIc9AblBnaxdg/exec',
  'https://script.google.com/macros/s/AKfycbwnRVIw27pE6du9gkbwbjc2ViaCGcAEjnbpANbISAKYEcXEOzvfdVp1KwNsXXPUWkAG/exec',
  'https://script.google.com/macros/s/AKfycbwHeP1zW2FpxpYFueytddvieBp_lISUCrK2Q3XsEGlaCuiZzxL89UenIudNW9KQzepvIA/exec',
  'https://script.google.com/macros/s/AKfycbyjAcHv7CWQmhOKPUk4bjLGkAUB8B1Ohu9_iUGc-aJRXsF8__VxNY7dXypPP2rLKzZlhw/exec'
];
const DEFAULT_GOOGLE_SHEET_URL = 'https://script.google.com/macros/s/AKfycbzPPGeviqUR5pLtX4zEjMbeWS7_Ntb8gIZ2Uvsgtk7PyPxb2uQiMLR3O04WEDsu3jnxyA/exec';

const DEFAULT_SHOP_PHONE = '9092941154';
const LEGACY_SHOP_PHONES = ['9677353982'];

// Application State
const state = {
  currentTab: 'overview',
  activeRoute: 'All', // 'All' | 'Tollgate' | 'Samayapuram' | 'Manachanallur'
  homeBillsView: 'daily', // 'daily' (Fresh List) | 'recent' (All Recent Bills)
  posCategory: 'All',
  posSearchQuery: '',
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
  pendingSyncQueue: [],
  lastSyncError: null,
  syncStatus: 'idle', // 'idle' | 'syncing' | 'online' | 'offline' | 'error'
  settings: {
    googleSheetUrl: DEFAULT_GOOGLE_SHEET_URL,
    shopName: 'Mohana Traders',
    phone: DEFAULT_SHOP_PHONE,
    address: 'Wholesale Beverage & FMCG Distribution, Tollgate / Samayapuram',
    lastSync: null,
    dailyListResetAt: null,
    recentListResetAt: null,
    serverTimeOffsetMs: 0,
    liveSheetUrl: null,
    liveSheetId: null,
    liveSheetName: null,
    sheetSyncVersion: null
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

const IS_LOCALE_DAY_FIRST = (() => {
  try {
    return new Date(2026, 11, 25).toLocaleDateString().startsWith('25');
  } catch (e) {
    return true;
  }
})();

const VALID_TABS = new Set(['overview', 'pos', 'daily-goods', 'sales-log', 'products', 'shops', 'suppliers', 'settings']);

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

// Storage Key
const STORAGE_KEY = 'mohan_traders_store_v1';

// Initialize Application
function initApp() {
  loadFromStorage();
  const initialHashTab = getTabFromHash();
  if (window.location && window.location.hash) {
    state.currentTab = initialHashTab;
  }
  setupEventListeners();
  updateNavCounts();
  switchTab(state.currentTab, { skipHashUpdate: !window.location || !window.location.hash });
  updateSyncStatusBadge();

  // Automatically fetch latest live data from Google Sheet on startup (bypassing cache so manual Sheet edits appear right away)
  autoSyncFromSheet(true, { forceFresh: true });

  // Background auto-refresh every 30 seconds for all users & devices
  setInterval(() => {
    if (document.visibilityState === 'visible') {
      autoSyncFromSheet(true);
    }
  }, 30000);

  // Automatically refresh when switching back to tab or unlocking mobile screen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      autoSyncFromSheet(true, { forceFresh: true });
    }
  });

  // Sync automatically when mobile device regains network signal or window refocuses
  window.addEventListener('online', () => {
    autoSyncFromSheet(true, { forceFresh: true });
  });
  window.addEventListener('focus', () => {
    const lastMs = state.settings && state.settings.lastSync ? Date.parse(state.settings.lastSync) : 0;
    if (!lastMs || (Date.now() - lastMs) > 2000) {
      autoSyncFromSheet(true, { forceFresh: true });
    }
  });
}

// Load state from localStorage or seedData
function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      state.products = parsed.products || [];
      state.shops = parsed.shops || [];
      state.dailyTaken = parsed.dailyTaken || [];
      state.sales = parsed.sales || [];
      state.salesLog = Array.isArray(parsed.salesLog) ? parsed.salesLog : [];
      state.payments = parsed.payments || [];
      state.suppliers = parsed.suppliers || [];
      state.homeBillsView = parsed.homeBillsView === 'recent' ? 'recent' : 'daily';
      state.pendingSyncQueue = Array.isArray(parsed.pendingSyncQueue) ? parsed.pendingSyncQueue : [];
      state.settings = { ...state.settings, ...(parsed.settings || {}) };
    }
  } catch (err) {
    console.error('Failed to parse local storage:', err);
  }

  // Ensure default Google Sheet Web App URL is always active (and migrate legacy deployment URLs)
  const savedSheetUrl = state.settings.googleSheetUrl ? state.settings.googleSheetUrl.trim() : '';
  if (!savedSheetUrl || LEGACY_GOOGLE_SHEET_URLS.includes(savedSheetUrl)) {
    state.settings.googleSheetUrl = DEFAULT_GOOGLE_SHEET_URL;
  }
  state.settings.shopName = 'Mohana Traders';
  const savedPhone = state.settings.phone ? String(state.settings.phone).trim() : '';
  if (!savedPhone || LEGACY_SHOP_PHONES.includes(savedPhone)) {
    state.settings.phone = DEFAULT_SHOP_PHONE;
  }

  // Fallback to seedData if empty
  if (!state.shops || state.shops.length === 0) {
    state.shops = typeof INITIAL_SHOPS !== 'undefined' ? [...INITIAL_SHOPS] : [];
  }
  ensureAllShopKeys(state.shops);
  if (!state.products || state.products.length === 0) {
    state.products = typeof INITIAL_PRODUCTS !== 'undefined' ? [...INITIAL_PRODUCTS] : [];
  }
  if (!state.dailyTaken || state.dailyTaken.length === 0) {
    state.dailyTaken = typeof INITIAL_DAILY_TAKEN !== 'undefined' ? [...INITIAL_DAILY_TAKEN] : [];
  }
  if (!state.suppliers || state.suppliers.length === 0) {
    state.suppliers = typeof INITIAL_SUPPLIERS !== 'undefined' ? [...INITIAL_SUPPLIERS] : [];
  }

  saveToStorage();
}

function saveToStorage() {
  try {
    const payload = {
      homeBillsView: state.homeBillsView,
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
  } catch (err) {
    console.error('Failed to save to local storage:', err);
  }
}

// Navigation Tab Switcher
function switchTab(tabName, options = {}) {
  const normalizedTab = normalizeTabName(tabName);
  state.currentTab = normalizedTab;

  if (!options.skipHashUpdate && typeof window !== 'undefined' && window.location) {
    const targetHash = '#' + normalizedTab;
    if (window.location.hash !== targetHash) {
      try {
        window.location.hash = targetHash;
      } catch (e) {
        // Ignore hash errors in restricted test contexts
      }
    }
  }

  // Update desktop nav pills
  document.querySelectorAll('[data-nav-tab]').forEach(el => {
    const tab = el.getAttribute('data-nav-tab');
    if (tab === normalizedTab) {
      el.className = 'flex items-center gap-1.5 px-2.5 py-2 text-xs lg:text-sm font-semibold rounded-lg bg-blue-600 text-white shadow-sm';
    } else {
      el.className = 'flex items-center gap-1.5 px-2.5 py-2 text-xs lg:text-sm font-medium rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition';
    }
  });

  // Update mobile bottom nav
  document.querySelectorAll('[data-mobile-tab]').forEach(el => {
    const tab = el.getAttribute('data-mobile-tab');
    if (tab === normalizedTab) {
      el.className = 'flex-1 min-w-[44px] flex flex-col items-center justify-center text-blue-600 font-semibold text-[10px] leading-tight py-1 px-0.5 rounded-lg';
    } else {
      el.className = 'flex-1 min-w-[44px] flex flex-col items-center justify-center text-slate-500 font-medium text-[10px] leading-tight py-1 px-0.5 rounded-lg hover:text-slate-900';
    }
  });

  renderCurrentTab();

  if (window.lucide) {
    window.lucide.createIcons();
  }
}

// Render active tab view
function renderCurrentTab() {
  const container = document.getElementById('main-content');
  if (!container) return;

  switch (state.currentTab) {
    case 'overview':
      container.innerHTML = renderOverviewView();
      break;
    case 'pos':
      container.innerHTML = renderPOSView();
      setupPOSEvents();
      break;
    case 'daily-goods':
    case 'daily-load':
      container.innerHTML = renderDailyGoodsView();
      break;
    case 'sales-log':
      container.innerHTML = renderSalesLogView();
      break;
    case 'products':
      container.innerHTML = renderProductsView();
      break;
    case 'shops':
      container.innerHTML = renderShopsView();
      break;
    case 'suppliers':
      container.innerHTML = renderSuppliersView();
      break;
    case 'settings':
      container.innerHTML = renderSettingsView();
      break;
    default:
      container.innerHTML = renderOverviewView();
  }
}

// -------------------------------------------------------------
// 1. OVERVIEW / DASHBOARD VIEW & CROSS-DEVICE BILL MERGE HELPERS
// -------------------------------------------------------------
function syncServerClockFromResponse(result) {
  if (!result || !result.timestamp) return;
  const serverMs = Date.parse(result.timestamp);
  if (!Number.isNaN(serverMs) && state && state.settings) {
    state.settings.serverTimeOffsetMs = serverMs - Date.now();
  }
}

function getSyncedNow() {
  const offset = (state && state.settings && Number(state.settings.serverTimeOffsetMs)) || 0;
  return new Date(Date.now() + offset);
}

function parseFlexibleDate(dateVal) {
  if (!dateVal) return null;
  if (dateVal instanceof Date) {
    return Number.isNaN(dateVal.getTime()) ? null : dateVal;
  }
  const str = String(dateVal).trim();
  if (!str) return null;

  // Inspect slash-formatted D/M/YYYY or M/D/YYYY dates before native Date() (which assumes M/D/YYYY)
  const slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(.+))?$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const yNum = Number(slashMatch[3]);
    const timeStr = (slashMatch[4] || '').trim();

    let dayFirst = IS_LOCALE_DAY_FIRST;
    if (p1 > 12) dayFirst = true;
    else if (p2 > 12) dayFirst = false;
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
    const candidate = new Date(yNum, mNum - 1, dNum, hh, mm, ss);
    if (!Number.isNaN(candidate.getTime())) return candidate;
  }

  const direct = new Date(str);
  if (!Number.isNaN(direct.getTime())) return direct;
  return null;
}

function isSameCalendarDay(dateA, dateB) {
  const a = parseFlexibleDate(dateA);
  const b = parseFlexibleDate(dateB);
  if (!a || !b) return false;
  return a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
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

function inferProductRateByName(productName, fallbackQty, fallbackLineTotal) {
  const norm = normalizeProductName(productName);
  const prod = (state.products || []).find(p => normalizeProductName(p.name) === norm);
  if (prod && Number(prod.rate) > 0) return Number(prod.rate);
  const dt = (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === norm);
  if (dt && Number(dt.rate) > 0) return Number(dt.rate);
  const q = Number(fallbackQty) || 0;
  return q > 0 ? Number(((Number(fallbackLineTotal) || 0) / q).toFixed(2)) : 0;
}

function getMergedBills(options = {}) {
  const localSales = Array.isArray(state.sales) ? state.sales : [];
  const salesLogRows = Array.isArray(state.salesLog) ? state.salesLog : [];

  const localQueuesById = new Map();
  localSales.forEach(sale => {
    if (!sale || !sale.id) return;
    if (!localQueuesById.has(sale.id)) localQueuesById.set(sale.id, []);
    localQueuesById.get(sale.id).push(sale);
  });
  const consumedLocalRefs = new Set();

  // Group 11-column Google Sheet SALES LOG rows back into discrete bills
  const sheetGroups = [];
  let activeGroup = null;
  salesLogRows.forEach(row => {
    if (!row || (!row.id && !row.shopName && !row.date)) return;
    const rowId = String(row.id || '').trim();
    const rowNormShop = normalizeProductName(row.shopName);
    const rowShopKey = normalizeShopKey(row.shopKey);
    const rowDateStr = String(row.date || '').trim();
    const rowPaid = Number(row.amountPaid) || 0;
    const rowBal = Number(row.balance) || 0;

    const canAppendToActive = Boolean(
      activeGroup &&
      rowId &&
      activeGroup.id === rowId &&
      activeGroup._normShop === rowNormShop &&
      !(rowShopKey && activeGroup.shopKey && rowShopKey !== activeGroup.shopKey) &&
      activeGroup.date === rowDateStr &&
      !(rowPaid > 0 && activeGroup._hasPaidRow) &&
      !(rowBal > 0 && activeGroup._hasBalanceRow)
    );

    if (canAppendToActive) {
      activeGroup.rows.push(row);
      if (!activeGroup.shopKey && rowShopKey) activeGroup.shopKey = rowShopKey;
      activeGroup.totalAmount = Number((activeGroup.totalAmount + (Number(row.total) || 0)).toFixed(2));
      activeGroup.amountPaid = Number((activeGroup.amountPaid + rowPaid).toFixed(2));
      if (rowPaid > 0) activeGroup._hasPaidRow = true;
      if (rowBal > 0) {
        activeGroup.remainingBalance = rowBal;
        activeGroup._hasBalanceRow = true;
      }
      return;
    }

    activeGroup = {
      id: rowId || `LOG-${sheetGroups.length + 1}`,
      date: rowDateStr,
      shopKey: rowShopKey,
      shopName: row.shopName || '',
      _normShop: rowNormShop,
      area: row.area ? normalizeAreaName(row.area) : 'Tollgate',
      cashType: row.cashType || 'Cash',
      totalAmount: Number((Number(row.total) || 0).toFixed(2)),
      amountPaid: Number(rowPaid.toFixed(2)),
      remainingBalance: Number(Math.max(0, rowBal).toFixed(2)),
      _hasPaidRow: rowPaid > 0,
      _hasBalanceRow: rowBal > 0,
      rows: [row]
    };
    sheetGroups.push(activeGroup);
  });

  const pendingSaleIds = new Set(
    (state.pendingSyncQueue || [])
      .filter(q => q && q.payload && q.payload.action === 'RECORD_SALE' && q.payload.sale && q.payload.sale.id)
      .map(q => q.payload.sale.id)
  );

  const merged = [];
  sheetGroups.forEach(g => {
    const queue = localQueuesById.get(g.id);
    if (queue && queue.length > 0) {
      const localMatch = queue.shift();
      consumedLocalRefs.add(localMatch);
      const isPending = pendingSaleIds.has(g.id);
      const gKey = normalizeShopKey(g.shopKey);
      const lKey = normalizeShopKey(localMatch.shopKey);
      const sheetDiffers =
        Math.abs(g.totalAmount - (Number(localMatch.totalAmount) || 0)) > 0.01 ||
        Math.abs(g.amountPaid - (Number(localMatch.amountPaid) || 0)) > 0.01 ||
        Math.abs(g.remainingBalance - (Number(localMatch.remainingBalance) || 0)) > 0.01 ||
        (gKey && lKey && gKey !== lKey) ||
        normalizeProductName(g.shopName) !== normalizeProductName(localMatch.shopName) ||
        normalizeAreaName(g.area) !== normalizeAreaName(localMatch.area) ||
        String(g.cashType || 'Cash') !== String(localMatch.paymentMode || 'Cash') ||
        (Array.isArray(localMatch.items) && g.rows.length !== localMatch.items.length);
      if (isPending || !sheetDiffers) {
        merged.push(localMatch);
        return;
      }
    }

    const matchedShop = resolveMatchingShop(g.shopName, g.area, g.shopKey);
    const parsedDt = parseFlexibleDate(g.date);
    merged.push({
      id: g.id,
      date: parsedDt ? parsedDt.toISOString() : g.date,
      displayDate: g.date,
      shopId: matchedShop ? matchedShop.id : '',
      shopKey: normalizeShopKey(g.shopKey) || (matchedShop ? normalizeShopKey(matchedShop.shopKey) : ''),
      shopName: g.shopName || (matchedShop ? matchedShop.name : ''),
      area: g.area || (matchedShop ? matchedShop.area : 'Tollgate'),
      landmark: matchedShop ? (matchedShop.landmark || '') : '',
      items: g.rows.map(r => {
        const qty = Number(r.qty) || 0;
        const lineTotal = Number(r.total) || 0;
        return {
          name: r.productName || 'Item',
          qty: qty,
          rate: inferProductRateByName(r.productName, qty, lineTotal),
          lineTotal: lineTotal
        };
      }),
      totalAmount: g.totalAmount,
      amountPaid: g.amountPaid,
      remainingBalance: g.remainingBalance,
      paymentMode: g.cashType || 'Cash',
      _fromSheet: true
    });
  });

  // Include local/offline bills not yet present in synced SALES LOG
  localSales.forEach(sale => {
    if (!consumedLocalRefs.has(sale)) {
      merged.push(sale);
    }
  });

  // Sort chronologically ascending so .slice().reverse() consistently yields newest first
  const withOrder = merged.map((sale, idx) => {
    const parsed = parseFlexibleDate(sale.date);
    return {
      sale,
      idx,
      ms: parsed ? parsed.getTime() : 0
    };
  });
  withOrder.sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx));

  let resultList = withOrder.map(x => x.sale);
  if (options.respectRecentReset && state.settings && state.settings.recentListResetAt) {
    const recentResetMs = Date.parse(state.settings.recentListResetAt);
    if (!Number.isNaN(recentResetMs)) {
      resultList = resultList.filter(s => {
        const dt = parseFlexibleDate(s.date);
        return dt ? dt.getTime() >= recentResetMs : true;
      });
    }
  }
  return resultList;
}

function getDailyFreshBills() {
  const syncedToday = getSyncedNow();
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetMs = resetDt ? resetDt.getTime() : 0;

  return getMergedBills({ respectRecentReset: true })
    .filter(s => {
      const saleDate = parseFlexibleDate(s.date);
      if (!saleDate) return false;
      if (!isSameCalendarDay(saleDate, syncedToday)) return false;
      if (resetMs && !Number.isNaN(resetMs) && saleDate.getTime() < resetMs) return false;
      return true;
    })
    .slice()
    .reverse();
}

function getEarlierTodayBillsCount() {
  const syncedToday = getSyncedNow();
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetMs = resetDt ? resetDt.getTime() : 0;
  if (!resetMs || Number.isNaN(resetMs)) return 0;

  return getMergedBills({ respectRecentReset: true }).filter(s => {
    const saleDate = parseFlexibleDate(s.date);
    if (!saleDate) return false;
    return isSameCalendarDay(saleDate, syncedToday) && saleDate.getTime() < resetMs;
  }).length;
}

function getRecentBills() {
  return getMergedBills({ respectRecentReset: true }).slice(-50).reverse();
}

function setHomeBillsView(view) {
  state.homeBillsView = view === 'recent' ? 'recent' : 'daily';
  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function handleBillsTabKeydown(e) {
  const tabs = Array.from(document.querySelectorAll('.bills-tab'));
  const currentIdx = tabs.indexOf(e.currentTarget);
  if (currentIdx === -1) return;

  let nextIdx = -1;
  if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
    nextIdx = (currentIdx + 1) % tabs.length;
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
    nextIdx = (currentIdx - 1 + tabs.length) % tabs.length;
  } else if (e.key === 'Home') {
    nextIdx = 0;
  } else if (e.key === 'End') {
    nextIdx = tabs.length - 1;
  }

  if (nextIdx !== -1) {
    e.preventDefault();
    const nextView = nextIdx === 0 ? 'daily' : 'recent';
    setHomeBillsView(nextView);
    const nextTabId = nextView === 'daily' ? 'tab-bills-daily' : 'tab-bills-recent';
    const nextTabEl = document.getElementById(nextTabId);
    if (nextTabEl) nextTabEl.focus();
  }
}

function openFreshListDialog() {
  let dialog = document.getElementById('fresh-list-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'fresh-list-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'fresh-dialog-title');
    document.body.appendChild(dialog);
  }

  const dailyBills = getDailyFreshBills();
  const totalSalesCount = getMergedBills({ respectRecentReset: true }).length;

  dialog.innerHTML = `
    <div class="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 space-y-4 text-slate-900">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="p-2 bg-emerald-50 text-emerald-600 rounded-xl">
            <i data-lucide="sparkles" class="w-5 h-5"></i>
          </div>
          <div>
            <h1 id="fresh-dialog-title" class="text-base font-bold text-slate-900">Fresh Daily Bills List</h1>
            <p class="text-xs text-slate-500">Start a clean daily bills list or clear the recent list.</p>
          </div>
        </div>
        <button type="button" onclick="closeFreshListDialog()" aria-label="Close dialog" class="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>

      <div class="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs text-slate-600 space-y-1.5">
        <p><strong class="text-slate-800">Make Fresh Daily List:</strong> Resets today's Fresh List back to <strong>0 bills</strong> for a new day or shift (currently showing ${dailyBills.length} bills). All past bills remain safe in <strong>Recent List</strong> and shop ledgers.</p>
        ${totalSalesCount > 0 ? `<p class="text-[11px] text-slate-500">Total recorded in Recent List: ${totalSalesCount} bills.</p>` : ''}
      </div>

      <div class="space-y-2 pt-1">
        <button type="button" onclick="confirmMakeFreshDailyList()" class="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs shadow transition flex items-center justify-center gap-1.5">
          <i data-lucide="rotate-ccw" class="w-4 h-4"></i>
          <span>Make Fresh Daily List (Keep Recent History)</span>
        </button>

        ${totalSalesCount > 0 ? `
          <button type="button" onclick="confirmClearAllBillsHistory()" class="w-full py-2 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-xl text-xs transition flex items-center justify-center gap-1.5">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
            <span>Clear Recent List History Too (${totalSalesCount})</span>
          </button>
        ` : ''}

        <button type="button" onclick="closeFreshListDialog()" autofocus class="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition">
          Cancel
        </button>
      </div>
    </div>
  `;

  if (!dialog.dataset.boundClose) {
    dialog.addEventListener('close', () => {
      dialog.returnValue = '';
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (ev) => {
        const r = dialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (ev) => { pressedOutside = outside(ev); });
      dialog.addEventListener('pointerup', (ev) => { if (pressedOutside && outside(ev)) dialog.close('backdrop'); });
    }
    dialog.dataset.boundClose = 'true';
  }

  if (window.lucide) window.lucide.createIcons();
  dialog.showModal();
}

function closeFreshListDialog() {
  const dialog = document.getElementById('fresh-list-dialog');
  if (dialog && dialog.open) {
    dialog.close('cancel');
  }
}

function confirmMakeFreshDailyList() {
  state.settings.dailyListResetAt = getSyncedNow().toISOString();
  state.homeBillsView = 'daily';
  saveToStorage();
  closeFreshListDialog();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  showToast('Fresh daily bills list started! Past bills are kept in Recent List.');
}

function restoreTodayBillsInFreshList() {
  state.settings.dailyListResetAt = null;
  state.homeBillsView = 'daily';
  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  showToast("Restored today's earlier bills into Daily Fresh List.");
}

function confirmClearAllBillsHistory() {
  if (!confirm('Clear all bills from the Recent List on this device? Customer shop balances and Google Sheet Sales Log will stay unchanged.')) {
    return;
  }
  state.sales = [];
  state.settings.dailyListResetAt = null;
  state.settings.recentListResetAt = getSyncedNow().toISOString();
  state.homeBillsView = 'daily';
  saveToStorage();
  closeFreshListDialog();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  showToast('Recent bills list cleared.');
}

function renderOverviewView() {
  // Calculate today's sales using merged Sheet + local unsynced bills on calibrated date
  const syncedNow = getSyncedNow();
  const today = syncedNow.toDateString();
  const allMergedBills = getMergedBills();
  const recentTotalCount = getMergedBills({ respectRecentReset: true }).length;
  const todaySalesList = allMergedBills.filter(s => isSameCalendarDay(s.date, syncedNow));
  const todayRevenue = todaySalesList.reduce((acc, s) => acc + (Number(s.totalAmount) || 0), 0);
  const todayCash = todaySalesList.reduce((acc, s) => acc + (Number(s.amountPaid) || 0), 0);
  
  // Total pending balance across all shops
  const totalOutstanding = state.shops.reduce((acc, s) => acc + (Number(s.previousBalance) || 0), 0);

  // Breakdown by Route
  const routeStats = {
    Tollgate: { count: 0, balance: 0, sales: 0 },
    Samayapuram: { count: 0, balance: 0, sales: 0 },
    Manachanallur: { count: 0, balance: 0, sales: 0 }
  };

  state.shops.forEach(s => {
    const area = s.area || 'Tollgate';
    if (!routeStats[area]) routeStats[area] = { count: 0, balance: 0, sales: 0 };
    routeStats[area].count++;
    routeStats[area].balance += (Number(s.previousBalance) || 0);
  });

  todaySalesList.forEach(s => {
    const area = normalizeAreaName(s.area || 'Tollgate');
    if (routeStats[area]) {
      routeStats[area].sales += (Number(s.totalAmount) || 0);
    }
  });

  const activeBillsView = state.homeBillsView === 'recent' ? 'recent' : 'daily';
  const dailyBills = getDailyFreshBills();
  const recentBills = getRecentBills();
  const earlierTodayCount = getEarlierTodayBillsCount();
  const displayedBills = activeBillsView === 'daily' ? dailyBills : recentBills;
  const displayedTotal = displayedBills.reduce((acc, s) => acc + (Number(s.totalAmount) || 0), 0);
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetTimeLabel = resetDt && isSameCalendarDay(resetDt, syncedNow)
    ? resetDt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : null;

  return `
    <div class="space-y-6">
      <!-- Quick Hero Banner -->
      <div class="bg-gradient-to-r from-slate-900 to-blue-900 text-white rounded-2xl p-6 shadow-md flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-200 mb-2 border border-blue-400/30">
            Wholesale Route Operations
          </span>
          <h1 class="text-2xl md:text-3xl font-bold tracking-tight">Mohana Traders Dashboard</h1>
          <p class="text-slate-300 text-sm mt-1">Managing ${state.shops.length} customer shops, ${state.products.length} products &amp; daily vehicle dispatches across Tollgate, Samayapuram &amp; Manachanallur.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button onclick="openQuickSale()" class="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold px-4 py-2.5 rounded-xl shadow transition transform active:scale-95">
            <i data-lucide="plus-circle" class="w-5 h-5"></i>
            <span>New Delivery Bill</span>
          </button>
          <button onclick="switchTab('daily-goods')" class="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white font-medium px-4 py-2.5 rounded-xl border border-white/20 transition">
            <i data-lucide="truck" class="w-5 h-5"></i>
            <span>Daily Goods</span>
          </button>
          <button onclick="switchTab('sales-log')" class="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white font-medium px-4 py-2.5 rounded-xl border border-white/20 transition">
            <i data-lucide="clipboard-list" class="w-5 h-5"></i>
            <span>Sales Log</span>
          </button>
        </div>
      </div>

      <!-- KPI Metric Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Today's Sales</span>
            <div class="p-2 bg-blue-50 text-blue-600 rounded-lg">
              <i data-lucide="trending-up" class="w-5 h-5"></i>
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-slate-900">₹${formatCurrency(todayRevenue)}</div>
            <div class="text-xs text-slate-500 mt-1">${todaySalesList.length} orders delivered today</div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Cash Collected</span>
            <div class="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
              <i data-lucide="check-circle-2" class="w-5 h-5"></i>
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-emerald-600">₹${formatCurrency(todayCash)}</div>
            <div class="text-xs text-slate-500 mt-1">Paid in cash / UPI</div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Total Customer Dues</span>
            <div class="p-2 bg-amber-50 text-amber-600 rounded-lg">
              <i data-lucide="wallet" class="w-5 h-5"></i>
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-amber-600">₹${formatCurrency(totalOutstanding)}</div>
            <div class="text-xs text-slate-500 mt-1">Pending ledger balance</div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Active Shops</span>
            <div class="p-2 bg-purple-50 text-purple-600 rounded-lg">
              <i data-lucide="store" class="w-5 h-5"></i>
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-slate-900">${state.shops.length}</div>
            <div class="text-xs text-slate-500 mt-1">3 Distribution Routes</div>
          </div>
        </div>
      </div>

      <!-- Route Cards Breakdown -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <h2 class="text-base font-bold text-slate-900 mb-4 flex items-center gap-2">
          <i data-lucide="map-pin" class="w-5 h-5 text-blue-600"></i>
          <span>Delivery Route Performance</span>
        </h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          ${Object.entries(routeStats).map(([route, stats]) => `
            <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition">
              <div class="flex items-center justify-between mb-2">
                <span class="font-bold text-slate-900 text-base">${route}</span>
                <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">${stats.count} Shops</span>
              </div>
              <div class="space-y-1.5 text-xs text-slate-600">
                <div class="flex justify-between">
                  <span>Today's Dispatched:</span>
                  <span class="font-semibold text-slate-900">₹${formatCurrency(stats.sales)}</span>
                </div>
                <div class="flex justify-between">
                  <span>Outstanding Credit:</span>
                  <span class="font-semibold text-amber-600">₹${formatCurrency(stats.balance)}</span>
                </div>
              </div>
              <button onclick="filterRouteAndOpenShops('${route}')" class="mt-3 w-full py-1.5 text-xs font-medium text-blue-600 hover:text-blue-800 bg-white border border-slate-200 rounded-lg transition text-center">
                View Route Shops &rarr;
              </button>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Daily Fresh Bills & Recent Bills Activity -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 id="home-bills-heading" class="text-base font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="receipt" class="w-5 h-5 text-emerald-600"></i>
              <span>${activeBillsView === 'daily' ? 'Daily Bills (Fresh List)' : 'Recent Delivery Bills'}</span>
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">
              ${activeBillsView === 'daily'
                ? (resetTimeLabel
                    ? `Fresh daily list started at ${resetTimeLabel} • ${dailyBills.length} bills (₹${formatCurrency(displayedTotal)})`
                    : `Today's daily bills (${syncedNow.toLocaleDateString()}) • ${dailyBills.length} bills (₹${formatCurrency(displayedTotal)})`)
                : `Showing latest ${displayedBills.length} of ${recentTotalCount} recorded bills (₹${formatCurrency(displayedTotal)})`}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="bills-tablist" role="tablist" aria-label="Bills list view">
              <button type="button" role="tab" id="tab-bills-daily" class="bills-tab" aria-selected="${activeBillsView === 'daily'}" tabindex="${activeBillsView === 'daily' ? '0' : '-1'}" onclick="setHomeBillsView('daily')" onkeydown="handleBillsTabKeydown(event)">
                <span>Fresh List (Daily)</span>
                <span class="px-1.5 py-0.5 text-[11px] rounded-full bg-white border border-slate-200 text-slate-700">${dailyBills.length}</span>
              </button>
              <button type="button" role="tab" id="tab-bills-recent" class="bills-tab" aria-selected="${activeBillsView === 'recent'}" tabindex="${activeBillsView === 'recent' ? '0' : '-1'}" onclick="setHomeBillsView('recent')" onkeydown="handleBillsTabKeydown(event)">
                <span>Recent List</span>
                <span class="px-1.5 py-0.5 text-[11px] rounded-full bg-white border border-slate-200 text-slate-700">${recentTotalCount}</span>
              </button>
            </div>

            <button type="button" onclick="openFreshListDialog()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs shadow-sm transition active:scale-95">
              <i data-lucide="sparkles" class="w-4 h-4 text-emerald-400"></i>
              <span>Make Fresh List</span>
            </button>
          </div>
        </div>

        <div role="tabpanel" aria-labelledby="${activeBillsView === 'daily' ? 'tab-bills-daily' : 'tab-bills-recent'}" tabindex="0">
          ${displayedBills.length === 0 ? `
            <div class="text-center py-10 text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 px-4">
              <i data-lucide="shopping-bag" class="w-10 h-10 mx-auto mb-2 opacity-50 text-slate-400"></i>
              <p class="text-sm font-medium text-slate-700">
                ${activeBillsView === 'daily'
                  ? 'Fresh daily bills list is empty and ready for today.'
                  : 'No recent bills recorded yet.'}
              </p>
              <p class="text-xs text-slate-500 mt-1">
                ${activeBillsView === 'daily' && recentTotalCount > 0
                  ? 'New bills created now will appear here. Earlier bills are still available in Recent List.'
                  : 'Tap New Delivery Bill to create your first bill.'}
              </p>
              <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onclick="openQuickSale()" class="text-xs bg-blue-600 text-white px-3.5 py-2 rounded-lg font-semibold hover:bg-blue-700">
                  Create New Bill
                </button>
                ${activeBillsView === 'daily' && earlierTodayCount > 0 ? `
                  <button type="button" onclick="restoreTodayBillsInFreshList()" class="text-xs bg-white border border-slate-300 text-slate-700 px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-100">
                    Show Today's Earlier Bills (${earlierTodayCount})
                  </button>
                ` : ''}
                ${activeBillsView === 'daily' && recentTotalCount > 0 ? `
                  <button type="button" onclick="setHomeBillsView('recent')" class="text-xs bg-slate-100 text-slate-700 px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-200">
                    View Recent List (${recentTotalCount})
                  </button>
                ` : ''}
              </div>
            </div>
          ` : `
            <div class="table-wrapper bills-table-wrapper" tabindex="0" role="region" aria-labelledby="home-bills-heading">
              <table id="home-bills-table">
                <caption class="visually-hidden">${activeBillsView === 'daily' ? 'Daily fresh delivery bills list' : 'Recent delivery bills list'}</caption>
                <thead>
                  <tr>
                    <th scope="col">Shop Name</th>
                    <th scope="col">Date &amp; Time</th>
                    <th scope="col">Route</th>
                    <th scope="col">Items</th>
                    <th scope="col">Total (₹)</th>
                    <th scope="col">Paid (₹)</th>
                    <th scope="col">Balance Left (₹)</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${displayedBills.map(sale => `
                    <tr>
                      <th scope="row" class="font-semibold text-slate-900">${escapeHtml(sale.shopName)}</th>
                      <td class="text-slate-500 text-xs">${(() => {
                        const dt = parseFlexibleDate(sale.date);
                        return dt ? dt.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : escapeHtml(sale.displayDate || sale.date || '');
                      })()}</td>
                      <td><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700 font-medium">${escapeHtml(sale.area || 'Tollgate')}</span></td>
                      <td class="text-xs text-slate-600">${sale.items ? sale.items.length : 0} items</td>
                      <td class="font-bold text-slate-900">₹${formatCurrency(sale.totalAmount)}</td>
                      <td class="font-semibold text-emerald-600">₹${formatCurrency(sale.amountPaid)}</td>
                      <td class="font-semibold ${(Number(sale.remainingBalance) || 0) > 0 ? 'text-amber-600' : 'text-slate-500'}">
                        ₹${formatCurrency(sale.remainingBalance)}
                      </td>
                      <td>
                        <div class="flex items-center gap-1.5">
                          <button type="button" onclick="viewReceipt('${escapeHtml(sale.id)}')" title="Print/View Bill" aria-label="Print bill for ${escapeHtml(sale.shopName)}" class="p-2 hover:bg-slate-100 text-blue-600 rounded-lg">
                            <i data-lucide="printer" class="w-4 h-4" aria-hidden="true"></i>
                          </button>
                          <button type="button" onclick="shareViaWhatsApp('${escapeHtml(sale.id)}')" title="Share WhatsApp Bill" aria-label="Share WhatsApp bill for ${escapeHtml(sale.shopName)}" class="p-2 hover:bg-emerald-50 text-emerald-600 rounded-lg">
                            <i data-lucide="share-2" class="w-4 h-4" aria-hidden="true"></i>
                          </button>
                        </div>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------
// 2. ROUTE DELIVERY POS & BILLING VIEW (TAKEN PRODUCTS ONLY)
// -------------------------------------------------------------
function getBuyableDailyProducts() {
  const cartQtyByNorm = {};
  (state.cart || []).forEach(c => {
    const norm = normalizeProductName(c.name);
    cartQtyByNorm[norm] = (cartQtyByNorm[norm] || 0) + (Number(c.qty) || 0);
  });

  return state.products
    .map(p => {
      const norm = normalizeProductName(p.name);
      const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
      const takenQty = dt ? (Number(dt.taken) || 0) : 0;
      const soldQty = dt ? (Number(dt.sales) || 0) : 0;
      const remainingBeforeCart = Math.max(0, takenQty - soldQty);
      const inCart = cartQtyByNorm[norm] || 0;
      const remainingAfterCart = Math.max(0, remainingBeforeCart - inCart);
      return {
        ...p,
        takenQty,
        soldQty,
        remainingBeforeCart,
        inCart,
        remainingAfterCart
      };
    })
    .filter(p => p.takenQty > 0);
}

function getFilteredPOSProducts() {
  const buyable = getBuyableDailyProducts();
  const cat = state.posCategory || 'All';
  const query = (state.posSearchQuery || '').toLowerCase().trim();

  return buyable.filter(p => {
    const matchCat = cat === 'All' || p.category === cat;
    const matchQuery = !query || p.name.toLowerCase().includes(query) || (p.category && p.category.toLowerCase().includes(query));
    return matchCat && matchQuery;
  });
}

function renderPOSView() {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const filteredShops = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const dupShopNames = getShopDuplicateNameSet(state.shops);

  const buyableAll = getBuyableDailyProducts();
  const filteredBuyable = getFilteredPOSProducts();

  const cartSubtotal = state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0);
  const shopPrevBalance = currentShop ? (Number(currentShop.previousBalance) || 0) : 0;
  const netTotalPayable = cartSubtotal + shopPrevBalance;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <!-- Left Column: Customer & Product Selector -->
      <div class="lg:col-span-7 space-y-5">
        <!-- Customer Selection Box -->
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h2 class="font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="user-check" class="w-5 h-5 text-blue-600"></i>
              <span>Select Customer / Shop</span>
            </h2>
            <!-- Route Filter -->
            <div class="flex flex-wrap gap-1 text-xs">
              ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
                <button type="button" onclick="setPOSRoute('${r}')" class="px-2.5 py-1 rounded-lg font-medium transition ${state.activeRoute === r ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                  ${r}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="relative">
            <label for="pos-shop-select" class="block text-xs font-semibold text-slate-500 mb-1">Search or Choose from ${filteredShops.length} Shops</label>
            <select id="pos-shop-select" onchange="onSelectPOSShop(this.value)" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium">
              <option value="">-- Choose a Shop --</option>
              ${filteredShops.map(s => {
                const isDup = dupShopNames.has(normalizeProductName(s.name));
                const locParts = [escapeHtml(s.area)];
                if (s.landmark) locParts.push(escapeHtml(s.landmark));
                const idHint = (isDup && s.shopKey) ? ` [${escapeHtml(s.shopKey)}]` : '';
                return `
                  <option value="${s.id}" ${s.id === state.currentShopId ? 'selected' : ''}>
                    ${escapeHtml(s.name)} (${locParts.join(' • ')})${idHint}${Number(s.previousBalance) > 0 ? ' • Due: ₹' + s.previousBalance : ''}
                  </option>
                `;
              }).join('')}
            </select>
          </div>

          ${currentShop ? `
            <div class="p-3 ${shopPrevBalance > 0 ? 'bg-amber-50 border-amber-300' : 'bg-blue-50/70 border-blue-200'} border rounded-xl flex items-center justify-between text-xs gap-2">
              <div>
                <span class="font-bold text-slate-900 text-sm">${escapeHtml(currentShop.name)}</span>
                <span class="text-slate-500 ml-2">(${escapeHtml(currentShop.area)})</span>
                <div class="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                  ${currentShop.landmark ? `<span class="font-medium text-slate-700">Landmark: ${escapeHtml(currentShop.landmark)}</span><span>•</span>` : ''}
                  <span class="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/80 border border-slate-200 text-slate-600">ID: ${escapeHtml(currentShop.shopKey || currentShop.id)}</span>
                </div>
                ${shopPrevBalance > 0 ? `<span class="block text-[11px] font-semibold text-amber-700 mt-1">Pending Due will be added to today's bill</span>` : ''}
              </div>
              <div class="text-right shrink-0">
                <span class="text-slate-600 block">Previous Balance Due:</span>
                <span class="font-extrabold text-sm ${shopPrevBalance > 0 ? 'text-amber-700' : 'text-emerald-600'}">
                  ₹${formatCurrency(shopPrevBalance)}
                </span>
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Daily Goods Picker (Taken Products Only) -->
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h2 class="font-bold text-slate-900 flex items-center gap-2">
                <i data-lucide="package-check" class="w-5 h-5 text-emerald-600"></i>
                <span>Daily Goods for Sale (${buyableAll.length} Taken)</span>
              </h2>
              <p class="text-[11px] text-slate-500">Only products marked as Taken in Daily Goods appear here.</p>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <input type="text" id="pos-product-search" value="${escapeHtml(state.posSearchQuery || '')}" oninput="filterPOSProducts(this.value)" placeholder="Search taken product..." aria-label="Search taken product" class="bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs w-full sm:w-48 focus:outline-none focus:ring-2 focus:ring-blue-500">
              <button type="button" onclick="switchTab('daily-goods')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs whitespace-nowrap">
                Manage
              </button>
            </div>
          </div>

          <!-- Product Category Filter -->
          <div class="flex flex-wrap gap-1 text-xs" id="pos-category-filters">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(cat => `
              <button type="button" onclick="filterPOSCategory('${cat}')" class="px-2.5 py-1 rounded-md font-medium ${(state.posCategory || 'All') === cat ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}" data-cat-btn="${cat}">${cat}</button>
            `).join('')}
          </div>

          <!-- Product Grid -->
          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1" id="pos-product-grid">
            ${renderPOSProductCards(filteredBuyable, buyableAll.length)}
          </div>
        </div>
      </div>

      <!-- Right Column: Cart & Billing Screen -->
      <div class="lg:col-span-5 space-y-5">
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4 sticky top-4">
          <div class="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 class="font-bold text-slate-900 flex items-center gap-2">
              <i data-lucide="shopping-cart" class="w-5 h-5 text-blue-600"></i>
              <span>Current Order Bill</span>
            </h2>
            ${state.cart.length > 0 ? `
              <button type="button" onclick="clearCart()" class="text-xs text-rose-600 hover:text-rose-800 font-medium">Clear All</button>
            ` : ''}
          </div>

          <!-- Cart Item List -->
          <div class="space-y-2 min-h-[160px] max-h-[260px] overflow-y-auto pr-1">
            ${state.cart.length === 0 ? `
              <div class="text-center py-10 text-slate-400">
                <i data-lucide="shopping-bag" class="w-8 h-8 mx-auto mb-2 opacity-40"></i>
                <p class="text-xs">No items added yet. Tap any Daily Good to add.</p>
              </div>
            ` : state.cart.map(item => `
              <div class="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200/60 text-xs">
                <div class="flex-1 pr-2">
                  <div class="font-bold text-slate-900">${escapeHtml(item.name)}</div>
                  <div class="text-slate-500">₹${item.rate} / ${item.unit || 'pkt'}</div>
                </div>
                <div class="flex items-center gap-1.5">
                  <button type="button" onclick="updateCartQty('${item.productId}', ${item.qty - 1})" aria-label="Decrease quantity of ${escapeHtml(item.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-white border border-slate-200 rounded-lg font-bold text-slate-700 hover:bg-slate-100 active:scale-95">-</button>
                  <span class="w-8 text-center font-bold text-slate-900 text-sm">${item.qty}</span>
                  <button type="button" onclick="updateCartQty('${item.productId}', ${item.qty + 1})" aria-label="Increase quantity of ${escapeHtml(item.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-white border border-slate-200 rounded-lg font-bold text-slate-700 hover:bg-slate-100 active:scale-95">+</button>
                </div>
                <div class="w-20 text-right font-bold text-slate-900 text-sm">
                  ₹${formatCurrency(item.qty * item.rate)}
                </div>
              </div>
            `).join('')}
          </div>

          <!-- Billing Calculation Summary -->
          <div class="border-t border-slate-200 pt-3 space-y-2 text-xs">
            <div class="flex justify-between text-slate-600">
              <span>Today's Items Subtotal:</span>
              <span class="font-bold text-slate-900 text-sm">₹${formatCurrency(cartSubtotal)}</span>
            </div>
            <div class="flex justify-between text-slate-600">
              <span>Shop Previous Due:</span>
              <span class="font-bold ${shopPrevBalance > 0 ? 'text-amber-600' : 'text-slate-500'} text-sm">₹${formatCurrency(shopPrevBalance)}</span>
            </div>
            <div class="flex justify-between text-slate-900 font-extrabold text-base border-t border-slate-100 pt-2">
              <span>Total Payable (Bill + Due):</span>
              <span class="text-blue-600">₹${formatCurrency(netTotalPayable)}</span>
            </div>
          </div>

          <!-- Payment Input Section -->
          <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
            <div>
              <label for="pos-amount-paid" class="block text-xs font-bold text-slate-700 mb-1">Amount Paid (₹)</label>
              <div class="flex gap-2">
                <input type="number" step="any" min="0" inputmode="decimal" id="pos-amount-paid" oninput="updateChangeCalculation()" placeholder="Enter amount received" value="${cartSubtotal > 0 ? cartSubtotal : ''}" class="flex-1 bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <button type="button" onclick="setFullPayment(${netTotalPayable})" class="px-3 py-1.5 bg-slate-200 hover:bg-slate-300 rounded-lg text-xs font-semibold text-slate-700 whitespace-nowrap">Full (₹${formatCurrency(netTotalPayable)})</button>
              </div>
            </div>

            <div class="flex items-center justify-between text-xs">
              <span class="text-slate-600">Payment Mode:</span>
              <div class="flex gap-2">
                <label class="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="pos-payment-mode" value="Cash" checked class="text-blue-600">
                  <span>Cash</span>
                </label>
                <label class="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="pos-payment-mode" value="UPI" class="text-blue-600">
                  <span>UPI</span>
                </label>
                <label class="inline-flex items-center gap-1 cursor-pointer">
                  <input type="radio" name="pos-payment-mode" value="Credit" class="text-blue-600">
                  <span>Credit</span>
                </label>
              </div>
            </div>

            <div class="flex justify-between items-center text-xs pt-1 border-t border-slate-200" id="pos-balance-display">
              <span class="text-slate-600 font-medium">New Remaining Due (Added to Shop):</span>
              <span class="font-bold text-amber-600 text-sm" id="pos-remaining-bal-text">
                ₹${formatCurrency(Math.max(0, netTotalPayable - (cartSubtotal > 0 ? cartSubtotal : 0)))}
              </span>
            </div>
          </div>

          <!-- Action Buttons -->
          <div class="space-y-2 pt-1">
            <button type="button" onclick="completeSale('print')" class="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow transition flex items-center justify-center gap-2 active:scale-98">
              <i data-lucide="printer" class="w-5 h-5"></i>
              <span>Save &amp; Print Bill</span>
            </button>
            <button type="button" onclick="completeSale('whatsapp')" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl transition flex items-center justify-center gap-2 active:scale-98 text-sm">
              <i data-lucide="message-circle" class="w-5 h-5"></i>
              <span>Save &amp; Share via WhatsApp</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderPOSProductCards(productsList, totalBuyableCount) {
  const buyableTotal = totalBuyableCount !== undefined ? totalBuyableCount : getBuyableDailyProducts().length;
  if (buyableTotal === 0) {
    return `
      <div class="col-span-2 sm:col-span-3 text-center py-8 px-4 border border-dashed border-amber-300 bg-amber-50/50 rounded-xl space-y-2.5">
        <p class="text-xs font-bold text-slate-800">No Daily Goods are marked as "Taken" yet.</p>
        <p class="text-[11px] text-slate-600">Choose products from Warehouse Stock in the Daily Goods page before creating a bill.</p>
        <button type="button" onclick="switchTab('daily-goods')" class="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-xs shadow transition">
          <i data-lucide="truck" class="w-3.5 h-3.5"></i>
          <span>Open Daily Goods</span>
        </button>
      </div>
    `;
  }
  if (!productsList || productsList.length === 0) {
    return `<div class="col-span-2 sm:col-span-3 text-center py-6 text-slate-400 text-xs">No matching taken products</div>`;
  }
  return productsList.map(p => {
    const soldOut = p.remainingAfterCart <= 0;
    return `
      <button type="button" ${soldOut ? 'disabled' : `onclick="addToCart('${p.id}')"`} class="text-left p-3 rounded-xl border transition select-none flex flex-col justify-between group ${
        soldOut
          ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
          : 'bg-slate-50 hover:bg-blue-50/60 border-slate-200/80 hover:border-blue-300 cursor-pointer'
      }">
        <div>
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">${escapeHtml(p.category)}</span>
            <span class="px-1.5 py-0.5 text-[10px] font-bold rounded-full ${soldOut ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">
              ${soldOut ? 'Sold Out' : `Left: ${p.remainingAfterCart}`}
            </span>
          </div>
          <div class="font-bold text-slate-900 text-xs mt-1 line-clamp-2 group-hover:text-blue-700">${escapeHtml(p.name)}</div>
        </div>
        <div class="mt-2 flex items-center justify-between">
          <div>
            <span class="text-xs font-extrabold text-blue-600 block">₹${p.rate}</span>
            <span class="text-[10px] text-slate-400">Taken: ${p.takenQty}</span>
          </div>
          <span class="w-6 h-6 flex items-center justify-center rounded-md bg-white border border-slate-200 ${soldOut ? '' : 'group-hover:bg-blue-600 group-hover:text-white'} transition text-xs font-bold">${soldOut ? '0' : '+'}</span>
        </div>
      </button>
    `;
  }).join('');
}

function setupPOSEvents() {
  // Listeners if needed
}

function setPOSRoute(route) {
  state.activeRoute = route;
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function onSelectPOSShop(shopId) {
  state.currentShopId = shopId;
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function addToCart(productId) {
  const buyable = getBuyableDailyProducts();
  const prod = buyable.find(p => p.id === productId);
  if (!prod) {
    showToast('Only products marked as Taken in Daily Goods can be sold.', true);
    return;
  }
  if (prod.remainingAfterCart <= 0) {
    showToast(`No remaining Daily Taken stock left for ${prod.name}.`, true);
    return;
  }

  const existing = state.cart.find(c => c.productId === productId || normalizeProductName(c.name) === normalizeProductName(prod.name));
  if (existing) {
    if (existing.qty + 1 > prod.remainingBeforeCart) {
      showToast(`Only ${prod.remainingBeforeCart} unit(s) of ${prod.name} available in Daily Goods.`, true);
      return;
    }
    existing.qty += 1;
  } else {
    state.cart.push({
      productId: prod.id,
      name: prod.name,
      rate: prod.rate,
      unit: prod.unit || 'pkt',
      qty: 1
    });
  }
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function updateCartQty(productId, qty) {
  if (qty <= 0) {
    state.cart = state.cart.filter(c => c.productId !== productId);
  } else {
    const item = state.cart.find(c => c.productId === productId);
    if (!item) return;
    const buyable = getBuyableDailyProducts();
    const prod = buyable.find(p => p.id === productId || normalizeProductName(p.name) === normalizeProductName(item.name));
    const maxAvail = prod ? prod.remainingBeforeCart : 0;
    if (qty > maxAvail) {
      showToast(`Maximum ${maxAvail} available for ${item.name} in Daily Goods.`, true);
      return;
    }
    item.qty = qty;
  }
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function clearCart() {
  state.cart = [];
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function setFullPayment(amount) {
  const input = document.getElementById('pos-amount-paid');
  if (input) {
    input.value = amount;
    updateChangeCalculation();
  }
}

function updateChangeCalculation() {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const cartSubtotal = state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0);
  const shopPrevBalance = currentShop ? (Number(currentShop.previousBalance) || 0) : 0;
  const netTotalPayable = cartSubtotal + shopPrevBalance;

  const paidInput = document.getElementById('pos-amount-paid');
  const paid = Number(paidInput ? paidInput.value : 0) || 0;
  const rem = Math.max(0, netTotalPayable - paid);

  const display = document.getElementById('pos-remaining-bal-text');
  if (display) {
    display.textContent = '₹' + formatCurrency(rem);
  }
}

function filterPOSCategory(cat) {
  state.posCategory = cat || 'All';
  document.querySelectorAll('[data-cat-btn]').forEach(btn => {
    if (btn.getAttribute('data-cat-btn') === state.posCategory) {
      btn.className = 'px-2.5 py-1 rounded-md font-medium bg-slate-900 text-white';
    } else {
      btn.className = 'px-2.5 py-1 rounded-md font-medium bg-slate-100 text-slate-600 hover:bg-slate-200';
    }
  });

  const grid = document.getElementById('pos-product-grid');
  if (grid) {
    grid.innerHTML = renderPOSProductCards(getFilteredPOSProducts());
    if (window.lucide) window.lucide.createIcons();
  }
}

function filterPOSProducts(searchStr) {
  state.posSearchQuery = searchStr || '';
  const grid = document.getElementById('pos-product-grid');
  if (grid) {
    grid.innerHTML = renderPOSProductCards(getFilteredPOSProducts());
    if (window.lucide) window.lucide.createIcons();
  }
}

// -------------------------------------------------------------
// 3. DAILY GOODS SELECTION & WAREHOUSE RECONCILIATION (#daily-goods)
// -------------------------------------------------------------
function renderDailyLoadView() {
  return renderDailyGoodsView();
}

function getDailyGoodsSummaryList() {
  return state.products.map(p => {
    const norm = normalizeProductName(p.name);
    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
    const taken = dt ? (Number(dt.taken) || 0) : 0;
    const sales = dt ? (Number(dt.sales) || 0) : 0;
    const ret = Math.max(0, taken - sales);
    const salesPrice = sales * (Number(p.rate) || (dt ? Number(dt.rate) || 0 : 0));
    return {
      product: p,
      taken,
      sales,
      return: ret,
      salesPrice,
      warehouseStock: Number(p.stock) || 0
    };
  });
}

function renderDailyGoodsView() {
  const allEntries = getDailyGoodsSummaryList();
  const chosenEntries = allEntries.filter(e => e.taken > 0 || e.sales > 0);
  const cat = state.dailyGoodsCategory || 'All';
  const query = (state.dailyGoodsQuery || '').toLowerCase().trim();

  const warehouseFiltered = allEntries.filter(e => {
    const matchCat = cat === 'All' || e.product.category === cat;
    const matchQuery = !query || e.product.name.toLowerCase().includes(query) || (e.product.category && e.product.category.toLowerCase().includes(query));
    return matchCat && matchQuery;
  });

  const totalTakenQty = chosenEntries.reduce((a, e) => a + e.taken, 0);
  const totalSoldQty = chosenEntries.reduce((a, e) => a + e.sales, 0);
  const totalReturnQty = chosenEntries.reduce((a, e) => a + e.return, 0);
  const totalSalesPrice = chosenEntries.reduce((a, e) => a + e.salesPrice, 0);
  const totalWarehouseUnits = allEntries.reduce((a, e) => a + e.warehouseStock, 0);

  return `
    <div class="space-y-6">
      <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Daily Goods &amp; Warehouse Dispatch</h1>
          <p class="text-sm text-slate-500">Choose products from Warehouse Stock for today's sales. Only chosen Daily Goods appear in Route POS.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="switchTab('pos')" class="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-2 rounded-xl text-sm shadow transition">
            <i data-lucide="shopping-cart" class="w-4 h-4"></i>
            <span>Go to Billing (${chosenEntries.filter(e => e.taken > 0).length})</span>
          </button>
          <button type="button" onclick="saveDailyGoodsSheet()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 rounded-xl text-sm shadow transition">
            <i data-lucide="save" class="w-4 h-4"></i>
            <span>Save &amp; Sync</span>
          </button>
          <button type="button" onclick="openClearDailyGoodsDialog()" class="inline-flex items-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold px-3.5 py-2 rounded-xl text-sm transition">
            <i data-lucide="trash-2" class="w-4 h-4"></i>
            <span>Clear &amp; Make Fresh</span>
          </button>
        </div>
      </div>

      <!-- Summary KPI Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Chosen Daily Goods</div>
          <div class="text-xl font-bold text-blue-600 mt-1">${chosenEntries.filter(e => e.taken > 0).length} Products</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Taken Today</div>
          <div class="text-xl font-bold text-slate-900 mt-1">${totalTakenQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Sold Today</div>
          <div class="text-xl font-bold text-emerald-600 mt-1">${totalSoldQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Return / Left</div>
          <div class="text-xl font-bold text-amber-600 mt-1">${totalReturnQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Sales Price Total</div>
          <div class="text-xl font-bold text-slate-900 mt-1">₹${formatCurrency(totalSalesPrice)}</div>
        </div>
      </div>

      <!-- Chosen Daily Goods Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 id="chosen-daily-goods-heading" class="text-sm font-bold text-slate-900">Chosen Daily Goods (Active in Billing / POS)</h2>
            <p class="text-xs text-slate-500">Adjust Taken quantities or Remove unsold items back to Warehouse Stock.</p>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-xs font-semibold text-slate-500">Warehouse Total: ${totalWarehouseUnits} units</span>
            ${chosenEntries.length > 0 ? `
              <button type="button" onclick="openClearDailyGoodsDialog()" class="inline-flex items-center gap-1 px-2.5 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-lg text-xs transition">
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5"></i>
                <span>Clear Taken</span>
              </button>
            ` : ''}
          </div>
        </div>

        ${chosenEntries.length === 0 ? `
          <div class="text-center py-10 px-4 text-slate-500 text-xs">
            <p class="font-semibold text-slate-700 text-sm">No products chosen for Daily Goods yet.</p>
            <p class="mt-1">Add products from the Warehouse Stock picker below to make them available in Route POS billing.</p>
          </div>
        ` : `
          <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="chosen-daily-goods-heading">
            <table id="daily-goods-table">
              <thead>
                <tr>
                  <th scope="col">Sl.</th>
                  <th scope="col">Brand / Product</th>
                  <th scope="col">Rate (₹)</th>
                  <th scope="col">Warehouse</th>
                  <th scope="col">Daily Taken</th>
                  <th scope="col">Sales</th>
                  <th scope="col">Return</th>
                  <th scope="col">Sales Price (₹)</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                ${chosenEntries.map((e, idx) => {
                  const p = e.product;
                  const canRemove = e.taken > e.sales;
                  return `
                    <tr>
                      <td class="text-slate-400 text-xs">${idx + 1}</td>
                      <th scope="row" class="font-bold text-slate-900">${escapeHtml(p.name)}</th>
                      <td class="text-slate-700">₹${p.rate}</td>
                      <td class="font-semibold ${e.warehouseStock < 10 ? 'text-amber-600' : 'text-slate-600'}">${e.warehouseStock}</td>
                      <td>
                        <div class="flex items-center gap-1">
                          <button type="button" onclick="adjustDailyGoodQty('${p.id}', ${e.taken - 1})" aria-label="Decrease taken quantity for ${escapeHtml(p.name)}" class="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-lg font-bold text-slate-700">-</button>
                          <input type="number" min="${e.sales}" max="${e.taken + e.warehouseStock}" value="${e.taken}" aria-label="Daily taken quantity for ${escapeHtml(p.name)}" onchange="adjustDailyGoodQty('${p.id}', this.value)" class="w-16 px-2 py-1 text-center text-xs font-bold border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500">
                          <button type="button" onclick="adjustDailyGoodQty('${p.id}', ${e.taken + 1})" aria-label="Increase taken quantity for ${escapeHtml(p.name)}" class="w-8 h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-lg font-bold text-slate-700">+</button>
                        </div>
                      </td>
                      <td class="font-bold text-emerald-600">${e.sales}</td>
                      <td class="font-semibold ${e.return > 0 ? 'text-amber-600' : 'text-slate-400'}">${e.return}</td>
                      <td class="font-bold text-slate-900">₹${formatCurrency(e.salesPrice)}</td>
                      <td>
                        <button type="button" ${canRemove ? `onclick="removeDailyGood('${p.id}')"` : 'disabled'} class="px-2.5 py-1.5 text-xs font-semibold rounded-lg transition ${
                          canRemove
                            ? 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                            : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                        }">
                          ${e.sales > 0 && canRemove ? 'Return Unsold' : 'Remove'}
                        </button>
                      </td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>

      <!-- Warehouse Picker: Add Products to Daily Goods -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="p-4 border-b border-slate-100 space-y-3">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h2 id="warehouse-picker-heading" class="text-sm font-bold text-slate-900">Add Products from Warehouse Stock</h2>
              <p class="text-xs text-slate-500">Adding to Daily Goods deducts from Warehouse Stock automatically.</p>
            </div>
            <input type="text" id="daily-warehouse-search" value="${escapeHtml(state.dailyGoodsQuery || '')}" oninput="filterDailyGoodsCatalog(this.value)" placeholder="Search warehouse product..." aria-label="Search warehouse product" class="bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs w-full sm:w-64">
          </div>
          <div class="flex flex-wrap gap-1 text-xs">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
              <button type="button" onclick="setDailyGoodsCategory('${c}')" class="px-2.5 py-1 rounded-lg font-medium ${cat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                ${c}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="warehouse-picker-heading">
          <table id="daily-load-table">
            <thead>
              <tr>
                <th scope="col">Sl.</th>
                <th scope="col">Brand / Product</th>
                <th scope="col">Category</th>
                <th scope="col">Rate (₹)</th>
                <th scope="col">Warehouse Stock</th>
                <th scope="col">Currently Taken</th>
                <th scope="col">Add Qty</th>
              </tr>
            </thead>
            <tbody>
              ${warehouseFiltered.map((e, idx) => {
                const p = e.product;
                const noStock = e.warehouseStock <= 0;
                return `
                  <tr data-brand="${escapeHtml((p.name + ' ' + p.category).toLowerCase())}">
                    <td class="text-slate-400 text-xs">${idx + 1}</td>
                    <th scope="row" class="font-bold text-slate-900">${escapeHtml(p.name)}</th>
                    <td><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700">${escapeHtml(p.category)}</span></td>
                    <td class="text-slate-700">₹${p.rate}</td>
                    <td class="font-bold ${noStock ? 'text-rose-600' : e.warehouseStock < 15 ? 'text-amber-600' : 'text-slate-900'}">${e.warehouseStock}</td>
                    <td class="font-semibold ${e.taken > 0 ? 'text-blue-600' : 'text-slate-400'}">${e.taken}</td>
                    <td>
                      <div class="flex items-center gap-1.5">
                        <input type="number" min="1" max="${Math.max(1, e.warehouseStock)}" value="1" id="wh-take-qty-${p.id}" ${noStock ? 'disabled' : ''} aria-label="Quantity of ${escapeHtml(p.name)} to add to Daily Goods" class="w-16 px-2 py-1 text-xs font-bold border border-slate-300 rounded-lg bg-slate-50 focus:bg-white">
                        <button type="button" ${noStock ? 'disabled' : `onclick="addProductToDailyGoods('${p.id}')"`} class="px-3 py-1.5 text-xs font-semibold rounded-lg transition whitespace-nowrap ${
                          noStock
                            ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm'
                        }">
                          ${noStock ? 'Out of Stock' : '+ Add'}
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function ensureDailyTakenEntry(prod) {
  const norm = normalizeProductName(prod.name);
  let item = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
  if (!item) {
    item = {
      productName: prod.name,
      rate: Number(prod.rate) || 0,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    };
    state.dailyTaken.push(item);
  }
  return item;
}

function addProductToDailyGoods(productId, qtyOverride) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const inputEl = document.getElementById(`wh-take-qty-${productId}`);
  const qty = qtyOverride !== undefined ? Number(qtyOverride) : Number(inputEl ? inputEl.value : 1);
  if (!Number.isFinite(qty) || qty <= 0) {
    showToast('Please enter a valid positive quantity.', true);
    return;
  }

  const avail = Number(prod.stock) || 0;
  if (qty > avail) {
    showToast(`Insufficient warehouse stock for ${prod.name} (Available: ${avail}).`, true);
    return;
  }

  const item = ensureDailyTakenEntry(prod);
  prod.stock = avail - qty;
  item.taken = (Number(item.taken) || 0) + qty;
  item.rate = Number(prod.rate) || item.rate || 0;
  item.sales = Number(item.sales) || 0;
  item.return = Math.max(0, item.taken - item.sales);
  item.salesPrice = item.sales * item.rate;

  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();

  syncWithGoogleSheet(
    { action: 'ADD_DAILY_GOOD', productName: prod.name, qty: qty },
    { successMessage: `Added ${qty} of "${prod.name}" to Daily Goods & updated Warehouse Stock!` }
  );
  showToast(`Added ${qty} of ${prod.name} to Daily Goods.`);
}

function adjustDailyGoodQty(productId, rawNextTaken) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  if (rawNextTaken === '' || rawNextTaken === null || rawNextTaken === undefined || !Number.isFinite(Number(rawNextTaken))) {
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const nextTaken = Math.max(0, Math.round(Number(rawNextTaken)));
  const item = ensureDailyTakenEntry(prod);
  const prevTaken = Number(item.taken) || 0;
  const soldQty = Number(item.sales) || 0;

  if (nextTaken < soldQty) {
    showToast(`Cannot reduce Taken below already sold quantity (${soldQty}).`, true);
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  const delta = nextTaken - prevTaken;
  if (delta === 0) return;

  const availWarehouse = Number(prod.stock) || 0;
  if (delta > availWarehouse) {
    showToast(`Only ${availWarehouse} unit(s) left in Warehouse Stock for ${prod.name}.`, true);
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  prod.stock = availWarehouse - delta;
  item.taken = nextTaken;
  item.rate = Number(prod.rate) || item.rate || 0;
  item.return = Math.max(0, nextTaken - soldQty);
  item.salesPrice = soldQty * item.rate;

  // Cap any cart items if taken quantity shrunk below cart qty
  const norm = normalizeProductName(prod.name);
  const maxForCart = Math.max(0, nextTaken - soldQty);
  state.cart = state.cart
    .map(c => {
      if (c.productId === prod.id || normalizeProductName(c.name) === norm) {
        return { ...c, qty: Math.min(c.qty, maxForCart) };
      }
      return c;
    })
    .filter(c => c.qty > 0);

  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();

  if (delta > 0) {
    syncWithGoogleSheet(
      { action: 'ADD_DAILY_GOOD', productName: prod.name, qty: delta },
      { successMessage: `Updated "${prod.name}" Daily Goods (+${delta}) in Google Sheet!` }
    );
  } else {
    syncWithGoogleSheet(
      { action: 'REMOVE_DAILY_GOOD', productName: prod.name, qty: Math.abs(delta) },
      { successMessage: `Returned ${Math.abs(delta)} of "${prod.name}" to Warehouse Stock!` }
    );
  }
}

function removeDailyGood(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;
  const item = ensureDailyTakenEntry(prod);
  const soldQty = Number(item.sales) || 0;
  const removable = Math.max(0, (Number(item.taken) || 0) - soldQty);

  if (removable === 0) {
    showToast(`All taken units of ${prod.name} are already sold today.`, true);
    return;
  }

  prod.stock = (Number(prod.stock) || 0) + removable;
  item.taken = soldQty;
  item.return = 0;
  item.salesPrice = soldQty * (Number(prod.rate) || item.rate || 0);

  // Remove from cart since unsold taken stock was returned to warehouse
  const norm = normalizeProductName(prod.name);
  state.cart = state.cart.filter(c => c.productId !== prod.id && normalizeProductName(c.name) !== norm);

  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();

  syncWithGoogleSheet(
    { action: 'REMOVE_DAILY_GOOD', productName: prod.name, qty: removable },
    { successMessage: `Removed ${removable} of "${prod.name}" back to Warehouse Stock!` }
  );
  showToast(`Returned ${removable} of ${prod.name} to Warehouse Stock.`);
}

function updateDailyTakenItem(productIdOrName, val, actualSold = 0) {
  const prod = state.products.find(p => p.id === productIdOrName || normalizeProductName(p.name) === normalizeProductName(productIdOrName));
  if (prod) {
    adjustDailyGoodQty(prod.id, val);
  }
}

function saveDailyGoodsSheet() {
  state.products.forEach(p => {
    const norm = normalizeProductName(p.name);
    let dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
    if (!dt) {
      dt = { productName: p.name, rate: p.rate, taken: 0, sales: 0, return: 0, salesPrice: 0 };
      state.dailyTaken.push(dt);
    }
    const soldQty = Number(dt.sales) || 0;
    dt.rate = Number(p.rate) || 0;
    dt.sales = soldQty;
    dt.return = Math.max(0, (Number(dt.taken) || 0) - soldQty);
    dt.salesPrice = soldQty * dt.rate;
  });

  saveToStorage();
  syncWithGoogleSheet({ action: 'SET_DAILY_GOODS', items: state.dailyTaken }, { successMessage: 'Daily Goods saved & synced to Google Sheet!' });
  showToast('Daily Goods saved locally — syncing with Google Sheet...');
}

function saveDailyLoadSheet() {
  saveDailyGoodsSheet();
}

function openClearDailyGoodsDialog() {
  let dialog = document.getElementById('clear-daily-goods-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'clear-daily-goods-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'clear-dg-dialog-title');
    document.body.appendChild(dialog);
  }

  const activeItems = state.dailyTaken.filter(d => (Number(d.taken) || 0) > 0 || (Number(d.sales) || 0) > 0);
  const totalTaken = activeItems.reduce((a, d) => a + (Number(d.taken) || 0), 0);
  const totalUnsold = activeItems.reduce((a, d) => a + Math.max(0, (Number(d.taken) || 0) - (Number(d.sales) || 0)), 0);
  const cartCount = (state.cart || []).length;

  dialog.innerHTML = `
    <div class="bg-white rounded-2xl p-6 shadow-2xl border border-slate-200 space-y-4 text-slate-900">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-200">
            <i data-lucide="alert-triangle" class="w-5 h-5"></i>
          </div>
          <div>
            <h1 id="clear-dg-dialog-title" class="text-base font-bold text-slate-900">Clear All Daily Taken &amp; Make Fresh?</h1>
            <p class="text-xs text-slate-500">Would you like to clear it and start a fresh Daily Goods list?</p>
          </div>
        </div>
        <button type="button" onclick="closeClearDailyGoodsDialog()" aria-label="Close dialog" class="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>
      </div>

      <div class="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1.5">
        <p class="font-semibold text-amber-900">Warning: This will clear all Taken items and make the Daily Goods list fresh.</p>
        <ul class="list-disc pl-4 space-y-1 text-slate-600">
          <li><strong>${activeItems.length} product(s)</strong> (${totalTaken} Taken units) will be reset to <strong>0 Taken / 0 Sales / 0 Return</strong>.</li>
          <li><strong>${totalUnsold} unsold unit(s)</strong> will be returned back to Warehouse Stock automatically.</li>
          ${cartCount > 0 ? `<li class="text-rose-700 font-medium">${cartCount} pending item(s) in Route POS cart will be cleared.</li>` : ''}
        </ul>
      </div>

      <form method="dialog" class="flex flex-col-reverse sm:flex-row gap-2 pt-1">
        <button type="submit" value="cancel" autofocus class="flex-1 py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-xs transition">
          Cancel
        </button>
        <button type="submit" value="confirm" class="flex-1 py-2.5 px-4 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-xs shadow transition inline-flex items-center justify-center gap-1.5">
          <i data-lucide="trash-2" class="w-4 h-4"></i>
          <span>Yes, Clear &amp; Make Fresh</span>
        </button>
      </form>
    </div>
  `;

  if (!dialog.dataset.boundClose) {
    dialog.addEventListener('close', () => {
      const choice = dialog.returnValue;
      dialog.returnValue = '';
      if (choice === 'confirm') {
        performClearDailyGoods();
      }
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (ev) => {
        const r = dialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (ev) => { pressedOutside = outside(ev); });
      dialog.addEventListener('pointerup', (ev) => { if (pressedOutside && outside(ev)) dialog.close('backdrop'); });
    }
    dialog.dataset.boundClose = 'true';
  }

  if (window.lucide) window.lucide.createIcons();
  dialog.showModal();
}

function closeClearDailyGoodsDialog() {
  const dialog = document.getElementById('clear-daily-goods-dialog');
  if (dialog && dialog.open) {
    dialog.close('cancel');
  }
}

function performClearDailyGoods() {
  state.dailyTaken.forEach(d => {
    const unsold = Math.max(0, (Number(d.taken) || 0) - (Number(d.sales) || 0));
    if (unsold > 0) {
      const prod = state.products.find(p => normalizeProductName(p.name) === normalizeProductName(d.productName));
      if (prod) {
        prod.stock = (Number(prod.stock) || 0) + unsold;
      }
    }
    d.taken = 0;
    d.sales = 0;
    d.return = 0;
    d.salesPrice = 0;
  });

  state.cart = [];
  saveToStorage();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();

  syncWithGoogleSheet(
    { action: 'RESET_DAILY_GOODS' },
    { successMessage: 'All Daily Taken cleared & unsold stock returned to Warehouse Stock!' }
  );
  showToast('Daily Goods cleared & made fresh! Unsold stock returned to Warehouse.');
}

function resetDailyGoods() {
  if (!confirm('Would you like to clear all Taken daily goods, return unsold stock to Warehouse, and make it fresh?')) {
    return;
  }
  performClearDailyGoods();
}

function resetDailyLoad() {
  resetDailyGoods();
}

function setDailyGoodsCategory(cat) {
  state.dailyGoodsCategory = cat || 'All';
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function filterDailyGoodsCatalog(val) {
  state.dailyGoodsQuery = val || '';
  const query = state.dailyGoodsQuery.toLowerCase().trim();
  const rows = document.querySelectorAll('#daily-load-table tbody tr');
  rows.forEach(r => {
    const brand = r.getAttribute('data-brand') || '';
    r.style.display = brand.includes(query) ? '' : 'none';
  });
}

function filterDailyLoadTable(val) {
  filterDailyGoodsCatalog(val);
}

// -------------------------------------------------------------
// 3B. EXPANDED 11-COLUMN SALES LOG VIEW (#sales-log)
// -------------------------------------------------------------
function saleToLogRows(sale) {
  if (!sale) return [];
  const dtParsed = parseFlexibleDate(sale.date);
  const dateStr = dtParsed ? dtParsed.toLocaleString() : String(sale.date || '');
  const items = (sale.items && sale.items.length) ? sale.items : [{ name: '—', qty: 0, rate: 0 }];
  const prevBal = Number(sale.previousBalance) || 0;
  return items.map((it, idx) => {
    const qty = Number(it.qty) || 0;
    const rate = Number(it.rate) || 0;
    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normalizeProductName(it.name));
    const remStock = dt ? Math.max(0, (Number(dt.taken) || 0) - (Number(dt.sales) || 0)) : 0;
    const lineTotal = Number((qty * rate).toFixed(2)) + (idx === 0 ? prevBal : 0);
    return {
      date: dateStr,
      id: sale.id,
      shopKey: normalizeShopKey(sale.shopKey),
      shopName: sale.shopName,
      area: sale.area || 'Tollgate',
      productName: it.name,
      qty: qty,
      remainingStock: remStock,
      total: lineTotal,
      amountPaid: idx === 0 ? (Number(sale.amountPaid) || 0) : 0,
      balance: idx === 0 ? (Number(sale.remainingBalance) || 0) : 0,
      cashType: sale.paymentMode || 'Cash'
    };
  });
}

function buildSalesLogRowsFromLocalSales() {
  const rows = [];
  state.sales.forEach(sale => {
    rows.push(...saleToLogRows(sale));
  });
  return rows;
}

function getConsolidatedSalesLogRows() {
  const sheetRows = Array.isArray(state.salesLog) ? state.salesLog : [];
  if (sheetRows.length === 0) {
    return buildSalesLogRowsFromLocalSales().slice().reverse();
  }
  const loggedIds = new Set(sheetRows.map(r => r && r.id).filter(Boolean));
  const unsyncedLocalRows = [];
  (state.sales || []).forEach(sale => {
    if (sale && sale.id && !loggedIds.has(sale.id)) {
      unsyncedLocalRows.push(...saleToLogRows(sale));
    }
  });
  return [...sheetRows, ...unsyncedLocalRows].slice().reverse();
}

function renderSalesLogView() {
  const allRows = getConsolidatedSalesLogRows();
  const route = state.salesLogRoute || 'All';
  const query = (state.salesLogQuery || '').toLowerCase().trim();

  const filteredRows = allRows.filter(r => {
    const matchRoute = route === 'All' || r.area === route;
    const matchQuery = !query ||
      String(r.shopName || '').toLowerCase().includes(query) ||
      String(r.shopKey || '').toLowerCase().includes(query) ||
      String(r.id || '').toLowerCase().includes(query) ||
      String(r.productName || '').toLowerCase().includes(query) ||
      String(r.cashType || '').toLowerCase().includes(query);
    return matchRoute && matchQuery;
  });

  const totalQty = filteredRows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const totalAmount = filteredRows.reduce((a, r) => a + (Number(r.total) || 0), 0);
  const totalPaid = filteredRows.reduce((a, r) => a + (Number(r.amountPaid) || 0), 0);
  const totalBalance = filteredRows.reduce((a, r) => a + (Number(r.balance) || 0), 0);

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Sales Log (Detailed 11-Column Register)</h1>
          <p class="text-sm text-slate-500">Complete product-level breakdown synced with the Google Sheet <code>SALES LOG</code>.</p>
        </div>
        <button type="button" onclick="exportSalesCSV()" class="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
          <i data-lucide="download" class="w-4 h-4"></i>
          <span>Export 11-Col CSV</span>
        </button>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Log Entries</div>
          <div class="text-xl font-bold text-slate-900 mt-1">${filteredRows.length}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Qty Purchased</div>
          <div class="text-xl font-bold text-blue-600 mt-1">${totalQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total / Paid</div>
          <div class="text-lg font-bold text-emerald-600 mt-1">₹${formatCurrency(totalAmount)} / ₹${formatCurrency(totalPaid)}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total Balance</div>
          <div class="text-xl font-bold text-amber-600 mt-1">₹${formatCurrency(totalBalance)}</div>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center">
        <div class="flex flex-wrap gap-1 text-xs w-full md:w-auto">
          ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
            <button type="button" onclick="setSalesLogRoute('${r}')" class="px-3 py-1.5 rounded-lg font-semibold transition ${route === r ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              ${r}
            </button>
          `).join('')}
        </div>
        <div class="relative w-full md:w-80">
          <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-3"></i>
          <input type="text" value="${escapeHtml(state.salesLogQuery || '')}" oninput="filterSalesLog(this.value)" placeholder="Search shop, ID, product, cash type..." aria-label="Search sales log" class="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
        </div>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        ${filteredRows.length === 0 ? `
          <div class="text-center py-10 px-4 text-slate-500 text-xs">
            <p class="font-semibold text-slate-700 text-sm">No matching Sales Log entries yet.</p>
            <p class="mt-1">Complete a delivery bill in Route POS to record detailed product sales.</p>
          </div>
        ` : `
          <div class="table-wrapper sales-log-wrapper" tabindex="0" role="region" aria-label="Sales Log Table">
            <table id="sales-log-table">
              <caption class="visually-hidden">Detailed 11-column Sales Log</caption>
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">ID</th>
                  <th scope="col">Shop</th>
                  <th scope="col">Area</th>
                  <th scope="col">Product Name</th>
                  <th scope="col">Quantity Purchased</th>
                  <th scope="col">Remaining in Stock</th>
                  <th scope="col">Total (₹)</th>
                  <th scope="col">Amount Paid (₹)</th>
                  <th scope="col">Balance (₹)</th>
                  <th scope="col">Cash Type</th>
                </tr>
              </thead>
              <tbody>
                ${filteredRows.map(r => `
                  <tr>
                    <td class="text-xs text-slate-500 whitespace-nowrap">${escapeHtml(r.date)}</td>
                    <td class="font-mono text-xs font-semibold text-slate-700">${escapeHtml(r.id)}</td>
                    <th scope="row" class="font-bold text-slate-900">
                      <div>${escapeHtml(r.shopName)}</div>
                      ${r.shopKey ? `<div class="font-mono text-[10px] font-normal text-slate-400">${escapeHtml(r.shopKey)}</div>` : ''}
                    </th>
                    <td><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700 font-medium">${escapeHtml(r.area)}</span></td>
                    <td class="font-semibold text-slate-900">${escapeHtml(r.productName)}</td>
                    <td class="font-bold text-blue-600">${r.qty}</td>
                    <td class="font-semibold text-slate-700">${r.remainingStock === '' ? '—' : r.remainingStock}</td>
                    <td class="font-bold text-slate-900">₹${formatCurrency(r.total)}</td>
                    <td class="font-semibold text-emerald-600">₹${formatCurrency(r.amountPaid)}</td>
                    <td class="font-semibold ${(Number(r.balance) || 0) > 0 ? 'text-amber-600' : 'text-slate-500'}">₹${formatCurrency(r.balance)}</td>
                    <td><span class="px-2 py-0.5 text-xs rounded-full bg-blue-50 text-blue-700 font-semibold">${escapeHtml(r.cashType || 'Cash')}</span></td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;
}

function setSalesLogRoute(route) {
  state.salesLogRoute = route || 'All';
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function filterSalesLog(val) {
  state.salesLogQuery = val || '';
  renderCurrentTab();
  const input = document.querySelector('#main-content input[aria-label="Search sales log"]');
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  if (window.lucide) window.lucide.createIcons();
}

// -------------------------------------------------------------
// 4. PRODUCTS & PRICING CATALOG VIEW
// -------------------------------------------------------------
function renderProductsView() {
  const prodCat = state.prodCategory || 'All';
  const prodQuery = (state.prodQuery || '').toLowerCase().trim();
  const visibleProducts = state.products.filter(p => {
    const matchCat = prodCat === 'All' || p.category === prodCat;
    const matchQ = !prodQuery || p.name.toLowerCase().includes(prodQuery) || (p.category && p.category.toLowerCase().includes(prodQuery));
    return matchCat && matchQ;
  });

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Products &amp; Warehouse Inventory</h1>
          <p class="text-sm text-slate-500">Manage ${state.products.length} beverages, FMCG brands, wholesale prices and warehouse stock.</p>
        </div>
        <button type="button" onclick="openAddProductModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
          <i data-lucide="plus-circle" class="w-4 h-4"></i>
          <span>Add New Product</span>
        </button>
      </div>

      <!-- Product Search & Filter Bar -->
      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center">
        <div class="relative w-full md:w-80">
          <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-3"></i>
          <input type="text" id="product-search-input" value="${escapeHtml(state.prodQuery || '')}" oninput="filterProductCatalog(this.value)" placeholder="Search product name or category..." class="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
        </div>
        <div class="flex flex-wrap gap-1 text-xs w-full md:w-auto">
          ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
            <button type="button" onclick="filterProductCatPill('${c}')" class="px-3 py-1.5 rounded-lg font-medium ${prodCat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}" data-prod-pill="${c}">${c}</button>
          `).join('')}
        </div>
      </div>

      <!-- Products Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="table-wrapper" tabindex="0" role="region" aria-label="Product Catalog">
          <table id="products-catalog-table">
            <thead>
              <tr>
                <th>Sl.</th>
                <th>Brand Name</th>
                <th>Category</th>
                <th>Wholesale Rate (₹)</th>
                <th>Unit</th>
                <th>Warehouse Stock</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${visibleProducts.map((p, idx) => `
                <tr data-prod-name="${escapeHtml(p.name.toLowerCase())}" data-prod-cat="${escapeHtml(p.category)}">
                  <td class="text-slate-400 text-xs">${p.slNo || idx + 1}</td>
                  <td class="font-bold text-slate-900">${escapeHtml(p.name)}</td>
                  <td><span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700">${escapeHtml(p.category)}</span></td>
                  <td class="font-extrabold text-blue-600 text-sm">₹${p.rate}</td>
                  <td class="text-slate-500 text-xs">${p.unit || 'pkt'}</td>
                  <td>
                    <span class="font-semibold ${(Number(p.stock) || 0) < 15 ? 'text-amber-600' : 'text-slate-700'}">
                      ${p.stock !== undefined ? p.stock : 50}
                    </span>
                  </td>
                  <td>
                    <button type="button" onclick="openEditPriceModal('${p.id}')" class="px-2.5 py-1 text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition">
                      Edit Rate / Stock
                    </button>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function applyProductCatalogDOMFilter() {
  const q = (state.prodQuery || '').toLowerCase().trim();
  const cat = state.prodCategory || 'All';
  const rows = document.querySelectorAll('#products-catalog-table tbody tr');
  rows.forEach(r => {
    const name = r.getAttribute('data-prod-name') || '';
    const c = r.getAttribute('data-prod-cat') || '';
    const matchQ = !q || name.includes(q) || c.toLowerCase().includes(q);
    const matchCat = cat === 'All' || c === cat;
    r.style.display = (matchQ && matchCat) ? '' : 'none';
  });
}

function filterProductCatalog(query) {
  state.prodQuery = query || '';
  renderCurrentTab();
  const input = document.getElementById('product-search-input');
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  if (window.lucide) window.lucide.createIcons();
}

function filterProductCatPill(cat) {
  state.prodCategory = cat || 'All';
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

// -------------------------------------------------------------
// 5. CUSTOMER SHOPS (212 SHOPS) & LEDGER
// -------------------------------------------------------------
function renderShopsView() {
  const counts = {
    All: state.shops.length,
    Tollgate: state.shops.filter(s => s.area === 'Tollgate').length,
    Samayapuram: state.shops.filter(s => s.area === 'Samayapuram').length,
    Manachanallur: state.shops.filter(s => s.area === 'Manachanallur').length
  };

  const currentRoute = state.activeRoute;
  const routeFiltered = currentRoute === 'All' ? state.shops : state.shops.filter(s => s.area === currentRoute);
  const dueShopsInRoute = routeFiltered.filter(s => (Number(s.previousBalance) || 0) > 0);
  const totalRouteDue = dueShopsInRoute.reduce((acc, s) => acc + (Number(s.previousBalance) || 0), 0);

  const query = (state.shopSearchQuery || '').toLowerCase().trim();
  const list = routeFiltered.filter(s => {
    const matchDue = !state.shopsDueOnly || (Number(s.previousBalance) || 0) > 0;
    const matchQuery = !query ||
      String(s.name || '').toLowerCase().includes(query) ||
      String(s.landmark || '').toLowerCase().includes(query) ||
      String(s.shopKey || '').toLowerCase().includes(query) ||
      String(s.area || '').toLowerCase().includes(query) ||
      String(s.phone || '').toLowerCase().includes(query);
    return matchDue && matchQuery;
  });

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Customer Shops Directory (${state.shops.length} Shops)</h1>
          <p class="text-sm text-slate-500">Tea stalls, bakeries, and coffee bars across delivery routes with live due balances.</p>
        </div>
        <button type="button" onclick="openAddShopModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
          <i data-lucide="plus-circle" class="w-4 h-4"></i>
          <span>Add New Shop</span>
        </button>
      </div>

      <!-- Shops Dues Summary -->
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Shops (${currentRoute})</div>
          <div class="text-xl font-bold text-slate-900 mt-1">${routeFiltered.length}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Shops with Pending Due</div>
          <div class="text-xl font-bold text-amber-600 mt-1">${dueShopsInRoute.length} Shops</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total Outstanding Dues</div>
          <div class="text-xl font-bold ${totalRouteDue > 0 ? 'text-rose-600' : 'text-emerald-600'} mt-1">₹${formatCurrency(totalRouteDue)}</div>
        </div>
      </div>

      <!-- Route Tabs & Search -->
      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center">
        <!-- Route Tabs + Dues Filter -->
        <div class="flex flex-wrap gap-1.5 text-xs w-full md:w-auto items-center">
          ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
            <button type="button" onclick="setShopTabRoute('${r}')" class="px-3 py-1.5 rounded-lg font-semibold transition ${currentRoute === r ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              ${r} (${counts[r]})
            </button>
          `).join('')}
          <button type="button" onclick="toggleShopsDueFilter()" class="px-3 py-1.5 rounded-lg font-semibold transition ${state.shopsDueOnly ? 'bg-amber-600 text-white shadow-sm' : 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'}">
            With Due Only (${dueShopsInRoute.length})
          </button>
        </div>

        <!-- Search Input -->
        <div class="relative w-full md:w-80">
          <i data-lucide="search" class="w-4 h-4 text-slate-400 absolute left-3 top-3"></i>
          <input type="text" id="shops-search-input" value="${escapeHtml(state.shopSearchQuery || '')}" oninput="filterShopsDirectory(this.value)" placeholder="Search shop name, landmark, ID or phone..." class="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
        </div>
      </div>

      <!-- Shops Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="table-wrapper" tabindex="0" role="region" aria-label="Customer Shops Table">
          <table id="shops-directory-table">
            <thead>
              <tr>
                <th>Sl.</th>
                <th>Shop / Bakery Name</th>
                <th>Route / Area</th>
                <th>Contact</th>
                <th>Outstanding Dues (₹)</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${list.length === 0 ? `
                <tr>
                  <td colspan="6" class="text-center py-8 text-slate-400 text-xs">No matching shops found.</td>
                </tr>
              ` : list.map((s, idx) => {
                const due = Number(s.previousBalance) || 0;
                return `
                  <tr data-shop-name="${escapeHtml(s.name.toLowerCase())}" data-shop-key="${escapeHtml(s.shopKey || '')}">
                    <td class="text-slate-400 text-xs">${s.slNo || idx + 1}</td>
                    <td>
                      <div class="font-bold text-slate-900">${escapeHtml(s.name)}</div>
                      <div class="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                        ${s.landmark ? `<span class="font-medium text-slate-600">${escapeHtml(s.landmark)}</span><span class="text-slate-300">•</span>` : ''}
                        <span class="font-mono text-[10px] text-slate-400">${escapeHtml(s.shopKey || '')}</span>
                      </div>
                    </td>
                    <td><span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700">${escapeHtml(s.area)}</span></td>
                    <td class="text-slate-500 text-xs">${s.phone ? escapeHtml(s.phone) : '—'}</td>
                    <td>
                      <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${due > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-50 text-emerald-700'}">
                        ${due > 0 ? `Due: ₹${formatCurrency(due)}` : '₹0.00 Cleared'}
                      </span>
                    </td>
                    <td>
                      <div class="flex items-center gap-1.5">
                        <button type="button" onclick="startSaleForShop('${s.id}')" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold rounded-lg text-xs transition">
                          Bill
                        </button>
                        <button type="button" onclick="openCollectPaymentModal('${s.id}')" class="px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold rounded-lg text-xs transition">
                          Pay Dues
                        </button>
                        <button type="button" onclick="openEditShopModal('${s.id}')" class="p-1 hover:bg-slate-100 text-slate-600 rounded-lg" title="Edit Shop / Landmark" aria-label="Edit Shop">
                          <i data-lucide="pencil" class="w-4 h-4"></i>
                        </button>
                        <button type="button" onclick="openShopLedger('${s.id}')" class="p-1 hover:bg-slate-100 text-slate-600 rounded-lg" title="Ledger History" aria-label="Ledger History">
                          <i data-lucide="eye" class="w-4 h-4"></i>
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function setShopTabRoute(route) {
  state.activeRoute = route;
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function toggleShopsDueFilter() {
  state.shopsDueOnly = !state.shopsDueOnly;
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

function filterShopsDirectory(val) {
  state.shopSearchQuery = val || '';
  renderCurrentTab();
  const input = document.getElementById('shops-search-input');
  if (input) {
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  if (window.lucide) window.lucide.createIcons();
}

function startSaleForShop(shopId) {
  state.currentShopId = shopId;
  switchTab('pos');
}

function filterRouteAndOpenShops(route) {
  state.activeRoute = route;
  switchTab('shops');
}

// -------------------------------------------------------------
// 6. SUPPLIERS & STOCK PURCHASES
// -------------------------------------------------------------
function renderSuppliersView() {
  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Suppliers & Inward Purchases</h1>
          <p class="text-sm text-slate-500">Manage beverage manufacturers, tea estates, and record restock shipments.</p>
        </div>
        <button onclick="openAddSupplierModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
          <i data-lucide="plus-circle" class="w-4 h-4"></i>
          <span>Add New Supplier</span>
        </button>
      </div>

      <!-- Supplier List -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
        ${state.suppliers.map(sup => `
          <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3">
            <div class="flex items-center justify-between">
              <span class="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700">Supplier</span>
              <span class="text-xs text-slate-400">${sup.id}</span>
            </div>
            <div>
              <h3 class="font-bold text-slate-900 text-base">${escapeHtml(sup.name)}</h3>
              <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(sup.contactPerson || '')}</p>
            </div>
            <div class="text-xs text-slate-600 space-y-1 pt-2 border-t border-slate-100">
              <div class="flex items-center gap-1.5">
                <i data-lucide="phone" class="w-3.5 h-3.5 text-slate-400"></i>
                <span>${escapeHtml(sup.phone || '—')}</span>
              </div>
              <div class="flex items-center gap-1.5">
                <i data-lucide="map-pin" class="w-3.5 h-3.5 text-slate-400"></i>
                <span>${escapeHtml(sup.address || '—')}</span>
              </div>
              <div class="flex items-center gap-1.5">
                <i data-lucide="package" class="w-3.5 h-3.5 text-slate-400"></i>
                <span>${escapeHtml(sup.productsSupplied || 'All')}</span>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

// -------------------------------------------------------------
// 7. GOOGLE SHEET SYNC & SETTINGS
// -------------------------------------------------------------
function renderSettingsView() {
  const pendingCount = state.pendingSyncQueue ? state.pendingSyncQueue.length : 0;
  const lastSyncStr = state.settings.lastSync
    ? new Date(state.settings.lastSync).toLocaleString()
    : 'Not synced yet';

  return `
    <div class="max-w-4xl space-y-6">
      <div>
        <h1 class="text-2xl font-bold text-slate-900">Google Sheet Sync & System Settings</h1>
        <p class="text-sm text-slate-500">Connect directly with your Google Sheet for 100% free, two-way automated data storage.</p>
      </div>

      <!-- Google Sheet Connection Box -->
      <div class="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-5">
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <div class="flex items-center gap-3">
            <div class="p-2.5 bg-emerald-50 text-emerald-600 rounded-xl">
              <i data-lucide="sheet" class="w-6 h-6"></i>
            </div>
            <div>
              <h2 class="font-bold text-slate-900 text-base">Google Apps Script Web App Connection</h2>
              <p class="text-xs text-slate-500">
                Connected Sheet:
                <a href="${escapeHtml(state.settings.liveSheetUrl || 'https://docs.google.com/spreadsheets/d/1u9BbW_vLrfQjLHIAyip1OVaI9PT7qIim5NB2po3pXq0/edit')}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline font-semibold">${escapeHtml(state.settings.liveSheetName || 'Mohana traders (Google Sheet)')}</a>
              </p>
            </div>
          </div>
          <span id="settings-status-pill" class="px-3 py-1 rounded-full text-xs font-bold ${
            state.syncStatus === 'online'
              ? 'bg-emerald-100 text-emerald-800'
              : state.syncStatus === 'error' || pendingCount > 0
                ? 'bg-rose-100 text-rose-800'
                : 'bg-slate-100 text-slate-700'
          }">
            ${
              state.syncStatus === 'online'
                ? 'Connected'
                : pendingCount > 0
                  ? `Pending Sync (${pendingCount})`
                  : state.syncStatus === 'error'
                    ? 'Sync Error'
                    : 'Offline / Local Cache'
            }
          </span>
        </div>

        ${pendingCount > 0 || state.lastSyncError ? `
          <div class="p-3.5 rounded-xl border ${state.lastSyncError ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800'} text-xs space-y-2">
            <div class="font-bold flex items-center justify-between gap-2">
              <span>${pendingCount > 0 ? `${pendingCount} change(s) waiting to sync to Google Sheet` : 'Last Google Sheet sync reported an error'}</span>
              ${pendingCount > 0 ? `
                <button type="button" onclick="retryPendingSync()" class="px-2.5 py-1 bg-white border border-current rounded-lg font-semibold hover:bg-slate-50 transition">
                  Retry Sync Now
                </button>
              ` : ''}
            </div>
            ${state.lastSyncError ? `<p class="text-[11px] font-mono break-words">${escapeHtml(state.lastSyncError)}</p>` : ''}
          </div>
        ` : ''}

        <div class="space-y-3">
          <label for="google-sheet-url-input" class="block text-xs font-bold text-slate-700">Google Apps Script Web App URL</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input type="url" id="google-sheet-url-input" value="${escapeHtml(state.settings.googleSheetUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono">
            <button type="button" onclick="saveAndTestConnection()" class="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs shadow transition whitespace-nowrap">
              Save & Test Connection
            </button>
          </div>
          <p class="text-xs text-slate-400">Last synced: ${escapeHtml(lastSyncStr)}. Paste your Web App URL after deploying <code>google-apps-script/Code.gs</code> in your Google Sheet.</p>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          <button type="button" onclick="syncAllFromSheet()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-50 text-emerald-700 font-semibold rounded-lg text-xs hover:bg-emerald-100 transition">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
            <span>Pull Latest from Sheet</span>
          </button>
          <button type="button" onclick="pushAllToSheet()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-50 text-blue-700 font-semibold rounded-lg text-xs hover:bg-blue-100 transition">
            <i data-lucide="upload-cloud" class="w-3.5 h-3.5"></i>
            <span>Push All Local Data to Sheet</span>
          </button>
          <button type="button" onclick="setupSheetHeadersInGoogleSheet()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-purple-50 text-purple-700 font-semibold rounded-lg text-xs hover:bg-purple-100 transition">
            <i data-lucide="columns-3" class="w-3.5 h-3.5"></i>
            <span>Fix / Setup Sheet Column Names</span>
          </button>
        </div>
      </div>

      <!-- Deployment Guide Box -->
      <div class="bg-slate-50 p-6 rounded-2xl border border-slate-200/80 space-y-4">
        <h3 class="font-bold text-slate-900 text-sm flex items-center gap-2">
          <i data-lucide="help-circle" class="w-4 h-4 text-blue-600"></i>
          <span>How to connect or update your Google Sheet script:</span>
        </h3>
        <ol class="list-decimal list-inside space-y-1.5 text-xs text-slate-600">
          <li>Open your converted <strong>native Google Sheet</strong> (not the raw <code>Mohana traders.xlsx</code> file — Apps Script only updates the Google Sheet copy it is attached to${state.settings.liveSheetUrl ? `: <a href="${escapeHtml(state.settings.liveSheetUrl)}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline font-medium">Open Connected Sheet</a>` : ''}).</li>
          <li>Click <strong>Extensions &gt; Apps Script</strong> in the top menu.</li>
          <li>Delete any existing code and copy-paste the code from <a href="file:///c:/Users/asus/Documents/Mohan%20traders%20shop/google-apps-script/Code.gs" class="text-blue-600 font-mono font-bold">google-apps-script/Code.gs</a> and press <strong>Save</strong>.</li>
          <li>If already deployed before: click <strong>Deploy &gt; Manage deployments &gt; Edit (pencil) &gt; Version: New version &gt; Deploy</strong> (keeps your existing URL).</li>
          <li>For a fresh setup: click <strong>Deploy &gt; New deployment</strong>, type <strong>Web app</strong>, Execute as <strong>Me</strong>, Who has access <strong>Anyone</strong>.</li>
          <li>Copy the <strong>Web app URL</strong> (ends in <code>/exec</code>), paste it above, and click <strong>Save &amp; Test Connection</strong>!</li>
        </ol>
      </div>

      <!-- Local Backup & Export -->
      <div class="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <h3 class="font-bold text-slate-900 text-sm flex items-center gap-2">
          <i data-lucide="database" class="w-4 h-4 text-purple-600"></i>
          <span>Local Backup & Data Export</span>
        </h3>
        <div class="flex flex-wrap gap-2">
          <button onclick="exportJSONBackup()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="download" class="w-3.5 h-3.5"></i>
            <span>Export Full JSON Backup</span>
          </button>
          <button onclick="exportSalesCSV()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i>
            <span>Export Sales CSV</span>
          </button>
          <button onclick="exportShopsCSV()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="file-text" class="w-3.5 h-3.5"></i>
            <span>Export Shops Balance CSV</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------
// SALE COMPLETION & BILLING HANDLERS
// -------------------------------------------------------------
function generateUniqueBillId() {
  const existingIds = new Set([
    ...(state.sales || []).map(s => s && s.id),
    ...(state.salesLog || []).map(r => r && r.id)
  ]);
  const base = 'BILL-' + Date.now().toString().slice(-6);
  if (!existingIds.has(base)) return base;
  let n = 1;
  while (existingIds.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function completeSale(actionType) {
  if (isSubmittingSale) return;
  isSubmittingSale = true;
  try {
    if (!state.currentShopId) {
      alert('Please select a customer / shop first!');
      return;
    }
    if (state.cart.length === 0) {
      alert('Please add at least one product to the bill!');
      return;
    }

    // Validate cart items against buyable Daily Goods before recording sale
    const buyableMap = new Map(
      getBuyableDailyProducts().map(p => [normalizeProductName(p.name), p])
    );
    const requestedQtyByNorm = {};
    for (const item of state.cart) {
      const norm = normalizeProductName(item.name);
      requestedQtyByNorm[norm] = (requestedQtyByNorm[norm] || 0) + (Number(item.qty) || 0);
    }
    for (const item of state.cart) {
      const norm = normalizeProductName(item.name);
      const dailyProd = buyableMap.get(norm);
      if (!dailyProd || dailyProd.takenQty <= 0) {
        alert(`"${item.name}" is not marked as Taken in Daily Goods today and cannot be billed.`);
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
        return;
      }
      if (requestedQtyByNorm[norm] > dailyProd.remainingBeforeCart) {
        alert(`Insufficient Daily Goods remaining for "${item.name}". Available to sell: ${dailyProd.remainingBeforeCart}, requested: ${requestedQtyByNorm[norm]}.`);
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
        return;
      }
    }

    const shop = state.shops.find(s => s.id === state.currentShopId);
    const cartSubtotal = Number(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0).toFixed(2));
    const prevBal = shop ? Number((Number(shop.previousBalance) || 0).toFixed(2)) : 0;
    const netTotal = Number((cartSubtotal + prevBal).toFixed(2));

    const paidInput = document.getElementById('pos-amount-paid');
    const amountPaid = Number(Math.max(0, Number(paidInput ? paidInput.value : 0) || 0).toFixed(2));
    const remainingBalance = Number(Math.max(0, netTotal - amountPaid).toFixed(2));

    const modeRadios = document.getElementsByName('pos-payment-mode');
    let paymentMode = 'Cash';
    for (const r of modeRadios) {
      if (r.checked) paymentMode = r.value;
    }

    const saleRecord = {
      id: generateUniqueBillId(),
      date: getSyncedNow().toISOString(),
      shopId: shop.id,
      shopKey: normalizeShopKey(shop.shopKey),
      shopName: shop.name,
      area: shop.area,
      landmark: shop.landmark || '',
      items: [...state.cart],
      subtotal: cartSubtotal,
      previousBalance: prevBal,
      totalAmount: netTotal,
      amountPaid: amountPaid,
      remainingBalance: remainingBalance,
      paymentMode: paymentMode
    };

    // Update state
    state.sales.push(saleRecord);

    // Update shop record
    if (shop) {
      shop.previousBalance = remainingBalance;
      shop.totalPurchased = Number(((Number(shop.totalPurchased) || 0) + cartSubtotal).toFixed(2));
      shop.totalPaid = Number(((Number(shop.totalPaid) || 0) + amountPaid).toFixed(2));
    }

    // Update daily taken (Warehouse Stock was already deducted when items moved to Daily Goods)
    state.cart.forEach(item => {
      const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normalizeProductName(item.name));
      if (dt) {
        dt.sales = (Number(dt.sales) || 0) + item.qty;
        dt.return = Math.max(0, (Number(dt.taken) || 0) - dt.sales);
        dt.salesPrice = dt.sales * dt.rate;
      }
    });

    // Append 11-column item rows into local Sales Log
    if (!Array.isArray(state.salesLog)) state.salesLog = [];
    state.salesLog.push(...saleToLogRows(saleRecord));

    saveToStorage();

    // Clear cart
    state.cart = [];

    // Sync to Google Sheet asynchronously
    syncWithGoogleSheet(
      { action: 'RECORD_SALE', sale: saleRecord },
      { successMessage: `Bill ${saleRecord.id} synced to Sales Log & Daily Taken!` }
    );

    showToast(`Bill ${saleRecord.id} generated successfully!`);

    if (actionType === 'print') {
      viewReceipt(saleRecord.id);
    } else if (actionType === 'whatsapp') {
      shareViaWhatsApp(saleRecord.id);
      switchTab('pos');
    } else {
      switchTab('pos');
    }
  } finally {
    isSubmittingSale = false;
  }
}

// -------------------------------------------------------------
// RECEIPT MODAL & WHATSAPP GENERATION
// -------------------------------------------------------------
function viewReceipt(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const modalContainer = document.getElementById('modal-container');
  if (!modalContainer) return;

  const dtParsed = parseFlexibleDate(sale.date);
  const receiptDateLabel = dtParsed ? dtParsed.toLocaleDateString() : escapeHtml(sale.displayDate || sale.date || '');
  const hasSeparateSubtotal = sale.subtotal !== undefined && !sale._fromSheet;
  const receiptShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
  const receiptLandmark = sale.landmark || (receiptShop && receiptShop.landmark) || '';
  const receiptShopKey = normalizeShopKey(sale.shopKey) || (receiptShop && normalizeShopKey(receiptShop.shopKey)) || '';

  modalContainer.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4 max-h-[90vh] overflow-y-auto">
        <!-- Close Button -->
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5" aria-hidden="true"></i>
        </button>

        <!-- Printable Bill Content -->
        <div id="printable-receipt" class="receipt-paper p-4 text-xs font-mono text-slate-800 space-y-2">
          <div class="text-center pb-2 border-b border-dashed border-slate-300">
            <h2 class="text-base font-extrabold uppercase tracking-wide">MOHANA TRADERS</h2>
            <p class="text-[10px] text-slate-600">Wholesale FMCG & Beverage Distribution</p>
            <p class="text-[10px] text-slate-500">Tollgate / Samayapuram • Ph: ${escapeHtml((state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE)}</p>
          </div>

          <div class="flex justify-between text-[11px] py-1 border-b border-dashed border-slate-300">
            <div>
              <span class="block font-bold">To: ${escapeHtml(sale.shopName)}</span>
              <span class="text-slate-500">Route: ${escapeHtml(sale.area)}${receiptLandmark ? ` • ${escapeHtml(receiptLandmark)}` : ''}</span>
              ${receiptShopKey ? `<span class="block text-[9px] text-slate-400">ID: ${escapeHtml(receiptShopKey)}</span>` : ''}
            </div>
            <div class="text-right">
              <span class="block">Bill #: ${escapeHtml(sale.id)}</span>
              <span class="text-slate-500">${receiptDateLabel}</span>
            </div>
          </div>

          <!-- Items Table -->
          <table class="w-full text-left my-2 text-[11px]">
            <thead>
              <tr class="border-b border-slate-300">
                <th class="py-1">Item</th>
                <th class="text-center">Qty</th>
                <th class="text-right">Rate</th>
                <th class="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              ${(sale.items || []).map(it => {
                const qty = Number(it.qty) || 0;
                const lineTotal = it.lineTotal !== undefined ? Number(it.lineTotal) : (qty * (Number(it.rate) || 0));
                const displayRate = (sale._fromSheet && qty > 0 && it.lineTotal !== undefined)
                  ? Number((lineTotal / qty).toFixed(2))
                  : (Number(it.rate) || 0);
                return `
                  <tr class="border-b border-slate-100">
                    <td class="py-1">${escapeHtml(it.name)}</td>
                    <td class="text-center font-bold">${qty}</td>
                    <td class="text-right">₹${displayRate}</td>
                    <td class="text-right font-bold">₹${formatCurrency(lineTotal)}</td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>

          <!-- Financial Summary -->
          <div class="border-t border-dashed border-slate-300 pt-2 space-y-1 text-[11px]">
            ${hasSeparateSubtotal ? `
              <div class="flex justify-between">
                <span>Items Total:</span>
                <span class="font-bold">₹${formatCurrency(sale.subtotal)}</span>
              </div>
              ${Number(sale.previousBalance) > 0 ? `
                <div class="flex justify-between text-amber-700">
                  <span>Previous Balance:</span>
                  <span>₹${formatCurrency(sale.previousBalance)}</span>
                </div>
              ` : ''}
            ` : ''}
            <div class="flex justify-between font-extrabold text-sm border-t border-slate-200 pt-1">
              <span>Net Payable:</span>
              <span>₹${formatCurrency(sale.totalAmount)}</span>
            </div>
            <div class="flex justify-between text-emerald-700 font-bold">
              <span>Amount Paid (${escapeHtml(sale.paymentMode || 'Cash')}):</span>
              <span>₹${formatCurrency(sale.amountPaid)}</span>
            </div>
            <div class="flex justify-between font-bold border-t border-dashed border-slate-300 pt-1 text-slate-900">
              <span>Balance Remaining:</span>
              <span>₹${formatCurrency(sale.remainingBalance)}</span>
            </div>
          </div>

          <div class="text-center pt-3 text-[10px] text-slate-500 border-t border-dashed border-slate-300">
            <p>Thank you for your business!</p>
            <p>Mohana Traders • Wholesale & Retail Delivery</p>
          </div>
        </div>

        <!-- Dialog Action Buttons -->
        <div class="flex gap-2 pt-2 no-print">
          <button type="button" onclick="window.print()" class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow">
            <i data-lucide="printer" class="w-4 h-4" aria-hidden="true"></i>
            <span>Print Receipt</span>
          </button>
          <button type="button" onclick="shareViaWhatsApp('${escapeHtml(sale.id)}')" class="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow">
            <i data-lucide="share-2" class="w-4 h-4" aria-hidden="true"></i>
            <span>WhatsApp</span>
          </button>
        </div>
      </div>
    </div>
  `;

  if (window.lucide) window.lucide.createIcons();
}

function shareViaWhatsApp(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const dtParsed = parseFlexibleDate(sale.date);
  const dateStr = dtParsed ? dtParsed.toLocaleDateString() : String(sale.displayDate || sale.date || '');
  const hasSeparateSubtotal = sale.subtotal !== undefined && !sale._fromSheet;
  const waShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
  const waLandmark = sale.landmark || (waShop && waShop.landmark) || '';
  const waShopKey = normalizeShopKey(sale.shopKey) || (waShop && normalizeShopKey(waShop.shopKey)) || '';
  let text = `🧾 *MOHANA TRADERS - DELIVERY BILL*\n`;
  text += `Shop: *${sale.shopName}* (${sale.area}${waLandmark ? ' • ' + waLandmark : ''})\n`;
  if (waShopKey) text += `Shop ID: ${waShopKey}\n`;
  text += `Bill #: ${sale.id} | Date: ${dateStr}\n`;
  text += `------------------------------------\n`;

  (sale.items || []).forEach((it, idx) => {
    const lineTotal = it.lineTotal !== undefined ? Number(it.lineTotal) : ((Number(it.qty) || 0) * (Number(it.rate) || 0));
    text += `${idx + 1}. ${it.name} x ${it.qty} = ₹${lineTotal.toFixed(2)}\n`;
  });

  text += `------------------------------------\n`;
  if (hasSeparateSubtotal) {
    text += `Today's Bill: ₹${Number(sale.subtotal || 0).toFixed(2)}\n`;
    if (Number(sale.previousBalance) > 0) {
      text += `Previous Balance: ₹${Number(sale.previousBalance).toFixed(2)}\n`;
      text += `*Total Amount:* ₹${Number(sale.totalAmount || 0).toFixed(2)}\n`;
    }
  } else {
    text += `*Total Amount:* ₹${Number(sale.totalAmount || 0).toFixed(2)}\n`;
  }
  text += `Amount Paid: ₹${Number(sale.amountPaid || 0).toFixed(2)} (${sale.paymentMode || 'Cash'})\n`;
  text += `*Remaining Balance: ₹${Number(sale.remainingBalance || 0).toFixed(2)}*\n`;
  text += `------------------------------------\n`;
  text += `Thank you for your business!\nMohana Traders - Ph: ${(state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE}`;

  const encoded = encodeURIComponent(text);
  const url = `https://api.whatsapp.com/send?text=${encoded}`;
  window.open(url, '_blank');
}

// -------------------------------------------------------------
// MODALS: ADD PRODUCT, EDIT PRICE, ADD SHOP, COLLECT PAYMENT
// -------------------------------------------------------------
function nextEntityId(list, prefix) {
  let maxNum = 0;
  (list || []).forEach(item => {
    const m = String(item && item.id || '').match(/(\d+)$/);
    if (m) maxNum = Math.max(maxNum, Number(m[1]) || 0);
  });
  return `${prefix}-${String(Math.max(maxNum, (list || []).length) + 1).padStart(3, '0')}`;
}

function openAddProductModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="add-prod-modal-title">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 id="add-prod-modal-title" class="text-lg font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="package-plus" class="w-5 h-5 text-blue-600"></i>
          <span>Add New Product Brand</span>
        </h2>

        <form id="add-product-form" onsubmit="handleAddProductSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label for="new-prod-name" class="block font-semibold text-slate-700 mb-1">Brand / Product Name *</label>
            <input type="text" id="new-prod-name" name="name" required autofocus placeholder="e.g. 500GM HORLICKS REFILL" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-prod-cat" class="block font-semibold text-slate-700 mb-1">Category *</label>
              <select id="new-prod-cat" name="category" required class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="Tea">Tea</option>
                <option value="Health Drink">Health Drink</option>
                <option value="Milk Drink">Milk Drink</option>
                <option value="Coffee">Coffee</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label for="new-prod-rate" class="block font-semibold text-slate-700 mb-1">Wholesale Rate (₹) *</label>
              <input type="number" step="any" min="0" inputmode="decimal" id="new-prod-rate" name="rate" required placeholder="e.g. 120.50" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-prod-unit" class="block font-semibold text-slate-700 mb-1">Unit</label>
              <input type="text" id="new-prod-unit" name="unit" placeholder="pkt / btl" value="pkt" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
            <div>
              <label for="new-prod-stock" class="block font-semibold text-slate-700 mb-1">Initial Stock</label>
              <input type="number" min="0" inputmode="numeric" id="new-prod-stock" name="stock" value="50" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Product</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function handleAddProductSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('new-prod-name').value.trim();
  const category = document.getElementById('new-prod-cat').value;
  const rawRate = document.getElementById('new-prod-rate').value;
  const rate = Number(rawRate);
  const unit = document.getElementById('new-prod-unit').value.trim() || 'pkt';
  const rawStockEl = document.getElementById('new-prod-stock');
  const rawStock = rawStockEl ? rawStockEl.value : '';
  const stock = (rawStock !== '' && Number.isFinite(Number(rawStock))) ? Math.max(0, Math.round(Number(rawStock))) : 50;

  if (!name || rawRate === '' || !Number.isFinite(rate) || rate < 0) {
    alert('Please enter a valid product name and rate.');
    return;
  }

  const norm = normalizeProductName(name);
  const existingProd = state.products.find(p => normalizeProductName(p.name) === norm);

  if (existingProd) {
    existingProd.rate = rate;
    existingProd.category = category;
    existingProd.unit = unit;
    existingProd.stock = stock;

    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
    if (dt) {
      dt.rate = rate;
      dt.salesPrice = (Number(dt.sales) || 0) * rate;
    }
    state.cart.forEach(c => {
      if (c.productId === existingProd.id || normalizeProductName(c.name) === norm) {
        c.rate = rate;
      }
    });

    saveToStorage();
    closeModal();
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    syncWithGoogleSheet(
      { action: 'UPDATE_PRODUCT_PRICE', productId: existingProd.id, name: existingProd.name, rate: rate, category: category, stock: stock },
      { successMessage: `Product "${existingProd.name}" price updated in Google Sheet (₹${rate})!` }
    );
    showToast(`Product "${existingProd.name}" updated to ₹${rate} locally — syncing to sheet...`);
    return;
  }

  const newProd = {
    id: nextEntityId(state.products, 'PRD'),
    slNo: state.products.length + 1,
    name: name,
    category: category,
    rate: rate,
    unit: unit,
    stock: stock
  };

  state.products.push(newProd);

  // Add entry to dailyTaken
  if (!state.dailyTaken.some(d => normalizeProductName(d.productName) === norm)) {
    state.dailyTaken.push({
      productName: name,
      rate: rate,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    });
  }

  saveToStorage();
  closeModal();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  syncWithGoogleSheet(
    { action: 'ADD_PRODUCT', product: newProd },
    { successMessage: `Product "${name}" (₹${rate}) added to Google Sheet!` }
  );
  showToast(`Product "${name}" added locally — syncing to sheet...`);
}

function openEditPriceModal(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-price-modal-title">
      <div class="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 id="edit-price-modal-title" class="text-base font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="edit-3" class="w-5 h-5 text-blue-600"></i>
          <span>Update Rate &amp; Warehouse Stock</span>
        </h2>

        <div>
          <span class="text-xs text-slate-500">Product:</span>
          <div class="font-bold text-slate-900 text-sm">${escapeHtml(prod.name)}</div>
        </div>

        <form id="edit-price-form" onsubmit="handleEditPriceSubmit(event, '${prod.id}')" class="space-y-3 text-xs">
          <div>
            <label for="edit-prod-rate" class="block font-semibold text-slate-700 mb-1">New Rate (₹) *</label>
            <input type="number" step="any" min="0" inputmode="decimal" id="edit-prod-rate" name="rate" value="${prod.rate}" required autofocus class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div>
            <label for="edit-prod-stock" class="block font-semibold text-slate-700 mb-1">Warehouse Stock *</label>
            <input type="number" step="1" min="0" inputmode="numeric" id="edit-prod-stock" name="stock" value="${prod.stock !== undefined ? prod.stock : 50}" required class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function handleEditPriceSubmit(e, productId) {
  e.preventDefault();
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const rawRate = document.getElementById('edit-prod-rate').value;
  const newRate = Number(rawRate);
  if (rawRate === '' || !Number.isFinite(newRate) || newRate < 0) {
    alert('Please enter a valid non-negative price.');
    return;
  }

  const rawStockEl = document.getElementById('edit-prod-stock');
  const rawStock = rawStockEl ? rawStockEl.value : String(prod.stock !== undefined ? prod.stock : 50);
  const newStock = Number(rawStock);
  if (rawStock === '' || !Number.isFinite(newStock) || newStock < 0) {
    alert('Please enter a valid non-negative warehouse stock quantity.');
    return;
  }

  prod.rate = newRate;
  prod.stock = Math.round(newStock);

  // Update in dailyTaken as well
  const normName = normalizeProductName(prod.name);
  const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normName);
  if (dt) {
    dt.rate = newRate;
    dt.salesPrice = (Number(dt.sales) || 0) * newRate;
  } else {
    state.dailyTaken.push({
      productName: prod.name,
      rate: newRate,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    });
  }

  // Update any matching item already in the POS cart
  state.cart.forEach(c => {
    if (c.productId === prod.id || normalizeProductName(c.name) === normName) {
      c.rate = newRate;
    }
  });

  saveToStorage();
  closeModal();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  syncWithGoogleSheet(
    { action: 'UPDATE_PRODUCT_PRICE', productId: prod.id, name: prod.name, rate: newRate, category: prod.category, stock: prod.stock },
    { successMessage: `Rate (₹${newRate}) & stock (${prod.stock}) for "${prod.name}" updated in Google Sheet!` }
  );
  showToast(`Updated "${prod.name}" to ₹${newRate} & ${prod.stock} warehouse stock — syncing...`);
}

function previewShopKey(mode, excludeShopId = '') {
  const prefix = mode === 'edit' ? 'edit-shop' : 'new-shop';
  const nameEl = document.getElementById(`${prefix}-name`);
  const areaEl = document.getElementById(`${prefix}-area`);
  const landmarkEl = document.getElementById(`${prefix}-landmark`);
  const previewEl = document.getElementById(`${prefix}-key-preview`);
  if (!previewEl) return;

  const name = nameEl ? nameEl.value.trim() : '';
  const area = areaEl ? areaEl.value : 'Tollgate';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';
  if (!name) {
    previewEl.textContent = 'AUTO-GENERATED';
    return;
  }
  const usedKeys = new Set(
    (state.shops || [])
      .filter(s => !excludeShopId || s.id !== excludeShopId)
      .map(s => normalizeShopKey(s.shopKey))
      .filter(Boolean)
  );
  previewEl.textContent = buildShopKey(name, area, landmark, usedKeys);
}

function openAddShopModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="store" class="w-5 h-5 text-blue-600"></i>
          <span>Add New Customer Shop</span>
        </h2>

        <form id="add-shop-form" onsubmit="handleAddShopSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label for="new-shop-name" class="block font-semibold text-slate-700 mb-1">Shop / Bakery Name *</label>
            <input type="text" id="new-shop-name" required oninput="previewShopKey('new')" placeholder="e.g. SIVA TEA" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-shop-area" class="block font-semibold text-slate-700 mb-1">Route / Area *</label>
              <select id="new-shop-area" required onchange="previewShopKey('new')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="Tollgate">Tollgate</option>
                <option value="Samayapuram">Samayapuram</option>
                <option value="Manachanallur">Manachanallur</option>
              </select>
            </div>
            <div>
              <label for="new-shop-phone" class="block font-semibold text-slate-700 mb-1">Phone Number</label>
              <input type="tel" id="new-shop-phone" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div>
            <label for="new-shop-landmark" class="block font-semibold text-slate-700 mb-1">Landmark / Street (Separates same-name shops)</label>
            <input type="text" id="new-shop-landmark" oninput="previewShopKey('new')" placeholder="e.g. Near Temple / Main Road / Bus Stand" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold text-slate-600">Distinct Shop ID:</span>
            <span id="new-shop-key-preview" class="font-mono text-[11px] font-bold text-blue-700">AUTO-GENERATED</span>
          </div>

          <div>
            <label for="new-shop-balance" class="block font-semibold text-slate-700 mb-1">Initial Outstanding Balance (₹)</label>
            <input type="number" step="0.01" id="new-shop-balance" value="0" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Shop</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function handleAddShopSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('new-shop-name').value.trim();
  const area = normalizeAreaName(document.getElementById('new-shop-area').value);
  const phoneEl = document.getElementById('new-shop-phone');
  const landmarkEl = document.getElementById('new-shop-landmark');
  const balanceEl = document.getElementById('new-shop-balance');
  const phone = phoneEl ? phoneEl.value.trim() : '';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';
  const balance = Number(balanceEl ? balanceEl.value : 0) || 0;

  if (!name) return;

  const normName = normalizeProductName(name);
  const normLm = normalizeProductName(landmark);
  const exactDup = (state.shops || []).find(s =>
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === area &&
    normalizeProductName(s.landmark) === normLm
  );
  if (exactDup) {
    alert(`Shop "${name}" in ${area}${landmark ? ' (' + landmark + ')' : ''} already exists (ID: ${exactDup.shopKey}). Add a different Landmark to separate them.`);
    return;
  }

  const usedKeys = new Set((state.shops || []).map(s => normalizeShopKey(s.shopKey)).filter(Boolean));
  const shopKey = buildShopKey(name, area, landmark, usedKeys);

  const newShop = {
    id: nextEntityId(state.shops, 'SHP'),
    slNo: state.shops.length + 1,
    name: name,
    area: area,
    phone: phone,
    landmark: landmark,
    shopKey: shopKey,
    previousBalance: balance,
    _preserveBalance: balance > 0,
    totalPurchased: 0,
    totalPaid: 0
  };

  state.shops.push(newShop);
  saveToStorage();
  updateNavCounts();
  closeModal();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
  syncWithGoogleSheet(
    { action: 'ADD_SHOP', shop: newShop },
    { successMessage: `Shop "${name}" (${shopKey}) added to Google Sheet!` }
  );
  showToast(`Shop ${name} (${shopKey}) added to ${area} — syncing to sheet...`);
}

function openEditShopModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="pencil" class="w-5 h-5 text-blue-600"></i>
          <span>Edit Shop &amp; Landmark</span>
        </h2>

        <form id="edit-shop-form" onsubmit="handleEditShopSubmit(event, '${escapeHtml(shop.id)}')" class="space-y-3 text-xs">
          <div>
            <label for="edit-shop-name" class="block font-semibold text-slate-700 mb-1">Shop / Bakery Name *</label>
            <input type="text" id="edit-shop-name" required value="${escapeHtml(shop.name)}" oninput="previewShopKey('edit', '${escapeHtml(shop.id)}')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="edit-shop-area" class="block font-semibold text-slate-700 mb-1">Route / Area *</label>
              <select id="edit-shop-area" required onchange="previewShopKey('edit', '${escapeHtml(shop.id)}')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="Tollgate" ${shop.area === 'Tollgate' ? 'selected' : ''}>Tollgate</option>
                <option value="Samayapuram" ${shop.area === 'Samayapuram' ? 'selected' : ''}>Samayapuram</option>
                <option value="Manachanallur" ${shop.area === 'Manachanallur' ? 'selected' : ''}>Manachanallur</option>
              </select>
            </div>
            <div>
              <label for="edit-shop-phone" class="block font-semibold text-slate-700 mb-1">Phone Number</label>
              <input type="tel" id="edit-shop-phone" value="${escapeHtml(shop.phone || '')}" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div>
            <label for="edit-shop-landmark" class="block font-semibold text-slate-700 mb-1">Landmark / Street</label>
            <input type="text" id="edit-shop-landmark" value="${escapeHtml(shop.landmark || '')}" oninput="previewShopKey('edit', '${escapeHtml(shop.id)}')" placeholder="e.g. Near Bus Stand / Opposite Temple" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold text-slate-600">Distinct Shop ID:</span>
            <span id="edit-shop-key-preview" class="font-mono text-[11px] font-bold text-blue-700">${escapeHtml(shop.shopKey || '')}</span>
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function handleEditShopSubmit(e, shopId) {
  e.preventDefault();
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const name = document.getElementById('edit-shop-name').value.trim();
  const area = normalizeAreaName(document.getElementById('edit-shop-area').value);
  const phoneEl = document.getElementById('edit-shop-phone');
  const landmarkEl = document.getElementById('edit-shop-landmark');
  const phone = phoneEl ? phoneEl.value.trim() : '';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';

  if (!name) return;

  const normName = normalizeProductName(name);
  const normLm = normalizeProductName(landmark);
  const conflict = (state.shops || []).find(s =>
    s.id !== shop.id &&
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === area &&
    normalizeProductName(s.landmark) === normLm
  );
  if (conflict) {
    alert(`Another shop named "${name}" in ${area}${landmark ? ' (' + landmark + ')' : ''} already exists (ID: ${conflict.shopKey}). Add a different Landmark to keep them separate.`);
    return;
  }

  const oldShopKey = normalizeShopKey(shop.shopKey);
  const usedKeys = new Set(
    (state.shops || [])
      .filter(s => s.id !== shop.id)
      .map(s => normalizeShopKey(s.shopKey))
      .filter(Boolean)
  );
  const newShopKey = buildShopKey(name, area, landmark, usedKeys);

  shop.name = name;
  shop.area = area;
  shop.phone = phone;
  shop.landmark = landmark;
  shop.shopKey = newShopKey;

  const matchesUpdatedShop = (rec) =>
    rec && ((oldShopKey && normalizeShopKey(rec.shopKey) === oldShopKey) || (!rec.shopKey && rec.shopId === shop.id));

  (state.sales || []).forEach(s => {
    if (matchesUpdatedShop(s)) {
      s.shopKey = newShopKey;
      s.shopName = name;
      s.area = area;
      s.landmark = landmark;
    }
  });
  (state.salesLog || []).forEach(r => {
    if (r && oldShopKey && normalizeShopKey(r.shopKey) === oldShopKey) {
      r.shopKey = newShopKey;
      r.shopName = name;
      r.area = area;
    }
  });
  (state.payments || []).forEach(p => {
    if (matchesUpdatedShop(p)) {
      p.shopKey = newShopKey;
      p.shopName = name;
      p.area = area;
      p.landmark = landmark;
    }
  });

  saveToStorage();
  updateNavCounts();
  closeModal();
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();

  syncWithGoogleSheet(
    {
      action: 'UPDATE_SHOP',
      oldShopKey: oldShopKey,
      newShopKey: newShopKey,
      shop: {
        id: shop.id,
        oldShopKey: oldShopKey,
        newShopKey: newShopKey,
        name: shop.name,
        area: shop.area,
        phone: shop.phone,
        landmark: shop.landmark,
        shopKey: shop.shopKey,
        previousBalance: shop.previousBalance
      }
    },
    { successMessage: `Shop "${shop.name}" (${shop.shopKey}) updated in Google Sheet!` }
  );
  showToast(`Updated "${shop.name}" • ID: ${shop.shopKey}`);
}

function openCollectPaymentModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  const currentDue = Number(shop.previousBalance) || 0;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-sm w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="wallet" class="w-5 h-5 text-emerald-600"></i>
          <span>Collect Outstanding Dues</span>
        </h2>

        <div class="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
          <div class="font-bold text-slate-900 text-sm">${escapeHtml(shop.name)}</div>
          <div class="text-slate-500">${escapeHtml(shop.area)}${shop.landmark ? ` • ${escapeHtml(shop.landmark)}` : ''}</div>
          ${shop.shopKey ? `<div class="font-mono text-[10px] text-slate-400 mt-0.5">ID: ${escapeHtml(shop.shopKey)}</div>` : ''}
          <div class="mt-2 flex justify-between font-bold">
            <span class="text-slate-600">Current Outstanding Due:</span>
            <span class="${currentDue > 0 ? 'text-amber-600' : 'text-emerald-600'} text-sm">₹${formatCurrency(currentDue)}</span>
          </div>
        </div>

        <form id="collect-payment-form" onsubmit="handleCollectPaymentSubmit(event, '${shop.id}')" class="space-y-3 text-xs">
          <div>
            <label for="payment-amount" class="block font-semibold text-slate-700 mb-1">Amount Collected (₹) *</label>
            <div class="flex gap-1.5">
              <input type="number" step="any" min="0.01" inputmode="decimal" id="payment-amount" required placeholder="Enter amount paid" value="${currentDue > 0 ? currentDue : ''}" oninput="updatePaymentDuePreview(${currentDue})" class="flex-1 bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              ${currentDue > 0 ? `
                <button type="button" onclick="setPaymentQuickAmount(${currentDue}, ${currentDue})" class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold rounded-lg text-[11px] whitespace-nowrap">Clear Full</button>
              ` : ''}
            </div>
            <div id="payment-due-preview" class="mt-1.5 flex justify-between text-[11px] px-1">
              <span class="text-slate-500">Remaining Due After Payment:</span>
              <span id="payment-due-preview-text" class="font-bold text-emerald-600">₹0.00 (All Cleared)</span>
            </div>
          </div>

          <div>
            <label for="payment-mode" class="block font-semibold text-slate-700 mb-1">Payment Mode</label>
            <select id="payment-mode" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              <option value="Cash">Cash</option>
              <option value="UPI">UPI / GPay</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>
          </div>

          <div>
            <label for="payment-notes" class="block font-semibold text-slate-700 mb-1">Notes / Remark</label>
            <input type="text" id="payment-notes" placeholder="e.g. Partial payment, ₹500 balance remaining" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl shadow transition">Save Payment</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function setPaymentQuickAmount(amount, currentDue) {
  const input = document.getElementById('payment-amount');
  if (input) {
    input.value = amount;
    updatePaymentDuePreview(currentDue);
  }
}

function updatePaymentDuePreview(currentDue) {
  const input = document.getElementById('payment-amount');
  const preview = document.getElementById('payment-due-preview-text');
  if (!preview) return;
  const paid = Math.max(0, Number(input ? input.value : 0) || 0);
  const rem = Number(Math.max(0, (Number(currentDue) || 0) - paid).toFixed(2));
  preview.textContent = rem > 0 ? `₹${formatCurrency(rem)} Still Due` : '₹0.00 (All Cleared)';
  preview.className = rem > 0 ? 'font-bold text-amber-600' : 'font-bold text-emerald-600';
}

function handleCollectPaymentSubmit(e, shopId) {
  e.preventDefault();
  if (isSubmittingPayment) return;
  isSubmittingPayment = true;
  try {
    const shop = state.shops.find(s => s.id === shopId);
    if (!shop) return;

    const amount = Number((Number(document.getElementById('payment-amount').value) || 0).toFixed(2));
    if (!Number.isFinite(amount) || amount <= 0) {
      alert('Please enter a valid payment amount greater than 0.');
      return;
    }

    const mode = document.getElementById('payment-mode').value;
    const notes = document.getElementById('payment-notes').value.trim();

    const remainingDue = Number(Math.max(0, (Number(shop.previousBalance) || 0) - amount).toFixed(2));
    shop.previousBalance = remainingDue;
    shop.totalPaid = Number(((Number(shop.totalPaid) || 0) + amount).toFixed(2));

    const paymentRecord = {
      id: 'PAY-' + Date.now().toString().slice(-6),
      date: getSyncedNow().toISOString(),
      shopId: shop.id,
      shopKey: normalizeShopKey(shop.shopKey),
      shopName: shop.name,
      area: shop.area,
      landmark: shop.landmark || '',
      amount: amount,
      remainingBalance: remainingDue,
      mode: mode,
      notes: notes
    };

    state.payments.push(paymentRecord);
    saveToStorage();
    closeModal();
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    syncWithGoogleSheet(
      { action: 'RECORD_PAYMENT', payment: paymentRecord },
      { successMessage: `Payment ₹${formatCurrency(amount)} saved! Remaining due for "${shop.name}": ₹${formatCurrency(remainingDue)}` }
    );
    showToast(remainingDue > 0
      ? `Collected ₹${formatCurrency(amount)} from ${shop.name}. Remaining due: ₹${formatCurrency(remainingDue)}`
      : `Collected ₹${formatCurrency(amount)} from ${shop.name}. Dues cleared!`);
  } finally {
    isSubmittingPayment = false;
  }
}

function openShopLedger(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const shopSales = getMergedBills({ ignoreRecentReset: true }).filter(s => billMatchesShop(s, shop));
  const shopPayments = state.payments.filter(p => billMatchesShop({
    shopName: p.shopName,
    shopId: p.shopId,
    shopKey: p.shopKey || '',
    area: p.area || '',
    landmark: p.landmark || ''
  }, shop));

  const computedPurchases = shopSales.reduce((acc, s) => acc + (Number(s.subtotal !== undefined ? s.subtotal : s.totalAmount) || 0), 0);
  const computedPaid = shopSales.reduce((acc, s) => acc + (Number(s.amountPaid) || 0), 0) +
    shopPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const displayPurchased = Math.max(Number(shop.totalPurchased) || 0, Number(computedPurchases.toFixed(2)));
  const displayPaid = Math.max(Number(shop.totalPaid) || 0, Number(computedPaid.toFixed(2)));

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-xl w-full p-6 shadow-2xl relative space-y-4 max-h-[85vh] overflow-y-auto">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5" aria-hidden="true"></i>
        </button>

        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-lg font-bold text-slate-900">${escapeHtml(shop.name)}</h2>
            <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">${escapeHtml(shop.area)}</span>
            ${shop.shopKey ? `<span class="px-2 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-slate-100 text-slate-600">${escapeHtml(shop.shopKey)}</span>` : ''}
          </div>
          <p class="text-xs text-slate-500">${shop.landmark ? `Landmark: ${escapeHtml(shop.landmark)} • ` : ''}Contact: ${shop.phone || 'Not specified'}</p>
        </div>

        <div class="grid grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-center">
          <div>
            <span class="text-[10px] text-slate-500 uppercase font-semibold">Total Purchases</span>
            <div class="font-bold text-slate-900 text-sm mt-0.5">₹${formatCurrency(displayPurchased)}</div>
          </div>
          <div>
            <span class="text-[10px] text-slate-500 uppercase font-semibold">Total Paid</span>
            <div class="font-bold text-emerald-600 text-sm mt-0.5">₹${formatCurrency(displayPaid)}</div>
          </div>
          <div>
            <span class="text-[10px] text-slate-500 uppercase font-semibold">Current Due</span>
            <div class="font-bold ${(Number(shop.previousBalance) || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'} text-sm mt-0.5">
              ₹${formatCurrency(shop.previousBalance)}
            </div>
          </div>
        </div>

        <div class="space-y-2">
          <h3 class="font-bold text-slate-900 text-xs">Past Delivery Bills (${shopSales.length})</h3>
          ${shopSales.length === 0 ? `
            <p class="text-xs text-slate-400 py-2 text-center">No bills recorded yet.</p>
          ` : `
            <div class="space-y-1.5 max-h-40 overflow-y-auto">
              ${shopSales.slice().reverse().map(s => {
                const sDate = parseFlexibleDate(s.date);
                const sDateStr = sDate ? sDate.toLocaleDateString() : escapeHtml(s.displayDate || s.date || '');
                const subInfo = (s.subtotal !== undefined && !s._fromSheet)
                  ? `Items: ₹${formatCurrency(s.subtotal)}${Number(s.previousBalance) > 0 ? ` + Prev Due: ₹${formatCurrency(s.previousBalance)}` : ''}`
                  : `${s.items ? s.items.length : 0} item(s)`;
                return `
                  <div class="p-2.5 bg-slate-50 rounded-lg border border-slate-100 flex justify-between items-center text-xs">
                    <div>
                      <span class="font-semibold text-slate-900">${escapeHtml(s.id)}</span>
                      <span class="text-slate-500 text-[10px] block">${sDateStr} • ${subInfo}</span>
                    </div>
                    <div class="text-right">
                      <span class="font-bold text-slate-900">Net: ₹${formatCurrency(s.totalAmount)}</span>
                      <span class="text-[10px] block">
                        <span class="text-emerald-600">Paid: ₹${formatCurrency(s.amountPaid)}</span>
                        ${Number(s.remainingBalance) > 0 ? ` • <span class="text-amber-600 font-semibold">Due: ₹${formatCurrency(s.remainingBalance)}</span>` : ' • <span class="text-slate-400">Cleared</span>'}
                      </span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <div class="space-y-2">
          <h3 class="font-bold text-slate-900 text-xs">Due Payments Collected (${shopPayments.length})</h3>
          ${shopPayments.length === 0 ? `
            <p class="text-xs text-slate-400 py-2 text-center">No separate due payments collected yet.</p>
          ` : `
            <div class="space-y-1.5 max-h-36 overflow-y-auto">
              ${shopPayments.slice().reverse().map(p => `
                <div class="p-2.5 bg-emerald-50/50 rounded-lg border border-emerald-100 flex justify-between items-center text-xs">
                  <div>
                    <span class="font-semibold text-slate-900">${escapeHtml(p.id)}</span>
                    <span class="text-slate-500 text-[10px] block">${new Date(p.date).toLocaleDateString()} • ${escapeHtml(p.mode || 'Cash')}${p.notes ? ' • ' + escapeHtml(p.notes) : ''}</span>
                  </div>
                  <div class="text-right">
                    <span class="font-bold text-emerald-700">+ Paid ₹${formatCurrency(p.amount)}</span>
                    ${p.remainingBalance !== undefined ? `<span class="text-[10px] block ${Number(p.remainingBalance) > 0 ? 'text-amber-600' : 'text-emerald-600'}">${Number(p.remainingBalance) > 0 ? `Rem Due: ₹${formatCurrency(p.remainingBalance)}` : 'Cleared'}</span>` : ''}
                  </div>
                </div>
              `).join('')}
            </div>
          `}
        </div>

        <div class="pt-3 flex gap-2 border-t border-slate-100">
          <button type="button" onclick="startSaleForShop('${shop.id}'); closeModal();" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs transition">
            Create New Bill
          </button>
          <button type="button" onclick="openCollectPaymentModal('${shop.id}')" class="flex-1 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition">
            Pay Dues
          </button>
        </div>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function openAddSupplierModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button onclick="closeModal()" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          <i data-lucide="x" class="w-5 h-5"></i>
        </button>

        <h2 class="text-lg font-bold text-slate-900 flex items-center gap-2">
          <i data-lucide="truck" class="w-5 h-5 text-blue-600"></i>
          <span>Add New Supplier</span>
        </h2>

        <form id="add-supplier-form" onsubmit="handleAddSupplierSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label class="block font-semibold text-slate-700 mb-1">Company / Supplier Name *</label>
            <input type="text" id="new-sup-name" required placeholder="e.g. Tata Consumer Products Depot" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Contact Person</label>
              <input type="text" id="new-sup-contact" placeholder="Area Sales Executive" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
            <div>
              <label class="block font-semibold text-slate-700 mb-1">Phone Number</label>
              <input type="tel" id="new-sup-phone" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div>
            <label class="block font-semibold text-slate-700 mb-1">Products Supplied</label>
            <input type="text" id="new-sup-prods" placeholder="e.g. Tea Dust, Boost, Horlicks" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Supplier</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (window.lucide) window.lucide.createIcons();
}

function handleAddSupplierSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('new-sup-name').value.trim();
  const contact = document.getElementById('new-sup-contact').value.trim();
  const phone = document.getElementById('new-sup-phone').value.trim();
  const prods = document.getElementById('new-sup-prods').value.trim();

  const newSup = {
    id: 'SUP-' + (state.suppliers.length + 1).toString().padStart(3, '0'),
    name: name,
    contactPerson: contact,
    phone: phone,
    productsSupplied: prods
  };

  state.suppliers.push(newSup);
  saveToStorage();
  closeModal();
  renderCurrentTab();
  showToast(`Supplier ${name} added!`);
}

function openQuickSale() {
  switchTab('pos');
}

function closeModal() {
  const container = document.getElementById('modal-container');
  if (container) container.innerHTML = '';
}

// -------------------------------------------------------------
// GOOGLE APPS SCRIPT WEB APP SYNC ENGINE
// -------------------------------------------------------------
function applyFetchTimeout(fetchOpts, timeoutMs = 20000) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return { ...fetchOpts, signal: AbortSignal.timeout(timeoutMs) };
  }
  return fetchOpts;
}

async function postToGoogleSheet(payload) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) throw new Error('No Google Sheet Web App URL configured');

  // Send JSON with text/plain and omit credentials to avoid CORS preflight & multi-account cookie issues
  const res = await fetch(url, applyFetchTimeout({
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  }));

  const text = await res.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch (err) {
    throw new Error('Unexpected response from Google Sheet Web App (check "Who has access: Anyone")');
  }

  if (!res.ok || result.status !== 'success') {
    throw new Error(result.message || `Google Sheet returned HTTP ${res.status}`);
  }

  return result;
}

function enqueueSyncPayload(payload, options = {}) {
  if (!Array.isArray(state.pendingSyncQueue)) {
    state.pendingSyncQueue = [];
  }

  if (payload.action === 'UPDATE_PRODUCT_PRICE') {
    const norm = normalizeProductName(payload.name);
    const queuedAdd = state.pendingSyncQueue.find(
      q => q.payload.action === 'ADD_PRODUCT' && normalizeProductName(q.payload.product && q.payload.product.name) === norm
    );
    if (queuedAdd) {
      queuedAdd.payload.product.rate = payload.rate;
      if (payload.category) queuedAdd.payload.product.category = payload.category;
      if (payload.stock !== undefined) queuedAdd.payload.product.stock = payload.stock;
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => !(q.payload.action === 'UPDATE_PRODUCT_PRICE' && normalizeProductName(q.payload.name) === norm)
    );
  } else if (payload.action === 'UPDATE_PRODUCT_STOCK') {
    const norm = normalizeProductName(payload.name);
    const queuedAdd = state.pendingSyncQueue.find(
      q => q.payload.action === 'ADD_PRODUCT' && normalizeProductName(q.payload.product && q.payload.product.name) === norm
    );
    if (queuedAdd) {
      queuedAdd.payload.product.stock = payload.stock;
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
    const queuedPrice = state.pendingSyncQueue.find(
      q => q.payload.action === 'UPDATE_PRODUCT_PRICE' && normalizeProductName(q.payload.name) === norm
    );
    if (queuedPrice) {
      queuedPrice.payload.stock = payload.stock;
      queuedPrice.successMessage = options.successMessage || queuedPrice.successMessage;
      saveToStorage();
      return;
    }
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => !(q.payload.action === 'UPDATE_PRODUCT_STOCK' && normalizeProductName(q.payload.name) === norm)
    );
  } else if (payload.action === 'UPDATE_DAILY_TAKEN' || payload.action === 'SET_DAILY_GOODS') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) || (q.payload.action !== 'UPDATE_DAILY_TAKEN' && q.payload.action !== 'SET_DAILY_GOODS')
    );
  } else if (payload.action === 'ADD_DAILY_GOOD' || payload.action === 'REMOVE_DAILY_GOOD') {
    const norm = normalizeProductName(payload.productName);
    const delta = payload.action === 'ADD_DAILY_GOOD' ? (Number(payload.qty) || 0) : -(Number(payload.qty) || 0);
    const queuedIdx = state.pendingSyncQueue.findIndex(
      q => !currentAttemptedSyncIds.has(q.id) &&
        (q.payload.action === 'ADD_DAILY_GOOD' || q.payload.action === 'REMOVE_DAILY_GOOD') &&
        normalizeProductName(q.payload.productName) === norm
    );
    if (queuedIdx !== -1 && delta !== 0) {
      const existing = state.pendingSyncQueue[queuedIdx];
      const prevDelta = existing.payload.action === 'ADD_DAILY_GOOD' ? (Number(existing.payload.qty) || 0) : -(Number(existing.payload.qty) || 0);
      const netDelta = prevDelta + delta;
      if (netDelta === 0) {
        state.pendingSyncQueue.splice(queuedIdx, 1);
      } else {
        existing.payload = {
          action: netDelta > 0 ? 'ADD_DAILY_GOOD' : 'REMOVE_DAILY_GOOD',
          productName: existing.payload.productName || payload.productName,
          qty: Math.abs(netDelta)
        };
        existing.successMessage = options.successMessage || existing.successMessage;
      }
      saveToStorage();
      return;
    }
  } else if (payload.action === 'RESET_DAILY_GOODS') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) ||
        !['ADD_DAILY_GOOD', 'REMOVE_DAILY_GOOD', 'SET_DAILY_GOODS', 'UPDATE_DAILY_TAKEN', 'RESET_DAILY_GOODS'].includes(q.payload.action)
    );
  } else if (payload.action === 'UPDATE_SHOP' && payload.shop) {
    const oldKey = normalizeShopKey(payload.oldShopKey || payload.shop.shopKey);
    const queuedAdd = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'ADD_SHOP' &&
        q.payload.shop &&
        ((oldKey && normalizeShopKey(q.payload.shop.shopKey) === oldKey) ||
         (payload.shop.id && q.payload.shop.id === payload.shop.id))
    );
    if (queuedAdd) {
      queuedAdd.payload.shop = { ...queuedAdd.payload.shop, ...payload.shop };
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
    const existingUpdate = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'UPDATE_SHOP' &&
        q.payload.shop &&
        ((oldKey && normalizeShopKey(q.payload.shop.shopKey) === oldKey) ||
         (payload.shop.id && q.payload.shop.id === payload.shop.id))
    );
    if (existingUpdate) {
      existingUpdate.payload.shop = { ...existingUpdate.payload.shop, ...payload.shop };
      existingUpdate.successMessage = options.successMessage || existingUpdate.successMessage;
      saveToStorage();
      return;
    }
  } else if (payload.action === 'SYNC_ALL') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) || q.payload.action !== 'SYNC_ALL'
    );
  }

  state.pendingSyncQueue.push({
    id: 'SYNC-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    payload: payload,
    successMessage: options.successMessage || ''
  });
  saveToStorage();
}

async function syncDiffFallbackToSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'action=GET_ALL&_t=' + Date.now(), {
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store'
  });
  const remote = await res.json();
  if (remote.status !== 'success') {
    throw new Error(remote.message || 'Could not fetch sheet state for fallback sync');
  }

  const remoteProdMap = new Map();
  (remote.products || []).forEach(p => {
    remoteProdMap.set(normalizeProductName(p.name), p);
  });

  for (const prod of state.products) {
    const norm = normalizeProductName(prod.name);
    const remoteProd = remoteProdMap.get(norm);
    if (!remoteProd) {
      await postToGoogleSheet({ action: 'ADD_PRODUCT', product: prod });
    } else if (Number(remoteProd.rate) !== Number(prod.rate)) {
      await postToGoogleSheet({
        action: 'UPDATE_PRODUCT_PRICE',
        productId: prod.id,
        name: prod.name,
        rate: prod.rate,
        category: prod.category
      });
    }
  }

  const remoteShopKeys = new Set();
  const remoteShopSignatures = new Set();
  (remote.shops || []).forEach(s => {
    const k = normalizeShopKey(s.shopKey);
    if (k) remoteShopKeys.add(k);
    remoteShopSignatures.add(`${normalizeProductName(s.name)}||${normalizeAreaName(s.area)}||${normalizeProductName(s.landmark)}`);
  });
  for (const shop of state.shops) {
    const k = normalizeShopKey(shop.shopKey);
    const sig = `${normalizeProductName(shop.name)}||${normalizeAreaName(shop.area)}||${normalizeProductName(shop.landmark)}`;
    const existsRemotely = (k && remoteShopKeys.size > 0) ? remoteShopKeys.has(k) : remoteShopSignatures.has(sig);
    if (!existsRemotely) {
      await postToGoogleSheet({ action: 'ADD_SHOP', shop: shop });
    }
  }

  if (state.dailyTaken && state.dailyTaken.length > 0) {
    await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
  }
}

function applyRemotePayloadToState(result) {
  if (!result || result.status !== 'success') return;
  syncServerClockFromResponse(result);
  if (result.sheetUrl) state.settings.liveSheetUrl = result.sheetUrl;
  if (result.sheetId) state.settings.liveSheetId = result.sheetId;
  if (result.sheetName) state.settings.liveSheetName = result.sheetName;
  if (result.syncVersion !== undefined && result.syncVersion !== null) {
    state.settings.sheetSyncVersion = String(result.syncVersion);
  }

  if (hasPendingCatalogWrites()) return;

  if (Array.isArray(result.products) && result.products.length > 0) {
    const localProdMap = new Map(
      (state.products || []).map(p => [normalizeProductName(p.name), p])
    );
    state.products = result.products.map(rp => {
      const lp = localProdMap.get(normalizeProductName(rp.name));
      return (lp && lp.unit && lp.unit !== 'pkt') ? { ...rp, unit: lp.unit } : rp;
    });
  }

  const pendingSaleIds = new Set();
  const pendingShopKeys = new Set();
  const pendingLegacyShopNames = new Set();
  let hasPendingSyncAll = false;
  (state.pendingSyncQueue || []).forEach(q => {
    const p = q && q.payload;
    if (!p) return;
    if (p.action === 'SYNC_ALL') hasPendingSyncAll = true;
    else if (p.action === 'RECORD_SALE' && p.sale) {
      if (p.sale.id) pendingSaleIds.add(p.sale.id);
      const k = normalizeShopKey(p.sale.shopKey);
      if (k) pendingShopKeys.add(k);
      else if (p.sale.shopName) pendingLegacyShopNames.add(normalizeProductName(p.sale.shopName));
    } else if (p.action === 'RECORD_PAYMENT' && p.payment) {
      const k = normalizeShopKey(p.payment.shopKey);
      if (k) pendingShopKeys.add(k);
      else if (p.payment.shopName) pendingLegacyShopNames.add(normalizeProductName(p.payment.shopName));
    } else if ((p.action === 'ADD_SHOP' || p.action === 'UPDATE_SHOP') && p.shop) {
      const k = normalizeShopKey(p.shop.shopKey);
      const ok = normalizeShopKey(p.oldShopKey);
      if (k) pendingShopKeys.add(k);
      if (ok) pendingShopKeys.add(ok);
      if (!k && !ok && p.shop.name) pendingLegacyShopNames.add(normalizeProductName(p.shop.name));
    }
  });

  if (Array.isArray(result.dailyTaken) && result.dailyTaken.length > 0) {
    state.dailyTaken = result.dailyTaken;
  }
  if (Array.isArray(result.salesLog)) {
    state.salesLog = result.salesLog;
    const remoteLogIds = new Set(result.salesLog.map(r => r && r.id).filter(Boolean));
    if (!hasPendingSyncAll && Array.isArray(state.sales)) {
      state.sales.forEach(s => {
        if (s && s.id && remoteLogIds.has(s.id)) s._syncedToSheet = true;
      });
      state.sales = state.sales.filter(s => {
        if (!s || !s.id) return false;
        if (pendingSaleIds.has(s.id)) return true;
        if (s._syncedToSheet && !remoteLogIds.has(s.id)) return false;
        return true;
      });
    }
  }

  if (Array.isArray(result.shops) && result.shops.length > 0) {
    const prevSelectedShop = (state.shops || []).find(s => s.id === state.currentShopId);
    const prevSelectedKey = prevSelectedShop ? normalizeShopKey(prevSelectedShop.shopKey) : '';

    const localShopByKey = new Map();
    const localShopByIdAndName = new Map();
    const localShopByNameAreaLm = new Map();
    const localNameAreaLmCounts = new Map();
    const localShopByAreaKey = new Map();
    const localAreaCounts = new Map();
    const localShopByNorm = new Map();
    const localNormCounts = new Map();

    (state.shops || []).forEach(s => {
      const k = normalizeShopKey(s.shopKey);
      if (k && !localShopByKey.has(k)) localShopByKey.set(k, s);
      const normName = normalizeProductName(s.name);
      if (s.id && normName) localShopByIdAndName.set(`${s.id}||${normName}`, s);
      const stdArea = normalizeAreaName(s.area);
      const fullKey = `${normName}||${stdArea}||${normalizeProductName(s.landmark)}`;
      localNameAreaLmCounts.set(fullKey, (localNameAreaLmCounts.get(fullKey) || 0) + 1);
      if (!localShopByNameAreaLm.has(fullKey)) localShopByNameAreaLm.set(fullKey, s);
      const areaKey = `${normName}||${stdArea}`;
      localAreaCounts.set(areaKey, (localAreaCounts.get(areaKey) || 0) + 1);
      if (!localShopByAreaKey.has(areaKey)) localShopByAreaKey.set(areaKey, s);
      localNormCounts.set(normName, (localNormCounts.get(normName) || 0) + 1);
      if (!localShopByNorm.has(normName)) localShopByNorm.set(normName, s);
    });

    const serverSupportsShopBalances = Number(result.version) >= 4;
    const serverSupportsShopKeys = Number(result.version) >= 7;
    state.shops = result.shops.map(rs => {
      const rsKey = normalizeShopKey(rs.shopKey);
      const normShop = normalizeProductName(rs.name);
      const stdArea = normalizeAreaName(rs.area);
      const fullKey = `${normShop}||${stdArea}||${normalizeProductName(rs.landmark)}`;
      const areaKey = `${normShop}||${stdArea}`;
      const idNameKey = rs.id ? `${rs.id}||${normShop}` : '';

      const ls =
        (rsKey && localShopByKey.get(rsKey)) ||
        (idNameKey && localShopByIdAndName.get(idNameKey)) ||
        (localNameAreaLmCounts.get(fullKey) === 1 ? localShopByNameAreaLm.get(fullKey) : null) ||
        (localAreaCounts.get(areaKey) === 1 ? localShopByAreaKey.get(areaKey) : null) ||
        (localNormCounts.get(normShop) === 1 && !rs.area ? localShopByNorm.get(normShop) : null);

      if (!ls) return rs;

      const hasLocalLedgerActivity =
        (Number(ls.totalPurchased) || 0) > 0 ||
        (Number(ls.totalPaid) || 0) > 0 ||
        (state.sales || []).some(sale => billMatchesShop(sale, ls)) ||
        (state.payments || []).some(pay => billMatchesShop({
          shopName: pay.shopName,
          shopId: pay.shopId,
          shopKey: pay.shopKey || '',
          area: pay.area || '',
          landmark: pay.landmark || ''
        }, ls));

      const lsKey = normalizeShopKey(ls.shopKey);
      const hasPendingShopWrite =
        hasPendingSyncAll ||
        (rsKey && pendingShopKeys.has(rsKey)) ||
        (lsKey && pendingShopKeys.has(lsKey)) ||
        pendingLegacyShopNames.has(normShop);
      const preserveLegacyOnly = !serverSupportsShopBalances && (hasLocalLedgerActivity || ls._preserveBalance);

      return {
        ...rs,
        name: (hasPendingShopWrite && ls.name) ? ls.name : rs.name,
        area: (hasPendingShopWrite && ls.area) ? ls.area : rs.area,
        landmark: (hasPendingShopWrite || !serverSupportsShopKeys)
          ? ((ls.landmark !== undefined && ls.landmark !== '') ? ls.landmark : (rs.landmark || ''))
          : (rs.landmark || ''),
        shopKey: (hasPendingShopWrite && lsKey) ? lsKey : (rsKey || lsKey || ''),
        phone: (serverSupportsShopBalances && !hasPendingShopWrite) ? (rs.phone || '') : (rs.phone || ls.phone || ''),
        previousBalance: (hasPendingShopWrite || preserveLegacyOnly)
          ? (Number(ls.previousBalance) || 0)
          : (Number(rs.previousBalance) || 0),
        totalPurchased: (Number(ls.totalPurchased) || 0) || (Number(rs.totalPurchased) || 0),
        totalPaid: (Number(ls.totalPaid) || 0) || (Number(rs.totalPaid) || 0)
      };
    });

    ensureAllShopKeys(state.shops);
    if (prevSelectedKey) {
      const reMatched = state.shops.find(s => normalizeShopKey(s.shopKey) === prevSelectedKey);
      if (reMatched) state.currentShopId = reMatched.id;
    }
  }
}

function flushSyncQueue(options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return Promise.resolve(false);
  if (activeFlushPromise) return activeFlushPromise;
  if (!state.pendingSyncQueue || state.pendingSyncQueue.length === 0) return Promise.resolve(true);

  activeFlushPromise = (async () => {
    state.syncStatus = 'syncing';
    updateSyncStatusBadge();

    const failedThisRun = [];
    const attemptedIds = new Set();
    currentAttemptedSyncIds = attemptedIds;
    lastFlushNeedsFullPull = false;
    let lastErrorMsg = null;
    let lastSuccessRes = null;

    try {
      while (true) {
        const queueSnapshot = (state.pendingSyncQueue || []).filter(q => !attemptedIds.has(q.id));
        if (queueSnapshot.length === 0) break;

        for (let idx = 0; idx < queueSnapshot.length; idx++) {
          const entry = queueSnapshot[idx];
          attemptedIds.add(entry.id);
          try {
            const res = await postToGoogleSheet(entry.payload);
            lastSuccessRes = res;
            if (!res || res.syncVersion === undefined) {
              lastFlushNeedsFullPull = true;
            }
            // Fallback for older Code.gs where RECORD_SALE didn't update DAILY TAKEN cells
            if (entry.payload.action === 'RECORD_SALE' && (!res || !Array.isArray(res.dailyTaken))) {
              lastFlushNeedsFullPull = true;
              try {
                await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
              } catch (dtErr) {
                console.warn('Legacy Daily Taken follow-up notice:', dtErr);
              }
            }
            state.settings.lastSync = new Date().toISOString();
            if (options.interactive && entry.successMessage) {
              showToast(entry.successMessage);
            }
          } catch (err) {
            if (entry.payload.action === 'SYNC_ALL' && /syncAll|Unknown action/i.test(err.message)) {
              lastFlushNeedsFullPull = true;
              try {
                await syncDiffFallbackToSheet();
                state.settings.lastSync = new Date().toISOString();
                if (options.interactive) {
                  showToast('Synced changes to sheet! Re-deploy Code.gs in Apps Script for 1-click full sync.');
                }
                continue;
              } catch (fallbackErr) {
                lastErrorMsg = fallbackErr.message || 'Fallback sync failed';
                failedThisRun.push(entry);
                continue;
              }
            }
            if (['ADD_DAILY_GOOD', 'REMOVE_DAILY_GOOD', 'SET_DAILY_GOODS', 'RESET_DAILY_GOODS'].includes(entry.payload.action) && /Unknown action/i.test(err.message)) {
              lastFlushNeedsFullPull = true;
              try {
                await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
                state.settings.lastSync = new Date().toISOString();
                if (options.interactive) {
                  showToast('Synced Daily Goods via fallback. Re-deploy Code.gs for Warehouse Stock sync.');
                }
                continue;
              } catch (fallbackErr) {
                lastErrorMsg = fallbackErr.message || 'Daily Goods fallback sync failed';
                failedThisRun.push(entry);
                continue;
              }
            }
            if (entry.payload.action === 'UPDATE_PRODUCT_STOCK' && /Unknown action/i.test(err.message)) {
              lastFlushNeedsFullPull = true;
              const prod = state.products.find(p => normalizeProductName(p.name) === normalizeProductName(entry.payload.name));
              if (prod) {
                try {
                  await postToGoogleSheet({
                    action: 'UPDATE_PRODUCT_PRICE',
                    productId: prod.id,
                    name: prod.name,
                    rate: prod.rate,
                    category: prod.category,
                    stock: entry.payload.stock
                  });
                  state.settings.lastSync = new Date().toISOString();
                  continue;
                } catch (fallbackErr) {
                  lastErrorMsg = fallbackErr.message || 'Stock fallback sync failed';
                  failedThisRun.push(entry);
                  continue;
                }
              }
            }
            console.error('Google Sheet push error:', err);
            lastErrorMsg = err.message || 'Sync failed';
            failedThisRun.push(entry);
          }
        }

        // Preserve failed items from this run plus any new items enqueued while flushing
        const newlyAdded = (state.pendingSyncQueue || []).filter(q => !attemptedIds.has(q.id));
        state.pendingSyncQueue = [...failedThisRun, ...newlyAdded];
        if (newlyAdded.length === 0) break;
      }

      if (failedThisRun.length === 0 && !lastErrorMsg) {
        state.lastSyncError = null;
        state.syncStatus = 'online';
        if (lastSuccessRes) {
          applyRemotePayloadToState(lastSuccessRes);
        }
        saveToStorage();
        updateNavCounts();
        updateSyncStatusBadge();
        if (lastSuccessRes && !lastFlushNeedsFullPull && !isInputFocusedInMain()) {
          renderCurrentTab();
          if (window.lucide) window.lucide.createIcons();
        }
        return true;
      }

      state.lastSyncError = lastErrorMsg;
      state.syncStatus = 'error';
      saveToStorage();
      updateSyncStatusBadge();
      if (options.interactive && lastErrorMsg) {
        showToast(`Google Sheet sync error: ${lastErrorMsg}`, true);
      }
      if (state.currentTab === 'settings' && !isInputFocusedInMain()) {
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
      }
      return false;
    } finally {
      currentAttemptedSyncIds = new Set();
      activeFlushPromise = null;
    }
  })();

  return activeFlushPromise;
}

async function saveAndTestConnection() {
  const input = document.getElementById('google-sheet-url-input');
  if (!input) return;

  const url = input.value.trim();
  state.settings.googleSheetUrl = url;
  saveToStorage();

  if (!url) {
    state.syncStatus = 'offline';
    updateSyncStatusBadge();
    showToast('Cleared Web App URL. Operating in Local Cache mode.');
    return;
  }

  state.syncStatus = 'syncing';
  updateSyncStatusBadge();

  try {
    const testUrl = url + (url.includes('?') ? '&' : '?') + 'action=PING&_t=' + Date.now();
    const res = await fetch(testUrl, applyFetchTimeout({ method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store' }));
    const data = await res.json();

    if (data.status === 'success') {
      syncServerClockFromResponse(data);
      if (data.sheetUrl) state.settings.liveSheetUrl = data.sheetUrl;
      if (data.sheetId) state.settings.liveSheetId = data.sheetId;
      if (data.sheetName) state.settings.liveSheetName = data.sheetName;
      if (data.syncVersion !== undefined && data.syncVersion !== null) {
        state.settings.sheetSyncVersion = String(data.syncVersion);
      }

      let postUpToDate = true;
      try {
        await postToGoogleSheet({ action: 'PING' });
      } catch (postErr) {
        if (/Unknown action: PING/i.test(postErr.message)) {
          postUpToDate = false;
        } else {
          throw postErr;
        }
      }

      state.syncStatus = 'online';
      state.lastSyncError = null;
      state.settings.lastSync = new Date().toISOString();
      saveToStorage();
      updateSyncStatusBadge();

      if (postUpToDate) {
        showToast('Connected! 2-way read & write verified with Mohana Traders Google Sheet.');
      } else {
        showToast('Connected (older Code.gs deployment). Re-deploy latest Code.gs for full sync.', true);
      }

      if (state.pendingSyncQueue && state.pendingSyncQueue.length > 0) {
        await flushSyncQueue({ interactive: true });
      }
      if (state.currentTab === 'settings') {
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
      }
    } else {
      throw new Error(data.message || 'Unknown response');
    }
  } catch (err) {
    console.warn('Sync test failed:', err);
    state.syncStatus = 'error';
    state.lastSyncError = err.message;
    saveToStorage();
    updateSyncStatusBadge();
    alert(`Could not verify Google Apps Script connection:\n${err.message}\n\nPlease make sure your Web App is deployed with "Who has access: Anyone".`);
  }
}

async function syncWithGoogleSheet(payload, options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return false;

  enqueueSyncPayload(payload, options);
  const ok = await flushSyncQueue({ interactive: options.interactive !== false });
  if (ok && lastFlushNeedsFullPull && (!state.pendingSyncQueue || state.pendingSyncQueue.length === 0)) {
    await autoSyncFromSheet(true);
  }
  return ok;
}

async function retryPendingSync() {
  const ok = await flushSyncQueue({ interactive: true });
  if (ok && lastFlushNeedsFullPull) {
    await autoSyncFromSheet(true);
  }
}

function hasPendingCatalogWrites() {
  return (state.pendingSyncQueue || []).some(q =>
    [
      'ADD_PRODUCT',
      'UPDATE_PRODUCT_PRICE',
      'UPDATE_PRODUCT_STOCK',
      'ADD_SHOP',
      'UPDATE_SHOP',
      'ADD_DAILY_GOOD',
      'REMOVE_DAILY_GOOD',
      'SET_DAILY_GOODS',
      'RESET_DAILY_GOODS',
      'UPDATE_DAILY_TAKEN',
      'RECORD_SALE',
      'RECORD_PAYMENT',
      'SYNC_ALL'
    ].includes(q.payload && q.payload.action)
  );
}

async function autoSyncFromSheet(silent = false, options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return;
  const forceFresh = !silent || Boolean(options && options.forceFresh);
  if (activePullPromise) {
    await activePullPromise;
    if (forceFresh) {
      return autoSyncFromSheet(silent, options);
    }
    return;
  }

  isPullingFromSheet = true;
  activePullPromise = (async () => {
    try {
      // Never overwrite unsynced local catalog/price edits; flush pending writes first
      if (state.pendingSyncQueue && state.pendingSyncQueue.length > 0) {
        await flushSyncQueue({ interactive: !silent });
        if (hasPendingCatalogWrites()) {
          if (!silent) {
            alert(`Could not sync ${state.pendingSyncQueue.length} local change(s) to Google Sheet yet.\n${state.lastSyncError || 'Please check your internet connection and Web App deployment.'}`);
          }
          return;
        }
      }

      const activeUrl = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
      if (!activeUrl) return;

      state.syncStatus = 'syncing';
      updateSyncStatusBadge();

      const hasDeltaBase =
        !forceFresh &&
        !!state.settings.sheetSyncVersion &&
        state.products && state.products.length > 0 &&
        state.shops && state.shops.length > 0;
      if (hasDeltaBase) backgroundPollCounter++;
      const canDeltaCheck = hasDeltaBase && (backgroundPollCounter % 2 !== 0);

      const sep = activeUrl.includes('?') ? '&' : '?';
      let fetchUrl = canDeltaCheck
        ? `${activeUrl}${sep}action=GET_IF_CHANGED&since=${encodeURIComponent(state.settings.sheetSyncVersion)}&_t=${Date.now()}`
        : `${activeUrl}${sep}action=GET_ALL&force=1&_t=${Date.now()}`;

      let res = await fetch(fetchUrl, applyFetchTimeout({ mode: 'cors', credentials: 'omit', cache: 'no-store' }));
      let result = await res.json();

      // Fall back to GET_ALL if running against older Code.gs without GET_IF_CHANGED
      if (canDeltaCheck && result && result.status === 'error' && /Unknown action/i.test(result.message || '')) {
        fetchUrl = `${activeUrl}${sep}action=GET_ALL&_t=${Date.now()}`;
        res = await fetch(fetchUrl, applyFetchTimeout({ mode: 'cors', credentials: 'omit', cache: 'no-store' }));
        result = await res.json();
      }

      if (result.status === 'success') {
        if (canDeltaCheck && result.changed === false) {
          syncServerClockFromResponse(result);
          state.syncStatus = (state.pendingSyncQueue && state.pendingSyncQueue.length > 0) ? 'error' : 'online';
          if (state.syncStatus === 'online') state.lastSyncError = null;
          state.settings.lastSync = new Date().toISOString();
          saveToStorage();
          updateSyncStatusBadge();
          return;
        }

        applyRemotePayloadToState(result);

        state.syncStatus = (state.pendingSyncQueue && state.pendingSyncQueue.length > 0) ? 'error' : 'online';
        if (state.syncStatus === 'online') state.lastSyncError = null;
        state.settings.lastSync = new Date().toISOString();
        saveToStorage();
        updateNavCounts();
        updateSyncStatusBadge();

        if (!silent || !isInputFocusedInMain()) {
          renderCurrentTab();
          if (window.lucide) window.lucide.createIcons();
        }
        if (!silent) {
          showToast('Successfully refreshed latest data from Google Sheet!');
        }
      } else {
        throw new Error(result.message || 'Fetch failed');
      }
    } catch (err) {
      console.warn('Auto-sync notice:', err);
      state.syncStatus = (state.pendingSyncQueue && state.pendingSyncQueue.length > 0) ? 'error' : 'offline';
      updateSyncStatusBadge();
      if (!silent) {
        alert('Could not sync with Google Sheet. Please check internet connection.');
      }
    } finally {
      isPullingFromSheet = false;
      activePullPromise = null;
    }
  })();

  return activePullPromise;
}

async function syncAllFromSheet() {
  await autoSyncFromSheet(false);
}

function manualRefresh() {
  const icon = document.getElementById('manual-refresh-icon');
  if (icon) icon.classList.add('animate-spin');
  autoSyncFromSheet(false).finally(() => {
    setTimeout(() => {
      if (icon) icon.classList.remove('animate-spin');
    }, 800);
  });
}

function pushAllToSheet() {
  showToast('Pushing local data to Google Sheet...');
  syncWithGoogleSheet(
    {
      action: 'SYNC_ALL',
      products: state.products,
      shops: state.shops,
      dailyTaken: state.dailyTaken
    },
    { successMessage: 'All local data synced to Google Sheet!' }
  );
}

async function setupSheetHeadersInGoogleSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    showToast('Configure your Google Sheet Web App URL first.', true);
    return;
  }
  showToast('Setting proper column names across all Google Sheet tabs...');
  try {
    const res = await postToGoogleSheet({ action: 'SETUP_HEADERS' });
    state.settings.lastSync = new Date().toISOString();
    state.syncStatus = 'online';
    state.lastSyncError = null;
    saveToStorage();
    updateSyncStatusBadge();
    const tabCount = Array.isArray(res.sheets) ? res.sheets.length : 5;
    showToast(`All ${tabCount} sheet tab headers verified & updated!`);
    await autoSyncFromSheet(true);
  } catch (err) {
    console.warn('SETUP_HEADERS notice:', err);
    showToast(`Could not setup headers: ${err.message}. Re-deploy Code.gs in Apps Script first.`, true);
  }
}

function updateSyncStatusBadge() {
  const pill = document.getElementById('live-sync-pill');
  if (!pill) return;

  const pendingCount = state.pendingSyncQueue ? state.pendingSyncQueue.length : 0;

  if (state.syncStatus === 'syncing') {
    pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200';
    pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-blue-500 animate-sync"></span><span>Syncing...</span>`;
  } else if (state.syncStatus === 'error' || pendingCount > 0) {
    pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200';
    pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>${pendingCount > 0 ? `Pending (${pendingCount})` : 'Sync Error'}</span>`;
  } else if (state.syncStatus === 'online') {
    pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200';
    pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>Sheet Synced</span>`;
  } else {
    pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200';
    pill.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500"></span><span>Offline (Local)</span>`;
  }
}

// -------------------------------------------------------------
// DATA BACKUP & EXPORTS
// -------------------------------------------------------------
function exportJSONBackup() {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(localStorage.getItem(STORAGE_KEY) || '{}');
  const dl = document.createElement('a');
  dl.setAttribute('href', dataStr);
  dl.setAttribute('download', `mohan_traders_backup_${new Date().toISOString().slice(0, 10)}.json`);
  dl.click();
}

function exportSalesCSV() {
  const csvCell = (val) => `"${String(val === undefined || val === null ? '' : val).replace(/"/g, '""')}"`;
  const rows = getConsolidatedSalesLogRows().slice().reverse();
  let csv = 'Date,ID,Shop,Area,Product Name,Quantity Purchased,Remaining in Stock,Total,Amount Paid,Balance,Cash Type,Shop ID\n';
  rows.forEach(r => {
    csv += [
      csvCell(r.date),
      csvCell(r.id),
      csvCell(r.shopName),
      csvCell(r.area),
      csvCell(r.productName),
      csvCell(r.qty),
      csvCell(r.remainingStock),
      csvCell(r.total),
      csvCell(r.amountPaid),
      csvCell(r.balance),
      csvCell(r.cashType || 'Cash'),
      csvCell(r.shopKey || '')
    ].join(',') + '\n';
  });
  downloadCSV(csv, 'mohan_traders_sales_log.csv');
}

function exportShopsCSV() {
  const csvCell = (val) => `"${String(val === undefined || val === null ? '' : val).replace(/"/g, '""')}"`;
  let csv = 'Sl,Shop Name,Route,Phone,Outstanding Balance (INR),Landmark,Shop ID\n';
  state.shops.forEach((s, idx) => {
    csv += [
      csvCell(s.slNo || idx + 1),
      csvCell(s.name || ''),
      csvCell(s.area || ''),
      csvCell(s.phone || ''),
      csvCell(s.previousBalance || 0),
      csvCell(s.landmark || ''),
      csvCell(s.shopKey || '')
    ].join(',') + '\n';
  });
  downloadCSV(csv, 'mohan_traders_shops_ledger.csv');
}

function downloadCSV(csv, filename) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.setAttribute('href', url);
  a.setAttribute('download', filename);
  a.click();
}

// Helper Utilities
function formatCurrency(val) {
  const num = Number(val) || 0;
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let toastHideTimer = null;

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
  toast.innerHTML = `<i data-lucide="${isError ? 'alert-circle' : 'info'}" class="w-4 h-4 shrink-0 ${isError ? 'text-rose-400' : 'text-emerald-400'}"></i><span>${escapeHtml(msg)}</span>`;
  if (window.lucide) window.lucide.createIcons();
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    toast.classList.add('translate-y-10', 'opacity-0', 'pointer-events-none');
  }, isError ? 5500 : 3500);
}

function setupEventListeners() {
  // ESC to close modal
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeModal();
  });

  window.addEventListener('hashchange', () => {
    const targetTab = getTabFromHash();
    if (targetTab && targetTab !== state.currentTab) {
      switchTab(targetTab, { skipHashUpdate: true });
    }
  });
}

// Start app on DOMContentLoaded
window.addEventListener('DOMContentLoaded', initApp);
