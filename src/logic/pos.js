/**
 * MOHANA TRADERS — PURE POS BILLING & CART TRANSACTION LOGIC
 * Computes buyable daily goods, filters route shops/products, validates cart stock,
 * creates immutable sale records, updates customer balances, and emits domain events.
 */

function getBuyableDailyProducts() {
  const takenList = [];
  (state.dailyTaken || []).forEach(dt => {
    const takenQty = Number(dt.taken) || 0;
    const soldQty = Number(dt.sales) || 0;
    const remainingBeforeCart = Math.max(0, takenQty - soldQty);
    if (takenQty <= 0) return;

    const norm = normalizeProductName(dt.productName);
    const prod = state.products.find(p => normalizeProductName(p.name) === norm);
    const inCartQty = state.cart.reduce(
      (sum, c) => (normalizeProductName(c.name) === norm ? sum + (Number(c.qty) || 0) : sum),
      0
    );
    const remainingAfterCart = Math.max(0, remainingBeforeCart - inCartQty);

    takenList.push({
      id: prod ? prod.id : `DT-${norm}`,
      name: prod ? prod.name : dt.productName,
      category: prod ? prod.category : 'Other',
      rate: prod ? (Number(prod.rate) || Number(dt.rate) || 0) : (Number(dt.rate) || 0),
      unit: prod ? (prod.unit || 'pkt') : 'pkt',
      takenQty,
      soldQty,
      inCartQty,
      remainingBeforeCart,
      remainingAfterCart
    });
  });
  return takenList;
}

function getFilteredPOSProducts() {
  const buyable = getBuyableDailyProducts();
  const cat = state.posCategory || 'All';
  const query = (state.posSearchQuery || '').toLowerCase().trim();
  return buyable.filter(p => {
    const matchCat = cat === 'All' || p.category === cat;
    const matchQuery = !query || p.name.toLowerCase().includes(query) || p.category.toLowerCase().includes(query);
    return matchCat && matchQuery;
  });
}

function getFilteredPOSShopsList() {
  const shopsList = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const query = (state.posShopQuery || '').toLowerCase().trim();
  if (!query) return shopsList;
  return shopsList.filter(s =>
    String(s.name || '').toLowerCase().includes(query) ||
    String(s.area || '').toLowerCase().includes(query) ||
    String(s.landmark || '').toLowerCase().includes(query) ||
    String(s.phone || '').toLowerCase().includes(query)
  );
}

function setPOSRouteLogic(route) {
  state.activeRoute = route;
  if (route !== 'All' && state.currentShopId) {
    const curShop = state.shops.find(s => s.id === state.currentShopId);
    if (curShop && curShop.area !== route) {
      state.currentShopId = '';
      state.currentShopKey = '';
    }
  }
  saveToStorage();
  emitEvent('data:pos');
}

function selectPOSShopLogic(shopId) {
  state.currentShopId = shopId;
  const shop = state.shops.find(s => s.id === shopId);
  state.currentShopKey = shop ? normalizeShopKey(shop.shopKey) : '';
  saveToStorage();
  emitEvent('data:pos');
}

function addToCartLogic(productId) {
  const buyable = getBuyableDailyProducts();
  const prod = buyable.find(p => p.id === productId);
  if (!prod) {
    emitEvent('toast', { message: 'Only products marked as Taken in Daily Goods can be sold.', isError: true });
    return false;
  }
  if (prod.remainingAfterCart <= 0) {
    emitEvent('toast', { message: `No remaining Daily Taken stock left for ${prod.name}.`, isError: true });
    return false;
  }

  const existing = state.cart.find(c => c.productId === productId || normalizeProductName(c.name) === normalizeProductName(prod.name));
  if (existing) {
    if (existing.qty + 1 > prod.remainingBeforeCart) {
      emitEvent('toast', { message: `Only ${prod.remainingBeforeCart} unit(s) of ${prod.name} available in Daily Goods.`, isError: true });
      return false;
    }
    existing.qty += 1;
  } else {
    state.cart.push({
      productId: prod.id,
      name: prod.name,
      rate: prod.rate,
      unit: prod.unit || 'pkt',
      qty: 1
    });
  }
  saveToStorage();
  emitEvent('data:pos-cart');
  return true;
}

