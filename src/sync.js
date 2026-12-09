/**
 * MOHANA TRADERS — GOOGLE SHEETS SYNC ENGINE & OFFLINE QUEUE
 * Domain module: Offline write coalescing, queue flushing, backward-compatible fallbacks,
 * remote payload reconciliation, payments/suppliers sync, and adaptive mobile background polling.
 */

let consecutiveSyncFailures = 0;

function applyFetchTimeout(fetchOpts, timeoutMs = 20000) {
  if (typeof AbortController === 'undefined' || !fetchOpts || fetchOpts.signal) {
    return fetchOpts;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  if (typeof timer.unref === 'function') timer.unref();
  return { ...fetchOpts, signal: controller.signal };
}

async function postToGoogleSheet(payload, options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) throw new Error('No Google Sheet Web App URL configured');

  const body = JSON.stringify(payload);
  const fetchOpts = {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: body
  };
  if (options.keepalive && body.length < 60000) {
    fetchOpts.keepalive = true;
  }

  const res = await fetch(url, applyFetchTimeout(fetchOpts));
  const text = await res.text();
  let result;
  try {
    result = JSON.parse(text);
  } catch (err) {
    throw new Error('Unexpected response from Google Sheet Web App (check "Who has access: Anyone")');
  }

  if (!res.ok || result.status !== 'success') {
    throw new Error(result.message || `Google Sheet returned HTTP ${res.status}`);
  }

  return result;
}

/**
 * Coalesce redundant offline writes cleanly and propagate Shop ID changes across queued sales/payments.
 */
function enqueueSyncPayload(payload, options = {}) {
  if (!Array.isArray(state.pendingSyncQueue)) {
    state.pendingSyncQueue = [];
  }

  if (payload.action === 'UPDATE_PRODUCT_PRICE') {
    const norm = normalizeProductName(payload.name);
    const queuedAdd = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'ADD_PRODUCT' &&
        normalizeProductName(q.payload.product && q.payload.product.name) === norm
    );
    if (queuedAdd) {
      queuedAdd.payload.product.rate = payload.rate;
      if (payload.category) queuedAdd.payload.product.category = payload.category;
      if (payload.stock !== undefined) queuedAdd.payload.product.stock = payload.stock;
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) ||
        !(q.payload.action === 'UPDATE_PRODUCT_PRICE' && normalizeProductName(q.payload.name) === norm)
    );
  } else if (payload.action === 'UPDATE_PRODUCT_STOCK') {
    const norm = normalizeProductName(payload.name);
    const queuedAdd = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'ADD_PRODUCT' &&
        normalizeProductName(q.payload.product && q.payload.product.name) === norm
    );
    if (queuedAdd) {
      queuedAdd.payload.product.stock = payload.stock;
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
    const queuedPrice = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'UPDATE_PRODUCT_PRICE' &&
        normalizeProductName(q.payload.name) === norm
    );
    if (queuedPrice) {
      queuedPrice.payload.stock = payload.stock;
      queuedPrice.successMessage = options.successMessage || queuedPrice.successMessage;
      saveToStorage();
      return;
    }
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) ||
        !(q.payload.action === 'UPDATE_PRODUCT_STOCK' && normalizeProductName(q.payload.name) === norm)
    );
  } else if (payload.action === 'UPDATE_DAILY_TAKEN' || payload.action === 'SET_DAILY_GOODS') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) || (q.payload.action !== 'UPDATE_DAILY_TAKEN' && q.payload.action !== 'SET_DAILY_GOODS')
    );
  } else if (payload.action === 'ADD_DAILY_GOOD' || payload.action === 'REMOVE_DAILY_GOOD') {
    const norm = normalizeProductName(payload.productName);
    const delta = payload.action === 'ADD_DAILY_GOOD' ? (Number(payload.qty) || 0) : -(Number(payload.qty) || 0);
    const queuedIdx = state.pendingSyncQueue.findIndex(
      q => !currentAttemptedSyncIds.has(q.id) &&
        (q.payload.action === 'ADD_DAILY_GOOD' || q.payload.action === 'REMOVE_DAILY_GOOD') &&
        normalizeProductName(q.payload.productName) === norm
    );
    if (queuedIdx !== -1 && delta !== 0) {
      const existing = state.pendingSyncQueue[queuedIdx];
      const prevDelta = existing.payload.action === 'ADD_DAILY_GOOD' ? (Number(existing.payload.qty) || 0) : -(Number(existing.payload.qty) || 0);
      const netDelta = prevDelta + delta;
      if (netDelta === 0) {
        state.pendingSyncQueue.splice(queuedIdx, 1);
      } else {
        existing.payload = {
          action: netDelta > 0 ? 'ADD_DAILY_GOOD' : 'REMOVE_DAILY_GOOD',
          productName: existing.payload.productName || payload.productName,
          qty: Math.abs(netDelta)
        };
        existing.opId = typeof generateSessionOpId === 'function' ? generateSessionOpId() : existing.opId;
        existing.successMessage = options.successMessage || existing.successMessage;
      }
      saveToStorage();
      return;
    }
  } else if (payload.action === 'RESET_DAILY_GOODS') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) ||
        !['ADD_DAILY_GOOD', 'REMOVE_DAILY_GOOD', 'SET_DAILY_GOODS', 'UPDATE_DAILY_TAKEN', 'RESET_DAILY_GOODS'].includes(q.payload.action)
    );
  } else if (payload.action === 'UPDATE_SHOP' && payload.shop) {
    const oldKey = normalizeShopKey(payload.oldShopKey || payload.shop.oldShopKey || payload.shop.shopKey);
    const newKey = normalizeShopKey(payload.newShopKey || payload.shop.newShopKey || payload.shop.shopKey);

    // Keep any unattempted offline sales/payments in queue aligned with updated Shop ID & details
    state.pendingSyncQueue.forEach(q => {
      if (!q || currentAttemptedSyncIds.has(q.id) || !q.payload) return;
      if (q.payload.action === 'RECORD_SALE' && q.payload.sale) {
        const sk = normalizeShopKey(q.payload.sale.shopKey);
        if ((oldKey && sk === oldKey) || (payload.shop.id && q.payload.sale.shopId === payload.shop.id)) {
          q.payload.sale.shopKey = newKey || sk;
          q.payload.sale.shopName = payload.shop.name;
          q.payload.sale.area = payload.shop.area;
          q.payload.sale.landmark = payload.shop.landmark || '';
        }
      } else if (q.payload.action === 'RECORD_PAYMENT' && q.payload.payment) {
        const pk = normalizeShopKey(q.payload.payment.shopKey);
        if ((oldKey && pk === oldKey) || (payload.shop.id && q.payload.payment.shopId === payload.shop.id)) {
          q.payload.payment.shopKey = newKey || pk;
          q.payload.payment.shopName = payload.shop.name;
          q.payload.payment.area = payload.shop.area;
          q.payload.payment.landmark = payload.shop.landmark || '';
        }
      }
    });

    const queuedAdd = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'ADD_SHOP' &&
        q.payload.shop &&
        ((oldKey && normalizeShopKey(q.payload.shop.shopKey) === oldKey) ||
         (payload.shop.id && q.payload.shop.id === payload.shop.id))
    );
    if (queuedAdd) {
      queuedAdd.payload.shop = { ...queuedAdd.payload.shop, ...payload.shop };
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }

    const existingUpdate = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'UPDATE_SHOP' &&
        q.payload.shop &&
        ((oldKey && normalizeShopKey(q.payload.shop.shopKey) === oldKey) ||
         (payload.shop.id && q.payload.shop.id === payload.shop.id))
    );
    if (existingUpdate) {
      const initialOldKey = normalizeShopKey(existingUpdate.payload.oldShopKey || existingUpdate.payload.shop.oldShopKey);
      existingUpdate.payload.shop = { ...existingUpdate.payload.shop, ...payload.shop, oldShopKey: initialOldKey || oldKey };
      existingUpdate.payload.oldShopKey = initialOldKey || oldKey;
      existingUpdate.payload.newShopKey = newKey;
      delete existingUpdate._unsupportedOnBackendVersion;
      existingUpdate.successMessage = options.successMessage || existingUpdate.successMessage;
      saveToStorage();
      return;
    }
  } else if (payload.action === 'ADD_PRODUCT' && payload.product) {
    const norm = normalizeProductName(payload.product.name);
    const queuedAdd = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'ADD_PRODUCT' &&
        normalizeProductName(q.payload.product && q.payload.product.name) === norm
    );
    if (queuedAdd) {
      queuedAdd.payload.product = { ...queuedAdd.payload.product, ...payload.product };
      queuedAdd.successMessage = options.successMessage || queuedAdd.successMessage;
      saveToStorage();
      return;
    }
  } else if (payload.action === 'RECORD_SALE' && payload.sale && payload.sale.id) {
    const dupSale = state.pendingSyncQueue.find(
      q => q &&
        q.payload &&
        q.payload.action === 'RECORD_SALE' &&
        q.payload.sale &&
        q.payload.sale.id === payload.sale.id
    );
    if (dupSale) {
      return;
    }
  } else if (payload.action === 'DELETE_SALE' && payload.saleId) {
    const unattemptedSaleIdx = state.pendingSyncQueue.findIndex(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'RECORD_SALE' &&
        q.payload.sale &&
        q.payload.sale.id === payload.saleId
    );
    if (unattemptedSaleIdx !== -1) {
      state.pendingSyncQueue.splice(unattemptedSaleIdx, 1);
      if (!(typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled())) {
        saveToStorage();
        return;
      }
    }
    const dupDelete = state.pendingSyncQueue.find(
      q => !currentAttemptedSyncIds.has(q.id) &&
        q.payload.action === 'DELETE_SALE' &&
        q.payload.saleId === payload.saleId
    );
    if (dupDelete) {
      dupDelete.payload = { ...dupDelete.payload, ...payload };
      saveToStorage();
      return;
    }
  } else if (payload.action === 'RECORD_PAYMENT' && payload.payment && payload.payment.id) {
    const dupPay = state.pendingSyncQueue.find(
      q => q &&
        q.payload &&
        q.payload.action === 'RECORD_PAYMENT' &&
        q.payload.payment &&
        q.payload.payment.id === payload.payment.id
    );
    if (dupPay) {
      return;
    }
  } else if (payload.action === 'CLEAR_DASHBOARD_ALL' || payload.action === 'RESTORE_DASHBOARD_ALL') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) ||
        (q.payload.action !== 'CLEAR_DASHBOARD_ALL' && q.payload.action !== 'RESTORE_DASHBOARD_ALL')
    );
  } else if (payload.action === 'SYNC_ALL') {
    state.pendingSyncQueue = state.pendingSyncQueue.filter(
      q => currentAttemptedSyncIds.has(q.id) || q.payload.action !== 'SYNC_ALL'
    );
  }

  state.pendingSyncQueue.push({
    id: 'SYNC-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
    opId: typeof generateSessionOpId === 'function' ? generateSessionOpId() : ('OP-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
    payload: payload,
    successMessage: options.successMessage || ''
  });
  saveToStorage();
}

