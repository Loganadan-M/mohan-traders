/**
 * MOHANA TRADERS — PURE SHOPS LEDGER, DUE PAYMENTS, REMINDERS & SUPPLIERS LOGIC
 * Strictly logic-only: zero DOM calls or UI templates.
 */

function getFilteredShopsList() {
  const shopsList = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const dueFilter = state.shopsDueOnly ? shopsList.filter(s => (Number(s.previousBalance) || 0) > 0) : shopsList;
  const q = (state.shopSearchQuery || '').toLowerCase().trim();
  return !q ? dueFilter : dueFilter.filter(s =>
    s.name.toLowerCase().includes(q) ||
    s.area.toLowerCase().includes(q) ||
    (s.landmark && s.landmark.toLowerCase().includes(q)) ||
    (s.phone && s.phone.includes(q))
  );
}

function getBranchPreviewHint(name, area, landmark, excludeShopId = '') {
  const cleanName = String(name || '').trim();
  const cleanArea = normalizeAreaName(area);
  const cleanLm = String(landmark || '').trim();
  if (!cleanName) return 'Separate ledger & billing by Route + Landmark';
  const normName = normalizeProductName(cleanName);
  const dupCount = (state.shops || []).filter(s => (!excludeShopId || s.id !== excludeShopId) && normalizeProductName(s.name) === normName).length;
  if (dupCount > 0) {
    return cleanLm
      ? `Separate branch active (${cleanArea} • ${cleanLm})`
      : `${dupCount} shop(s) share this name — add Landmark if needed`;
  }
  return cleanLm ? `${cleanArea} • ${cleanLm}` : `${cleanArea} route`;
}

function addShopLogic({ name, area, phone, landmark, rawBalance }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { ok: false, error: 'Shop name is required.' };
  const cleanArea = normalizeAreaName(area);
  const cleanPhone = String(phone || '').trim();
  const cleanLm = String(landmark || '').trim();
  const rawBalStr = (rawBalance !== undefined && rawBalance !== null) ? String(rawBalance).trim() : '0';
  const parsedBal = rawBalStr === '' ? 0 : Number(rawBalStr);

  if (!Number.isFinite(parsedBal) || parsedBal < 0) {
    return { ok: false, error: 'Initial outstanding balance cannot be negative.' };
  }
  const balance = roundMoney(parsedBal);

  const normName = normalizeProductName(cleanName);
  const normLm = normalizeProductName(cleanLm);
  const exactDup = (state.shops || []).find(s =>
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === cleanArea &&
    normalizeProductName(s.landmark) === normLm
  );
  if (exactDup) {
    return {
      ok: false,
      error: `Shop "${cleanName}" in ${cleanArea}${cleanLm ? ' (' + cleanLm + ')' : ''} already exists. Add a different Landmark to separate them.`
    };
  }

  const usedKeys = new Set((state.shops || []).map(s => normalizeShopKey(s.shopKey)).filter(Boolean));
  const shopKey = buildShopKey(cleanName, cleanArea, cleanLm, usedKeys);

  const newShop = {
    id: nextEntityId(state.shops, 'SHP'),
    slNo: state.shops.length + 1,
    name: cleanName,
    area: cleanArea,
    phone: cleanPhone,
    landmark: cleanLm,
    shopKey: shopKey,
    previousBalance: balance,
    _preserveBalance: balance > 0,
    totalPurchased: 0,
    totalPaid: 0
  };

  state.shops.push(newShop);
  saveToStorage();
  emitEvent('nav:counts');
  emitEvent('data:shops');

  syncWithGoogleSheet(
    { action: 'ADD_SHOP', shop: newShop },
    { successMessage: `Shop "${cleanName}" (${cleanArea}${cleanLm ? ' • ' + cleanLm : ''}) added to Google Sheet!` }
  );
  emitEvent('toast', { message: `Shop ${cleanName} added to ${cleanArea}${cleanLm ? ' (' + cleanLm + ')' : ''} — syncing to sheet...` });
  return { ok: true, shop: newShop };
}

