/**
 * MOHANA TRADERS — EDITORIAL OVERVIEW DASHBOARD VIEW
 * Quiet monochrome-first KPI strip, compact route ledger bar, and Home Bills workspace.
 */

function setHomeBillsView(view) {
  state.homeBillsView = view === 'recent' ? 'recent' : 'daily';
  saveToStorage();
  renderCurrentTab();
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
  if (nextIdx === -1) return;

  e.preventDefault();
  const nextTab = tabs[nextIdx];
  const view = nextTab.id === 'tab-bills-recent' ? 'recent' : 'daily';
  setHomeBillsView(view);
  const refreshedTab = document.getElementById(nextTab.id);
  if (refreshedTab) refreshedTab.focus();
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

  const dailyCount = getDailyFreshBills().length;
  const totalMergedCount = getMergedBills({ respectRecentReset: true }).length;

  dialog.innerHTML = `
    <div class="mt-modal-panel p-6 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 id="fresh-dialog-title" class="text-base font-semibold mt-text-primary">Start a Fresh Bills List</h3>
          <p class="text-xs mt-text-secondary mt-0.5">Choose what to refresh without losing Google Sheet history.</p>
        </div>
        <button type="button" onclick="closeFreshListDialog()" aria-label="Close dialog" class="mt-btn-secondary p-1.5">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>
      </div>

      <div class="space-y-2.5 text-xs">
        <button type="button" onclick="confirmMakeFreshDailyList(); closeFreshListDialog();" class="w-full text-left p-3.5 mt-card hover:bg-black/[0.02] transition space-y-1">
          <div class="font-semibold mt-text-primary flex items-center justify-between gap-2">
            <span>Start Fresh Daily List (Recommended)</span>
            ${renderStatusPill('paid', 'Keeps Sheet Log')}
          </div>
          <p class="mt-text-secondary">Clears the ${dailyCount} bill(s) currently shown in Fresh List (Daily) so new deliveries start cleanly. Older bills remain in Recent List &amp; Sales Log.</p>
        </button>

        <button type="button" onclick="confirmClearAllBillsHistory(); closeFreshListDialog();" class="w-full text-left p-3.5 mt-card hover:bg-black/[0.02] transition space-y-1">
          <div class="font-semibold mt-text-due flex items-center justify-between gap-2">
            <span>Clear Fresh &amp; Recent Bills View (${totalMergedCount})</span>
            ${renderStatusPill('due', 'Device Reset')}
          </div>
          <p class="mt-text-secondary">Resets both Daily Fresh List and Recent List on this device cleanly for a brand-new cycle (Google Sheet Sales Log rows stay intact).</p>
        </button>
      </div>

      <div class="pt-1 flex justify-end">
        <button type="button" onclick="closeFreshListDialog()" autofocus class="mt-btn-secondary px-4 py-2 text-xs">
          Cancel
        </button>
      </div>
    </div>
  `;

  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', 'true');
  }
}

function closeFreshListDialog() {
  const dialog = document.getElementById('fresh-list-dialog');
  if (dialog && dialog.open && typeof dialog.close === 'function') {
    dialog.close('cancel');
  } else if (dialog) {
    dialog.removeAttribute('open');
  }
}