async function syncDiffFallbackToSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'action=GET_ALL&_t=' + Date.now(), {
    mode: 'cors',
    credentials: 'omit',
    cache: 'no-store'
  });
  const remote = await res.json();
  if (remote.status !== 'success') {
    throw new Error(remote.message || 'Could not fetch sheet state for fallback sync');
  }

  const remoteProdMap = new Map();
  (remote.products || []).forEach(p => {
    remoteProdMap.set(normalizeProductName(p.name), p);
  });

  for (const prod of state.products) {
    const norm = normalizeProductName(prod.name);
    const remoteProd = remoteProdMap.get(norm);
    if (!remoteProd) {
      await postToGoogleSheet({ action: 'ADD_PRODUCT', product: prod });
    } else if (Number(remoteProd.rate) !== Number(prod.rate)) {
      await postToGoogleSheet({
        action: 'UPDATE_PRODUCT_PRICE',
        productId: prod.id,
        name: prod.name,
        rate: prod.rate,
        category: prod.category
      });
    }
  }

  const remoteShopKeys = new Set();
  const remoteShopSignatures = new Set();
  (remote.shops || []).forEach(s => {
    const k = normalizeShopKey(s.shopKey);
    if (k) remoteShopKeys.add(k);
    remoteShopSignatures.add(`${normalizeProductName(s.name)}||${normalizeAreaName(s.area)}||${normalizeProductName(s.landmark)}`);
  });
  for (const shop of state.shops) {
    const k = normalizeShopKey(shop.shopKey);
    const sig = `${normalizeProductName(shop.name)}||${normalizeAreaName(shop.area)}||${normalizeProductName(shop.landmark)}`;
    const existsRemotely = (k && remoteShopKeys.size > 0) ? remoteShopKeys.has(k) : remoteShopSignatures.has(sig);
    if (!existsRemotely) {
      await postToGoogleSheet({ action: 'ADD_SHOP', shop: shop });
    }
  }

  if (state.dailyTaken && state.dailyTaken.length > 0) {
    await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
  }
}

