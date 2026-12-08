/**
 * MOHANA TRADERS — PURE LEDGER, DASHBOARD METRICS, SALES LOG & CSV EXPORT LOGIC
 * Strictly logic-only: zero DOM markup or UI calls.
 */

function inferProductRateByName(productName, fallbackQty, fallbackLineTotal) {
  const norm = normalizeProductName(productName);
  const prod = (state.products || []).find(p => normalizeProductName(p.name) === norm) ||
    (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === norm);
  if (prod && Number(prod.rate) > 0) return roundMoney(prod.rate);
  if (fallbackQty > 0 && fallbackLineTotal > 0) return roundMoney(fallbackLineTotal / fallbackQty);
  return 0;
}

function getBillProductSales(sale) {
  if (!sale) return 0;
  if (sale.subtotal !== undefined && sale.subtotal !== null) return roundMoney(sale.subtotal);
  if (Array.isArray(sale.items) && sale.items.length > 0) {
    return roundMoney(sale.items.reduce((sum, it) => {
      if (it.lineTotal !== undefined && it.lineTotal !== null) return sum + roundMoney(it.lineTotal);
      return sum + roundMoney((Number(it.qty) || 0) * (Number(it.rate) || 0));
    }, 0));
  }
  return roundMoney(Math.max(0, (Number(sale.totalAmount) || 0) - (Number(sale.previousBalance) || 0)));
}

