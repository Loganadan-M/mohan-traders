/**
 * MOHANA TRADERS — APPLICATION ROUTER, ADAPTIVE SESSION POLLING & LIFECYCLE ORCHESTRATOR
 * Entry module: Tab routing, view switching, mobile background flush, cross-tab storage sync,
 * and adaptive foreground sync scheduling.
 */

let adaptivePollTimer = null;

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

  document.querySelectorAll('[data-nav-tab]').forEach(el => {
    const tab = el.getAttribute('data-nav-tab');
    if (tab === normalizedTab) {
      el.className = 'desktop-nav-tab flex-1 flex items-center justify-center gap-1.5 px-2 lg:px-3 py-1.5 text-xs lg:text-sm font-semibold rounded-lg bg-blue-600 text-white shadow-sm whitespace-nowrap shrink-0';
    } else {
      el.className = 'desktop-nav-tab flex-1 flex items-center justify-center gap-1.5 px-2 lg:px-3 py-1.5 text-xs lg:text-sm font-medium rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-200/60 transition whitespace-nowrap shrink-0';
    }
  });

  document.querySelectorAll('[data-mobile-tab]').forEach(el => {
    const tab = el.getAttribute('data-mobile-tab');
    if (tab === normalizedTab) {
      el.className = 'flex-1 min-w-[44px] flex flex-col items-center justify-center text-blue-600 font-semibold text-[10px] leading-tight py-1 px-0.5 rounded-lg';
    } else {
      el.className = 'flex-1 min-w-[44px] flex flex-col items-center justify-center text-slate-500 font-medium text-[10px] leading-tight py-1 px-0.5 rounded-lg hover:text-slate-900';
    }
  });

  renderCurrentTab();

  saveToStorage();
}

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

/**
 * Adaptive polling: 8s (Direct) / 3s (Shared Session) on visible tabs for fast reflection,
 * backing off up to 120s on offline/errors to save mobile battery and bandwidth.
 */
function scheduleAdaptivePoll() {
  if (adaptivePollTimer) clearTimeout(adaptivePollTimer);
  const sharedFastMode = typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled();
  const baseInterval = sharedFastMode ? 3000 : 8000;
  const backoffMultiplier = Math.min(4, Math.pow(2, Math.max(0, consecutiveSyncFailures - 1)));
  const delayMs = consecutiveSyncFailures > 0 ? 30000 * backoffMultiplier : baseInterval;
  adaptivePollTimer = setTimeout(async () => {
    if (document.visibilityState === 'visible' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      await autoSyncFromSheet(true);
    }
    scheduleAdaptivePoll();
  }, delayMs);
}

function setupEventListeners() {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllDialogsAndModals();
    }
  });

  window.addEventListener('hashchange', () => {
    const targetTab = getTabFromHash();
    if (targetTab && targetTab !== state.currentTab) {
      switchTab(targetTab, { skipHashUpdate: true });
    }
  });

  // Synchronize open tabs/windows on the same device immediately when localStorage updates
  window.addEventListener('storage', (e) => {
    if (e && (e.key === STORAGE_KEY || e.key === DASHBOARD_META_STORAGE_KEY) && e.newValue) {
      loadFromStorage({ skipSave: true });
      updateNavCounts();
      updateSyncStatusBadge();
      if (!isInputFocusedInMain()) {
        renderCurrentTab();
      }
    }
  });

  // Flush pending offline bills/payments before mobile browsers suspend background pages
  window.addEventListener('pagehide', () => {
    saveToStorage();
    flushQueueOnBackground();
  });
}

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

  const hasWarmCache = Boolean(
    state.settings &&
    state.settings.sheetSyncVersion &&
    state.settings.lastSync &&
    Array.isArray(state.products) && state.products.length > 0 &&
    Array.isArray(state.shops) && state.shops.length > 0
  );

  const runInitialBackgroundRefresh = () => {
    if (hasWarmCache) {
      // Cached state already rendered immediately; silently check lightweight GET_IF_CHANGED delta
      autoSyncFromSheet(true);
      return;
    }
    const bootUrl = (state.settings && state.settings.googleSheetUrl) || DEFAULT_GOOGLE_SHEET_URL;
    if (bootUrl && typeof fetch === 'function') {
      const sep = bootUrl.includes('?') ? '&' : '?';
      fetch(`${bootUrl}${sep}action=PING&_t=${Date.now()}`, applyFetchTimeout({ mode: 'cors', credentials: 'omit', cache: 'no-store' }))
        .then(r => r.json())
        .then(res => {
          if (res && res.status === 'success') {
            syncServerClockFromResponse(res);
          }
        })
        .catch(() => {});
    }
    autoSyncFromSheet(true, { forceFresh: true });
  };

  setTimeout(runInitialBackgroundRefresh, 0);
  scheduleAdaptivePoll();

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      consecutiveSyncFailures = 0;
      const hasSyncedOnce = Boolean(state.settings && state.settings.lastSync);
      autoSyncFromSheet(true, hasSyncedOnce ? {} : { forceFresh: true });
      scheduleAdaptivePoll();
    } else if (document.visibilityState === 'hidden') {
      saveToStorage();
      flushQueueOnBackground();
    }
  });

  window.addEventListener('online', () => {
    consecutiveSyncFailures = 0;
    autoSyncFromSheet(true);
    scheduleAdaptivePoll();
  });

  window.addEventListener('focus', () => {
    const lastMs = state.settings && state.settings.lastSync ? Date.parse(state.settings.lastSync) : 0;
    if (!lastMs || (Date.now() - lastMs) > 1500) {
      autoSyncFromSheet(true, lastMs ? {} : { forceFresh: true });
    }
  });
}

window.addEventListener('DOMContentLoaded', initApp);