function editShopLogic(shopId, { name, area, phone, landmark }) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return { ok: false, error: 'Shop not found.' };

  const cleanName = String(name || '').trim();
  if (!cleanName) return { ok: false, error: 'Shop name is required.' };
  const cleanArea = normalizeAreaName(area);
  const cleanPhone = String(phone || '').trim();
  const cleanLm = String(landmark || '').trim();

  const normName = normalizeProductName(cleanName);
  const normLm = normalizeProductName(cleanLm);
  const conflict = (state.shops || []).find(s =>
    s.id !== shop.id &&
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === cleanArea &&
    normalizeProductName(s.landmark) === normLm
  );
  if (conflict) {
    return {
      ok: false,
      error: `Another shop named "${cleanName}" in ${cleanArea}${cleanLm ? ' (' + cleanLm + ')' : ''} already exists. Add a different Landmark to keep them separate.`
    };
  }

  const oldShopKey = normalizeShopKey(shop.shopKey);
  const usedKeys = new Set(
    (state.shops || [])
      .filter(s => s.id !== shop.id)
      .map(s => normalizeShopKey(s.shopKey))
      .filter(Boolean)
  );
  const newShopKey = buildShopKey(cleanName, cleanArea, cleanLm, usedKeys);

  shop.name = cleanName;
  shop.area = cleanArea;
  shop.phone = cleanPhone;
  shop.landmark = cleanLm;
  shop.shopKey = newShopKey;
  if (state.currentShopId === shop.id) {
    state.currentShopKey = newShopKey;
  }

  const matchesUpdatedShop = (rec) =>
    rec && ((oldShopKey && normalizeShopKey(rec.shopKey) === oldShopKey) || (!rec.shopKey && rec.shopId === shop.id));

  (state.sales || []).forEach(s => {
    if (matchesUpdatedShop(s)) {
      s.shopKey = newShopKey;
      s.shopName = cleanName;
      s.area = cleanArea;
      s.landmark = cleanLm;
    }
  });
  (state.salesLog || []).forEach(r => {
    if (r && oldShopKey && normalizeShopKey(r.shopKey) === oldShopKey) {
      r.shopKey = newShopKey;
      r.shopName = cleanName;
      r.area = cleanArea;
    }
  });
  (state.payments || []).forEach(p => {
    if (matchesUpdatedShop(p)) {
      p.shopKey = newShopKey;
      p.shopName = cleanName;
      p.area = cleanArea;
      p.landmark = cleanLm;
    }
  });

  saveToStorage();
  emitEvent('nav:counts');
  emitEvent('data:shops');

  syncWithGoogleSheet(
    {
      action: 'UPDATE_SHOP',
      oldShopKey: oldShopKey,
      newShopKey: newShopKey,
      shop: {
        id: shop.id,
        oldShopKey: oldShopKey,
        newShopKey: newShopKey,
        name: shop.name,
        area: shop.area,
        phone: shop.phone,
        landmark: shop.landmark,
        shopKey: shop.shopKey,
        previousBalance: shop.previousBalance
      }
    },
    { successMessage: `Shop "${shop.name}" (${shop.area}${shop.landmark ? ' • ' + shop.landmark : ''}) updated in Google Sheet!` }
  );
  emitEvent('toast', { message: `Updated "${shop.name}" (${shop.area}${shop.landmark ? ' • ' + shop.landmark : ''})` });
  return { ok: true, shop };
}

function collectPaymentLogic(shopId, { rawAmount, mode, notes }) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return { ok: false, error: 'Shop not found.' };

  const currentDue = roundMoney(shop.previousBalance);
  if (currentDue <= 0) {
    return { ok: false, error: 'This shop currently has ₹0.00 pending due balance.' };
  }

  const amount = roundMoney(Number(rawAmount) || 0);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Please enter a valid payment amount greater than 0.' };
  }
  if (amount > currentDue) {
    return {
      ok: false,
      error: `Collected amount (₹${formatCurrency(amount)}) exceeds current outstanding due (₹${formatCurrency(currentDue)}). Enter up to ₹${formatCurrency(currentDue)}.`
    };
  }

  const cleanMode = mode || 'Cash';
  const cleanNotes = String(notes || '').trim();
  const remainingDue = roundMoney(Math.max(0, currentDue - amount));
  shop.previousBalance = remainingDue;
  shop.totalPaid = roundMoney((Number(shop.totalPaid) || 0) + amount);

  const paymentRecord = {
    id: 'PAY-' + Date.now().toString().slice(-6),
    date: getSyncedNow().toISOString(),
    shopId: shop.id,
    shopKey: normalizeShopKey(shop.shopKey),
    shopName: shop.name,
    area: shop.area,
    landmark: shop.landmark || '',
    amount: amount,
    remainingBalance: remainingDue,
    mode: cleanMode,
    notes: cleanNotes
  };

  state.payments.push(paymentRecord);
  saveToStorage();
  emitEvent('data:shops');

  syncWithGoogleSheet(
    { action: 'RECORD_PAYMENT', payment: paymentRecord },
    { successMessage: `Payment ₹${formatCurrency(amount)} saved! Remaining due for "${shop.name}": ₹${formatCurrency(remainingDue)}` }
  );
  emitEvent('toast', {
    message: remainingDue > 0
      ? `Collected ₹${formatCurrency(amount)} from ${shop.name}. Remaining due: ₹${formatCurrency(remainingDue)}`
      : `Collected ₹${formatCurrency(amount)} from ${shop.name}. Dues cleared!`
  });
  return { ok: true, paymentRecord, remainingDue };
}