function applyRemoteDeltaToState(delta) {
  if (!delta || typeof delta !== 'object') return;

  const updatedProductsList = [];
  if (delta.updatedProduct && typeof delta.updatedProduct === 'object') updatedProductsList.push(delta.updatedProduct);
  if (Array.isArray(delta.updatedProducts)) updatedProductsList.push(...delta.updatedProducts);
  updatedProductsList.forEach(rp => {
    if (!rp || !rp.name) return;
    const norm = normalizeProductName(rp.name);
    const localProd = (state.products || []).find(p => normalizeProductName(p.name) === norm);
    if (localProd) {
      if (rp.rate !== undefined) localProd.rate = Number(rp.rate) || 0;
      if (rp.stock !== undefined) localProd.stock = Math.max(0, Number(rp.stock) || 0);
      if (rp.category) localProd.category = rp.category;
    }
  });

  if (Array.isArray(delta.updatedDailyTaken) && delta.updatedDailyTaken.length > 0) {
    delta.updatedDailyTaken.forEach(rd => {
      if (!rd || !rd.productName) return;
      const norm = normalizeProductName(rd.productName);
      const localDt = (state.dailyTaken || []).find(d => normalizeProductName(d.productName) === norm);
      if (localDt) {
        if (rd.rate !== undefined) localDt.rate = Number(rd.rate) || 0;
        if (rd.taken !== undefined) localDt.taken = Number(rd.taken) || 0;
        if (rd.sales !== undefined) localDt.sales = Number(rd.sales) || 0;
        if (rd.return !== undefined) localDt.return = Number(rd.return) || 0;
        if (rd.salesPrice !== undefined) localDt.salesPrice = Number(rd.salesPrice) || 0;
      } else {
        if (!Array.isArray(state.dailyTaken)) state.dailyTaken = [];
        state.dailyTaken.push({ ...rd });
      }
    });
  }

  const updatedShopsList = [];
  if (delta.updatedShop && typeof delta.updatedShop === 'object') updatedShopsList.push(delta.updatedShop);
  if (Array.isArray(delta.updatedShops)) updatedShopsList.push(...delta.updatedShops);
  updatedShopsList.forEach(rs => {
    if (!rs) return;
    const oldKey = normalizeShopKey(delta.oldShopKey || rs.oldShopKey);
    const rsKey = normalizeShopKey(rs.shopKey || delta.newShopKey);
    const match = (oldKey && (state.shops || []).find(s => normalizeShopKey(s.shopKey) === oldKey)) ||
      resolveMatchingShop(rs.name, rs.area, rsKey, rs.landmark);
    if (match) {
      if (rs.name) match.name = rs.name;
      if (rs.area) match.area = normalizeAreaName(rs.area);
      if (rs.landmark !== undefined) match.landmark = rs.landmark;
      if (rs.phone !== undefined) match.phone = rs.phone;
      if (rsKey) match.shopKey = rsKey;
      if (rs.previousBalance !== undefined) match.previousBalance = Number(rs.previousBalance) || 0;
    }
  });

  if (delta.deletedSaleId) {
    const delId = String(delta.deletedSaleId).trim();
    if (Array.isArray(state.salesLog)) {
      state.salesLog = state.salesLog.filter(r => !(r && String(r.id || '').trim() === delId));
    }
    if (Array.isArray(state.sales)) {
      state.sales = state.sales.filter(s => !(s && String(s.id || '').trim() === delId));
    }
    if (Array.isArray(state.settings && state.settings.deletedBillIds)) {
      state.settings.deletedBillIds = state.settings.deletedBillIds.filter(id => String(id) !== delId);
    }
  }

  if (Array.isArray(delta.appendedSalesLog) && delta.appendedSalesLog.length > 0) {
    const addedIds = new Set(delta.appendedSalesLog.map(r => r && String(r.id || '').trim()).filter(Boolean));
    if (!Array.isArray(state.salesLog)) state.salesLog = [];
    state.salesLog = [
      ...state.salesLog.filter(r => !(r && addedIds.has(String(r.id || '').trim()))),
      ...delta.appendedSalesLog
    ];
    if (Array.isArray(state.sales)) {
      state.sales.forEach(s => {
        if (s && s.id && addedIds.has(String(s.id).trim())) {
          s._syncedToSheet = true;
        }
      });
    }
  }

  if (delta.appendedPayment && delta.appendedPayment.id) {
    const rp = delta.appendedPayment;
    if (!Array.isArray(state.payments)) state.payments = [];
    const matched = resolveMatchingShop(rp.shopName, '', rp.shopKey);
    const idx = state.payments.findIndex(p => p && p.id === rp.id);
    const normPay = {
      ...rp,
      shopId: matched ? matched.id : '',
      area: matched ? matched.area : '',
      _syncedToSheet: true
    };
    if (idx !== -1) state.payments[idx] = { ...state.payments[idx], ...normPay };
    else state.payments.push(normPay);
  }
}

