/**
 * MOHANA TRADERS — EDITORIAL NAVIGATION, EVENT SUBSCRIPTIONS & KEYBOARD SHORTCUTS
 * Bridges MTLogic domain state events to view rendering without tight coupling.
 */

let adaptivePollTimer = null;

function getTabFromHash() {
  if (typeof window === 'undefined' || !window.location) return null;
  const hash = window.location.hash;
  if (!hash || hash === '#') return null;
  return normalizeTabName(hash);
}

function switchTab(tabName, options = {}) {
  const normalizedTab = normalizeTabName(tabName);
  state.currentTab = normalizedTab;

  document.querySelectorAll('[data-nav-tab]').forEach(btn => {
    const active = btn.getAttribute('data-nav-tab') === normalizedTab;
    btn.setAttribute('data-active', active ? 'true' : 'false');
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  document.querySelectorAll('[data-mobile-tab]').forEach(btn => {
    const active = btn.getAttribute('data-mobile-tab') === normalizedTab;
    btn.setAttribute('data-active', active ? 'true' : 'false');
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  if (!options.skipHashUpdate && options.updateHash !== false && typeof window !== 'undefined' && window.location) {
    const targetHash = '#' + normalizedTab;
    if (window.location.hash !== targetHash) {
      if (window.history && typeof window.history.replaceState === 'function') {
        window.history.replaceState(null, '', targetHash);
      } else {
        window.location.hash = targetHash;
      }
    }
  }

  saveToStorage();
  renderCurrentTab();
  if (typeof scheduleAdaptivePoll === 'function') {
    scheduleAdaptivePoll();
  }
}

function renderCurrentTab() {
  const container = document.getElementById('main-content');
  if (!container) return;

  if (state.syncStatus === 'syncing' && (!state.products || state.products.length === 0)) {
    container.innerHTML = renderLoadingSkeleton(5);
    return;
  }

  switch (state.currentTab) {
    case 'overview':
      container.innerHTML = renderOverviewView();
      break;
    case 'daily-goods':
    case 'daily-load':
      container.innerHTML = renderDailyGoodsView();
      break;
    case 'pos':
      container.innerHTML = renderPOSView();
      setupPOSEvents();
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

  if (typeof window !== 'undefined' && window.lucide) {
    window.lucide.createIcons();
  }
}

function scheduleAdaptivePoll() {
  if (adaptivePollTimer) {
    clearTimeout(adaptivePollTimer);
    adaptivePollTimer = null;
  }
  const sharedOn = typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled();
  const baseMs = sharedOn ? 3000 : 8000;
  const failures = typeof consecutiveSyncFailures === 'number' ? consecutiveSyncFailures : 0;
  const backoffMultiplier = Math.min(4, Math.pow(2, Math.max(0, failures - 1)));
  const intervalMs = failures > 0
    ? 30000 * backoffMultiplier
    : (document.visibilityState === 'visible' ? baseMs : 15000);
  adaptivePollTimer = setTimeout(async () => {
    if (document.visibilityState === 'visible' && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
      await autoSyncFromSheet(true);
    }
    scheduleAdaptivePoll();
  }, intervalMs);
}

function manualRefresh() {
  const icon = document.getElementById('manual-refresh-icon');
  if (icon && icon.classList) icon.classList.add('animate-spin');
  autoSyncFromSheet(false).finally(() => {
    setTimeout(() => {
      if (icon && icon.classList) icon.classList.remove('animate-spin');
    }, 800);
  });
}

function focusActiveTabSearch() {
  const searchIdsByTab = {
    pos: 'pos-product-search',
    shops: 'shops-search-input',
    products: 'product-search-input',
    'sales-log': 'sales-log-search-input',
    'daily-goods': 'daily-warehouse-search'
  };
  const targetId = searchIdsByTab[state.currentTab];
  if (!targetId) return false;
  const el = document.getElementById(targetId);
  if (el && typeof el.focus === 'function') {
    el.focus();
    if (typeof el.select === 'function') el.select();
    return true;
  }
  return false;
}

function setupUIEventSubscriptions() {
  const safeRenderIfIdle = (force = false) => {
    if (force || !isInputFocusedInMain()) {
      renderCurrentTab();
    }
  };

  onEvent('sync:schedule', () => scheduleAdaptivePoll());
  onEvent('session:changed', () => renderCurrentTab());
  onEvent('data:bills', () => renderCurrentTab());
  onEvent('data:inventory', () => renderCurrentTab());
  onEvent('data:pos', () => renderCurrentTab());
  onEvent('data:pos-cart', () => {
    if (typeof refreshPOSCartAndGridDOM === 'function') refreshPOSCartAndGridDOM();
    else renderCurrentTab();
  });
  onEvent('data:shops', () => renderCurrentTab());
  onEvent('sync:data', payload => {
    const p = payload || {};
    if (p.forceRenderNow) {
      renderCurrentTab();
      return;
    }
    if (p.forceRenderIfSettings && state.currentTab === 'settings') {
      safeRenderIfIdle(false);
      return;
    }
    if (p.forceRenderIfIdle) {
      safeRenderIfIdle(false);
    }
  });
}

Object.assign(MTUI, {
  getTabFromHash,
  switchTab,
  renderCurrentTab,
  scheduleAdaptivePoll,
  manualRefresh,
  focusActiveTabSearch,
  setupUIEventSubscriptions
});