function getShopLedgerHistory(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return null;
  const shopSales = getMergedBills({ ignoreRecentReset: true }).filter(s => billMatchesShop(s, shop));
  const shopPayments = (state.payments || []).filter(p => billMatchesShop({
    shopName: p.shopName,
    shopId: p.shopId,
    shopKey: p.shopKey || '',
    area: p.area || '',
    landmark: p.landmark || ''
  }, shop));

  const dupSet = typeof getShopDuplicateNameSet === 'function' ? getShopDuplicateNameSet(state.shops) : new Set();
  const meta = formatShopDisplayMeta(shop, dupSet);

  const sortLatestDesc = (arr) => arr.slice().sort((a, b) => {
    const ta = parseFlexibleDate(a.date) ? parseFlexibleDate(a.date).getTime() : 0;
    const tb = parseFlexibleDate(b.date) ? parseFlexibleDate(b.date).getTime() : 0;
    return tb - ta;
  });

  return {
    shop,
    meta,
    shopSales: sortLatestDesc(shopSales),
    shopPayments: sortLatestDesc(shopPayments)
  };
}

function buildDueReminderMessage(shop) {
  const bizName = ((state.settings && state.settings.shopName) || 'Mohana Traders').toUpperCase();
  const bizPhone = (state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE;
  const due = formatCurrency(roundMoney(shop.previousBalance));
  const loc = shop.landmark ? `${shop.area} - ${shop.landmark}` : shop.area;
  return [
    `*${bizName} - Payment Due Reminder*`,
    `Hello *${shop.name}* (${loc}),`,
    `Your current pending balance is *Rs.${due}*.`,
    `Kindly settle on next delivery or UPI / Cash.`,
    `Contact: ${bizPhone}`
  ].join('\n');
}

function getOverdueReminderShops() {
  const routeFiltered = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  return routeFiltered
    .filter(s => roundMoney(s.previousBalance) > 0 && Boolean(formatWhatsAppPhone(s.phone)))
    .sort((a, b) => roundMoney(b.previousBalance) - roundMoney(a.previousBalance));
}

function addOrUpdateSupplierLogic({ name, contact, phone, prods }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return { ok: false, error: 'Supplier name is required.' };
  const cleanContact = String(contact || '').trim();
  const cleanPhone = String(phone || '').trim();
  const cleanProds = String(prods || '').trim();

  const existing = (state.suppliers || []).find(s => normalizeProductName(s.name) === normalizeProductName(cleanName));
  if (existing) {
    existing.contactPerson = cleanContact;
    existing.phone = cleanPhone;
    existing.productsSupplied = cleanProds;
    saveToStorage();
    emitEvent('data:shops');
    syncWithGoogleSheet(
      { action: 'ADD_SUPPLIER', supplier: existing },
      { successMessage: `Supplier "${cleanName}" updated in Google Sheet!` }
    );
    emitEvent('toast', { message: `Supplier ${cleanName} updated!` });
    return { ok: true, updated: true, supplier: existing };
  }

  const newSup = {
    id: nextEntityId(state.suppliers, 'SUP'),
    name: cleanName,
    contactPerson: cleanContact,
    phone: cleanPhone,
    productsSupplied: cleanProds
  };

  state.suppliers.push(newSup);
  saveToStorage();
  emitEvent('data:shops');
  syncWithGoogleSheet(
    { action: 'ADD_SUPPLIER', supplier: newSup },
    { successMessage: `Supplier "${cleanName}" synced to Google Sheet!` }
  );
  emitEvent('toast', { message: `Supplier ${cleanName} added & syncing...` });
  return { ok: true, updated: false, supplier: newSup };
}

Object.assign(MTLogic, {
  getFilteredShopsList,
  getBranchPreviewHint,
  addShopLogic,
  editShopLogic,
  collectPaymentLogic,
  getShopLedgerHistory,
  buildDueReminderMessage,
  getOverdueReminderShops,
  addOrUpdateSupplierLogic
});