function applyRemotePayloadToState(result) {
  if (!result || result.status !== 'success') return;
  syncServerClockFromResponse(result);
  if (result.sheetUrl) state.settings.liveSheetUrl = result.sheetUrl;
  if (result.sheetId) state.settings.liveSheetId = result.sheetId;
  if (result.sheetName) state.settings.liveSheetName = result.sheetName;
  if (result.syncVersion !== undefined && result.syncVersion !== null) {
    state.settings.sheetSyncVersion = String(result.syncVersion);
  }
  if (result.version !== undefined && result.version !== null) {
    state.settings.backendVersion = Number(result.version) || state.settings.backendVersion;
    if (Number(result.version) >= 8) {
      state.backendUnsupportedAction = null;
      (state.pendingSyncQueue || []).forEach(q => {
        if (q && q._unsupportedOnBackendVersion) {
          delete q._unsupportedOnBackendVersion;
        }
      });
    }
  }

  const hasPendingGlobalDash = (state.pendingSyncQueue || []).some(
    q => q && q.payload && (q.payload.action === 'CLEAR_DASHBOARD_ALL' || q.payload.action === 'RESTORE_DASHBOARD_ALL')
  );
  if (result.globalDashboardMeta && typeof result.globalDashboardMeta === 'object' && !hasPendingGlobalDash) {
    const gm = result.globalDashboardMeta;
    const prevGlobalClearedAt = state.settings.globalDashboardClearedAt || null;
    const prevGlobalUpdatedAt = state.settings.globalDashboardUpdatedAt || null;
    const nextGlobalClearedAt = gm.dashboardClearedAt || null;
    const nextGlobalUpdatedAt = gm.updatedAt || null;

    state.settings.globalDashboardClearedAt = nextGlobalClearedAt;
    state.settings.globalDashboardClearedBillIds = Array.isArray(gm.dashboardClearedBillIds)
      ? Array.from(new Set(gm.dashboardClearedBillIds.filter(Boolean).map(String)))
      : [];
    state.settings.globalDashboardClearedPaymentIds = Array.isArray(gm.dashboardClearedPaymentIds)
      ? Array.from(new Set(gm.dashboardClearedPaymentIds.filter(Boolean).map(String)))
      : [];
    state.settings.globalDashboardUpdatedAt = nextGlobalUpdatedAt;

    if (!nextGlobalClearedAt) {
      state.settings.localRestoreAfterGlobalAt = null;
    } else if (
      state.settings.localRestoreAfterGlobalAt &&
      (nextGlobalClearedAt !== prevGlobalClearedAt || (nextGlobalUpdatedAt && nextGlobalUpdatedAt !== prevGlobalUpdatedAt))
    ) {
      state.settings.localRestoreAfterGlobalAt = null;
    }
  }

  if (result.delta && typeof result.delta === 'object') {
    applyRemoteDeltaToState(result.delta);
  }

  if (hasPendingCatalogWrites()) return;

  if (Array.isArray(result.products) && result.products.length > 0) {
    const localProdMap = new Map(
      (state.products || []).map(p => [normalizeProductName(p.name), p])
    );
    state.products = result.products.map(rp => {
      const lp = localProdMap.get(normalizeProductName(rp.name));
      return (lp && lp.unit && lp.unit !== 'pkt') ? { ...rp, unit: lp.unit } : rp;
    });

    // Sync active POS cart item rates if Sheet catalog rates changed while cashier is billing
    if (Array.isArray(state.cart) && state.cart.length > 0) {
      const remoteProdByNorm = new Map(state.products.map(p => [normalizeProductName(p.name), p]));
      let priceAdjusted = false;
      state.cart.forEach(item => {
        const updatedProd = remoteProdByNorm.get(normalizeProductName(item.name));
        if (updatedProd && Number(updatedProd.rate) !== Number(item.rate)) {
          item.rate = Number(updatedProd.rate);
          priceAdjusted = true;
        }
      });
      if (priceAdjusted && typeof showToast === 'function' && state.currentTab === 'pos') {
        showToast('Product rates updated from Google Sheet — cart totals refreshed.');
      }
    }
  }

  const pendingSaleIds = new Set();
  const pendingDeleteSaleIds = new Set();
  const pendingPaymentIds = new Set();
  const pendingShopKeys = new Set();
  const pendingLegacyShopNames = new Set();
  const deferredEditedShopsByKey = new Map();
  let hasPendingSyncAll = false;

  (state.pendingSyncQueue || []).forEach(q => {
    const p = q && q.payload;
    if (!p) return;
    if (p.action === 'SYNC_ALL') hasPendingSyncAll = true;
    else if (p.action === 'RECORD_SALE' && p.sale) {
      if (p.sale.id) pendingSaleIds.add(p.sale.id);
      const k = normalizeShopKey(p.sale.shopKey);
      if (k) pendingShopKeys.add(k);
      else if (p.sale.shopName) pendingLegacyShopNames.add(normalizeProductName(p.sale.shopName));
    } else if (p.action === 'DELETE_SALE' && p.saleId) {
      pendingDeleteSaleIds.add(String(p.saleId));
    } else if (p.action === 'RECORD_PAYMENT' && p.payment) {
      if (p.payment.id) pendingPaymentIds.add(p.payment.id);
      const k = normalizeShopKey(p.payment.shopKey);
      if (k) pendingShopKeys.add(k);
      else if (p.payment.shopName) pendingLegacyShopNames.add(normalizeProductName(p.payment.shopName));
    } else if ((p.action === 'ADD_SHOP' || p.action === 'UPDATE_SHOP') && p.shop) {
      const k = normalizeShopKey(p.shop.shopKey);
      const ok = normalizeShopKey(p.oldShopKey || p.shop.oldShopKey);
      if (k) pendingShopKeys.add(k);
      if (ok) pendingShopKeys.add(ok);
      if (!k && !ok && p.shop.name) pendingLegacyShopNames.add(normalizeProductName(p.shop.name));
      if (q._unsupportedOnBackendVersion && k) {
        deferredEditedShopsByKey.set(k, p.shop);
        if (ok) deferredEditedShopsByKey.set(ok, p.shop);
      }
    }
  });

  if (Array.isArray(result.dailyTaken) && result.dailyTaken.length > 0) {
    state.dailyTaken = result.dailyTaken;
  }

  if (Array.isArray(result.salesLog)) {
    const filteredRemoteLog = pendingDeleteSaleIds.size > 0
      ? result.salesLog.filter(r => r && !pendingDeleteSaleIds.has(String(r.id || '').trim()))
      : result.salesLog;
    state.salesLog = filteredRemoteLog;
    const remoteLogIds = new Set(filteredRemoteLog.map(r => r && r.id).filter(Boolean));
    if (Array.isArray(state.settings.deletedBillIds) && state.settings.deletedBillIds.length > 0) {
      state.settings.deletedBillIds = state.settings.deletedBillIds.filter(
        id => pendingDeleteSaleIds.has(String(id))
      );
    }
    if (!hasPendingSyncAll && Array.isArray(state.sales)) {
      state.sales.forEach(s => {
        if (s && s.id && remoteLogIds.has(s.id)) s._syncedToSheet = true;
      });
      state.sales = state.sales.filter(s => {
        if (!s || !s.id) return false;
        if (pendingSaleIds.has(s.id)) return true;
        if (s._syncedToSheet && !remoteLogIds.has(s.id)) return false;
        return true;
      });
    }
  }

  if (Array.isArray(result.payments)) {
    const syncedById = new Map();
    result.payments.forEach(rp => {
      if (!rp || !rp.id) return;
      const matched = resolveMatchingShop(rp.shopName, '', rp.shopKey);
      syncedById.set(rp.id, {
        ...rp,
        shopId: matched ? matched.id : '',
        area: matched ? matched.area : '',
        _syncedToSheet: true
      });
    });
    (state.payments || []).forEach(lp => {
      if (!lp || !lp.id || syncedById.has(lp.id)) return;
      if (hasPendingSyncAll || pendingPaymentIds.has(lp.id) || !lp._syncedToSheet) {
        syncedById.set(lp.id, lp);
      }
    });
    state.payments = Array.from(syncedById.values());
  }

  if (Array.isArray(result.suppliers) && result.suppliers.length > 0) {
    const localSupMap = new Map((state.suppliers || []).map(s => [normalizeProductName(s.name), s]));
    const remoteSupNames = new Set(result.suppliers.map(s => normalizeProductName(s.name)));
    const mergedSup = result.suppliers.map(rs => ({ ...rs }));
    localSupMap.forEach((ls, n) => {
      if (!remoteSupNames.has(n)) mergedSup.push(ls);
    });
    state.suppliers = mergedSup;
  }

  if (Array.isArray(result.shops) && result.shops.length > 0) {
    const prevSelectedShop = (state.shops || []).find(s => s.id === state.currentShopId);
    const prevSelectedKey = prevSelectedShop ? normalizeShopKey(prevSelectedShop.shopKey) : normalizeShopKey(state.currentShopKey);

    const localShopByKey = new Map();
    const localShopByIdAndName = new Map();
    const localShopByNameAreaLm = new Map();
    const localNameAreaLmCounts = new Map();
    const localShopByAreaKey = new Map();
    const localAreaCounts = new Map();
    const localShopByNorm = new Map();
    const localNormCounts = new Map();

    (state.shops || []).forEach(s => {
      const k = normalizeShopKey(s.shopKey);
      if (k && !localShopByKey.has(k)) localShopByKey.set(k, s);
      const normName = normalizeProductName(s.name);
      if (s.id && normName) localShopByIdAndName.set(`${s.id}||${normName}`, s);
      const stdArea = normalizeAreaName(s.area);
      const fullKey = `${normName}||${stdArea}||${normalizeProductName(s.landmark)}`;
      localNameAreaLmCounts.set(fullKey, (localNameAreaLmCounts.get(fullKey) || 0) + 1);
      if (!localShopByNameAreaLm.has(fullKey)) localShopByNameAreaLm.set(fullKey, s);
      const areaKey = `${normName}||${stdArea}`;
      localAreaCounts.set(areaKey, (localAreaCounts.get(areaKey) || 0) + 1);
      if (!localShopByAreaKey.has(areaKey)) localShopByAreaKey.set(areaKey, s);
      localNormCounts.set(normName, (localNormCounts.get(normName) || 0) + 1);
      if (!localShopByNorm.has(normName)) localShopByNorm.set(normName, s);
    });

    const serverSupportsShopBalances = Number(result.version) >= 4;
    const serverSupportsShopKeys = Number(result.version) >= 7;
    state.shops = result.shops.map(rs => {
      const rsKey = normalizeShopKey(rs.shopKey);
      const normShop = normalizeProductName(rs.name);
      const stdArea = normalizeAreaName(rs.area);
      const fullKey = `${normShop}||${stdArea}||${normalizeProductName(rs.landmark)}`;
      const areaKey = `${normShop}||${stdArea}`;
      const idNameKey = rs.id ? `${rs.id}||${normShop}` : '';

      const ls =
        (rsKey && localShopByKey.get(rsKey)) ||
        (idNameKey && localShopByIdAndName.get(idNameKey)) ||
        (localNameAreaLmCounts.get(fullKey) === 1 ? localShopByNameAreaLm.get(fullKey) : null) ||
        (localAreaCounts.get(areaKey) === 1 ? localShopByAreaKey.get(areaKey) : null) ||
        (localNormCounts.get(normShop) === 1 && !rs.area ? localShopByNorm.get(normShop) : null);

      if (!ls) return rs;

      const hasLocalLedgerActivity =
        (Number(ls.totalPurchased) || 0) > 0 ||
        (Number(ls.totalPaid) || 0) > 0 ||
        (state.sales || []).some(sale => billMatchesShop(sale, ls)) ||
        (state.payments || []).some(pay => billMatchesShop({
          shopName: pay.shopName,
          shopId: pay.shopId,
          shopKey: pay.shopKey || '',
          area: pay.area || '',
          landmark: pay.landmark || ''
        }, ls));

      const lsKey = normalizeShopKey(ls.shopKey);
      const deferredLocal = deferredEditedShopsByKey.get(rsKey) || deferredEditedShopsByKey.get(lsKey);
      const hasPendingShopWrite =
        hasPendingSyncAll ||
        (rsKey && pendingShopKeys.has(rsKey)) ||
        (lsKey && pendingShopKeys.has(lsKey)) ||
        pendingLegacyShopNames.has(normShop);
      const preserveLegacyOnly = !serverSupportsShopBalances && (hasLocalLedgerActivity || ls._preserveBalance);

      if (deferredLocal) {
        return {
          ...rs,
          name: deferredLocal.name || ls.name,
          area: deferredLocal.area || ls.area,
          landmark: deferredLocal.landmark !== undefined ? deferredLocal.landmark : (ls.landmark || ''),
          shopKey: deferredLocal.shopKey || lsKey,
          phone: deferredLocal.phone !== undefined ? deferredLocal.phone : (rs.phone || ls.phone || ''),
          previousBalance: Number(rs.previousBalance) || 0
        };
      }

      return {
        ...rs,
        name: (hasPendingShopWrite && ls.name) ? ls.name : rs.name,
        area: (hasPendingShopWrite && ls.area) ? ls.area : rs.area,
        landmark: (hasPendingShopWrite || !serverSupportsShopKeys)
          ? ((ls.landmark !== undefined && ls.landmark !== '') ? ls.landmark : (rs.landmark || ''))
          : (rs.landmark || ''),
        shopKey: (hasPendingShopWrite && lsKey) ? lsKey : (rsKey || lsKey || ''),
        phone: (serverSupportsShopBalances && !hasPendingShopWrite) ? (rs.phone || '') : (rs.phone || ls.phone || ''),
        previousBalance: (hasPendingShopWrite || preserveLegacyOnly)
          ? (Number(ls.previousBalance) || 0)
          : (Number(rs.previousBalance) || 0),
        totalPurchased: (Number(ls.totalPurchased) || 0) || (Number(rs.totalPurchased) || 0),
        totalPaid: (Number(ls.totalPaid) || 0) || (Number(rs.totalPaid) || 0)
      };
    });

    ensureAllShopKeys(state.shops);
    if (prevSelectedKey) {
      const reMatched = state.shops.find(s => normalizeShopKey(s.shopKey) === prevSelectedKey);
      if (reMatched) {
        state.currentShopId = reMatched.id;
        state.currentShopKey = normalizeShopKey(reMatched.shopKey);
      } else {
        state.currentShopId = '';
        state.currentShopKey = '';
      }
    }
  }
}