function updateCartQtyLogic(productId, qty) {
  const numQty = Number(qty);
  if (!Number.isFinite(numQty) || numQty <= 0) {
    state.cart = state.cart.filter(c => c.productId !== productId);
  } else {
    const cleanQty = Math.round(numQty);
    const item = state.cart.find(c => c.productId === productId);
    if (!item) return false;
    const buyable = getBuyableDailyProducts();
    const prod = buyable.find(p => p.id === productId || normalizeProductName(p.name) === normalizeProductName(item.name));
    const maxAvail = prod ? prod.remainingBeforeCart : 0;
    if (cleanQty > maxAvail) {
      emitEvent('toast', { message: `Maximum ${maxAvail} available for ${item.name} in Daily Goods.`, isError: true });
      return false;
    }
    item.qty = cleanQty;
  }
  saveToStorage();
  emitEvent('data:pos-cart');
  return true;
}

function clearCartLogic() {
  state.cart = [];
  saveToStorage();
  emitEvent('data:pos-cart');
}

function generateUniqueBillId() {
  const existingIds = new Set([
    ...(state.sales || []).map(s => s && s.id),
    ...(state.salesLog || []).map(r => r && r.id)
  ]);
  const base = 'BILL-' + Date.now().toString().slice(-6);
  if (!existingIds.has(base)) return base;
  let n = 1;
  while (existingIds.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

function computePOSCheckoutSummary(rawPaidVal) {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const cartSubtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
  const shopPrevBalance = currentShop ? roundMoney(currentShop.previousBalance) : 0;
  const netTotalPayable = roundMoney(cartSubtotal + shopPrevBalance);
  const paid = roundMoney(Math.max(0, Number(rawPaidVal || 0) || 0));
  const remaining = roundMoney(Math.max(0, netTotalPayable - paid));
  const excess = paid > netTotalPayable ? roundMoney(paid - netTotalPayable) : 0;
  return {
    currentShop,
    cartSubtotal,
    shopPrevBalance,
    netTotalPayable,
    paid,
    remaining,
    excess
  };
}

function executeCompleteSaleLogic({ rawPaidStr, paymentMode }) {
  if (!state.currentShopId) {
    return { ok: false, error: 'Please select a customer / shop first!' };
  }

  const shop = state.shops.find(s => s.id === state.currentShopId);
  if (!shop) {
    state.currentShopId = '';
    state.currentShopKey = '';
    saveToStorage();
    emitEvent('data:pos');
    return {
      ok: false,
      error: 'The selected shop is no longer in the directory (it may have been removed in Google Sheets). Please select a shop again.'
    };
  }

  if (state.cart.length === 0) {
    return { ok: false, error: 'Please add at least one product to the bill!' };
  }

  const buyableMap = new Map(
    getBuyableDailyProducts().map(p => [normalizeProductName(p.name), p])
  );
  const requestedQtyByNorm = {};
  for (const item of state.cart) {
    const cleanQty = parsePositiveInt(item.qty);
    if (cleanQty === null) {
      return { ok: false, error: `Invalid quantity for "${item.name}". Quantity must be a whole number >= 1.` };
    }
    const norm = normalizeProductName(item.name);
    requestedQtyByNorm[norm] = (requestedQtyByNorm[norm] || 0) + cleanQty;
  }
  for (const item of state.cart) {
    const norm = normalizeProductName(item.name);
    const dailyProd = buyableMap.get(norm);
    if (!dailyProd || dailyProd.takenQty <= 0) {
      emitEvent('data:pos');
      return { ok: false, error: `"${item.name}" is not marked as Taken in Daily Goods today and cannot be billed.` };
    }
    if (requestedQtyByNorm[norm] > dailyProd.remainingBeforeCart) {
      emitEvent('data:pos');
      return { ok: false, error: `Insufficient Daily Goods remaining for "${item.name}". Available to sell: ${dailyProd.remainingBeforeCart}, requested: ${requestedQtyByNorm[norm]}.` };
    }
  }

  const cartSubtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
  const prevBal = roundMoney(shop.previousBalance);
  const netTotal = roundMoney(cartSubtotal + prevBal);

  const cleanPaidStr = String(rawPaidStr !== undefined && rawPaidStr !== null ? rawPaidStr : '0').trim();
  const rawPaidNum = cleanPaidStr === '' ? 0 : Number(cleanPaidStr);
  if (!Number.isFinite(rawPaidNum) || rawPaidNum < 0) {
    return { ok: false, error: 'Amount paid cannot be negative.' };
  }

  const mode = paymentMode || state.posPaymentMode || 'Cash';
  const tenderedAmount = roundMoney(rawPaidNum);
  const appliedPaid = tenderedAmount > netTotal ? netTotal : tenderedAmount;
  const changeReturned = tenderedAmount > netTotal ? roundMoney(tenderedAmount - netTotal) : 0;
  const remainingBalance = roundMoney(Math.max(0, netTotal - appliedPaid));

  const saleRecord = {
    id: generateUniqueBillId(),
    date: getSyncedNow().toISOString(),
    shopId: shop.id,
    shopKey: normalizeShopKey(shop.shopKey),
    shopName: shop.name,
    area: shop.area,
    landmark: shop.landmark || '',
    items: state.cart.map(it => ({ ...it })),
    subtotal: cartSubtotal,
    previousBalance: prevBal,
    totalAmount: netTotal,
    amountPaid: appliedPaid,
    tenderedAmount: tenderedAmount,
    changeReturned: changeReturned,
    remainingBalance: remainingBalance,
    paymentMode: mode
  };

  saleRecord.items.forEach(item => {
    const norm = normalizeProductName(item.name);
    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
    if (dt) {
      dt.sales = (Number(dt.sales) || 0) + item.qty;
      if (dt.sales > dt.taken) dt.taken = dt.sales;
      dt.return = Math.max(0, (Number(dt.taken) || 0) - dt.sales);
      dt.salesPrice = roundMoney(dt.sales * (Number(dt.rate) || item.rate));
    }
  });

  shop.previousBalance = remainingBalance;
  shop.totalPurchased = roundMoney((Number(shop.totalPurchased) || 0) + cartSubtotal);
  shop.totalPaid = roundMoney((Number(shop.totalPaid) || 0) + appliedPaid);

  state.sales.push(saleRecord);
  state.cart = [];
  saveToStorage();
  emitEvent('nav:counts');

  syncWithGoogleSheet(
    { action: 'RECORD_SALE', sale: saleRecord },
    { successMessage: `Bill ${saleRecord.id} synced to Sales Log & Daily Taken!` }
  );

  const toastMsg = changeReturned > 0
    ? `Bill ${saleRecord.id} saved! Return change: ₹${formatCurrency(changeReturned)}`
    : `Bill ${saleRecord.id} generated successfully!`;
  emitEvent('toast', { message: toastMsg });
  emitEvent('sale:completed', { saleRecord });
  return { ok: true, saleRecord, toastMsg };
}

Object.assign(MTLogic, {
  getBuyableDailyProducts,
  getFilteredPOSProducts,
  getFilteredPOSShopsList,
  setPOSRouteLogic,
  selectPOSShopLogic,
  addToCartLogic,
  updateCartQtyLogic,
  clearCartLogic,
  generateUniqueBillId,
  computePOSCheckoutSummary,
  executeCompleteSaleLogic
});
