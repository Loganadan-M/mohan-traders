/**
 * MOHANA TRADERS — DASHBOARD OVERVIEW, BILL RECONCILIATION & SALES LOG
 * Domain module: Merging Sheet + local bills across devices, accurate Cash Collected
 * (including Pay Dues collections), Fresh/Recent bill dialogs, and 12-Col Sales Log.
 */

function inferProductRateByName(productName, fallbackQty, fallbackLineTotal) {
  const norm = normalizeProductName(productName);
  const prod = (state.products || []).find(p => normalizeProductName(p.name) === norm);
  if (prod && Number(prod.rate) > 0) return Number(prod.rate);
  const dt = (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === norm);
  if (dt && Number(dt.rate) > 0) return Number(dt.rate);
  const q = Number(fallbackQty) || 0;
  return q > 0 ? roundMoney((Number(fallbackLineTotal) || 0) / q) : 0;
}

function getBillProductSales(sale) {
  if (!sale) return 0;
  if (sale.subtotal !== undefined && sale.subtotal !== null) return roundMoney(sale.subtotal);
  return roundMoney(sale.totalAmount);
}

function getHiddenBillIdSet() {
  return new Set(
    (state.settings && Array.isArray(state.settings.hiddenBillIds) ? state.settings.hiddenBillIds : [])
      .filter(Boolean)
      .map(id => String(id).trim())
  );
}

function getDeletedBillIdSet() {
  return new Set(
    (state.settings && Array.isArray(state.settings.deletedBillIds) ? state.settings.deletedBillIds : [])
      .filter(Boolean)
      .map(id => String(id).trim())
  );
}

function isGlobalClearActive() {
  const gAt = state.settings && state.settings.globalDashboardClearedAt;
  if (!gAt) return false;
  return state.settings.localRestoreAfterGlobalAt !== gAt;
}

function getDashboardClearScope() {
  const hasLocal = Boolean(state.settings && state.settings.dashboardClearedAt);
  const hasGlobal = isGlobalClearActive();
  if (hasLocal && hasGlobal) return 'both';
  if (hasGlobal) return 'all';
  if (hasLocal) return 'local';
  return null;
}

function isDashboardCleared() {
  return Boolean(getDashboardClearScope());
}

function getEffectiveDashboardRules() {
  const rules = [];
  if (state.settings && state.settings.dashboardClearedAt) {
    const lDt = parseFlexibleDate(state.settings.dashboardClearedAt);
    rules.push({
      clearSec: lDt ? Math.floor(lDt.getTime() / 1000) : 0,
      clearedBillIds: new Set(Array.isArray(state.settings.dashboardClearedBillIds) ? state.settings.dashboardClearedBillIds.map(x => String(x).trim()) : []),
      clearedPaymentIds: new Set(Array.isArray(state.settings.dashboardClearedPaymentIds) ? state.settings.dashboardClearedPaymentIds.map(x => String(x).trim()) : [])
    });
  }
  if (isGlobalClearActive()) {
    const gDt = parseFlexibleDate(state.settings.globalDashboardClearedAt);
    rules.push({
      clearSec: gDt ? Math.floor(gDt.getTime() / 1000) : 0,
      clearedBillIds: new Set(Array.isArray(state.settings.globalDashboardClearedBillIds) ? state.settings.globalDashboardClearedBillIds.map(x => String(x).trim()) : []),
      clearedPaymentIds: new Set(Array.isArray(state.settings.globalDashboardClearedPaymentIds) ? state.settings.globalDashboardClearedPaymentIds.map(x => String(x).trim()) : [])
    });
  }
  return rules;
}

function isBillVisibleAfterDashboardClear(sale) {
  const rules = getEffectiveDashboardRules();
  if (rules.length === 0) return true;
  if (!sale) return false;
  const sid = String(sale.id || '').trim();
  const saleDt = parseFlexibleDate(sale.date);
  const saleSec = saleDt ? Math.floor(saleDt.getTime() / 1000) : null;
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (sid && r.clearedBillIds.has(sid)) return false;
    if (r.clearSec > 0) {
      if (saleSec === null || saleSec < r.clearSec) return false;
    }
  }
  return true;
}

function isPaymentVisibleAfterDashboardClear(payment) {
  const rules = getEffectiveDashboardRules();
  if (rules.length === 0) return true;
  if (!payment) return false;
  const pid = String(payment.id || '').trim();
  const payDt = parseFlexibleDate(payment.date);
  const paySec = payDt ? Math.floor(payDt.getTime() / 1000) : null;
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (pid && r.clearedPaymentIds.has(pid)) return false;
    if (r.clearSec > 0) {
      if (paySec === null || paySec < r.clearSec) return false;
    }
  }
  return true;
}

