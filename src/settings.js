/**
 * MOHANA TRADERS — GOOGLE SHEET SETTINGS, BACKUPS & HARDENED CSV EXPORTS
 * Domain module: Settings view, Apps Script upgrade guidance, JSON backups,
 * and formula-injection-safe CSV reports.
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

  return `
    <div class="max-w-4xl space-y-6">
      <div>
        <h1 class="text-2xl font-bold text-slate-900">Google Sheet Sync &amp; System Settings</h1>
        <p class="text-sm text-slate-500">Connect directly with your Google Sheet for 100% free, two-way automated data storage.</p>
      </div>

      <!-- Shared Live Cross-Device Session Engine -->
      <div class="bg-white p-6 rounded-2xl border border-indigo-200/80 shadow-sm space-y-4">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div class="flex items-center gap-3">
            <div class="p-2.5 bg-indigo-50 text-indigo-600 rounded-xl">
              <i data-lucide="zap" class="w-6 h-6"></i>
            </div>
            <div>
              <h2 class="font-bold text-slate-900 text-base">Real-Time Shared Session (Fast Cross-Device Cache + Thread Lock)</h2>
              <p class="text-xs text-slate-500">Syncs all Mobile &amp; Desktop apps in milliseconds with zero instant Google Sheet writes, using idempotent atomic replay onto Sheets.</p>
            </div>
          </div>
          <button type="button" id="toggle-shared-session-btn" onclick="toggleSharedSessionMode(${!Boolean(state.settings && state.settings.sharedSessionEnabled)})" class="px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap shadow-sm ${
            (state.settings && state.settings.sharedSessionEnabled)
              ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
          }">
            ${(state.settings && state.settings.sharedSessionEnabled) ? 'Shared Session: ON' : 'Enable Shared Session'}
          </button>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span class="block text-[10px] font-semibold text-slate-400 uppercase">Sync Mode</span>
            <span class="font-bold text-slate-900 mt-0.5 block">${(state.settings && state.settings.sharedSessionEnabled) ? 'Shared Live Session' : 'Direct Sheet Sync'}</span>
          </div>
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span class="block text-[10px] font-semibold text-slate-400 uppercase">Session Sequence</span>
            <span class="font-bold text-indigo-700 mt-0.5 block">#${Number(state.settings && state.settings.sharedSessionSeq) || 0}</span>
          </div>
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span class="block text-[10px] font-semibold text-slate-400 uppercase">Unflushed Ops</span>
            <span class="font-bold ${(Number(state.settings && state.settings.sharedSessionDirtyCount) || 0) > 0 ? 'text-amber-700' : 'text-emerald-700'} mt-0.5 block">${Number(state.settings && state.settings.sharedSessionDirtyCount) || 0} Pending</span>
          </div>
          <div class="bg-slate-50 p-3 rounded-xl border border-slate-200">
            <span class="block text-[10px] font-semibold text-slate-400 uppercase">Last Sheet Commit</span>
            <span class="font-bold text-slate-700 mt-0.5 block truncate">${state.settings && state.settings.lastSheetFlushAt ? escapeHtml(formatTimeIST(state.settings.lastSheetFlushAt) || state.settings.lastSheetFlushAt) : 'Not committed yet'}</span>
          </div>
        </div>

        <div class="flex flex-wrap gap-2">
          <button type="button" id="flush-shared-session-btn" onclick="flushSharedSessionToSheet({ interactive: true })" class="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg text-xs shadow-sm transition">
            <i data-lucide="upload-cloud" class="w-3.5 h-3.5"></i>
            <span>Commit Session to Google Sheet${(Number(state.settings && state.settings.sharedSessionDirtyCount) || 0) > 0 ? ` (${Number(state.settings.sharedSessionDirtyCount)})` : ''}</span>
          </button>
          <button type="button" onclick="refreshSharedSessionFromSheet()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs transition">
            <i data-lucide="refresh-cw" class="w-3.5 h-3.5"></i>
            <span>Merge Manual Sheet Edits into Session</span>
          </button>
        </div>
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
              : state.syncStatus === 'error' || blockingCount > 0
                ? 'bg-rose-100 text-rose-800'
                : 'bg-slate-100 text-slate-700'
          }">
            ${
              state.syncStatus === 'online'
                ? 'Connected'
                : blockingCount > 0
                  ? `Pending Sync (${blockingCount})`
                  : state.syncStatus === 'error'
                    ? 'Sync Error'
                    : 'Offline / Local Cache'
            }
          </span>
        </div>

        ${needsScriptUpgrade ? `
          <div class="p-3.5 rounded-xl border bg-blue-50 border-blue-200 text-blue-900 text-xs space-y-1">
            <div class="font-bold">Apps Script Update Available (${backendVer ? `Current v${backendVer}` : 'Older deployment'} &rarr; v8)</div>
            <p class="text-[11px] text-blue-800">Deploy the latest <code>google-apps-script/Code.gs</code> as a New Version in Google Apps Script, then click <strong>Fix / Setup Sheet Column Names</strong> below to activate server-side Shop IDs, Landmark updates, Payment Log sync, and LockService write protection.${unsupportedCount > 0 ? ` (${unsupportedCount} queued item(s) will sync automatically once updated.)` : ''}</p>
          </div>
        ` : ''}

        ${blockingCount > 0 || state.lastSyncError ? `
          <div class="p-3.5 rounded-xl border ${state.lastSyncError ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-amber-50 border-amber-200 text-amber-800'} text-xs space-y-2">
            <div class="font-bold flex items-center justify-between gap-2">
              <span>${blockingCount > 0 ? `${blockingCount} change(s) waiting to sync to Google Sheet` : 'Last Google Sheet sync reported an error'}</span>
              ${queue.length > 0 ? `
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
              Save &amp; Test Connection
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
          <button type="button" onclick="switchTab('suppliers')" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="building" class="w-3.5 h-3.5"></i>
            <span>Suppliers (${(state.suppliers || []).length})</span>
          </button>
        </div>
      </div>

      <!-- Free WhatsApp Messaging & PDF Guide -->
      <div class="bg-emerald-50/60 p-6 rounded-2xl border border-emerald-200/80 space-y-3">
        <h3 class="font-bold text-slate-900 text-sm flex items-center gap-2">
          <i data-lucide="message-circle" class="w-4 h-4 text-emerald-600"></i>
          <span>Free ₹0.00 WhatsApp PDF Billing &amp; Due Reminder Workflow</span>
        </h3>
        <ul class="list-disc list-inside space-y-1 text-xs text-slate-700">
          <li><strong>1-Tap Print-Matched PDF:</strong> Opening any receipt lets you send the formatted thermal PDF directly to WhatsApp on Mobile (Web Share) or save + open customer chat on Desktop.</li>
          <li><strong>Direct Customer Chat:</strong> Shops with saved mobile numbers open <code>wa.me/91...</code> directly in that shop's chat — zero Meta Business API template fees.</li>
          <li><strong>Free Due Reminders Queue:</strong> Use <strong>Shops &rarr; Due Reminders</strong> to step through all overdue shops in seconds without paid messaging APIs.</li>
        </ul>
      </div>

      <!-- Deployment Guide Box (Collapsible) -->
      <details class="bg-slate-50 p-5 rounded-2xl border border-slate-200/80">
        <summary class="cursor-pointer font-bold text-slate-900 text-sm flex items-center gap-2 select-none">
          <i data-lucide="help-circle" class="w-4 h-4 text-blue-600"></i>
          <span>How to connect or update your Google Sheet script (Setup Steps)</span>
        </summary>
        <ol class="list-decimal list-inside space-y-1.5 text-xs text-slate-600 mt-3 pt-3 border-t border-slate-200/70">
          <li>Open your converted <strong>native Google Sheet</strong> (not the raw <code>Mohana traders.xlsx</code> file — Apps Script only updates the Google Sheet copy it is attached to${state.settings.liveSheetUrl ? `: <a href="${escapeHtml(state.settings.liveSheetUrl)}" target="_blank" rel="noopener noreferrer" class="text-blue-600 underline font-medium">Open Connected Sheet</a>` : ''}).</li>
          <li>Click <strong>Extensions &gt; Apps Script</strong> in the top menu.</li>
          <li>Delete any existing code and copy-paste the code from <code>google-apps-script/Code.gs</code> and press <strong>Save</strong>.</li>
          <li>If already deployed before: click <strong>Deploy &gt; Manage deployments &gt; Edit (pencil) &gt; Version: New version &gt; Deploy</strong> (keeps your existing URL).</li>
          <li>For a fresh setup: click <strong>Deploy &gt; New deployment</strong>, type <strong>Web app</strong>, Execute as <strong>Me</strong>, Who has access <strong>Anyone</strong>.</li>
          <li>Copy the <strong>Web app URL</strong> (ends in <code>/exec</code>), paste it above, and click <strong>Save &amp; Test Connection</strong>!</li>
        </ol>
      </details>

      <!-- Local Backup & Export -->
      <div class="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
        <h3 class="font-bold text-slate-900 text-sm flex items-center gap-2">
          <i data-lucide="database" class="w-4 h-4 text-purple-600"></i>
          <span>Local Backup &amp; Data Export</span>
        </h3>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="exportJSONBackup()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="download" class="w-3.5 h-3.5"></i>
            <span>Export Full JSON Backup</span>
          </button>
          <button type="button" onclick="exportSalesCSV()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="file-spreadsheet" class="w-3.5 h-3.5"></i>
            <span>Export Sales CSV</span>
          </button>
          <button type="button" onclick="exportShopsCSV()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 text-slate-700 font-semibold rounded-lg text-xs hover:bg-slate-200 transition">
            <i data-lucide="file-text" class="w-3.5 h-3.5"></i>
            <span>Export Shops Balance CSV</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function exportJSONBackup() {
  const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(state, null, 2));
  const dl = document.createElement('a');
  dl.setAttribute('href', dataStr);
  dl.setAttribute('download', `mohan_traders_backup_${new Date().toISOString().slice(0, 10)}.json`);
  dl.click();
}

function exportSalesCSV() {
  const rows = getConsolidatedSalesLogRows();
  let csv = 'Date,ID,Shop,Area,Product Name,Quantity Purchased,Remaining in Stock,Total,Amount Paid,Balance,Cash Type,Shop ID,Net Payable\n';
  rows.forEach(r => {
    csv += [
      sanitizeCsvCell(formatDateTimeIST(r.date) || r.date),
      sanitizeCsvCell(r.id),
      sanitizeCsvCell(r.shopName),
      sanitizeCsvCell(r.area),
      sanitizeCsvCell(r.productName),
      sanitizeCsvCell(r.qty),
      sanitizeCsvCell(r.remainingStock),
      sanitizeCsvCell(r.total),
      sanitizeCsvCell(r.amountPaid),
      sanitizeCsvCell(r.balance),
      sanitizeCsvCell(r.cashType || 'Cash'),
      sanitizeCsvCell(r.shopKey || ''),
      sanitizeCsvCell(r.netPayable !== undefined ? r.netPayable : '')
    ].join(',') + '\n';
  });
  downloadCSV(csv, 'mohan_traders_sales_log.csv');
}

function exportShopsCSV() {
  let csv = 'Sl,Shop Name,Route,Phone,Outstanding Balance (INR),Landmark,Shop ID\n';
  state.shops.forEach((s, idx) => {
    csv += [
      sanitizeCsvCell(s.slNo || idx + 1),
      sanitizeCsvCell(s.name || ''),
      sanitizeCsvCell(s.area || ''),
      sanitizeCsvCell(s.phone || ''),
      sanitizeCsvCell(s.previousBalance || 0),
      sanitizeCsvCell(s.landmark || ''),
      sanitizeCsvCell(s.shopKey || '')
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
