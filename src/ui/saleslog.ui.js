/**
 * MOHANA TRADERS — EDITORIAL 12-COLUMN SALES LOG VIEW
 * Sticky headers, tabular numbers, route filters, instant search, and status micro-pills.
 */

function renderSalesLogTableHtml(filteredRows) {
  if (!filteredRows || filteredRows.length === 0) {
    return `
      <div class="p-6">
        ${renderEmptyState(
          'No matching sales log records.',
          'Complete a delivery bill in Route POS or click Refresh to load history from Google Sheets.'
        )}
      </div>
    `;
  }
  return `
    <div class="table-wrapper sales-log-wrapper border-0 rounded-none shadow-none" tabindex="0" role="region" aria-label="Detailed 12-column Sales Log">
      <table id="sales-log-table">
        <caption class="visually-hidden">Detailed 12-column Sales Log</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">ID</th>
            <th scope="col">Shop</th>
            <th scope="col">Area</th>
            <th scope="col">Product Name</th>
            <th scope="col" class="text-right">Quantity Purchased</th>
            <th scope="col" class="text-right">Remaining in Stock</th>
            <th scope="col" class="text-right">Total (₹)</th>
            <th scope="col" class="text-right">Net Payable (₹)</th>
            <th scope="col" class="text-right">Amount Paid (₹)</th>
            <th scope="col" class="text-right">Balance (₹)</th>
            <th scope="col">Cash Type</th>
          </tr>
        </thead>
        <tbody>
          ${filteredRows.map(r => {
            const rShop = resolveMatchingShop(r.shopName, r.area, r.shopKey);
            const rLandmark = (rShop && rShop.landmark) || '';
            const hasExplicitNet = r.netPayable !== '' && r.netPayable !== undefined && r.netPayable !== null;
            const netLabel = hasExplicitNet
              ? ((Number(r.netPayable) > 0 || Number(r.total) === 0) ? `₹${formatCurrency(r.netPayable)}` : '—')
              : ((Number(r.amountPaid) > 0 || Number(r.balance) > 0) ? `₹${formatCurrency(r.total)}` : '—');
            const modeStr = r.cashType || 'Cash';
            const modeVariant = modeStr === 'Credit' ? 'due' : (Number(r.balance) > 0 ? 'partial' : 'paid');
            return `
            <tr>
              <td class="text-xs mt-text-muted whitespace-nowrap">${escapeHtml(formatDateTimeIST(r.date) || r.date || '')}</td>
              <td class="font-mono text-xs font-semibold mt-text-primary whitespace-nowrap">${escapeHtml(r.id)}</td>
              <th scope="row" class="font-semibold mt-text-primary">
                <div>${escapeHtml(r.shopName)}</div>
                ${rLandmark ? `<div class="text-[11px] font-normal mt-text-muted">${escapeHtml(rLandmark)}</div>` : ''}
              </th>
              <td>${renderStatusPill('neutral', r.area)}</td>
              <td class="font-medium mt-text-primary">${escapeHtml(r.productName)}</td>
              <td class="text-right font-semibold mt-text-primary">${r.qty}</td>
              <td class="text-right mt-text-secondary">${r.remainingStock === '' ? '—' : escapeHtml(r.remainingStock)}</td>
              <td class="text-right font-semibold mt-text-primary">₹${formatCurrency(r.total)}</td>
              <td class="text-right font-medium mt-text-secondary">${netLabel}</td>
              <td class="text-right font-semibold mt-text-paid">₹${formatCurrency(r.amountPaid)}</td>
              <td class="text-right font-semibold ${(Number(r.balance) || 0) > 0 ? 'mt-text-due' : 'mt-text-muted'}">₹${formatCurrency(r.balance)}</td>
              <td>${renderStatusPill(modeVariant, modeStr)}</td>
            </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function renderSalesLogView() {
  const route = state.salesLogRoute || 'All';
  const filteredRows = getFilteredSalesLogRows();

  const totalQty = filteredRows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const totalAmount = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.total) || 0), 0));
  const totalPaid = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.amountPaid) || 0), 0));
  const totalBalance = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.balance) || 0), 0));

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="mt-page-title">Sales Log</h1>
          <p class="mt-subtitle">Itemized delivery log synchronized with Google Sheets, latest entries first (IST).</p>
        </div>
        <div class="flex flex-wrap gap-2">
          <button type="button" onclick="exportSalesCSV()" class="mt-btn-secondary px-3.5 py-2 text-xs">
            <i data-lucide="download" class="w-4 h-4" aria-hidden="true"></i>
            <span>Export CSV</span>
          </button>
          <button type="button" onclick="syncAllFromSheet()" class="mt-btn-primary px-4 py-2 text-xs">
            <i data-lucide="refresh-cw" class="w-4 h-4" aria-hidden="true"></i>
            <span>Refresh Sheet</span>
          </button>
        </div>
      </div>

      <!-- Summary KPI Strip (2-per-row Mobile, 4-per-row Desktop) -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Logged Entries</span>
            <span class="mt-icon-chip mt-icon-purple"><i data-lucide="list" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val">${filteredRows.length}</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Total Units</span>
            <span class="mt-icon-chip mt-icon-blue"><i data-lucide="package" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val mt-text-brand">${totalQty}</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Total Sales / Paid</span>
            <span class="mt-icon-chip mt-icon-emerald"><i data-lucide="check-circle" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val text-base sm:text-xl mt-text-paid">₹${formatCurrency(totalAmount)} / ₹${formatCurrency(totalPaid)}</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Balance Due</span>
            <span class="mt-icon-chip mt-icon-amber"><i data-lucide="wallet" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val ${totalBalance > 0 ? 'mt-text-due' : ''}">₹${formatCurrency(totalBalance)}</div>
        </div>
      </div>

      <!-- Filter Bar & Table Shell -->
      <div class="mt-card overflow-hidden">
        <div class="p-4 border-b border-black/[0.08] flex flex-col sm:flex-row gap-3 justify-between items-stretch sm:items-center">
          <div class="mt-segmented overflow-x-auto">
            ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
              <button type="button" data-active="${route === r}" onclick="setSalesLogRoute('${safeJsArg(r)}')" class="mt-seg-btn">
                ${escapeHtml(r)}
              </button>
            `).join('')}
          </div>
          <div class="relative w-full sm:w-72 flex items-center">
            <i data-lucide="search" class="w-4 h-4 mt-text-muted absolute left-3 pointer-events-none" aria-hidden="true"></i>
            <input type="text" id="sales-log-search-input" value="${escapeHtml(state.salesLogQuery || '')}" oninput="filterSalesLog(this.value)" placeholder="Search shop, ID, product... (/)" aria-label="Search Sales Log" class="mt-input pl-9 pr-8 py-2 text-xs w-full">
            ${state.salesLogQuery ? `
              <button type="button" onclick="filterSalesLog('')" aria-label="Clear search" class="absolute right-2 mt-text-muted hover:opacity-80 text-xs font-bold p-1">&times;</button>
            ` : ''}
          </div>
        </div>

        <div id="sales-log-table-wrap">
          ${renderSalesLogTableHtml(filteredRows)}
        </div>
      </div>
    </div>
  `;
}

function setSalesLogRoute(route) {
  state.salesLogRoute = route;
  renderCurrentTab();
}

function filterSalesLog(val) {
  state.salesLogQuery = val || '';
  const input = document.getElementById('sales-log-search-input');
  if (input && input.value !== state.salesLogQuery) input.value = state.salesLogQuery;
  const wrap = document.getElementById('sales-log-table-wrap');
  if (wrap) {
    wrap.innerHTML = renderSalesLogTableHtml(getFilteredSalesLogRows());
  } else {
    renderCurrentTab();
  }
}

Object.assign(MTUI, {
  renderSalesLogTableHtml,
  renderSalesLogView,
  setSalesLogRoute,
  filterSalesLog
});