function renderOverviewView() {
  const m = getOverviewSummaryMetrics();
  const dueShopsCount = (state.shops || []).filter(s => roundMoney(s.previousBalance) > 0).length;

  const sharedEnabled = typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled();
  const dirtyCount = Number(state.settings && state.settings.sharedSessionDirtyCount) || 0;

  return `
    <div class="space-y-5 sm:space-y-6">
      <!-- Vibrant Field-Ready Hero Banner -->
      <div class="mt-hero-banner p-4 sm:p-6 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div class="space-y-1.5 min-w-0 flex-1">
          <div class="flex flex-wrap items-center gap-2">
            <span class="mt-hero-badge">Wholesale Route Operations</span>
            <span class="text-xs opacity-80">${escapeHtml(formatDateIST(m.syncedNow))} &bull; ${state.shops.length} shops &bull; ${state.products.length} items</span>
          </div>
          <h1 class="text-xl sm:text-2xl md:text-3xl font-bold tracking-tight">Mohana Traders Dashboard</h1>
          <p class="text-xs sm:text-sm opacity-85">Daily route billing, cash collections, and pending dues across Tollgate, Samayapuram &amp; Manachanallur.</p>
        </div>

        <div class="grid grid-cols-2 sm:flex sm:flex-wrap lg:flex-nowrap items-center gap-2 w-full md:w-auto shrink-0">
          <button type="button" onclick="openQuickSale()" class="mt-btn-emerald px-3.5 py-2.5 text-xs sm:text-sm whitespace-nowrap">
            <i data-lucide="plus-circle" class="w-4 h-4" aria-hidden="true"></i>
            <span>New Bill</span>
          </button>
          <button type="button" onclick="switchTab('daily-goods')" class="mt-hero-btn-glass px-3 py-2.5 text-xs sm:text-sm whitespace-nowrap">
            <i data-lucide="truck" class="w-4 h-4" aria-hidden="true"></i>
            <span>Daily Goods</span>
          </button>
          <button type="button" onclick="openDueRemindersModal()" class="mt-hero-btn-glass px-3 py-2.5 text-xs sm:text-sm whitespace-nowrap">
            <i data-lucide="message-circle" class="w-4 h-4" aria-hidden="true"></i>
            <span>Reminders (${dueShopsCount})</span>
          </button>
          <button type="button" onclick="switchTab('suppliers')" class="mt-hero-btn-glass px-3 py-2.5 text-xs sm:text-sm whitespace-nowrap">
            <i data-lucide="building" class="w-4 h-4" aria-hidden="true"></i>
            <span>Suppliers</span>
          </button>
        </div>
      </div>

      ${sharedEnabled ? `
        <div class="mt-session-banner px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2.5 text-xs">
            <span class="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-sync shrink-0"></span>
            <div>
              <span class="font-bold mt-text-indigo">Real-Time Shared Session Active (Seq #${Number(state.settings && state.settings.sharedSessionSeq) || 0})</span>
              <span class="mt-text-secondary block sm:inline sm:ml-2">
                ${dirtyCount > 0
                  ? `${dirtyCount} update(s) synced across devices — queued for batch Google Sheet commit.`
                  : 'All devices synchronized • Google Sheet up-to-date.'}
              </span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="flushSharedSessionToSheet({ interactive: true })" class="mt-btn-indigo px-3 py-1.5 text-xs whitespace-nowrap">
              Commit to Sheet${dirtyCount > 0 ? ` (${dirtyCount})` : ''}
            </button>
            <button type="button" onclick="switchTab('settings')" class="mt-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap">
              Session Settings
            </button>
          </div>
        </div>
      ` : ''}

      <!-- Compact 2-Per-Row Mobile / 4-Per-Row Desktop KPI Cards -->
      <div id="overview-kpi-grid" class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Today's Sales</span>
            <span class="mt-icon-chip mt-icon-blue">
              <i data-lucide="trending-up" class="w-4 h-4" aria-hidden="true"></i>
            </span>
          </div>
          <div class="mt-kpi-val">₹${formatCurrency(m.todayRevenue)}</div>
          <div class="flex items-center justify-between gap-1">
            <p class="text-[11px] sm:text-xs mt-text-muted truncate">${m.todaySalesList.length} orders delivered</p>
            <span class="hidden sm:inline-flex">${renderStatusPill('paid', `${m.todaySalesList.length} bills`)}</span>
          </div>
        </div>

        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Cash Collected</span>
            <span class="mt-icon-chip mt-icon-emerald">
              <i data-lucide="check-circle-2" class="w-4 h-4" aria-hidden="true"></i>
            </span>
          </div>
          <div class="mt-kpi-val mt-text-paid">₹${formatCurrency(m.todayCash)}</div>
          <p class="text-[11px] sm:text-xs mt-text-muted truncate">
            ${m.todayDueCollected > 0 ? `Bills + ₹${formatCurrency(m.todayDueCollected)} dues` : 'Paid in cash / UPI'}
          </p>
        </div>

        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Total Customer Dues</span>
            <span class="mt-icon-chip mt-icon-amber">
              <i data-lucide="wallet" class="w-4 h-4" aria-hidden="true"></i>
            </span>
          </div>
          <div class="mt-kpi-val mt-text-partial">₹${formatCurrency(m.todayOutstanding)}</div>
          <p class="text-[11px] sm:text-xs mt-text-muted truncate">Today's pending balance</p>
        </div>

        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Active Shops</span>
            <span class="mt-icon-chip mt-icon-purple">
              <i data-lucide="store" class="w-4 h-4" aria-hidden="true"></i>
            </span>
          </div>
          <div class="mt-kpi-val mt-text-indigo">${state.shops.length}</div>
          <p class="text-[11px] sm:text-xs mt-text-muted truncate">${dueShopsCount} due &bull; 3 Routes</p>
        </div>
      </div>

      <!-- Route Breakdown Table Bar -->
      <div class="mt-card overflow-hidden">
        <div class="px-4 sm:px-5 py-3.5 border-b border-black/[0.08] flex flex-wrap justify-between items-center gap-2">
          <h2 class="mt-section-title flex items-center gap-2">
            <i data-lucide="map-pin" class="w-4 h-4 mt-text-brand" aria-hidden="true"></i>
            <span>Route Performance</span>
          </h2>
          <button type="button" onclick="switchTab('shops')" class="mt-btn-tint-blue px-3 py-1.5 text-xs">
            View Full Shops Ledger
          </button>
        </div>
        <div class="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-black/[0.08]">
          ${['Tollgate', 'Samayapuram', 'Manachanallur'].map(route => {
            const st = m.routeStats[route];
            const routeDue = st.balance > 0;
            return `
              <button type="button" onclick="filterRouteAndOpenShops('${safeJsArg(route)}')" class="p-3.5 sm:p-5 text-left hover:bg-blue-50/40 transition space-y-2 w-full">
                <div class="flex items-center justify-between gap-2">
                  <span class="font-semibold text-sm mt-text-primary">${escapeHtml(route)}</span>
                  ${renderStatusPill(routeDue ? 'partial' : 'paid', `${st.count} shops`)}
                </div>
                <div class="flex items-baseline justify-between gap-2 text-xs">
                  <span class="mt-text-muted">Today's Sales</span>
                  <span class="font-semibold mt-text-brand tabular-nums">₹${formatCurrency(st.sales)}</span>
                </div>
                <div class="flex items-baseline justify-between gap-2 text-xs">
                  <span class="mt-text-muted">Today's Unpaid</span>
                  <span class="font-semibold tabular-nums ${routeDue ? 'mt-text-partial' : 'mt-text-paid'}">₹${formatCurrency(st.balance)}</span>
                </div>
              </button>
            `;
          }).join('')}
        </div>
      </div>

      <!-- Daily Bills / Recent Delivery Bills Table -->
      <div class="mt-card overflow-hidden">
        <div class="px-5 py-4 border-b border-black/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h2 id="home-bills-heading" class="mt-section-title">
              ${m.activeBillsView === 'daily' ? 'Daily Bills (Fresh List)' : 'Recent Delivery Bills'}
            </h2>
            <p class="mt-subtitle mt-0.5">
              ${m.activeBillsView === 'daily'
                ? (m.resetTimeLabel
                    ? `Fresh daily list started at ${escapeHtml(m.resetTimeLabel)} • ${m.dailyBills.length} bills (₹${formatCurrency(m.displayedTotal)})`
                    : `Today's daily bills (${escapeHtml(formatDateIST(m.syncedNow))}) • ${m.dailyBills.length} bills (₹${formatCurrency(m.displayedTotal)})`)
                : `Showing latest ${m.displayedBills.length} of ${m.recentTotalCount} recorded bills (₹${formatCurrency(m.displayedTotal)})`}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="bills-tablist" role="tablist" aria-label="Bills list view">
              <button type="button" role="tab" id="tab-bills-daily" class="bills-tab" aria-selected="${m.activeBillsView === 'daily'}" tabindex="${m.activeBillsView === 'daily' ? '0' : '-1'}" onclick="setHomeBillsView('daily')" onkeydown="handleBillsTabKeydown(event)">
                <span>Fresh List (Daily)</span>
                <span class="mt-pill mt-pill-neutral">${m.dailyBills.length}</span>
              </button>
              <button type="button" role="tab" id="tab-bills-recent" class="bills-tab" aria-selected="${m.activeBillsView === 'recent'}" tabindex="${m.activeBillsView === 'recent' ? '0' : '-1'}" onclick="setHomeBillsView('recent')" onkeydown="handleBillsTabKeydown(event)">
                <span>Recent List</span>
                <span class="mt-pill mt-pill-neutral">${m.recentBills.length}</span>
              </button>
            </div>

            ${m.activeBillsView === 'daily' && m.earlierTodayCount > 0 ? `
              <button type="button" onclick="restoreTodayBillsInFreshList()" class="mt-btn-secondary px-3 py-1.5 text-xs">
                Show All Today (${m.earlierTodayCount + m.dailyBills.length})
              </button>
            ` : ''}

            <button type="button" onclick="openFreshListDialog()" class="mt-btn-secondary px-3 py-1.5 text-xs">
              Make Fresh List
            </button>
            <button type="button" onclick="switchTab('sales-log')" class="mt-btn-secondary px-3 py-1.5 text-xs">
              Full Sales Log &rarr;
            </button>
          </div>
        </div>

        ${m.displayedBills.length === 0 ? `
          <div class="p-6">
            ${renderEmptyState(
              m.activeBillsView === 'daily'
                ? (m.earlierTodayCount > 0 ? 'Fresh Daily List is ready for new bills.' : 'No delivery bills recorded today yet.')
                : 'No bills found in recent history.',
              m.activeBillsView === 'daily'
                ? 'Create a new bill in Route POS or switch to Recent List to view past transactions.'
                : 'Completed bills appear here automatically once synced or saved locally.',
              `<div class="flex flex-wrap justify-center gap-2">
                <button type="button" onclick="openQuickSale()" class="mt-btn-primary px-4 py-2 text-xs">Start Delivery Bill</button>
                ${m.activeBillsView === 'daily' && m.earlierTodayCount > 0 ? `
                  <button type="button" onclick="restoreTodayBillsInFreshList()" class="mt-btn-secondary px-4 py-2 text-xs">Restore Today's Bills (${m.earlierTodayCount})</button>
                ` : ''}
                ${m.recentTotalCount > 0 && m.activeBillsView === 'daily' ? `
                  <button type="button" onclick="setHomeBillsView('recent')" class="mt-btn-secondary px-4 py-2 text-xs">View Recent List (${m.recentBills.length})</button>
                ` : ''}
              </div>`
            )}
          </div>
        ` : `
          <div class="table-wrapper bills-table-wrapper border-0 rounded-none shadow-none" tabindex="0" role="region" aria-labelledby="home-bills-heading">
            <table id="home-bills-table">
              <thead>
                <tr>
                  <th scope="col">Shop Name</th>
                  <th scope="col">Date &amp; Time</th>
                  <th scope="col">Route</th>
                  <th scope="col">Items</th>
                  <th scope="col" class="text-right">Total (₹)</th>
                  <th scope="col" class="text-right">Net Payable (₹)</th>
                  <th scope="col" class="text-right">Paid (₹)</th>
                  <th scope="col" class="text-right">Balance Left (₹)</th>
                  <th scope="col" class="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                ${m.displayedBills.map(sale => {
                  const bShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
                  const bLandmark = sale.landmark || (bShop && bShop.landmark) || '';
                  const prodTotal = getBillProductSales(sale);
                  const netTotal = roundMoney(sale.totalAmount);
                  const remBal = roundMoney(sale.remainingBalance);
                  const dt = parseFlexibleDate(sale.date);
                  const dtLabel = dt ? formatShortDateTimeIST(dt) : String(sale.displayDate || sale.date || '');
                  const statusVariant = remBal > 0 ? (Number(sale.amountPaid) > 0 ? 'partial' : 'due') : 'paid';
                  const statusLabel = remBal > 0 ? `₹${formatCurrency(remBal)}` : 'Paid';
                  return `
                  <tr>
                    <th scope="row" class="font-semibold mt-text-primary">
                      <div>${escapeHtml(sale.shopName)}</div>
                      ${bLandmark ? `<div class="text-[11px] font-normal mt-text-muted">${escapeHtml(bLandmark)}</div>` : ''}
                    </th>
                    <td class="mt-text-muted text-xs whitespace-nowrap">${escapeHtml(dtLabel)}</td>
                    <td>${renderStatusPill('neutral', sale.area || 'Tollgate')}</td>
                    <td class="text-xs mt-text-secondary">${sale.items ? sale.items.length : 0} items</td>
                    <td class="text-right font-semibold mt-text-primary">₹${formatCurrency(prodTotal)}</td>
                    <td class="text-right font-medium mt-text-secondary">₹${formatCurrency(netTotal)}</td>
                    <td class="text-right font-semibold mt-text-paid">₹${formatCurrency(sale.amountPaid)}</td>
                    <td class="text-right">
                      ${renderStatusPill(statusVariant, statusLabel)}
                    </td>
                    <td>
                      <div class="flex items-center justify-end gap-1">
                        <button type="button" onclick="viewReceipt('${safeJsArg(sale.id)}')" title="Print/View Bill" aria-label="Print bill for ${escapeHtml(sale.shopName)}" class="mt-btn-tint-blue p-2">
                          ${UI_ICONS.printer}
                        </button>
                        <button type="button" onclick="shareViaWhatsApp('${safeJsArg(sale.id)}')" title="Share WhatsApp Bill" aria-label="Share WhatsApp bill for ${escapeHtml(sale.shopName)}" class="mt-btn-tint-emerald p-2">
                          ${UI_ICONS.share}
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </div>
    </div>
  `;
}

Object.assign(MTUI, {
  setHomeBillsView,
  handleBillsTabKeydown,
  openFreshListDialog,
  closeFreshListDialog,
  renderOverviewView
});