function flushSyncQueue(options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return Promise.resolve(false);
  if (activeFlushPromise) return activeFlushPromise;
  if (!state.pendingSyncQueue || state.pendingSyncQueue.length === 0) return Promise.resolve(true);

  activeFlushPromise = (async () => {
    state.syncStatus = 'syncing';
    updateSyncStatusBadge();

    const failedThisRun = [];
    const deferredUnsupported = [];
    const attemptedIds = new Set();
    currentAttemptedSyncIds = attemptedIds;
    lastFlushNeedsFullPull = false;
    let lastErrorMsg = null;
    let lastSuccessRes = null;

    try {
      while (true) {
        const knownVer = Number(state.settings.backendVersion) || 0;
        const queueSnapshot = (state.pendingSyncQueue || []).filter(q => {
          if (!q || attemptedIds.has(q.id)) return false;
          if (q._unsupportedOnBackendVersion && knownVer > 0 && knownVer <= q._unsupportedOnBackendVersion) {
            return false;
          }
          return true;
        });
        if (queueSnapshot.length === 0) {
          (state.pendingSyncQueue || []).forEach(q => {
            if (q && q._unsupportedOnBackendVersion && !attemptedIds.has(q.id)) {
              deferredUnsupported.push(q);
            }
          });
          break;
        }

        for (let idx = 0; idx < queueSnapshot.length; idx++) {
          const entry = queueSnapshot[idx];
          attemptedIds.add(entry.id);
          const useSharedSession = typeof isSharedSessionEnabled === 'function' &&
            isSharedSessionEnabled() &&
            typeof buildSharedSessionWirePayload === 'function';
          try {
            let wirePayload = useSharedSession
              ? buildSharedSessionWirePayload(entry)
              : (entry.opId ? { ...entry.payload, opId: entry.opId } : entry.payload);
            let res;
            try {
              res = await postToGoogleSheet(wirePayload, { keepalive: Boolean(options.keepalive) });
            } catch (wireErr) {
              if (useSharedSession && /Unknown action:\s*SESSION_PUSH_OP/i.test(String(wireErr && wireErr.message || ''))) {
                state.settings.sharedSessionEnabled = false;
                res = await postToGoogleSheet(entry.opId ? { ...entry.payload, opId: entry.opId } : entry.payload, { keepalive: Boolean(options.keepalive) });
              } else {
                throw wireErr;
              }
            }
            lastSuccessRes = res;
            if (res && res.delta) {
              applyRemoteDeltaToState(res.delta);
            }
            if (typeof syncSharedSessionMetaFromResponse === 'function') {
              syncSharedSessionMetaFromResponse(res);
            }
            if (!res || (res.syncVersion === undefined && res.sessionSeq === undefined)) {
              lastFlushNeedsFullPull = true;
            }
            const handledDailyTakenOnServer = Boolean(
              res && (
                Array.isArray(res.dailyTaken) ||
                (res.delta && Array.isArray(res.delta.updatedDailyTaken)) ||
                Number(res.version) >= 8 ||
                res.duplicate
              )
            );
            if (!useSharedSession && entry.payload.action === 'RECORD_SALE' && !handledDailyTakenOnServer) {
              lastFlushNeedsFullPull = true;
              try {
                await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
              } catch (dtErr) {
                console.warn('Legacy Daily Taken follow-up notice:', dtErr);
              }
            }
            state.settings.lastSync = new Date().toISOString();
            if (options.interactive && entry.successMessage) {
              showToast(entry.successMessage);
            }
          } catch (err) {
            const msg = String((err && err.message) || 'Sync failed');
            if (entry.payload.action === 'SYNC_ALL' && /syncAll|Unknown action/i.test(msg)) {
              lastFlushNeedsFullPull = true;
              try {
                await syncDiffFallbackToSheet();
                state.settings.lastSync = new Date().toISOString();
                if (options.interactive) {
                  showToast('Synced changes to sheet! Re-deploy Code.gs in Apps Script for 1-click full sync.');
                }
                continue;
              } catch (fallbackErr) {
                lastErrorMsg = fallbackErr.message || 'Fallback sync failed';
                failedThisRun.push(entry);
                continue;
              }
            }
            if (['ADD_DAILY_GOOD', 'REMOVE_DAILY_GOOD', 'SET_DAILY_GOODS', 'RESET_DAILY_GOODS'].includes(entry.payload.action) && /Unknown action/i.test(msg)) {
              lastFlushNeedsFullPull = true;
              try {
                await postToGoogleSheet({ action: 'UPDATE_DAILY_TAKEN', items: state.dailyTaken });
                state.settings.lastSync = new Date().toISOString();
                if (options.interactive) {
                  showToast('Synced Daily Goods via fallback. Re-deploy Code.gs for Warehouse Stock sync.');
                }
                continue;
              } catch (fallbackErr) {
                lastErrorMsg = fallbackErr.message || 'Daily Goods fallback sync failed';
                failedThisRun.push(entry);
                continue;
              }
            }
            if (entry.payload.action === 'UPDATE_PRODUCT_STOCK' && /Unknown action/i.test(msg)) {
              lastFlushNeedsFullPull = true;
              const prod = state.products.find(p => normalizeProductName(p.name) === normalizeProductName(entry.payload.name));
              if (prod) {
                try {
                  await postToGoogleSheet({
                    action: 'UPDATE_PRODUCT_PRICE',
                    productId: prod.id,
                    name: prod.name,
                    rate: prod.rate,
                    category: prod.category,
                    stock: entry.payload.stock
                  });
                  state.settings.lastSync = new Date().toISOString();
                  continue;
                } catch (fallbackErr) {
                  lastErrorMsg = fallbackErr.message || 'Stock fallback sync failed';
                  failedThisRun.push(entry);
                  continue;
                }
              }
            }
            // Non-blocking compatibility: defer actions unknown on older Apps Script versions without wedging sync
            if (['UPDATE_SHOP', 'ADD_SUPPLIER', 'DELETE_SALE', 'CLEAR_DASHBOARD_ALL', 'RESTORE_DASHBOARD_ALL'].includes(entry.payload.action) && /Unknown action/i.test(msg)) {
              entry._unsupportedOnBackendVersion = knownVer || 6;
              state.backendUnsupportedAction = entry.payload.action;
              deferredUnsupported.push(entry);
              if (options.interactive) {
                showToast(`Saved locally. Deploy latest Code.gs in Apps Script to sync ${entry.payload.action} to Google Sheet.`, true);
              }
              continue;
            }
            console.error('Google Sheet push error:', err);
            lastErrorMsg = msg;
            failedThisRun.push(entry);
          }
        }

        const newlyAdded = (state.pendingSyncQueue || []).filter(
          q => q && !attemptedIds.has(q.id) && !q._unsupportedOnBackendVersion
        );
        state.pendingSyncQueue = [...failedThisRun, ...deferredUnsupported, ...newlyAdded];
        if (newlyAdded.length === 0) break;
      }

      if (failedThisRun.length === 0 && !lastErrorMsg) {
        consecutiveSyncFailures = 0;
        state.lastSyncError = null;
        state.syncStatus = 'online';
        if (lastSuccessRes) {
          applyRemotePayloadToState(lastSuccessRes);
        }
        saveToStorage();
        updateNavCounts();
        updateSyncStatusBadge();
        const hasRemoteStateArrays = Boolean(
          lastSuccessRes && (
            lastSuccessRes.delta ||
            lastSuccessRes.globalDashboardMeta ||
            Array.isArray(lastSuccessRes.products) ||
            Array.isArray(lastSuccessRes.shops) ||
            Array.isArray(lastSuccessRes.dailyTaken) ||
            Array.isArray(lastSuccessRes.salesLog) ||
            Array.isArray(lastSuccessRes.payments)
          )
        );
        if (lastSuccessRes && !lastFlushNeedsFullPull && !isInputFocusedInMain() && (hasRemoteStateArrays || state.currentTab === 'settings')) {
          renderCurrentTab();
          if (window.lucide) window.lucide.createIcons();
        }
        return true;
      }

      consecutiveSyncFailures++;
      state.lastSyncError = lastErrorMsg;
      state.syncStatus = 'error';
      saveToStorage();
      updateSyncStatusBadge();
      if (options.interactive && lastErrorMsg) {
        showToast(`Google Sheet sync error: ${lastErrorMsg}`, true);
      }
      if (state.currentTab === 'settings' && !isInputFocusedInMain()) {
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
      }
      return false;
    } finally {
      currentAttemptedSyncIds = new Set();
      activeFlushPromise = null;
    }
  })();

  return activeFlushPromise;
}