function getMergedBills(options = {}) {
  const localSales = Array.isArray(state.sales) ? state.sales : [];
  const salesLogRows = Array.isArray(state.salesLog) ? state.salesLog : [];

  const localQueuesById = new Map();
  localSales.forEach(sale => {
    if (!sale || !sale.id) return;
    if (!localQueuesById.has(sale.id)) localQueuesById.set(sale.id, []);
    localQueuesById.get(sale.id).push(sale);
  });
  const consumedLocalRefs = new Set();

  // Group Google Sheet SALES LOG rows back into discrete bills
  const sheetGroups = [];
  let activeGroup = null;
  salesLogRows.forEach(row => {
    if (!row || (!row.id && !row.shopName && !row.date)) return;
    const rowId = String(row.id || '').trim();
    const rowNormShop = normalizeProductName(row.shopName);
    const rowShopKey = normalizeShopKey(row.shopKey);
    const rowDateStr = String(row.date || '').trim();
    const rowPaid = roundMoney(row.amountPaid);
    const rowBal = roundMoney(row.balance);
    const hasRowNet = row.netPayable !== '' && row.netPayable !== undefined && row.netPayable !== null;
    const rowNet = hasRowNet ? roundMoney(row.netPayable) : null;

    const canAppendToActive = Boolean(
      activeGroup &&
      rowId &&
      activeGroup.id === rowId &&
      activeGroup._normShop === rowNormShop &&
      !(rowShopKey && activeGroup.shopKey && rowShopKey !== activeGroup.shopKey) &&
      activeGroup.date === rowDateStr &&
      !(rowPaid > 0 && activeGroup._hasPaidRow) &&
      !(rowBal > 0 && activeGroup._hasBalanceRow)
    );

    if (canAppendToActive) {
      activeGroup.rows.push(row);
      if (!activeGroup.shopKey && rowShopKey) activeGroup.shopKey = rowShopKey;
      activeGroup.totalAmount = roundMoney(activeGroup.totalAmount + (Number(row.total) || 0));
      if (rowNet !== null) {
        if (!activeGroup._hasExplicitNetPayable || (rowNet > 0 && activeGroup.netPayableAmount === 0)) {
          activeGroup.netPayableAmount = rowNet;
        }
        activeGroup._hasExplicitNetPayable = true;
      } else if (!activeGroup._hasExplicitNetPayable) {
        activeGroup.netPayableAmount = activeGroup.totalAmount;
      }
      activeGroup.amountPaid = roundMoney(activeGroup.amountPaid + rowPaid);
      if (rowPaid > 0) activeGroup._hasPaidRow = true;
      if (rowBal > 0) {
        activeGroup.remainingBalance = rowBal;
        activeGroup._hasBalanceRow = true;
      }
      return;
    }

    activeGroup = {
      id: rowId || `LOG-${sheetGroups.length + 1}`,
      date: rowDateStr,
      shopKey: rowShopKey,
      shopName: row.shopName || '',
      _normShop: rowNormShop,
      area: row.area ? normalizeAreaName(row.area) : 'Tollgate',
      cashType: row.cashType || 'Cash',
      totalAmount: roundMoney(row.total),
      netPayableAmount: rowNet !== null ? rowNet : roundMoney(row.total),
      _hasExplicitNetPayable: rowNet !== null,
      amountPaid: rowPaid,
      remainingBalance: Math.max(0, rowBal),
      _hasPaidRow: rowPaid > 0,
      _hasBalanceRow: rowBal > 0,
      rows: [row]
    };
    sheetGroups.push(activeGroup);
  });

  const pendingSaleIds = new Set(
    (state.pendingSyncQueue || [])
      .filter(q => q && q.payload && q.payload.action === 'RECORD_SALE' && q.payload.sale && q.payload.sale.id)
      .map(q => q.payload.sale.id)
  );

  const merged = [];
  sheetGroups.forEach(g => {
    const queue = localQueuesById.get(g.id);
    if (queue && queue.length > 0) {
      const localMatch = queue.shift();
      consumedLocalRefs.add(localMatch);
      const isPending = pendingSaleIds.has(g.id);
      const gKey = normalizeShopKey(g.shopKey);
      const lKey = normalizeShopKey(localMatch.shopKey);
      const expectedTotalAmt = g._hasExplicitNetPayable ? g.netPayableAmount : g.totalAmount;
      const sheetDiffers =
        Math.abs(expectedTotalAmt - (Number(localMatch.totalAmount) || 0)) > 0.01 ||
        (g._hasExplicitNetPayable && localMatch.subtotal !== undefined && Math.abs(g.totalAmount - (Number(localMatch.subtotal) || 0)) > 0.01) ||
        Math.abs(g.amountPaid - (Number(localMatch.amountPaid) || 0)) > 0.01 ||
        Math.abs(g.remainingBalance - (Number(localMatch.remainingBalance) || 0)) > 0.01 ||
        (gKey && lKey && gKey !== lKey) ||
        normalizeProductName(g.shopName) !== normalizeProductName(localMatch.shopName) ||
        normalizeAreaName(g.area) !== normalizeAreaName(localMatch.area) ||
        String(g.cashType || 'Cash') !== String(localMatch.paymentMode || 'Cash') ||
        (Array.isArray(localMatch.items) && g.rows.length !== localMatch.items.length);
      if (isPending || !sheetDiffers) {
        merged.push(localMatch);
        return;
      }
    }

    const matchedShop = resolveMatchingShop(g.shopName, g.area, g.shopKey);
    const parsedDt = parseFlexibleDate(g.date);

    // Separate product subtotal vs carried-over previousBalance (direct via 13th col Net Payable, or reconstructed for legacy 12-col rows)
    let extractedPrevBal = 0;
    const reconstructedItems = g.rows.map((r, idx) => {
      const qty = Number(r.qty) || 0;
      const rawRowTotal = roundMoney(r.total);
      if (g._hasExplicitNetPayable) {
        const rate = qty > 0 ? roundMoney(rawRowTotal / qty) : inferProductRateByName(r.productName, qty, rawRowTotal);
        return {
          name: r.productName || 'Item',
          qty: qty,
          rate: rate,
          lineTotal: rawRowTotal
        };
      }
      const normProd = normalizeProductName(r.productName);
      const catalogProd = (state.products || []).find(p => normalizeProductName(p.name) === normProd) ||
        (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === normProd);
      const catalogRate = catalogProd && Number(catalogProd.rate) > 0 ? Number(catalogProd.rate) : 0;

      if (idx === 0 && qty > 0 && catalogRate > 0) {
        const expectedPureItemTotal = roundMoney(qty * catalogRate);
        if (rawRowTotal > expectedPureItemTotal + 0.01) {
          extractedPrevBal = roundMoney(rawRowTotal - expectedPureItemTotal);
          return {
            name: r.productName || 'Item',
            qty: qty,
            rate: catalogRate,
            lineTotal: expectedPureItemTotal
          };
        }
      }

      const rate = qty > 0 ? roundMoney(rawRowTotal / qty) : inferProductRateByName(r.productName, qty, rawRowTotal);
      return {
        name: r.productName || 'Item',
        qty: qty,
        rate: rate,
        lineTotal: rawRowTotal
      };
    });

    const itemsSubtotal = roundMoney(reconstructedItems.reduce((sum, it) => sum + (Number(it.lineTotal) || 0), 0));
    const billNetPayable = g._hasExplicitNetPayable
      ? roundMoney(g.netPayableAmount > 0 || itemsSubtotal === 0 ? g.netPayableAmount : itemsSubtotal)
      : roundMoney(g.totalAmount);
    if (g._hasExplicitNetPayable) {
      extractedPrevBal = roundMoney(Math.max(0, billNetPayable - itemsSubtotal));
    }

    merged.push({
      id: g.id,
      date: parsedDt ? parsedDt.toISOString() : g.date,
      displayDate: g.date,
      shopId: matchedShop ? matchedShop.id : '',
      shopKey: normalizeShopKey(g.shopKey) || (matchedShop ? normalizeShopKey(matchedShop.shopKey) : ''),
      shopName: g.shopName || (matchedShop ? matchedShop.name : ''),
      area: g.area || (matchedShop ? matchedShop.area : 'Tollgate'),
      landmark: matchedShop ? (matchedShop.landmark || '') : '',
      items: reconstructedItems,
      subtotal: itemsSubtotal,
      previousBalance: extractedPrevBal,
      totalAmount: billNetPayable,
      amountPaid: g.amountPaid,
      remainingBalance: g.remainingBalance,
      paymentMode: g.cashType || 'Cash',
      _fromSheet: true
    });
  });

  // Include local/offline bills not yet present in synced SALES LOG
  localSales.forEach(sale => {
    if (!consumedLocalRefs.has(sale)) {
      merged.push(sale);
    }
  });

  const withOrder = merged.map((sale, idx) => {
    const parsed = parseFlexibleDate(sale.date);
    return {
      sale,
      idx,
      ms: parsed ? parsed.getTime() : 0
    };
  });
  withOrder.sort((a, b) => (a.ms !== b.ms ? a.ms - b.ms : a.idx - b.idx));

  let resultList = withOrder.map(x => x.sale);
  const deletedSet = getDeletedBillIdSet();
  if (deletedSet.size > 0) {
    resultList = resultList.filter(s => !s || !s.id || !deletedSet.has(String(s.id).trim()));
  }
  if (!options.includeHidden && !options.ignoreRecentReset) {
    const hiddenSet = getHiddenBillIdSet();
    if (hiddenSet.size > 0) {
      resultList = resultList.filter(s => !s || !s.id || !hiddenSet.has(String(s.id).trim()));
    }
  }
  if (options.respectDashboardClear) {
    resultList = resultList.filter(s => isBillVisibleAfterDashboardClear(s));
  }
  if (options.respectRecentReset && state.settings && state.settings.recentListResetAt) {
    const recentResetMs = Date.parse(state.settings.recentListResetAt);
    if (!Number.isNaN(recentResetMs)) {
      resultList = resultList.filter(s => {
        if (options.respectDashboardClear && !isBillVisibleAfterDashboardClear(s)) return false;
        return isBillOnOrAfterReset(s, null, recentResetMs);
      });
    }
  }
  return resultList;
}

function isBillOnOrAfterReset(sale, saleDate, resetMs) {
  if (!resetMs || Number.isNaN(resetMs)) return true;
  const dt = saleDate || parseFlexibleDate(sale && sale.date);
  if (!dt) return true;
  if (sale && sale._fromSheet) {
    return Math.floor(dt.getTime() / 1000) >= Math.floor(resetMs / 1000);
  }
  return dt.getTime() >= resetMs;
}

function isDashboardTodayDate(dateVal, syncedToday) {
  const dt = parseFlexibleDate(dateVal);
  const today = parseFlexibleDate(syncedToday);
  if (!dt || !today) return false;
  if (isSameCalendarDay(dt, today)) {
    return true;
  }
  const diffMs = dt.getTime() - today.getTime();
  return diffMs > 0 && diffMs <= 36 * 60 * 60 * 1000;
}

function getDailyFreshBills() {
  const syncedToday = getSyncedNow();
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetMs = resetDt ? resetDt.getTime() : 0;

  return getMergedBills({ respectRecentReset: true, respectDashboardClear: true })
    .filter(s => {
      const saleDate = parseFlexibleDate(s.date);
      if (!saleDate) return false;
      if (!isDashboardTodayDate(saleDate, syncedToday)) return false;
      if (!isBillOnOrAfterReset(s, saleDate, resetMs)) return false;
      return true;
    })
    .slice()
    .reverse();
}

function getEarlierTodayBillsCount() {
  if (isDashboardCleared()) return 0;
  const syncedToday = getSyncedNow();
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetMs = resetDt ? resetDt.getTime() : 0;
  if (!resetMs || Number.isNaN(resetMs)) return 0;

  return getMergedBills({ respectRecentReset: true, respectDashboardClear: true }).filter(s => {
    const saleDate = parseFlexibleDate(s.date);
    if (!saleDate) return false;
    return isDashboardTodayDate(saleDate, syncedToday) && !isBillOnOrAfterReset(s, saleDate, resetMs);
  }).length;
}

function getRecentBills() {
  return getMergedBills({ respectRecentReset: true, respectDashboardClear: true }).slice(-50).reverse();
}

function refreshHomeBillsSectionDOM() {
  const sec = document.getElementById('home-bills-section');
  if (sec) {
    const activeEl = document.activeElement;
    const preserveTabFocus = activeEl && activeEl.classList && activeEl.classList.contains('bills-tab');
    sec.innerHTML = renderHomeBillsSectionHtml();
    if (preserveTabFocus) {
      const targetTab = document.getElementById(state.homeBillsView === 'recent' ? 'tab-bills-recent' : 'tab-bills-daily');
      if (targetTab) targetTab.focus();
    }
    return;
  }
  renderCurrentTab();
}

