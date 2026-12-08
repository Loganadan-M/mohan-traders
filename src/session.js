/**
 * MOHANA TRADERS — SHARED REAL-TIME CROSS-DEVICE SESSION MODULE
 * Lightweight client coordinator for thread-locked Apps Script shared session:
 * - Zero instant Google Sheet writes while Shared Session mode is enabled
 * - Idempotent atomic operation IDs (opId) + baseSeq conflict-aware replay
 * - Fast CacheService delta polling across Mobile & Desktop + batch Sheet commit
 */

let sharedSessionDeltaPollInFlight = false;

function isSharedSessionEnabled() {
  return Boolean(state.settings && state.settings.sharedSessionEnabled);
}

function getSharedSessionClientId() {
  if (!state.settings) state.settings = {};
  if (!state.settings.clientId) {
    state.settings.clientId = 'DEV-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  }
  return state.settings.clientId;
}

function generateSessionOpId() {
  return 'OP-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

function buildSharedSessionWirePayload(entry) {
  if (!entry || !entry.payload) return null;
  if (!entry.opId) {
    entry.opId = generateSessionOpId();
  }
  const opCopy = typeof structuredClone === 'function'
    ? structuredClone(entry.payload)
    : JSON.parse(JSON.stringify(entry.payload));
  opCopy.opId = entry.opId;
  opCopy.clientId = getSharedSessionClientId();
  opCopy.baseSeq = Number(state.settings && state.settings.sharedSessionSeq) || 0;
  return {
    action: 'SESSION_PUSH_OP',
    op: opCopy
  };
}

function syncSharedSessionMetaFromResponse(result) {
  if (!result || typeof result !== 'object') return;
  if (result.sessionSeq !== undefined && result.sessionSeq !== null) {
    state.settings.sharedSessionSeq = Number(result.sessionSeq) || 0;
  }
  if (result.dirtyCount !== undefined && result.dirtyCount !== null) {
    state.settings.sharedSessionDirtyCount = Math.max(0, Number(result.dirtyCount) || 0);
  }
  if (result.lastSheetFlushAt !== undefined) {
    state.settings.lastSheetFlushAt = result.lastSheetFlushAt || null;
  }
  if (result.lastOpAt !== undefined) {
    state.settings.lastSessionOpAt = result.lastOpAt || null;
  }
  if (result.sessionSupported !== undefined) {
    state.settings.backendSupportsSharedSession = Boolean(result.sessionSupported);
  }
}

async function pullSharedSessionDelta(options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url || sharedSessionDeltaPollInFlight) return null;
  sharedSessionDeltaPollInFlight = true;
  try {
    const u = new URL(url, typeof window !== 'undefined' && window.location ? window.location.origin : 'https://localhost');
    u.searchParams.set('action', 'GET_SESSION_DELTA');
    if (options.force) {
      u.searchParams.set('force', '1');
    } else if (state.settings.sharedSessionSeq !== undefined && state.settings.sharedSessionSeq !== null) {
      u.searchParams.set('sinceSeq', String(state.settings.sharedSessionSeq));
    }
    u.searchParams.set('_t', String(Date.now()));

    const res = await fetch(u.toString(), applyFetchTimeout({
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store'
    }));
    const result = await res.json();
    if (!result || result.status !== 'success') {
      throw new Error((result && result.message) || 'Shared session delta fetch failed');
    }
    syncSharedSessionMetaFromResponse(result);
    return result;
  } finally {
    sharedSessionDeltaPollInFlight = false;
  }
}

async function toggleSharedSessionMode(enabled) {
  const wantEnabled = Boolean(enabled);
  if (!state.settings) state.settings = {};

  if (wantEnabled) {
    state.settings.sharedSessionEnabled = true;
    saveToStorage();
    updateSyncStatusBadge();
    if (typeof scheduleAdaptivePoll === 'function') scheduleAdaptivePoll();
    if (state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL) {
      showToast('Enabling Real-Time Shared Session (instant Sheet writes paused)...');
      await autoSyncFromSheet(false, { forceFresh: true });
    }
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    return;
  }

  // Before disabling Shared Session mode, flush uncommitted shared changes to Sheet so nothing is lost
  const pendingOnServer = Number(state.settings.sharedSessionDirtyCount) || 0;
  if (pendingOnServer > 0 && (state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL)) {
    const flushed = await flushSharedSessionToSheet({ interactive: true });
    if (!flushed) {
      showToast('Resolve pending Sheet commit before switching off Shared Session.', true);
      renderCurrentTab();
      if (window.lucide) window.lucide.createIcons();
      return;
    }
  }
  state.settings.sharedSessionEnabled = false;
  saveToStorage();
  updateSyncStatusBadge();
  if (typeof scheduleAdaptivePoll === 'function') scheduleAdaptivePoll();
  showToast('Switched to Direct Google Sheet Sync mode.');
  renderCurrentTab();
  if (window.lucide) window.lucide.createIcons();
}

async function flushSharedSessionToSheet(options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    showToast('Configure a Google Sheet Web App URL first.', true);
    return false;
  }

  // Push any offline client-side queued ops into the shared session first
  if (Array.isArray(state.pendingSyncQueue) && state.pendingSyncQueue.some(q => q && !q._unsupportedOnBackendVersion)) {
    const pushedOffline = await flushSyncQueue({ interactive: Boolean(options.interactive) });
    if (!pushedOffline) return false;
  }

  state.syncStatus = 'syncing';
  updateSyncStatusBadge();
  try {
    const res = await postToGoogleSheet({ action: 'FLUSH_SESSION_TO_SHEET' });
    syncSharedSessionMetaFromResponse(res);
    state.settings.sharedSessionDirtyCount = 0;
    state.settings.lastSheetFlushAt = res.lastSheetFlushAt || new Date().toISOString();
    state.settings.lastSync = new Date().toISOString();
    applyRemotePayloadToState(res);
    state.syncStatus = 'online';
    state.lastSyncError = null;
    saveToStorage();
    updateNavCounts();
    updateSyncStatusBadge();
    if (options.interactive !== false) {
      const count = Number(res.flushedCount) || 0;
      showToast(count > 0 ? `Committed ${count} Shared Session update(s) to Google Sheet!` : 'Google Sheet is already up to date.');
    }
    if (!isInputFocusedInMain()) {
      renderCurrentTab();
      if (window.lucide) window.lucide.createIcons();
    }
    return true;
  } catch (err) {
    console.warn('FLUSH_SESSION_TO_SHEET failed:', err);
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Shared session flush failed';
    saveToStorage();
    updateSyncStatusBadge();
    if (options.interactive !== false) {
      showToast(`Commit to Sheet failed: ${state.lastSyncError}`, true);
    }
    renderCurrentTab();
    if (window.lucide) window.lucide.createIcons();
    return false;
  }
}

async function refreshSharedSessionFromSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    showToast('Configure a Google Sheet Web App URL first.', true);
    return false;
  }
  state.syncStatus = 'syncing';
  updateSyncStatusBadge();
  try {
    const res = await postToGoogleSheet({ action: 'REFRESH_SHARED_SESSION' });
    syncSharedSessionMetaFromResponse(res);
    applyRemotePayloadToState(res);
    state.syncStatus = 'online';
    state.lastSyncError = null;
    state.settings.lastSync = new Date().toISOString();
    saveToStorage();
    updateNavCounts();
    updateSyncStatusBadge();
    showToast('Refreshed Shared Session from live Google Sheet (pending ops replayed).');
    if (!isInputFocusedInMain()) {
      renderCurrentTab();
      if (window.lucide) window.lucide.createIcons();
    }
    return true;
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Refresh failed';
    saveToStorage();
    updateSyncStatusBadge();
    showToast(`Failed refreshing session: ${state.lastSyncError}`, true);
    return false;
  }
}
