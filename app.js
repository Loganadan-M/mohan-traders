/**
 * MOHANA TRADERS — APPLICATION BOOTSTRAP & GLOBAL LIFECYCLE ORCHESTRATOR
 * Wires DOM/window events, keyboard shortcuts, and reactive UI subscriptions.
 * Routing & view rendering live in src/ui/navigation.ui.js.
 */

function isEditableKeyboardTarget(target) {
  if (!target) return false;
  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return Boolean(target.isContentEditable);
}

function handleGlobalKeydown(e) {
  if (!e) return;

  if (e.key === 'Escape') {
    closeAllDialogsAndModals();
    return;
  }

  // '/' focuses the active view's primary search box when not already typing
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    if (isEditableKeyboardTarget(e.target || (typeof document !== 'undefined' ? document.activeElement : null))) {
      return;
    }
    if (typeof focusActiveTabSearch === 'function' && focusActiveTabSearch()) {
      e.preventDefault();
    }
    return;
  }

  // Ctrl+Enter / Cmd+Enter submits the active Route POS checkout when no dialog is open
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    if (state.currentTab !== 'pos') return;
    const modalContainer = typeof document !== 'undefined' ? document.getElementById('modal-container') : null;
    if (modalContainer && modalContainer.innerHTML && modalContainer.innerHTML.trim()) return;
    e.preventDefault();
    if (typeof completeSale === 'function') {
      completeSale('print');
    }
  }
}

function setupEventListeners() {
  window.addEventListener('keydown', handleGlobalKeydown);

  window.addEventListener('hashchange', () => {
    const targetTab = getTabFromHash();
    if (targetTab && targetTab !== state.currentTab) {
      switchTab(targetTab, { skipHashUpdate: true });
    }
  });

  // Synchronize open tabs/windows on the same device immediately when localStorage updates
  window.addEventListener('storage', (e) => {
    if (e && e.key === STORAGE_KEY && e.newValue) {
      loadFromStorage({ skipSave: true });
      updateNavCounts();
      updateSyncStatusBadge();
      if (!isInputFocusedInMain()) {
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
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
  if (typeof setupUIEventSubscriptions === 'function') {
    setupUIEventSubscriptions();
  }
  loadFromStorage();
  const initialHashTab = getTabFromHash();
  if (window.location && window.location.hash && initialHashTab) {
    state.currentTab = initialHashTab;
  }
  setupEventListeners();
  updateNavCounts();
  switchTab(state.currentTab, { skipHashUpdate: !window.location || !window.location.hash });
  updateSyncStatusBadge();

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