function setHomeBillsView(view) {
  state.homeBillsView = view === 'recent' ? 'recent' : 'daily';
  saveToStorage();
  refreshHomeBillsSectionDOM();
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
  const totalMergedCount = getMergedBills({ respectRecentReset: true, respectDashboardClear: true }).length;
  const dashCleared = isDashboardCleared();

  dialog.innerHTML = `
    <div class="bg-white rounded-2xl shadow-2xl border border-slate-200 p-6 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div class="flex items-center gap-2.5">
          <div class="p-2 rounded-xl bg-blue-50 text-blue-600">
            ${uiIcon('sparkles', 'w-5 h-5')}
          </div>
          <div>
            <h3 id="fresh-dialog-title" class="text-base font-bold text-slate-900">Start a Fresh Bills List</h3>
            <p class="text-xs text-slate-500 mt-0.5">Choose what you want to refresh without losing Google Sheet history.</p>
          </div>
        </div>
        <button type="button" onclick="closeFreshListDialog()" aria-label="Close dialog" class="text-slate-400 hover:text-slate-600 p-1 rounded-lg">
          ${uiIcon('x', 'w-5 h-5')}
        </button>
      </div>

      <div class="space-y-2.5 text-xs">
        <button type="button" onclick="confirmMakeFreshDailyList()" class="w-full text-left p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 transition space-y-1">
          <div class="font-bold text-blue-900 flex items-center justify-between">
            <span>Start Fresh Daily List (Recommended)</span>
            <span class="px-2 py-0.5 text-[10px] rounded-full bg-blue-600 text-white">Keeps Sheet Log</span>
          </div>
          <p class="text-slate-600">Clears the ${dailyCount} bill(s) currently shown in Fresh List (Daily) so new deliveries start cleanly. Older bills remain in Recent List and Sales Log.</p>
        </button>

        <button type="button" onclick="confirmClearDashboardView('local')" class="w-full text-left p-3.5 rounded-xl border border-amber-200 bg-amber-50/50 hover:bg-amber-50 transition space-y-1">
          <div class="font-bold text-amber-900 flex items-center justify-between">
            <span>Clear Dashboard — Current User (${totalMergedCount})</span>
            <span class="px-2 py-0.5 text-[10px] rounded-full bg-amber-600 text-white">This Device Only</span>
          </div>
          <p class="text-slate-600">Clears Dashboard totals, route stats &amp; bills on this device only using separate storage. Other users &amp; Google Sheet stay intact.</p>
        </button>

        <button type="button" onclick="confirmClearDashboardView('all')" class="w-full text-left p-3.5 rounded-xl border border-rose-200 bg-rose-50/50 hover:bg-rose-50 transition space-y-1">
          <div class="font-bold text-rose-900 flex items-center justify-between">
            <span>Clear Dashboard — All Users (${totalMergedCount})</span>
            <span class="px-2 py-0.5 text-[10px] rounded-full bg-rose-600 text-white">All Devices</span>
          </div>
          <p class="text-slate-600">Clears Dashboard view across every synced mobile &amp; desktop. Google Sheet Sales Log &amp; Shop ledgers stay safely preserved.</p>
        </button>

        ${dashCleared ? `
          <button type="button" onclick="closeFreshListDialog(); restoreDashboardView('auto');" class="w-full text-left p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 transition space-y-1">
            <div class="font-bold text-emerald-900 flex items-center justify-between">
              <span>Restore Cleared Dashboard Data</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-emerald-600 text-white">Restore View</span>
            </div>
            <p class="text-slate-600">Brings back all of today's sales metrics, dues, route stats &amp; bills onto the Dashboard.</p>
          </button>
        ` : ''}
      </div>

      <div class="pt-1 flex justify-end">
        <button type="button" onclick="closeFreshListDialog()" class="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition">Cancel</button>
      </div>
    </div>
  `;

  if (!dialog.dataset.boundBackdrop) {
    dialog.addEventListener('click', (ev) => {
      if (ev.target === dialog) dialog.close('backdrop');
    });
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      let pressedOutside = false;
      const outside = (ev) => {
        const r = dialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      dialog.addEventListener('pointerdown', (ev) => { pressedOutside = outside(ev); });
      dialog.addEventListener('pointerup', (ev) => { if (pressedOutside && outside(ev)) dialog.close('backdrop'); });
    }
    dialog.dataset.boundBackdrop = 'true';
  }

  dialog.showModal();
}

function closeFreshListDialog() {
  const dialog = document.getElementById('fresh-list-dialog');
  if (dialog && dialog.open) {
    dialog.close('cancel');
  }
}

function confirmMakeFreshDailyList() {
  state.settings.dailyListResetAt = getSyncedNow().toISOString();
  state.homeBillsView = 'daily';
  saveToStorage();
  closeFreshListDialog();
  refreshHomeBillsSectionDOM();
  showToast('Fresh daily bills list started! New bills will appear cleanly here.');
}

function restoreTodayBillsInFreshList() {
  state.settings.dailyListResetAt = null;
  state.homeBillsView = 'daily';
  saveToStorage();
  refreshHomeBillsSectionDOM();
  showToast('Restored all delivery bills from today.');
}

function openClearDashboardDialog() {
  const container = document.getElementById('modal-container');
  if (!container) return;
  const totalCount = getMergedBills({ includeHidden: true }).length;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="clear-dash-title">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          ${uiIcon('x', 'w-5 h-5')}
        </button>

        <div class="flex items-start gap-3">
          <div class="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
            ${uiIcon('trash-2', 'w-5 h-5')}
          </div>
          <div>
            <h2 id="clear-dash-title" class="text-base font-bold text-slate-900">Clear Dashboard View</h2>
            <p class="text-xs text-slate-500 mt-0.5">Choose whether to clear this device only or every user's synced Dashboard. Google Sheet &amp; Sales Log records remain safe.</p>
          </div>
        </div>

        <div class="space-y-2.5 text-xs">
          <button type="button" onclick="confirmClearDashboardView('local')" class="w-full text-left p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 transition space-y-1">
            <div class="font-bold text-blue-900 flex items-center justify-between">
              <span>Clear for Current User (This Device Only)</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-blue-600 text-white">Local View</span>
            </div>
            <p class="text-slate-600">Resets all Dashboard KPIs, route totals &amp; ${totalCount} bill(s) on this device only. Other mobiles &amp; Google Sheet are untouched.</p>
          </button>

          <button type="button" onclick="confirmClearDashboardView('all')" class="w-full text-left p-3.5 rounded-xl border border-rose-200 bg-rose-50/60 hover:bg-rose-50 transition space-y-1">
            <div class="font-bold text-rose-900 flex items-center justify-between">
              <span>Clear for All Users (All Connected Devices)</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-rose-600 text-white">All Users</span>
            </div>
            <p class="text-slate-600">Syncs a shared Dashboard clear across every mobile &amp; desktop for a fresh shift while preserving Google Sheet SALES LOG &amp; Shop ledgers.</p>
          </button>
        </div>

        <div class="pt-1 flex justify-end">
          <button type="button" onclick="closeModal()" class="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function openRestoreDashboardDialog() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="restore-dash-title">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          ${uiIcon('x', 'w-5 h-5')}
        </button>

        <div>
          <h2 id="restore-dash-title" class="text-base font-bold text-slate-900">Restore Dashboard Data</h2>
          <p class="text-xs text-slate-500 mt-0.5">This Dashboard was cleared for All Users. Choose how to restore:</p>
        </div>

        <div class="space-y-2.5 text-xs">
          <button type="button" onclick="restoreDashboardView('local')" class="w-full text-left p-3.5 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 transition space-y-1">
            <div class="font-bold text-blue-900 flex items-center justify-between">
              <span>Restore for Current User Only</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-blue-600 text-white">This Device</span>
            </div>
            <p class="text-slate-600">Shows today's sales &amp; bills on this device only while other devices stay cleared.</p>
          </button>

          <button type="button" onclick="restoreDashboardView('all')" class="w-full text-left p-3.5 rounded-xl border border-emerald-200 bg-emerald-50/60 hover:bg-emerald-50 transition space-y-1">
            <div class="font-bold text-emerald-900 flex items-center justify-between">
              <span>Restore for All Users (All Devices)</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-emerald-600 text-white">All Users</span>
            </div>
            <p class="text-slate-600">Restores Dashboard totals &amp; today's bills across every connected mobile and desktop.</p>
          </button>
        </div>

        <div class="pt-1 flex justify-end">
          <button type="button" onclick="closeModal()" class="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function confirmClearDashboardView(scope = 'local') {
  const clearScope = scope === 'all' ? 'all' : 'local';
  const nowIso = getSyncedNow().toISOString();

  const curBills = getMergedBills({ includeHidden: true });
  const curBillIds = curBills.map(b => b && String(b.id || '').trim()).filter(Boolean);
  const curPayIds = (state.payments || []).map(p => p && String(p.id || '').trim()).filter(Boolean);

  if (clearScope === 'all') {
    const gBillSet = new Set(Array.isArray(state.settings.globalDashboardClearedBillIds) ? state.settings.globalDashboardClearedBillIds : []);
    curBillIds.forEach(id => gBillSet.add(id));
    const gPaySet = new Set(Array.isArray(state.settings.globalDashboardClearedPaymentIds) ? state.settings.globalDashboardClearedPaymentIds : []);
    curPayIds.forEach(id => gPaySet.add(id));

    state.settings.globalDashboardClearedAt = nowIso;
    state.settings.globalDashboardClearedBillIds = Array.from(gBillSet).slice(-300);
    state.settings.globalDashboardClearedPaymentIds = Array.from(gPaySet).slice(-300);
    state.settings.globalDashboardUpdatedAt = nowIso;
    state.settings.localRestoreAfterGlobalAt = null;
  }

  const clearedBillIds = new Set(Array.isArray(state.settings.dashboardClearedBillIds) ? state.settings.dashboardClearedBillIds : []);
  curBillIds.forEach(id => clearedBillIds.add(id));

  const clearedPayIds = new Set(Array.isArray(state.settings.dashboardClearedPaymentIds) ? state.settings.dashboardClearedPaymentIds : []);
  curPayIds.forEach(id => clearedPayIds.add(id));

  state.settings.dashboardClearedAt = nowIso;
  state.settings.dashboardClearedBillIds = Array.from(clearedBillIds).slice(-300);
  state.settings.dashboardClearedPaymentIds = Array.from(clearedPayIds).slice(-300);
  state.settings.dailyListResetAt = nowIso;
  state.settings.recentListResetAt = nowIso;
  state.homeBillsView = 'daily';
  saveToStorage();
  closeFreshListDialog();
  closeModal();
  renderCurrentTab();

  if (clearScope === 'all') {
    syncWithGoogleSheet(
      {
        action: 'CLEAR_DASHBOARD_ALL',
        clearedAt: nowIso,
        clearedBillIds: state.settings.globalDashboardClearedBillIds,
        clearedPaymentIds: state.settings.globalDashboardClearedPaymentIds,
        clientId: typeof getSharedSessionClientId === 'function' ? getSharedSessionClientId() : ''
      },
      { successMessage: 'Dashboard cleared for ALL users & connected devices (Sheet data preserved)!' }
    );
    showToast('Dashboard cleared for ALL users! Syncing clear state (Sheet & Sales Log stay safe).');
  } else {
    showToast('Dashboard cleared for current user on this device! Google Sheet & Sales Log stay safe.');
  }
}

