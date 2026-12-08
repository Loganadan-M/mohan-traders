/**
 * MOHANA TRADERS — EDITORIAL SETTINGS, SHARED SESSION & CSV EXPORTS UI
 * Pure presentation layer delegating sync/session actions & CSV builders to src/logic/.
 */

function renderSettingsView() {
  const queue = state.pendingSyncQueue || [];
  const blockingCount = queue.filter(q => q && !q._unsupportedOnBackendVersion).length;
  const unsupportedCount = queue.filter(q => q && q._unsupportedOnBackendVersion).length;
  const backendVer = Number(state.settings && state.settings.backendVersion) || 0;
  const needsScriptUpgrade = state.backendUnsupportedAction || (backendVer > 0 && backendVer < 8);
  const lastSyncStr = state.settings.lastSync
    ? (formatDateTimeIST(state.settings.lastSync) || state.settings.lastSync)
    : 'Not synced yet';
  const sharedEnabled = Boolean(state.settings && state.settings.sharedSessionEnabled);
  const dirtyCount = Number(state.settings && state.settings.sharedSessionDirtyCount) || 0;

  return `
    <div class="max-w-4xl space-y-6">
      <div>
        <h1 class="mt-page-title">Google Sheet Sync &amp; System Settings</h1>
        <p class="mt-subtitle">Connect directly with Google Sheets for free two-way database storage and Shared Live Session caching.</p>
      </div>

      <!-- Shared Live Cross-Device Session Engine -->
      <div class="${sharedEnabled ? 'mt-session-banner' : 'mt-card'} p-6 space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/80 pb-3">
          <div>
            <h2 class="mt-section-title flex items-center gap-2">
              <span class="mt-icon-chip mt-icon-indigo"><i data-lucide="zap" class="w-4 h-4" aria-hidden="true"></i></span>
              <span>Real-Time Shared Session (Fast Cross-Device Cache + Thread Lock)</span>
            </h2>
            <p class="mt-subtitle mt-0.5">Syncs all Mobile &amp; Desktop apps in milliseconds with deferred atomic replay onto Sheets.</p>
          </div>
          <button type="button" id="toggle-shared-session-btn" onclick="toggleSharedSessionMode(${!sharedEnabled})" class="px-4 py-2 text-xs whitespace-nowrap ${
            sharedEnabled ? 'mt-btn-indigo' : 'mt-btn-emerald'
          }">
            ${sharedEnabled ? 'Shared Session: ON' : 'Enable Shared Session'}
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="mt-subtle-box p-3">
            <span class="mt-kpi-label block">Sync Mode</span>
            <span class="font-semibold mt-text-primary mt-0.5 block">${sharedEnabled ? 'Shared Live Session' : 'Direct Sheet Sync'}</span>
          </div>
          <div class="mt-subtle-box p-3">
            <span class="mt-kpi-label block">Session Sequence</span>
            <span class="font-semibold mt-text-primary mt-0.5 block">#${Number(state.settings && state.settings.sharedSessionSeq) || 0}</span>
          </div>
          <div class="mt-subtle-box p-3">
            <span class="mt-kpi-label block">Unflushed Ops</span>
            <span class="font-semibold ${dirtyCount > 0 ? 'mt-text-partial' : 'mt-text-paid'} mt-0.5 block">${dirtyCount} Pending</span>
          </div>
          <div class="mt-subtle-box p-3">
            <span class="mt-kpi-label block">Last Sheet Commit</span>
            <span class="font-semibold mt-text-secondary mt-0.5 block truncate">${state.settings && state.settings.lastSheetFlushAt ? escapeHtml(formatTimeIST(state.settings.lastSheetFlushAt) || state.settings.lastSheetFlushAt) : 'Not committed yet'}</span>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button type="button" id="flush-shared-session-btn" onclick="flushSharedSessionToSheet({ interactive: true })" class="mt-btn-indigo px-3.5 py-2 text-xs">
            <i data-lucide="upload-cloud" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Commit Session to Google Sheet${dirtyCount > 0 ? ` (${dirtyCount})` : ''}</span>
          </button>
          <button type="button" onclick="refreshSharedSessionFromSheet()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Merge Manual Sheet Edits into Session</span>
          </button>
        </div>
      </div>

      <!-- Google Sheet Connection Card -->
      <div class="mt-card p-6 space-y-5">
        <div class="flex items-center justify-between border-b border-slate-200/80 pb-3 flex-wrap gap-2">
          <div>
            <h2 class="mt-section-title flex items-center gap-2">
              <i data-lucide="sheet" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
              <span>Google Apps Script Web App Connection</span>
            </h2>
            <p class="mt-subtitle mt-0.5">
              Connected Sheet:
              <a href="${escapeHtml(state.settings.liveSheetUrl || 'https://docs.google.com/spreadsheets/d/1u9BbW_vLrfQjLHIAyip1OVaI9PT7qIim5NB2po3pXq0/edit')}" target="_blank" rel="noopener noreferrer" class="underline font-semibold mt-text-primary">${escapeHtml(state.settings.liveSheetName || 'Mohana traders (Google Sheet)')}</a>
            </p>
          </div>
          <span id="settings-status-pill">
            ${renderStatusPill(
              state.syncStatus === 'online' ? 'paid' : (state.syncStatus === 'error' || blockingCount > 0 ? 'due' : 'neutral'),
              state.syncStatus === 'online' ? 'Connected' : (blockingCount > 0 ? `Pending Sync (${blockingCount})` : (state.syncStatus === 'error' ? 'Sync Error' : 'Local Cache'))
            )}
          </span>
        </div>

        ${needsScriptUpgrade ? `
          <div class="mt-subtle-box p-3.5 text-xs space-y-1">
            <div class="font-semibold mt-text-primary">Apps Script Update Available (${backendVer ? `Current v${backendVer}` : 'Older deployment'} &rarr; v8)</div>
            <p class="text-[11px] mt-text-secondary">Deploy the latest <code>google-apps-script/Code.gs</code> in Google Apps Script, then click <strong>Fix / Setup Sheet Column Names</strong> below.${unsupportedCount > 0 ? ` (${unsupportedCount} queued item(s) will sync automatically once updated.)` : ''}</p>
          </div>
        ` : ''}

        ${blockingCount > 0 || state.lastSyncError ? `
          <div class="mt-subtle-box p-3.5 text-xs space-y-2">
            <div class="font-semibold flex items-center justify-between gap-2 ${state.lastSyncError ? 'mt-text-due' : 'mt-text-partial'}">
              <span>${blockingCount > 0 ? `${blockingCount} change(s) waiting to sync to Google Sheet` : 'Last Google Sheet sync reported an error'}</span>
              ${queue.length > 0 ? `
                <button type="button" onclick="retryPendingSync()" class="mt-btn-secondary px-2.5 py-1 text-xs">
                  Retry Sync Now
                </button>
              ` : ''}
            </div>
            ${state.lastSyncError ? `<p class="text-[11px] font-mono break-words mt-text-muted">${escapeHtml(state.lastSyncError)}</p>` : ''}
          </div>
        ` : ''}

        <div class="space-y-3">
          <label for="google-sheet-url-input" class="block text-xs font-semibold mt-text-secondary">Google Apps Script Web App URL</label>
          <div class="flex flex-col sm:flex-row gap-2">
            <input type="url" id="google-sheet-url-input" value="${escapeHtml(state.settings.googleSheetUrl || '')}" placeholder="https://script.google.com/macros/s/.../exec" class="mt-input flex-1 px-3.5 py-2 text-xs font-mono">
            <button type="button" onclick="saveAndTestConnection()" class="mt-btn-primary px-4 py-2 text-xs whitespace-nowrap">
              Save &amp; Test Connection
            </button>
          </div>
          <p class="text-xs mt-text-muted">Last synced: ${escapeHtml(lastSyncStr)}.</p>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 border-t border-slate-200/80">
          <button type="button" onclick="syncAllFromSheet()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Pull Latest from Sheet</span>
          </button>
          <button type="button" onclick="pushAllToSheet()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="upload-cloud" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Push All Local Data to Sheet</span>
          </button>
          <button type="button" onclick="setupSheetHeadersInGoogleSheet()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="columns-3" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Fix / Setup Sheet Column Names</span>
          </button>
          <button type="button" onclick="switchTab('suppliers')" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="building" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Suppliers (${(state.suppliers || []).length})</span>
          </button>
        </div>
      </div>

      <!-- Free WhatsApp Messaging & PDF Guide -->
      <div class="mt-card p-6 space-y-3">
        <h3 class="mt-section-title flex items-center gap-2">
          <i data-lucide="message-circle" class="w-4 h-4 mt-text-paid" aria-hidden="true"></i>
          <span>Free ₹0.00 WhatsApp Billing &amp; Due Reminder Workflow</span>
        </h3>
        <ul class="list-disc list-inside space-y-1 text-xs mt-text-secondary">
          <li><strong>Print-Matched PDF &amp; Image Share:</strong> Opening any bill gives you a clean print receipt, explicit PDF download, or direct WhatsApp sharing without unwanted downloads.</li>
          <li><strong>Direct Customer Chat:</strong> Shops with saved mobile numbers open <code>wa.me/91...</code> directly in that shop's chat — zero Meta Business API fees.</li>
          <li><strong>Free Due Reminders Queue:</strong> Use <strong>Shops &rarr; Due Reminders</strong> to step through overdue shops quickly.</li>
        </ul>
      </div>

      <!-- Deployment Guide Box (Collapsible) -->
      <details class="mt-card p-5">
        <summary class="cursor-pointer font-semibold mt-text-primary text-sm flex items-center gap-2 select-none">
          <i data-lucide="help-circle" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
          <span>How to connect or update your Google Sheet script (Setup Steps)</span>
        </summary>
        <ol class="list-decimal list-inside space-y-1.5 text-xs mt-text-secondary mt-3 pt-3 border-t border-slate-200/80">
          <li>Open your converted <strong>native Google Sheet</strong>${state.settings.liveSheetUrl ? `: <a href="${escapeHtml(state.settings.liveSheetUrl)}" target="_blank" rel="noopener noreferrer" class="underline font-medium mt-text-primary">Open Connected Sheet</a>` : ''}.</li>
          <li>Click <strong>Extensions &gt; Apps Script</strong>, paste <code>google-apps-script/Code.gs</code>, and save.</li>
          <li>Deploy as <strong>Web app</strong> (Execute as <strong>Me</strong>, Who has access <strong>Anyone</strong>).</li>
          <li>Paste the <strong>Web app URL</strong> above and click <strong>Save &amp; Test Connection</strong>.</li>
        </ol>
      </details>

      <!-- Local Backup & Export -->
      <div class="mt-card p-6 space-y-4">
        <h3 class="mt-section-title flex items-center gap-2">
          <i data-lucide="database" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
          <span>Local Backup &amp; Data Export</span>
        </h3>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="exportJSONBackup()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="download" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Export Full JSON Backup</span>
          </button>
          <button type="button" onclick="exportSalesCSV()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Export Sales CSV</span>
          </button>
          <button type="button" onclick="exportShopsCSV()" class="mt-btn-secondary px-3 py-2 text-xs">
            <i data-lucide="file-text" class="w-3.5 h-3.5" aria-hidden="true"></i>
            <span>Export Shops Balance CSV</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

async function saveAndTestConnection() {
  const input = document.getElementById('google-sheet-url-input');
  if (!input) return;
  return saveConnectionUrlLogic(input.value);
}

function exportJSONBackup() {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(buildJSONBackupString());
  const dl = document.createElement('a');
  dl.setAttribute('href', dataStr);
  dl.setAttribute('download', `mohan_traders_backup_${new Date().toISOString().slice(0, 10)}.json`);
  dl.click();
}

function exportSalesCSV() {
  downloadCSV(buildSalesCSVString(), 'mohan_traders_sales_log.csv');
}

function exportShopsCSV() {
  downloadCSV(buildShopsCSVString(), 'mohan_traders_shops_dues.csv');
}

function downloadCSV(csv, filename) {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  if (typeof triggerBlobDownload === 'function') {
    const url = triggerBlobDownload(blob, filename);
    if (url) return;
  }
  const dataStr = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  const dl = document.createElement('a');
  dl.setAttribute('href', dataStr);
  dl.setAttribute('download', filename);
  if (typeof dl.click === 'function') dl.click();
}

Object.assign(MTUI, {
  renderSettingsView,
  saveAndTestConnection,
  exportJSONBackup,
  exportSalesCSV,
  exportShopsCSV,
  downloadCSV
});
