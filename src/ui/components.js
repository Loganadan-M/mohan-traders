/**
 * MOHANA TRADERS — SHARED EDITORIAL UI COMPONENTS & ACCESSIBLE PRIMITIVES
 * Pure presentation layer reading design tokens from style.css (no hardcoded hex colors).
 */

const UI_ICONS = {
  pencil: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/><path d="m15 5 4 4"/></svg>',
  eye: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>',
  message: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>',
  printer: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect width="12" height="8" x="6" y="14"/></svg>',
  share: '<svg class="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>',
  info: '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>',
  alertCircle: '<svg class="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/></svg>'
};

let toastHideTimer = null;

function readCssToken(tokenName, fallbackValue) {
  try {
    if (typeof getComputedStyle === 'function' && typeof document !== 'undefined' && document.documentElement) {
      const val = getComputedStyle(document.documentElement).getPropertyValue(tokenName).trim();
      if (val) return val;
    }
  } catch (_) {}
  return fallbackValue;
}

function renderStatusPill(variant, label) {
  const clsMap = {
    paid: 'mt-pill mt-pill-paid',
    partial: 'mt-pill mt-pill-partial',
    due: 'mt-pill mt-pill-due',
    neutral: 'mt-pill mt-pill-neutral'
  };
  const cls = clsMap[variant] || clsMap.neutral;
  return `<span class="${cls}"><span class="mt-pill-dot" aria-hidden="true"></span><span>${escapeHtml(label)}</span></span>`;
}

function renderEmptyState(title, message, actionHtml = '') {
  return `
    <div class="mt-empty-state space-y-2">
      <p class="text-sm font-semibold mt-text-primary">${escapeHtml(title)}</p>
      <p class="text-xs mt-text-secondary max-w-md mx-auto">${escapeHtml(message)}</p>
      ${actionHtml ? `<div class="pt-2">${actionHtml}</div>` : ''}
    </div>
  `;
}

function renderLoadingSkeleton(rows = 4) {
  let bars = '';
  for (let i = 0; i < rows; i++) {
    bars += '<div class="mt-skeleton h-10 w-full"></div>';
  }
  return `<div class="mt-card p-5 space-y-3" aria-busy="true" aria-label="Loading workspace data">${bars}</div>`;
}

function isInputFocusedInMain() {
  if (typeof document === 'undefined') return false;
  const active = document.activeElement;
  if (!active) return false;
  const tag = (active.tagName || '').toUpperCase();
  if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return false;
  const mainEl = document.getElementById('main-content');
  const modalEl = document.getElementById('modal-container');
  return Boolean(
    (mainEl && typeof mainEl.contains === 'function' && mainEl.contains(active)) ||
    (modalEl && typeof modalEl.contains === 'function' && modalEl.contains(active))
  );
}

function updateNavCounts() {
  const shopsLbl = document.getElementById('nav-shops-label');
  if (shopsLbl) shopsLbl.textContent = `Shops (${state.shops.length})`;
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

function showToast(msg, isError = false) {
  if (typeof document === 'undefined') return;
  let toast = document.getElementById('toast-notification');
  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toast-notification';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.className = 'fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 z-50 px-4 py-3 text-xs font-semibold flex items-center gap-2 transition duration-200 translate-y-10 opacity-0 pointer-events-none sm:max-w-sm mt-card';
    document.body.appendChild(toast);
  }
  toast.className = `fixed bottom-20 left-4 right-4 sm:left-auto sm:right-4 z-50 px-4 py-3 text-xs font-semibold flex items-center gap-2 transition duration-200 sm:max-w-sm shadow-lg ${
    isError ? 'mt-btn-danger-outline' : 'mt-btn-primary'
  }`;
  toast.innerHTML = `${isError ? UI_ICONS.alertCircle : UI_ICONS.info}<span>${escapeHtml(msg)}</span>`;
  if (toastHideTimer) clearTimeout(toastHideTimer);
  toastHideTimer = setTimeout(() => {
    if (toast.classList) toast.classList.add('translate-y-10', 'opacity-0', 'pointer-events-none');
  }, 3500);
}

function updateSyncStatusBadge() {
  const pill = document.getElementById('live-sync-pill');
  if (!pill) return;
  pill.setAttribute('aria-live', 'polite');

  const pendingCount = (state.pendingSyncQueue || []).length;
  const blockingCount = (state.pendingSyncQueue || []).filter(q => q && !q._unsupportedOnBackendVersion).length;
  const sharedActive = typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled();
  const dirtyCount = Number(state.settings && state.settings.sharedSessionDirtyCount) || 0;

  if (state.syncStatus === 'online') {
    if (sharedActive) {
      const badgeExtra = dirtyCount > 0 ? ` (${dirtyCount})` : '';
      pill.innerHTML = renderStatusPill('paid', `Live${badgeExtra}`);
    } else {
      const msgSuffix = (pendingCount > 0 && blockingCount === 0) ? ' (Pending)' : '';
      pill.innerHTML = renderStatusPill('paid', `Synced${msgSuffix}`);
    }
  } else if (state.syncStatus === 'syncing') {
    pill.innerHTML = renderStatusPill('neutral', sharedActive ? 'Session...' : 'Syncing...');
  } else if (state.syncStatus === 'error') {
    const label = blockingCount > 0 ? `Retry (${blockingCount})` : 'Sync Error';
    pill.innerHTML = renderStatusPill('due', label);
  } else {
    const label = blockingCount > 0 ? `Offline (${blockingCount})` : 'Local';
    pill.innerHTML = renderStatusPill('partial', label);
  }
}

onEvent('toast', payload => {
  if (payload && payload.message) showToast(payload.message, Boolean(payload.isError));
});
onEvent('alert', payload => {
  if (payload && payload.message && typeof alert === 'function') alert(payload.message);
});
onEvent('sync:status', () => updateSyncStatusBadge());
onEvent('nav:counts', () => updateNavCounts());

Object.assign(MTUI, {
  UI_ICONS,
  readCssToken,
  renderStatusPill,
  renderEmptyState,
  renderLoadingSkeleton,
  isInputFocusedInMain,
  updateNavCounts,
  openQuickSale,
  closeModal,
  closeAllDialogsAndModals,
  showToast,
  updateSyncStatusBadge
});