function confirmClearAllBillsHistory() {
  confirmClearDashboardView('local');
}

function restoreDashboardView(scope = 'auto') {
  const globalActive = isGlobalClearActive();
  if (scope === 'auto' && globalActive) {
    openRestoreDashboardDialog();
    return;
  }

  const restoreScope = scope === 'all' ? 'all' : 'local';
  state.settings.dashboardClearedAt = null;
  state.settings.dashboardClearedBillIds = [];
  state.settings.dashboardClearedPaymentIds = [];
  state.settings.dailyListResetAt = null;
  state.settings.recentListResetAt = null;
  state.settings.hiddenBillIds = [];
  state.homeBillsView = 'daily';

  if (restoreScope === 'all') {
    state.settings.globalDashboardClearedAt = null;
    state.settings.globalDashboardClearedBillIds = [];
    state.settings.globalDashboardClearedPaymentIds = [];
    state.settings.globalDashboardUpdatedAt = getSyncedNow().toISOString();
    state.settings.localRestoreAfterGlobalAt = null;
  } else if (state.settings.globalDashboardClearedAt) {
    state.settings.localRestoreAfterGlobalAt = state.settings.globalDashboardClearedAt;
  }

  saveToStorage();
  closeModal();
  renderCurrentTab();

  if (restoreScope === 'all') {
    syncWithGoogleSheet(
      {
        action: 'RESTORE_DASHBOARD_ALL',
        clientId: typeof getSharedSessionClientId === 'function' ? getSharedSessionClientId() : ''
      },
      { successMessage: 'Dashboard data restored across ALL connected devices!' }
    );
    showToast('Restored Dashboard for all users — syncing...');
  } else {
    showToast('Dashboard data restored on this device from saved Sales Log & Sheet records.');
  }
}