/**
 * Flush queued changes quietly when mobile browser backgrounds or unloads the tab.
 */
function flushQueueOnBackground() {
  if (!state.pendingSyncQueue || state.pendingSyncQueue.length === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  flushSyncQueue({ interactive: false, keepalive: true });
}

async function saveAndTestConnection() {
  const input = document.getElementById('google-sheet-url-input');
  if (!input) return;

  const url = input.value.trim();
  state.settings.googleSheetUrl = url;
  state.backendUnsupportedAction = null;
  (state.pendingSyncQueue || []).forEach(q => {
    if (q && q._unsupportedOnBackendVersion) delete q._unsupportedOnBackendVersion;
  });
  saveToStorage();

  if (!url) {
    state.syncStatus = 'offline';
    updateSyncStatusBadge();
    showToast('Cleared Web App URL. Operating in Local Cache mode.');
    return;
  }

  showToast('Testing connection to Google Sheet...');
  state.syncStatus = 'syncing';
  updateSyncStatusBadge();

  try {
    const res = await fetch(url + (url.includes('?') ? '&' : '?') + 'action=PING&_t=' + Date.now(), applyFetchTimeout({
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store'
    }));
    const text = await res.text();
    let result;
    try {
      result = JSON.parse(text);
    } catch (parseErr) {
      throw new Error('Deployment returned HTML instead of JSON. Re-deploy Web App with Access = Anyone.');
    }

    if (result.status === 'success') {
      state.syncStatus = 'online';
      consecutiveSyncFailures = 0;
      state.settings.lastSync = new Date().toISOString();
      if (result.sheetUrl) state.settings.liveSheetUrl = result.sheetUrl;
      if (result.sheetId) state.settings.liveSheetId = result.sheetId;
      if (result.sheetName) state.settings.liveSheetName = result.sheetName;
      if (result.version !== undefined) state.settings.backendVersion = Number(result.version);
      saveToStorage();
      updateSyncStatusBadge();
      showToast('Connected! Syncing latest live data...');
      await autoSyncFromSheet(true, { forceFresh: true });
      if (state.currentTab === 'settings') {
        renderCurrentTab();
        if (window.lucide) window.lucide.createIcons();
      }
    } else {
      throw new Error(result.message || 'Connection test failed');
    }
  } catch (err) {
    console.error('Connection test failed:', err);
    state.syncStatus = 'error';
    saveToStorage();
    updateSyncStatusBadge();
    showToast(`Failed to connect: ${err.message}`, true);
  }
}

async function syncWithGoogleSheet(payload, options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return false;
  enqueueSyncPayload(payload, options);
  const ok = await flushSyncQueue({ interactive: true });
  if (ok && lastFlushNeedsFullPull) {
    await autoSyncFromSheet(true, { forceFresh: true });
  }
  return ok;
}

async function retryPendingSync() {
  showToast('Retrying pending Google Sheet sync...');
  (state.pendingSyncQueue || []).forEach(q => {
    if (q && q._unsupportedOnBackendVersion) delete q._unsupportedOnBackendVersion;
  });
  const ok = await flushSyncQueue({ interactive: true });
  if (ok) {
    await autoSyncFromSheet(true, { forceFresh: true });
  }
}

function hasPendingCatalogWrites() {
  return (state.pendingSyncQueue || []).some(q => {
    if (!q || q._unsupportedOnBackendVersion) return false;
    return [
      'ADD_PRODUCT',
      'UPDATE_PRODUCT_PRICE',
      'UPDATE_PRODUCT_STOCK',
      'ADD_SHOP',
      'UPDATE_SHOP',
      'ADD_SUPPLIER',
      'ADD_DAILY_GOOD',
      'REMOVE_DAILY_GOOD',
      'SET_DAILY_GOODS',
      'RESET_DAILY_GOODS',
      'UPDATE_DAILY_TAKEN',
      'RECORD_SALE',
      'RECORD_PAYMENT',
      'SYNC_ALL'
    ].includes(q.payload && q.payload.action);
  });
}

async function autoSyncFromSheet(silent = false, options = {}) {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) return;
  const forceFresh = !silent || Boolean(options && options.forceFresh);
  if (activePullPromise) {
    await activePullPromise;
    if (forceFresh) {
      return autoSyncFromSheet(silent, options);
    }
    return;
  }

  isPullingFromSheet = true;
  activePullPromise = (async () => {
    try {
      const pendingFlushable = (state.pendingSyncQueue || []).some(q => q && !q._unsupportedOnBackendVersion);
      if (pendingFlushable) {
        await flushSyncQueue({ interactive: !silent });
        if (hasPendingCatalogWrites()) {
          if (!silent) {
            alert(`Could not sync ${state.pendingSyncQueue.length} local change(s) to Google Sheet yet.\n${state.lastSyncError || 'Please check your internet connection and Web App deployment.'}`);
          }
          return;
        }
      }

      const activeUrl = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
      if (!activeUrl) return;

      state.syncStatus = 'syncing';
      updateSyncStatusBadge();

      const sharedMode = typeof isSharedSessionEnabled === 'function' &&
        isSharedSessionEnabled() &&
        typeof pullSharedSessionDelta === 'function';

      let result;
      let canDeltaCheck = false;
      if (sharedMode) {
        result = await pullSharedSessionDelta({ force: !silent });
        canDeltaCheck = Boolean(silent && state.settings.sharedSessionSeq !== undefined);
      } else {
        const hasDeltaBase =
          !forceFresh &&
          !!state.settings.sheetSyncVersion &&
          state.products && state.products.length > 0 &&
          state.shops && state.shops.length > 0;
        if (hasDeltaBase) backgroundPollCounter++;
        canDeltaCheck = hasDeltaBase;

        const sep = activeUrl.includes('?') ? '&' : '?';
        let fetchUrl = canDeltaCheck
          ? `${activeUrl}${sep}action=GET_IF_CHANGED&since=${encodeURIComponent(state.settings.sheetSyncVersion)}&_t=${Date.now()}`
          : `${activeUrl}${sep}action=GET_ALL&force=1&_t=${Date.now()}`;

        let res = await fetch(fetchUrl, applyFetchTimeout({ mode: 'cors', credentials: 'omit', cache: 'no-store' }));
        result = await res.json();

        if (canDeltaCheck && result && result.status === 'error' && /Unknown action/i.test(result.message || '')) {
          fetchUrl = `${activeUrl}${sep}action=GET_ALL&_t=${Date.now()}`;
          res = await fetch(fetchUrl, applyFetchTimeout({ mode: 'cors', credentials: 'omit', cache: 'no-store' }));
          result = await res.json();
        }
      }

      if (result.status === 'success') {
        consecutiveSyncFailures = 0;
        if (canDeltaCheck && result.changed === false) {
          syncServerClockFromResponse(result);
          const hasBlockingPending = hasPendingCatalogWrites();
          state.syncStatus = hasBlockingPending ? 'error' : 'online';
          if (state.syncStatus === 'online') state.lastSyncError = null;
          state.settings.lastSync = new Date().toISOString();
          saveToStorage();
          updateSyncStatusBadge();
          return;
        }

        applyRemotePayloadToState(result);

        const hasBlockingPending = hasPendingCatalogWrites();
        state.syncStatus = hasBlockingPending ? 'error' : 'online';
        if (state.syncStatus === 'online') state.lastSyncError = null;
        state.settings.lastSync = new Date().toISOString();
        saveToStorage();
        updateNavCounts();
        updateSyncStatusBadge();

        if (!silent || !isInputFocusedInMain()) {
          renderCurrentTab();
          if (window.lucide) window.lucide.createIcons();
        }
        if (!silent) {
          showToast('Successfully refreshed latest data from Google Sheet!');
        }
      } else {
        throw new Error(result.message || 'Fetch failed');
      }
    } catch (err) {
      consecutiveSyncFailures++;
      console.warn('Auto-sync notice:', err);
      state.syncStatus = hasPendingCatalogWrites() ? 'error' : 'offline';
      updateSyncStatusBadge();
      if (!silent) {
        alert('Could not sync with Google Sheet. Please check internet connection.');
      }
    } finally {
      isPullingFromSheet = false;
      activePullPromise = null;
    }
  })();

  return activePullPromise;
}

