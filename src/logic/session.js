/**
 * MOHANA TRADERS — SHARED LIVE SESSION ENGINE LOGIC
 * Client coordinator for thread-locked Apps Script shared session.
 * Emits domain events rather than invoking UI renderers directly.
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
    const origin = (typeof location !== 'undefined' && location.origin) ? location.origin : 'https://localhost';
    const u = new URL(url, origin);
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
    emitEvent('sync:status');
    emitEvent('sync:schedule');
    if (state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL) {
      emitEvent('toast', { message: 'Enabling Real-Time Shared Session (instant Sheet writes paused)...' });
      await autoSyncFromSheet(false, { forceFresh: true });
    }
    emitEvent('session:changed', { enabled: true });
    return true;
  }

  const pendingOnServer = Number(state.settings.sharedSessionDirtyCount) || 0;
  if (pendingOnServer > 0 && (state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL)) {
    const flushed = await flushSharedSessionToSheet({ interactive: true });
    if (!flushed) {
      emitEvent('toast', { message: 'Resolve pending Sheet commit before switching off Shared Session.', isError: true });
      emitEvent('session:changed', { enabled: true });
      return false;
    }
  }
  state.settings.sharedSessionEnabled = false;
  saveToStorage();
  emitEvent('sync:status');
  emitEvent('sync:schedule');
  emitEvent('toast', { message: 'Switched to Direct Google Sheet Sync mode.' });
  emitEvent('session:changed', { enabled: false });
  return true;
}

async function flushSharedSessionToSheet(options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    emitEvent('toast', { message: 'Configure a Google Sheet Web App URL first.', isError: true });
    return false;
  }

  if (Array.isArray(state.pendingSyncQueue) && state.pendingSyncQueue.some(q => q && !q._unsupportedOnBackendVersion)) {
    const pushedOffline = await flushSyncQueue({ interactive: Boolean(options.interactive) });
    if (!pushedOffline) return false;
  }

  state.syncStatus = 'syncing';
  emitEvent('sync:status');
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
    emitEvent('nav:counts');
    emitEvent('sync:status');
    if (options.interactive !== false) {
      const count = Number(res.flushedCount) || 0;
      emitEvent('toast', {
        message: count > 0 ? `Committed ${count} Shared Session update(s) to Google Sheet!` : 'Google Sheet is already up to date.'
      });
    }
    emitEvent('sync:data', { forceRenderIfIdle: true });
    return true;
  } catch (err) {
    if (typeof console !== 'undefined' && console.warn) console.warn('FLUSH_SESSION_TO_SHEET failed:', err);
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Shared session flush failed';
    saveToStorage();
    emitEvent('sync:status');
    if (options.interactive !== false) {
      emitEvent('toast', { message: `Commit to Sheet failed: ${state.lastSyncError}`, isError: true });
    }
    emitEvent('sync:data', { forceRenderIfSettings: true });
    return false;
  }
}

async function refreshSharedSessionFromSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    emitEvent('toast', { message: 'Configure a Google Sheet Web App URL first.', isError: true });
    return false;
  }
  state.syncStatus = 'syncing';
  emitEvent('sync:status');
  try {
    const res = await postToGoogleSheet({ action: 'REFRESH_SHARED_SESSION' });
    syncSharedSessionMetaFromResponse(res);
    applyRemotePayloadToState(res);
    state.syncStatus = 'online';
    state.lastSyncError = null;
    state.settings.lastSync = new Date().toISOString();
    saveToStorage();
    emitEvent('nav:counts');
    emitEvent('sync:status');
    emitEvent('toast', { message: 'Refreshed Shared Session from live Google Sheet (pending ops replayed).' });
    emitEvent('sync:data', { forceRenderIfIdle: true });
    return true;
  } catch (err) {
    state.syncStatus = 'error';
    state.lastSyncError = err.message || 'Refresh failed';
    saveToStorage();
    emitEvent('sync:status');
    emitEvent('toast', { message: `Failed refreshing session: ${state.lastSyncError}`, isError: true });
    return false;
  }
}

Object.assign(MTLogic, {
  isSharedSessionEnabled,
  getSharedSessionClientId,
  generateSessionOpId,
  buildSharedSessionWirePayload,
  syncSharedSessionMetaFromResponse,
  pullSharedSessionDelta,
  toggleSharedSessionMode,
  flushSharedSessionToSheet,
  refreshSharedSessionFromSheet
});