function openDeleteBillModal(saleId) {
  const sale = getMergedBills({ includeHidden: true, ignoreRecentReset: true }).find(s => s && s.id === saleId) ||
    (state.sales || []).find(s => s && s.id === saleId);
  if (!sale) {
    showToast('Bill not found.', true);
    return;
  }
  const container = document.getElementById('modal-container');
  if (!container) return;

  const prodTotal = getBillProductSales(sale);
  const netPayable = roundMoney(sale.totalAmount);
  const dt = parseFlexibleDate(sale.date);
  const dtLabel = dt ? formatDateTimeIST(dt) : (sale.displayDate || sale.date || '');
  const itemsSummary = (sale.items || []).map(it => `${escapeHtml(it.name)} × ${it.qty}`).join(', ') || 'No item lines';

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="delete-bill-title">
      <div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="absolute top-4 right-4 text-slate-400 hover:text-slate-600 p-1">
          ${uiIcon('x', 'w-5 h-5')}
        </button>

        <div class="flex items-start gap-3">
          <div class="p-2.5 rounded-xl bg-rose-50 text-rose-600 shrink-0">
            ${uiIcon('trash-2', 'w-5 h-5')}
          </div>
          <div>
            <h2 id="delete-bill-title" class="text-base font-bold text-slate-900">Delete or Remove Bill</h2>
            <p class="text-xs text-slate-500 mt-0.5">${escapeHtml(sale.id)} • ${escapeHtml(sale.shopName)}</p>
          </div>
        </div>

        <div class="bg-slate-50 rounded-xl border border-slate-200 p-3 text-xs space-y-1">
          <div class="flex justify-between">
            <span class="text-slate-500">Time (IST):</span>
            <span class="font-medium text-slate-800">${escapeHtml(dtLabel)}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Products:</span>
            <span class="font-medium text-slate-800 text-right">${itemsSummary}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-slate-500">Bill Total / Paid:</span>
            <span class="font-bold text-slate-900">₹${formatCurrency(prodTotal)} / <span class="text-emerald-700">₹${formatCurrency(sale.amountPaid)}</span> (Net: ₹${formatCurrency(netPayable)})</span>
          </div>
        </div>

        <div class="space-y-2 text-xs">
          <button type="button" onclick="confirmDeleteBill('${safeJsArg(sale.id)}', 'permanent')" class="w-full text-left p-3.5 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 transition space-y-1">
            <div class="font-bold text-rose-900 flex items-center justify-between">
              <span>Delete Bill &amp; Reverse Stock / Balance</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-rose-600 text-white">Full Delete</span>
            </div>
            <p class="text-slate-600">Removes duplicate or mistaken bill from Dashboard, Sales Log &amp; Google Sheet, returns sold units to Daily Goods, and reverses shop due impact.</p>
          </button>

          <button type="button" onclick="confirmDeleteBill('${safeJsArg(sale.id)}', 'hide')" class="w-full text-left p-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 transition space-y-1">
            <div class="font-bold text-slate-800 flex items-center justify-between">
              <span>Hide from Dashboard Only</span>
              <span class="px-2 py-0.5 text-[10px] rounded-full bg-slate-200 text-slate-700">Keeps Sheet</span>
            </div>
            <p class="text-slate-500">Removes only from Dashboard screen while leaving Google Sheet, Sales Log &amp; shop balances untouched.</p>
          </button>
        </div>

        <div class="pt-1 flex justify-end">
          <button type="button" onclick="closeModal()" class="px-4 py-2 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition">Cancel</button>
        </div>
      </div>
    </div>
  `;
}

function confirmDeleteBill(saleId, mode = 'permanent') {
  const cleanId = String(saleId || '').trim();
  if (!cleanId) return false;
  const sale = getMergedBills({ includeHidden: true, ignoreRecentReset: true }).find(s => s && String(s.id || '').trim() === cleanId) ||
    (state.sales || []).find(s => s && String(s.id || '').trim() === cleanId);
  if (!sale) {
    closeModal();
    return false;
  }

  if (mode === 'hide') {
    const hidden = new Set(Array.isArray(state.settings.hiddenBillIds) ? state.settings.hiddenBillIds : []);
    hidden.add(cleanId);
    state.settings.hiddenBillIds = Array.from(hidden).slice(-250);
    saveToStorage();
    closeModal();
    renderCurrentTab();
    showToast(`Bill ${cleanId} hidden from Dashboard (Google Sheet & Sales Log preserved).`);
    return true;
  }

  const deleted = new Set(Array.isArray(state.settings.deletedBillIds) ? state.settings.deletedBillIds : []);
  deleted.add(cleanId);
  state.settings.deletedBillIds = Array.from(deleted).slice(-250);

  // Reverse Daily Taken sales qty for all items in deleted bill
  (sale.items || []).forEach(it => {
    const q = Math.max(0, Number(it && it.qty) || 0);
    if (q <= 0 || !it.name) return;
    const dt = (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === normalizeProductName(it.name));
    if (dt) {
      dt.sales = Math.max(0, (Number(dt.sales) || 0) - q);
      dt.return = Math.max(0, (Number(dt.taken) || 0) - dt.sales);
      dt.salesPrice = roundMoney(dt.sales * (Number(dt.rate) || Number(it.rate) || 0));
    }
  });

  // Reverse shop due impact from deleted bill
  const matchedShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
  const billSubTotal = getBillProductSales(sale);
  const billPaid = Math.max(0, Number(sale.amountPaid) || 0);
  if (matchedShop) {
    const deltaAdded = roundMoney(billSubTotal - billPaid);
    matchedShop.previousBalance = Math.max(0, roundMoney((Number(matchedShop.previousBalance) || 0) - deltaAdded));
    matchedShop.totalPurchased = Math.max(0, roundMoney((Number(matchedShop.totalPurchased) || 0) - billSubTotal));
    matchedShop.totalPaid = Math.max(0, roundMoney((Number(matchedShop.totalPaid) || 0) - billPaid));
  }

  state.sales = (state.sales || []).filter(s => !(s && String(s.id || '').trim() === cleanId));
  state.salesLog = (state.salesLog || []).filter(r => !(r && String(r.id || '').trim() === cleanId));

  saveToStorage();
  closeModal();
  renderCurrentTab();

  syncWithGoogleSheet(
    {
      action: 'DELETE_SALE',
      saleId: cleanId,
      reverseInventory: true,
      reverseBalance: true,
      landmark: sale.landmark || ''
    },
    { successMessage: `Deleted bill ${cleanId} from Google Sheet & reversed balances!` }
  );
  showToast(`Deleted bill ${cleanId} and reversed stock/shop balance.`);
  return true;
}

function computeTodayOutstandingDues(todaySalesList, todayPayments) {
  const eventsByShop = new Map();
  const resolveBucket = (name, area, shopKey, landmark) => {
    const matched = resolveMatchingShop(name, area, shopKey, landmark);
    if (matched) {
      return {
        key: matched.id,
        area: normalizeAreaName(matched.area || area || 'Tollgate'),
        shop: matched
      };
    }
    const normK = normalizeShopKey(shopKey);
    const normArea = normalizeAreaName(area || 'Tollgate');
    return {
      key: normK || `${normalizeProductName(name)}||${normArea}`,
      area: normArea,
      shop: null
    };
  };

  let seq = 0;
  (todaySalesList || []).forEach(b => {
    if (!b) return;
    const bucket = resolveBucket(b.shopName, b.area, b.shopKey, b.landmark);
    if (!eventsByShop.has(bucket.key)) {
      eventsByShop.set(bucket.key, { area: bucket.area, shop: bucket.shop, events: [] });
    }
    const dt = parseFlexibleDate(b.date);
    eventsByShop.get(bucket.key).events.push({
      type: 'bill',
      timeMs: dt ? dt.getTime() : 0,
      seq: seq++,
      salesAmt: getBillProductSales(b),
      paidAmt: Math.max(0, Number(b.amountPaid) || 0)
    });
  });

  (todayPayments || []).forEach(p => {
    if (!p) return;
    const bucket = resolveBucket(p.shopName, p.area, p.shopKey, p.landmark);
    if (!eventsByShop.has(bucket.key)) return;
    const dt = parseFlexibleDate(p.date);
    eventsByShop.get(bucket.key).events.push({
      type: 'payment',
      timeMs: dt ? dt.getTime() : 0,
      seq: seq++,
      paidAmt: Math.max(0, Number(p.amount) || 0)
    });
  });

  let totalTodayDue = 0;
  const byArea = { Tollgate: 0, Samayapuram: 0, Manachanallur: 0 };

  eventsByShop.forEach(entry => {
    entry.events.sort((a, b) => {
      // Compare at second precision because Sheet/IST timestamps omit milliseconds
      const secA = Math.floor((a.timeMs || 0) / 1000);
      const secB = Math.floor((b.timeMs || 0) / 1000);
      if (secA !== secB) return secA - secB;
      if (a.type !== b.type) return a.type === 'bill' ? -1 : 1;
      if (a.timeMs !== b.timeMs) return a.timeMs - b.timeMs;
      return a.seq - b.seq;
    });
    let due = 0;
    entry.events.forEach(ev => {
      if (ev.type === 'bill') {
        due = Math.max(0, roundMoney(due + ev.salesAmt - ev.paidAmt));
      } else {
        due = Math.max(0, roundMoney(due - ev.paidAmt));
      }
    });
    if (entry.shop) {
      const liveBal = Math.max(0, roundMoney(entry.shop.previousBalance));
      due = Math.min(liveBal, due);
    }
    if (due > 0) {
      totalTodayDue = roundMoney(totalTodayDue + due);
      if (byArea[entry.area] === undefined) byArea[entry.area] = 0;
      byArea[entry.area] = roundMoney(byArea[entry.area] + due);
    }
  });

  return { total: totalTodayDue, byArea };
}

function renderOverviewView() {
  const syncedNow = getSyncedNow();
  const dashCleared = isDashboardCleared();
  const allMergedBills = getMergedBills({ respectDashboardClear: true });
  const recentTotalCount = getMergedBills({ respectRecentReset: true, respectDashboardClear: true }).length;
  const todaySalesList = allMergedBills.filter(s => isDashboardTodayDate(s.date, syncedNow));
  const todayRevenue = roundMoney(todaySalesList.reduce((acc, s) => acc + getBillProductSales(s), 0));
  const todayBillCash = roundMoney(todaySalesList.reduce((acc, s) => acc + (Number(s.amountPaid) || 0), 0));
  const todayPaymentsList = (state.payments || []).filter(
    p => p && isDashboardTodayDate(p.date, syncedNow) && isPaymentVisibleAfterDashboardClear(p)
  );
  const todayDueCollected = roundMoney(
    todayPaymentsList.reduce((acc, p) => acc + (Number(p.amount) || 0), 0)
  );
  const todayCash = roundMoney(todayBillCash + todayDueCollected);

  const todayDuesSummary = computeTodayOutstandingDues(todaySalesList, todayPaymentsList);
  const todayOutstanding = todayDuesSummary.total;

  const routeStats = {
    Tollgate: { count: 0, balance: todayDuesSummary.byArea.Tollgate || 0, sales: 0 },
    Samayapuram: { count: 0, balance: todayDuesSummary.byArea.Samayapuram || 0, sales: 0 },
    Manachanallur: { count: 0, balance: todayDuesSummary.byArea.Manachanallur || 0, sales: 0 }
  };

  state.shops.forEach(s => {
    const area = s.area || 'Tollgate';
    if (!routeStats[area]) routeStats[area] = { count: 0, balance: todayDuesSummary.byArea[area] || 0, sales: 0 };
    routeStats[area].count++;
  });

  todaySalesList.forEach(s => {
    const area = normalizeAreaName(s.area || 'Tollgate');
    if (routeStats[area]) {
      routeStats[area].sales = roundMoney(routeStats[area].sales + getBillProductSales(s));
    }
  });

  const activeBillsView = state.homeBillsView === 'recent' ? 'recent' : 'daily';
  const dailyBills = getDailyFreshBills();
  const recentBills = getRecentBills();
  const earlierTodayCount = getEarlierTodayBillsCount();
  const displayedBills = activeBillsView === 'daily' ? dailyBills : recentBills;
  const displayedTotal = roundMoney(displayedBills.reduce((acc, s) => acc + getBillProductSales(s), 0));
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetTimeLabel = resetDt && isSameCalendarDay(resetDt, syncedNow)
    ? formatTimeIST(resetDt)
    : null;

  return `
    <div class="space-y-6">
      <!-- Quick Hero Banner -->
      <div class="bg-gradient-to-r from-slate-900 to-blue-900 text-white rounded-2xl p-6 shadow-md flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-500/20 text-blue-200 mb-2 border border-blue-400/30">
            Wholesale Route Operations
          </span>
          <h1 class="text-2xl md:text-3xl font-bold tracking-tight">Mohana Traders Dashboard</h1>
          <p class="text-slate-300 text-sm mt-1">Managing ${state.shops.length} customer shops, ${state.products.length} products &amp; daily vehicle dispatches across Tollgate, Samayapuram &amp; Manachanallur.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="openQuickSale()" class="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-600 text-white font-semibold px-4 py-2.5 rounded-xl shadow transition transform active:scale-95">
            ${uiIcon('plus-circle', 'w-5 h-5')}
            <span>New Delivery Bill</span>
          </button>
          <button type="button" onclick="switchTab('daily-goods')" class="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white font-medium px-4 py-2.5 rounded-xl border border-white/20 transition">
            ${uiIcon('truck', 'w-5 h-5')}
            <span>Daily Goods</span>
          </button>
          <button type="button" onclick="switchTab('sales-log')" class="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white font-medium px-4 py-2.5 rounded-xl border border-white/20 transition">
            ${uiIcon('clipboard-list', 'w-5 h-5')}
            <span>Sales Log</span>
          </button>
          <button type="button" onclick="switchTab('suppliers')" class="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white font-medium px-4 py-2.5 rounded-xl border border-white/20 transition">
            ${uiIcon('building', 'w-5 h-5')}
            <span>Suppliers</span>
          </button>
        </div>
      </div>

      ${(typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled()) ? `
        <div class="bg-indigo-50 border border-indigo-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-2.5 text-xs text-indigo-900">
            <span class="w-2.5 h-2.5 rounded-full bg-indigo-600 animate-sync shrink-0"></span>
            <div>
              <span class="font-bold">Real-Time Shared Session Active (Seq #${Number(state.settings.sharedSessionSeq) || 0})</span>
              <span class="text-indigo-700 block sm:inline sm:ml-2">
                ${Number(state.settings.sharedSessionDirtyCount) > 0
                  ? `${Number(state.settings.sharedSessionDirtyCount)} update(s) synced across devices — queued for batch Google Sheet commit.`
                  : 'All devices synchronized • Google Sheet up-to-date.'}
              </span>
            </div>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="flushSharedSessionToSheet({ interactive: true })" class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-xl text-xs shadow-sm transition whitespace-nowrap">
              Commit to Sheet${Number(state.settings.sharedSessionDirtyCount) > 0 ? ` (${Number(state.settings.sharedSessionDirtyCount)})` : ''}
            </button>
            <button type="button" onclick="switchTab('settings')" class="px-3 py-1.5 bg-white hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-semibold rounded-xl text-xs transition whitespace-nowrap">
              Session Settings
            </button>
          </div>
        </div>
      ` : ''}

      ${dashCleared ? `
        <div id="dashboard-cleared-banner" class="bg-amber-50 border border-amber-200 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="text-xs text-amber-950">
            <span class="font-bold">
              ${(getDashboardClearScope() === 'all' || getDashboardClearScope() === 'both')
                ? 'Dashboard Cleared for All Users'
                : 'Dashboard Cleared for Current User (This Device)'}
            </span>
            <span class="text-amber-800 block sm:inline sm:ml-2">Only bills created after clearing appear below. Google Sheet, Sales Log &amp; Shop ledgers remain preserved.</span>
          </div>
          <button type="button" onclick="restoreDashboardView('auto')" class="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl text-xs shadow-sm transition whitespace-nowrap">
            Restore Dashboard
          </button>
        </div>
      ` : ''}

      <!-- KPI Metric Cards -->
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Today's Sales</span>
            <div class="p-2 bg-blue-50 text-blue-600 rounded-lg">
              ${uiIcon('trending-up', 'w-5 h-5')}
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-slate-900">₹${formatCurrency(todayRevenue)}</div>
            <div class="text-xs text-slate-500 mt-1">${todaySalesList.length} orders delivered today</div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Cash Collected</span>
            <div class="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
              ${uiIcon('check-circle-2', 'w-5 h-5')}
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-emerald-600">₹${formatCurrency(todayCash)}</div>
            <div class="text-xs text-slate-500 mt-1">
              ${todayDueCollected > 0
                ? `Bills: ₹${formatCurrency(todayBillCash)} + Dues: ₹${formatCurrency(todayDueCollected)}`
                : 'Paid in cash / UPI'}
            </div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Total Customer Dues</span>
            <div class="p-2 bg-amber-50 text-amber-600 rounded-lg">
              ${uiIcon('wallet', 'w-5 h-5')}
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-amber-600">₹${formatCurrency(todayOutstanding)}</div>
            <div class="text-xs text-slate-500 mt-1">Today's pending balance</div>
          </div>
        </div>

        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
          <div class="flex items-center justify-between text-slate-500 mb-2">
            <span class="text-xs font-semibold uppercase tracking-wider">Active Shops</span>
            <div class="p-2 bg-purple-50 text-purple-600 rounded-lg">
              ${uiIcon('store', 'w-5 h-5')}
            </div>
          </div>
          <div>
            <div class="text-2xl md:text-3xl font-bold text-slate-900">${state.shops.length}</div>
            <div class="text-xs text-slate-500 mt-1">3 Distribution Routes</div>
          </div>
        </div>
      </div>

      <!-- Route Cards Breakdown -->
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm">
        <h2 class="text-base font-bold text-slate-900 mb-4 flex items-center gap-2">
          ${uiIcon('map-pin', 'w-5 h-5 text-blue-600')}
          <span>Delivery Route Performance</span>
        </h2>
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          ${Object.entries(routeStats).map(([route, stats]) => `
            <div class="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 transition">
              <div class="flex items-center justify-between mb-2">
                <span class="font-bold text-slate-900 text-base">${escapeHtml(route)}</span>
                <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">${stats.count} Shops</span>
              </div>
              <div class="space-y-1.5 text-xs text-slate-600">
                <div class="flex justify-between">
                  <span>Today's Dispatched:</span>
                  <span class="font-semibold text-slate-900">₹${formatCurrency(stats.sales)}</span>
                </div>
                <div class="flex justify-between">
                  <span>Outstanding Credit:</span>
                  <span class="font-semibold text-amber-600">₹${formatCurrency(stats.balance)}</span>
                </div>
              </div>
              <button type="button" onclick="filterRouteAndOpenShops('${safeJsArg(route)}')" class="mt-3 w-full py-1.5 text-xs font-medium text-blue-600 hover:text-blue-800 bg-white border border-slate-200 rounded-lg transition text-center">
                View Route Shops &rarr;
              </button>
            </div>
          `).join('')}
        </div>
      </div>

      <!-- Daily Fresh Bills & Recent Bills Activity -->
      <div id="home-bills-section">
        ${renderHomeBillsSectionHtml()}
      </div>
    </div>
  `;
}

function renderHomeBillsSectionHtml() {
  const syncedNow = getSyncedNow();
  const dashCleared = isDashboardCleared();
  const activeBillsView = state.homeBillsView === 'recent' ? 'recent' : 'daily';
  const dailyBills = getDailyFreshBills();
  const recentBills = getRecentBills();
  const recentTotalCount = getMergedBills({ respectRecentReset: true, respectDashboardClear: true }).length;
  const earlierTodayCount = getEarlierTodayBillsCount();
  const displayedBills = activeBillsView === 'daily' ? dailyBills : recentBills;
  const displayedTotal = roundMoney(displayedBills.reduce((acc, s) => acc + getBillProductSales(s), 0));
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetTimeLabel = resetDt && isSameCalendarDay(resetDt, syncedNow)
    ? formatTimeIST(resetDt)
    : null;

  return `
      <div class="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-sm space-y-4">
        <div class="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h2 id="home-bills-heading" class="text-base font-bold text-slate-900 flex items-center gap-2">
              ${uiIcon('receipt', 'w-5 h-5 text-emerald-600')}
              <span>${activeBillsView === 'daily' ? 'Daily Bills (Fresh List)' : 'Recent Delivery Bills'}</span>
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">
              ${activeBillsView === 'daily'
                ? (resetTimeLabel
                    ? `Fresh daily list started at ${escapeHtml(resetTimeLabel)} • ${dailyBills.length} bills (₹${formatCurrency(displayedTotal)})`
                    : `Today's daily bills (${escapeHtml(formatDateIST(syncedNow))}) • ${dailyBills.length} bills (₹${formatCurrency(displayedTotal)})`)
                : `Showing latest ${displayedBills.length} of ${recentTotalCount} recorded bills (₹${formatCurrency(displayedTotal)})`}
            </p>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <div class="bills-tablist" role="tablist" aria-label="Bills list view">
              <button type="button" role="tab" id="tab-bills-daily" class="bills-tab" aria-selected="${activeBillsView === 'daily'}" tabindex="${activeBillsView === 'daily' ? '0' : '-1'}" onclick="setHomeBillsView('daily')" onkeydown="handleBillsTabKeydown(event)">
                <span>Fresh List (Daily)</span>
                <span class="px-1.5 py-0.5 text-[11px] rounded-full bg-white border border-slate-200 text-slate-700">${dailyBills.length}</span>
              </button>
              <button type="button" role="tab" id="tab-bills-recent" class="bills-tab" aria-selected="${activeBillsView === 'recent'}" tabindex="${activeBillsView === 'recent' ? '0' : '-1'}" onclick="setHomeBillsView('recent')" onkeydown="handleBillsTabKeydown(event)">
                <span>Recent List</span>
                <span class="px-1.5 py-0.5 text-[11px] rounded-full bg-white border border-slate-200 text-slate-700">${recentTotalCount}</span>
              </button>
            </div>

            <button type="button" onclick="openFreshListDialog()" class="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-xl text-xs shadow-sm transition active:scale-95">
              ${uiIcon('sparkles', 'w-4 h-4 text-emerald-400')}
              <span>Make Fresh List</span>
            </button>

            <button type="button" onclick="openClearDashboardDialog()" title="Clear Dashboard for Current User or All Users without erasing Google Sheet data" class="inline-flex items-center gap-1.5 px-3 py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-xl text-xs transition active:scale-95">
              ${uiIcon('trash-2', 'w-4 h-4')}
              <span>Clear Dashboard</span>
            </button>
          </div>
        </div>

        <div role="tabpanel" aria-labelledby="${activeBillsView === 'daily' ? 'tab-bills-daily' : 'tab-bills-recent'}" tabindex="0">
          ${displayedBills.length === 0 ? `
            <div class="text-center py-10 text-slate-500 border border-dashed border-slate-200 rounded-xl bg-slate-50/50 px-4">
              ${uiIcon('shopping-bag', 'w-10 h-10 mx-auto mb-2 opacity-50 text-slate-400')}
              <p class="text-sm font-medium text-slate-700">
                ${activeBillsView === 'daily'
                  ? 'Fresh daily bills list is empty and ready for today.'
                  : 'No recent bills recorded yet.'}
              </p>
              <p class="text-xs text-slate-500 mt-1">
                ${activeBillsView === 'daily' && recentTotalCount > 0
                  ? 'New bills created now will appear here. Earlier bills are still available in Recent List.'
                  : 'Tap New Delivery Bill to create your first bill.'}
              </p>
              <div class="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button type="button" onclick="openQuickSale()" class="text-xs bg-blue-600 text-white px-3.5 py-2 rounded-lg font-semibold hover:bg-blue-700">
                  Create New Bill
                </button>
                ${dashCleared ? `
                  <button type="button" onclick="restoreDashboardView('auto')" class="text-xs bg-amber-100 border border-amber-300 text-amber-900 px-3.5 py-2 rounded-lg font-semibold hover:bg-amber-200">
                    Restore Dashboard
                  </button>
                ` : ''}
                ${activeBillsView === 'daily' && earlierTodayCount > 0 ? `
                  <button type="button" onclick="restoreTodayBillsInFreshList()" class="text-xs bg-white border border-slate-300 text-slate-700 px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-100">
                    Show Today's Earlier Bills (${earlierTodayCount})
                  </button>
                ` : ''}
                ${activeBillsView === 'daily' && recentTotalCount > 0 ? `
                  <button type="button" onclick="setHomeBillsView('recent')" class="text-xs bg-slate-100 text-slate-700 px-3.5 py-2 rounded-lg font-semibold hover:bg-slate-200">
                    View Recent List (${recentTotalCount})
                  </button>
                ` : ''}
              </div>
            </div>
          ` : `
            <div class="table-wrapper bills-table-wrapper" tabindex="0" role="region" aria-labelledby="home-bills-heading">
              <table id="home-bills-table">
                <caption class="visually-hidden">${activeBillsView === 'daily' ? 'Daily fresh delivery bills list' : 'Recent delivery bills list'}</caption>
                <thead>
                  <tr>
                    <th scope="col">Shop Name</th>
                    <th scope="col">Date &amp; Time</th>
                    <th scope="col">Route</th>
                    <th scope="col">Items</th>
                    <th scope="col">Total (₹)</th>
                    <th scope="col">Net Payable (₹)</th>
                    <th scope="col">Paid (₹)</th>
                    <th scope="col">Balance Left (₹)</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${displayedBills.map(sale => {
                    const bShop = resolveMatchingShop(sale.shopName, sale.area, sale.shopKey, sale.landmark);
                    const bLandmark = sale.landmark || (bShop && bShop.landmark) || '';
                    const prodTotal = getBillProductSales(sale);
                    const netTotal = roundMoney(sale.totalAmount);
                    return `
                    <tr>
                      <th scope="row" class="font-semibold text-slate-900">
                        <div>${escapeHtml(sale.shopName)}</div>
                        ${bLandmark ? `<div class="text-[11px] font-normal text-slate-500">${escapeHtml(bLandmark)}</div>` : ''}
                      </th>
                      <td class="text-slate-500 text-xs">${(() => {
                        const dt = parseFlexibleDate(sale.date);
                        return dt ? escapeHtml(formatShortDateTimeIST(dt)) : escapeHtml(sale.displayDate || sale.date || '');
                      })()}</td>
                      <td><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700 font-medium">${escapeHtml(sale.area || 'Tollgate')}</span></td>
                      <td class="text-xs text-slate-600">${sale.items ? sale.items.length : 0} items</td>
                      <td class="font-bold text-slate-900">₹${formatCurrency(prodTotal)}</td>
                      <td class="font-semibold text-blue-700">₹${formatCurrency(netTotal)}</td>
                      <td class="font-semibold text-emerald-600">₹${formatCurrency(sale.amountPaid)}</td>
                      <td class="font-semibold ${(Number(sale.remainingBalance) || 0) > 0 ? 'text-amber-600' : 'text-slate-500'}">
                        ₹${formatCurrency(sale.remainingBalance)}
                      </td>
                      <td>
                        <div class="flex items-center gap-1.5">
                          <button type="button" onclick="viewReceipt('${safeJsArg(sale.id)}')" title="Print/View Bill" aria-label="Print bill for ${escapeHtml(sale.shopName)}" class="p-2 hover:bg-slate-100 text-blue-600 rounded-lg">
                            ${(typeof UI_ICONS !== 'undefined' ? UI_ICONS.printer : uiIcon('printer', 'w-4 h-4'))}
                          </button>
                          <button type="button" onclick="shareViaWhatsApp('${safeJsArg(sale.id)}')" title="Share WhatsApp Bill" aria-label="Share WhatsApp bill for ${escapeHtml(sale.shopName)}" class="p-2 hover:bg-emerald-50 text-emerald-600 rounded-lg">
                            ${(typeof UI_ICONS !== 'undefined' ? UI_ICONS.share : uiIcon('share-2', 'w-4 h-4'))}
                          </button>
                          <button type="button" onclick="openDeleteBillModal('${safeJsArg(sale.id)}')" title="Delete Bill" aria-label="Delete bill for ${escapeHtml(sale.shopName)}" class="p-2 hover:bg-rose-50 text-rose-600 rounded-lg">
                            ${(typeof UI_ICONS !== 'undefined' && UI_ICONS.trash ? UI_ICONS.trash : uiIcon('trash-2', 'w-4 h-4'))}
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

// -------------------------------------------------------------
// EXPANDED 12-COLUMN SALES LOG VIEW (#sales-log)
// -------------------------------------------------------------
function saleToLogRows(sale) {
  if (!sale) return [];
  const dtParsed = parseFlexibleDate(sale.date);
  const dateStr = dtParsed ? formatDateTimeIST(dtParsed) : String(sale.date || '');
  const items = (sale.items && sale.items.length) ? sale.items : [{ name: '—', qty: 0, rate: 0 }];
  const prevBal = Number(sale.previousBalance) || 0;
  const computedSub = roundMoney(items.reduce((acc, it) => acc + roundMoney((Number(it.qty) || 0) * (Number(it.rate) || 0)), 0));
  const billNetPayable = roundMoney(sale.totalAmount !== undefined ? sale.totalAmount : (computedSub + prevBal));
  return items.map((it, idx) => {
    const qty = Number(it.qty) || 0;
    const rate = Number(it.rate) || 0;
    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normalizeProductName(it.name));
    const remStock = dt ? Math.max(0, (Number(dt.taken) || 0) - (Number(dt.sales) || 0)) : 0;
    const lineProductTotal = roundMoney(qty * rate);
    return {
      date: dateStr,
      id: sale.id,
      shopKey: normalizeShopKey(sale.shopKey),
      shopName: sale.shopName,
      area: sale.area || 'Tollgate',
      productName: it.name,
      qty: qty,
      remainingStock: remStock,
      total: lineProductTotal,
      netPayable: idx === 0 ? billNetPayable : 0,
      amountPaid: idx === 0 ? roundMoney(sale.amountPaid) : 0,
      balance: idx === 0 ? roundMoney(sale.remainingBalance) : 0,
      cashType: sale.paymentMode || 'Cash'
    };
  });
}

function buildSalesLogRowsFromLocalSales() {
  const rows = [];
  state.sales.forEach(sale => {
    rows.push(...saleToLogRows(sale));
  });
  return rows;
}

function getConsolidatedSalesLogRows() {
  const sheetRows = Array.isArray(state.salesLog) ? state.salesLog : [];
  const sheetIds = new Set(sheetRows.map(r => r && r.id).filter(Boolean));
  const pendingIds = new Set(
    (state.pendingSyncQueue || [])
      .filter(q => q && q.payload && q.payload.action === 'RECORD_SALE' && q.payload.sale && q.payload.sale.id)
      .map(q => q.payload.sale.id)
  );
  const unsyncedLocalRows = [];
  state.sales.forEach(sale => {
    if (sale && sale.id && (!sheetIds.has(sale.id) || pendingIds.has(sale.id))) {
      if (!sheetIds.has(sale.id)) {
        unsyncedLocalRows.push(...saleToLogRows(sale));
      }
    }
  });
  const combined = [...sheetRows, ...unsyncedLocalRows];
  const groups = [];
  const groupMap = new Map();
  combined.forEach((r, idx) => {
    if (!r) return;
    const rawId = String(r.id || '').trim();
    const gKey = rawId ? `ID::${rawId}` : `ROW::${idx}`;
    const parsed = parseFlexibleDate(r.date);
    const ms = parsed ? parsed.getTime() : 0;
    let group = groupMap.get(gKey);
    if (!group) {
      group = { order: idx, maxMs: ms, rows: [] };
      groupMap.set(gKey, group);
      groups.push(group);
    } else if (ms > group.maxMs) {
      group.maxMs = ms;
    }
    group.rows.push(r);
  });

  // Latest sales on top while keeping multi-item rows within the same bill in natural order
  groups.sort((a, b) => {
    if (b.maxMs !== a.maxMs) return b.maxMs - a.maxMs;
    return b.order - a.order;
  });

  const sortedRows = [];
  groups.forEach(g => sortedRows.push(...g.rows));
  return sortedRows;
}

function renderSalesLogView() {
  const allRows = getConsolidatedSalesLogRows();
  const route = state.salesLogRoute || 'All';
  const query = (state.salesLogQuery || '').toLowerCase().trim();

  const filteredRows = allRows.filter(r => {
    const matchRoute = route === 'All' || r.area === route;
    const matchQuery = !query ||
      String(r.shopName || '').toLowerCase().includes(query) ||
      String(r.shopKey || '').toLowerCase().includes(query) ||
      String(r.id || '').toLowerCase().includes(query) ||
      String(r.productName || '').toLowerCase().includes(query) ||
      String(r.cashType || '').toLowerCase().includes(query);
    return matchRoute && matchQuery;
  });

  const totalQty = filteredRows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
  const totalAmount = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.total) || 0), 0));
  const totalPaid = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.amountPaid) || 0), 0));
  const totalBalance = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.balance) || 0), 0));

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Sales Log (Detailed 12-Column Register)</h1>
          <p class="text-sm text-slate-500">Complete product-level breakdown synced with the Google Sheet <code>SALES LOG</code> (Product Total vs Net Payable separated).</p>
        </div>
        <button type="button" onclick="exportSalesCSV()" class="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
          ${uiIcon('download', 'w-4 h-4')}
          <span>Export Sales CSV</span>
        </button>
      </div>

      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Log Entries</div>
          <div id="sales-log-stat-count" class="text-xl font-bold text-slate-900 mt-1">${filteredRows.length}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Qty Purchased</div>
          <div id="sales-log-stat-qty" class="text-xl font-bold text-blue-600 mt-1">${totalQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total Sales / Paid</div>
          <div id="sales-log-stat-amt" class="text-lg font-bold text-emerald-600 mt-1">₹${formatCurrency(totalAmount)} / ₹${formatCurrency(totalPaid)}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total Balance</div>
          <div id="sales-log-stat-bal" class="text-xl font-bold text-amber-600 mt-1">₹${formatCurrency(totalBalance)}</div>
        </div>
      </div>

      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center">
        <div class="flex flex-wrap gap-1 text-xs w-full md:w-auto">
          ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
            <button type="button" data-sl-route="${escapeHtml(r)}" onclick="setSalesLogRoute('${safeJsArg(r)}')" class="px-3 py-1.5 rounded-lg font-semibold transition ${route === r ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              ${escapeHtml(r)}
            </button>
          `).join('')}
        </div>
        <div class="relative w-full md:w-80">
          ${uiIcon('search', 'w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none')}
          <input type="text" id="sales-log-search" value="${escapeHtml(state.salesLogQuery || '')}" oninput="filterSalesLog(this.value)" placeholder="Search shop, landmark, bill #, item..." aria-label="Search sales log" class="w-full pl-9 pr-8 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
          <button type="button" id="sales-log-search-clear" onclick="filterSalesLog('')" aria-label="Clear sales log search" class="${state.salesLogQuery ? '' : 'hidden '}absolute right-1 top-1 px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
        </div>
      </div>

      <div id="sales-log-table-wrap" class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        ${renderSalesLogTableHtml(filteredRows)}
      </div>
    </div>
  `;
}