async function syncAllFromSheet() {
  await autoSyncFromSheet(false);
}

function manualRefresh() {
  consecutiveSyncFailures = 0;
  const icon = document.getElementById('manual-refresh-icon');
  if (icon) icon.classList.add('animate-spin');
  autoSyncFromSheet(false).finally(() => {
    setTimeout(() => {
      if (icon) icon.classList.remove('animate-spin');
    }, 800);
  });
}

function pushAllToSheet() {
  showToast('Pushing local data to Google Sheet...');
  syncWithGoogleSheet(
    {
      action: 'SYNC_ALL',
      products: state.products,
      shops: state.shops,
      dailyTaken: state.dailyTaken,
      suppliers: state.suppliers
    },
    { successMessage: 'All local data synced to Google Sheet!' }
  );
}

async function setupSheetHeadersInGoogleSheet() {
  const url = state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL;
  if (!url) {
    showToast('Configure your Google Sheet Web App URL first.', true);
    return;
  }
  showToast('Setting proper column names across all Google Sheet tabs...');
  try {
    const res = await postToGoogleSheet({ action: 'SETUP_HEADERS' });
    state.settings.lastSync = new Date().toISOString();
    if (res.version !== undefined) state.settings.backendVersion = Number(res.version);
    state.syncStatus = 'online';
    state.lastSyncError = null;
    saveToStorage();
    updateSyncStatusBadge();
    const tabCount = Array.isArray(res.sheets) ? res.sheets.length : 5;
    showToast(`All ${tabCount} sheet tab headers verified & updated!`);
    await autoSyncFromSheet(true, { forceFresh: true });
  } catch (err) {
    console.warn('SETUP_HEADERS notice:', err);
    showToast(`Could not setup headers: ${err.message}. Re-deploy Code.gs in Apps Script first.`, true);
  }
}