function getMergedBills(options = {}) {
  const mergedMap = new Map();
  const sheetRows = Array.isArray(state.salesLog) ? state.salesLog : [];
  const localSales = Array.isArray(state.sales) ? state.sales : [];

  const localQueuesById = new Map();
  localSales.forEach(s => {
    if (!s || !s.id) return;
    if (!localQueuesById.has(s.id)) localQueuesById.set(s.id, []);
    localQueuesById.get(s.id).push(s);
  });
  const consumedLocalRefs = new Set();

  const sheetGroups = [];
  let activeGroup = null;
  let synthCounter = 0;

  sheetRows.forEach(row => {
    const rawId = row.id ? String(row.id).trim() : '';
    const rowPay = Number(row.amountPaid) || 0;
    const rowBal = Number(row.balance) || 0;
    const hasExplicitNetCol = row.netPayable !== undefined && row.netPayable !== '' && row.netPayable !== null;
    const rowNetPayable = hasExplicitNetCol ? (Number(row.netPayable) || 0) : null;

    if (
      rawId &&
      activeGroup &&
      activeGroup.id === rawId &&
      !((rowPay > 0 || rowBal > 0 || (rowNetPayable !== null && rowNetPayable > 0)) && (activeGroup._hasPayRow || activeGroup._hasBalanceRow || activeGroup._hasExplicitNetPayable))
    ) {
      activeGroup.rows.push(row);
      activeGroup.totalAmount = roundMoney(activeGroup.totalAmount + (Number(row.total) || 0));
      if (hasExplicitNetCol && rowNetPayable > 0 && !activeGroup._hasExplicitNetPayable) {
        activeGroup.netPayableAmount = roundMoney(rowNetPayable);
        activeGroup._hasExplicitNetPayable = true;
      }
      if (rowPay > 0 || (activeGroup.amountPaid === 0 && rowBal > 0)) {
        activeGroup.amountPaid = roundMoney(activeGroup.amountPaid + rowPay);
      }
      if (rowPay > 0) activeGroup._hasPayRow = true;
      if (rowBal > 0) {
        activeGroup.remainingBalance = roundMoney(rowBal);
        activeGroup._hasBalanceRow = true;
      }
      if (!activeGroup.shopKey && row.shopKey) activeGroup.shopKey = normalizeShopKey(row.shopKey);
      if (!activeGroup.area && row.area) activeGroup.area = row.area;
      if (!activeGroup.date && row.date) activeGroup.date = row.date;
      if (!activeGroup.cashType && row.cashType) activeGroup.cashType = row.cashType;
      return;
    }

    const groupId = rawId || `ROW-${++synthCounter}`;
    activeGroup = {
      id: groupId,
      date: row.date,
      shopKey: normalizeShopKey(row.shopKey),
      shopName: row.shopName,
      area: row.area || 'Tollgate',
      cashType: row.cashType || 'Cash',
      totalAmount: roundMoney(row.total),
      netPayableAmount: hasExplicitNetCol ? roundMoney(rowNetPayable) : 0,
      _hasExplicitNetPayable: hasExplicitNetCol,
      amountPaid: roundMoney(rowPay),
      remainingBalance: roundMoney(rowBal),
      _hasPayRow: rowPay > 0,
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
  if (options.respectRecentReset && state.settings && state.settings.recentListResetAt) {
    const recentResetMs = Date.parse(state.settings.recentListResetAt);
    if (!Number.isNaN(recentResetMs)) {
      resultList = resultList.filter(s => {
        const dt = parseFlexibleDate(s.date);
        return dt ? dt.getTime() >= recentResetMs : true;
      });
    }
  }
  return resultList;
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

  return getMergedBills({ respectRecentReset: true })
    .filter(s => {
      const saleDate = parseFlexibleDate(s.date);
      if (!saleDate) return false;
      if (!isDashboardTodayDate(saleDate, syncedToday)) return false;
      if (resetMs && !Number.isNaN(resetMs) && saleDate.getTime() < resetMs) return false;
      return true;
    })
    .slice()
    .reverse();
}

function getEarlierTodayBillsCount() {
  const syncedToday = getSyncedNow();
  const resetDt = state.settings.dailyListResetAt ? parseFlexibleDate(state.settings.dailyListResetAt) : null;
  const resetMs = resetDt ? resetDt.getTime() : 0;
  if (!resetMs || Number.isNaN(resetMs)) return 0;

  return getMergedBills({ respectRecentReset: true }).filter(s => {
    const saleDate = parseFlexibleDate(s.date);
    if (!saleDate) return false;
    return isDashboardTodayDate(saleDate, syncedToday) && saleDate.getTime() < resetMs;
  }).length;
}

function getRecentBills() {
  return getMergedBills({ respectRecentReset: true }).slice(-50).reverse();
}

function confirmMakeFreshDailyList() {
  state.settings.dailyListResetAt = new Date().toISOString();
  state.homeBillsView = 'daily';
  saveToStorage();
  emitEvent('data:bills', { action: 'fresh-daily' });
  emitEvent('toast', { message: 'Started a fresh Daily Bills list! Older bills stay safely in Recent List & Sales Log.' });
}

function restoreTodayBillsInFreshList() {
  state.settings.dailyListResetAt = null;
  state.homeBillsView = 'daily';
  saveToStorage();
  emitEvent('data:bills', { action: 'restore-daily' });
  emitEvent('toast', { message: 'Restored all of today’s delivery bills in Fresh List.' });
}

function confirmClearAllBillsHistory() {
  const nowIso = new Date().toISOString();
  state.settings.dailyListResetAt = nowIso;
  state.settings.recentListResetAt = nowIso;
  state.homeBillsView = 'daily';
  saveToStorage();
  emitEvent('data:bills', { action: 'clear-history' });
  emitEvent('toast', { message: 'Cleared Fresh & Recent Bills views on this device (Sheet history unchanged).' });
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

function getOverviewSummaryMetrics() {
  const syncedNow = getSyncedNow();
  const allMergedBills = getMergedBills();
  const recentTotalCount = getMergedBills({ respectRecentReset: true }).length;
  const todaySalesList = allMergedBills.filter(s => isDashboardTodayDate(s.date, syncedNow));
  const todayRevenue = roundMoney(todaySalesList.reduce((acc, s) => acc + getBillProductSales(s), 0));
  const todayBillCash = roundMoney(todaySalesList.reduce((acc, s) => acc + (Number(s.amountPaid) || 0), 0));
  const todayPaymentsList = (state.payments || []).filter(p => p && isDashboardTodayDate(p.date, syncedNow));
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

  (state.shops || []).forEach(s => {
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

  return {
    syncedNow,
    recentTotalCount,
    todaySalesList,
    todayRevenue,
    todayDueCollected,
    todayCash,
    todayOutstanding,
    routeStats,
    activeBillsView,
    dailyBills,
    recentBills,
    earlierTodayCount,
    displayedBills,
    displayedTotal,
    resetTimeLabel
  };
}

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

  groups.sort((a, b) => {
    if (b.maxMs !== a.maxMs) return b.maxMs - a.maxMs;
    return b.order - a.order;
  });

  const sortedRows = [];
  groups.forEach(g => sortedRows.push(...g.rows));
  return sortedRows;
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

function buildJSONBackupString() {
  return JSON.stringify(state, null, 2);
}

function buildSalesCSVString() {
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
  return csv;
}

function buildShopsCSVString() {
  let csv = 'Sl,Shop Name,Route,Phone,Outstanding Balance (INR),Landmark,Shop ID\n';
  (state.shops || []).forEach((s, idx) => {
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
  return csv;
}

Object.assign(MTLogic, {
  inferProductRateByName,
  getBillProductSales,
  getMergedBills,
  isDashboardTodayDate,
  getDailyFreshBills,
  getEarlierTodayBillsCount,
  getRecentBills,
  confirmMakeFreshDailyList,
  restoreTodayBillsInFreshList,
  confirmClearAllBillsHistory,
  computeTodayOutstandingDues,
  getOverviewSummaryMetrics,
  saleToLogRows,
  buildSalesLogRowsFromLocalSales,
  getConsolidatedSalesLogRows,
  getFilteredSalesLogRows,
  buildJSONBackupString,
  buildSalesCSVString,
  buildShopsCSVString
});