function getFilteredSalesLogRows() {
  const allRows = getConsolidatedSalesLogRows();
  const route = state.salesLogRoute || 'All';
  const query = (state.salesLogQuery || '').toLowerCase().trim();
  return allRows.filter(r => {
    const matchRoute = route === 'All' || r.area === route;
    const matchQuery = !query ||
      String(r.shopName || '').toLowerCase().includes(query) ||
      String(r.shopKey || '').toLowerCase().includes(query) ||
      String(r.id || '').toLowerCase().includes(query) ||
      String(r.productName || '').toLowerCase().includes(query) ||
      String(r.cashType || '').toLowerCase().includes(query);
    return matchRoute && matchQuery;
  });
}

function renderSalesLogTableHtml(filteredRows) {
  if (!filteredRows || filteredRows.length === 0) {
    return `
      <div class="text-center py-10 px-4 text-slate-500 text-xs">
        <p class="font-semibold text-slate-700 text-sm">No matching Sales Log entries yet.</p>
        <p class="mt-1">Complete a delivery bill in Route POS to record detailed product sales.</p>
      </div>
    `;
  }
  return `
    <div class="table-wrapper sales-log-wrapper" tabindex="0" role="region" aria-label="Sales Log Table">
      <table id="sales-log-table">
        <caption class="visually-hidden">Detailed 12-column Sales Log</caption>
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col">ID</th>
            <th scope="col">Shop</th>
            <th scope="col">Area</th>
            <th scope="col">Product Name</th>
            <th scope="col">Quantity Purchased</th>
            <th scope="col">Remaining in Stock</th>
            <th scope="col">Total (₹)</th>
            <th scope="col">Net Payable (₹)</th>
            <th scope="col">Amount Paid (₹)</th>
            <th scope="col">Balance (₹)</th>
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
            return `
            <tr>
              <td class="text-xs text-slate-500 whitespace-nowrap">${escapeHtml(formatDateTimeIST(r.date) || r.date || '')}</td>
              <td class="font-mono text-xs font-semibold text-slate-700">${escapeHtml(r.id)}</td>
              <th scope="row" class="font-bold text-slate-900">
                <div>${escapeHtml(r.shopName)}</div>
                ${rLandmark ? `<div class="text-[11px] font-normal text-slate-500">${escapeHtml(rLandmark)}</div>` : ''}
              </th>
              <td><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700 font-medium">${escapeHtml(r.area)}</span></td>
              <td class="font-semibold text-slate-900">${escapeHtml(r.productName)}</td>
              <td class="font-bold text-blue-600">${r.qty}</td>
              <td class="font-semibold text-slate-700">${r.remainingStock === '' ? '—' : escapeHtml(r.remainingStock)}</td>
              <td class="font-bold text-slate-900">₹${formatCurrency(r.total)}</td>
              <td class="font-semibold text-blue-700">${netLabel}</td>
              <td class="font-semibold text-emerald-600">₹${formatCurrency(r.amountPaid)}</td>
              <td class="font-semibold ${(Number(r.balance) || 0) > 0 ? 'text-amber-600' : 'text-slate-500'}">₹${formatCurrency(r.balance)}</td>
              <td><span class="px-2 py-0.5 text-xs rounded-full bg-blue-50 text-blue-700 font-semibold">${escapeHtml(r.cashType || 'Cash')}</span></td>
            </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function refreshSalesLogDOM() {
  const activeRoute = state.salesLogRoute || 'All';
  document.querySelectorAll('[data-sl-route]').forEach(btn => {
    const isMatch = btn.getAttribute('data-sl-route') === activeRoute;
    btn.className = `px-3 py-1.5 rounded-lg font-semibold transition ${isMatch ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
  });
  const input = document.getElementById('sales-log-search');
  if (input && input.value !== (state.salesLogQuery || '')) {
    input.value = state.salesLogQuery || '';
  }
  const clearBtn = document.getElementById('sales-log-search-clear');
  if (clearBtn && clearBtn.classList) {
    clearBtn.classList.toggle('hidden', !(state.salesLogQuery || ''));
  }
  const wrap = document.getElementById('sales-log-table-wrap');
  if (wrap) {
    const filteredRows = getFilteredSalesLogRows();
    const totalQty = filteredRows.reduce((a, r) => a + (Number(r.qty) || 0), 0);
    const totalAmount = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.total) || 0), 0));
    const totalPaid = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.amountPaid) || 0), 0));
    const totalBalance = roundMoney(filteredRows.reduce((a, r) => a + (Number(r.balance) || 0), 0));
    const cEl = document.getElementById('sales-log-stat-count');
    const qEl = document.getElementById('sales-log-stat-qty');
    const aEl = document.getElementById('sales-log-stat-amt');
    const bEl = document.getElementById('sales-log-stat-bal');
    if (cEl) cEl.textContent = String(filteredRows.length);
    if (qEl) qEl.textContent = `${totalQty} Units`;
    if (aEl) aEl.textContent = `₹${formatCurrency(totalAmount)} / ₹${formatCurrency(totalPaid)}`;
    if (bEl) bEl.textContent = `₹${formatCurrency(totalBalance)}`;
    wrap.innerHTML = renderSalesLogTableHtml(filteredRows);
    return true;
  }
  return false;
}

function setSalesLogRoute(route) {
  state.salesLogRoute = route || 'All';
  if (refreshSalesLogDOM()) return;
  renderCurrentTab();
}

function filterSalesLog(val) {
  state.salesLogQuery = val || '';
  if (refreshSalesLogDOM()) return;
  renderCurrentTab();
  const refocused = document.querySelector('#main-content input[aria-label="Search sales log"]');
  if (refocused) {
    refocused.focus();
    refocused.setSelectionRange(refocused.value.length, refocused.value.length);
  }
}