function updateSyncStatusBadge() {
  const pill = document.getElementById('live-sync-pill');
  if (!pill) return;
  const pendingCount = (state.pendingSyncQueue || []).length;
  const blockingCount = (state.pendingSyncQueue || []).filter(q => q && !q._unsupportedOnBackendVersion).length;
  const sharedActive = typeof isSharedSessionEnabled === 'function' && isSharedSessionEnabled();
  const dirtySheetCount = sharedActive ? (Number(state.settings && state.settings.sharedSessionDirtyCount) || 0) : 0;
  const sessionSeq = sharedActive ? (Number(state.settings && state.settings.sharedSessionSeq) || 0) : 0;

  if (state.syncStatus === 'syncing') {
    pill.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200"><span class="w-2 h-2 rounded-full bg-blue-500 animate-sync"></span>${sharedActive ? 'Syncing Session...' : 'Syncing Sheet...'}</span>`;
  } else if (state.syncStatus === 'error' || blockingCount > 0) {
    pill.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200"><span class="w-2 h-2 rounded-full bg-rose-500"></span>${blockingCount > 0 ? `Sync Pending (${blockingCount})` : 'Sync Error'}</span>`;
  } else if (state.syncStatus === 'online') {
    if (sharedActive) {
      const sheetLabel = dirtySheetCount > 0 ? `${dirtySheetCount} Unsaved to Sheet` : 'Sheet Clean';
      pill.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200"><span class="w-2 h-2 rounded-full bg-indigo-500 animate-sync"></span>Live #${sessionSeq} • ${sheetLabel}</span>`;
    } else {
      const note = pendingCount > 0 ? ' (Code.gs Update Needed)' : '';
      pill.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>Sheet Synced${note}</span>`;
    }
  } else {
    pill.innerHTML = `<span class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200"><span class="w-2 h-2 rounded-full bg-amber-500"></span>Offline (Local)</span>`;
  }
}
