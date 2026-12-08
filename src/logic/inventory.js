/**
 * MOHANA TRADERS — PURE INVENTORY & DAILY GOODS DOMAIN LOGIC
 * Handles Warehouse stock conservation, Daily Taken deltas, clearing, and Product Catalog logic.
 */

function getDailyGoodsSummaryList() {
  const dtMap = new Map(
    (state.dailyTaken || []).map(d => [normalizeProductName(d.productName), d])
  );
  return (state.products || []).map(p => {
    const dt = dtMap.get(normalizeProductName(p.name));
    const taken = dt ? (Number(dt.taken) || 0) : 0;
    const sales = dt ? (Number(dt.sales) || 0) : 0;
    const ret = Math.max(0, taken - sales);
    const rate = Number(p.rate) || (dt ? Number(dt.rate) : 0) || 0;
    return {
      product: p,
      warehouseStock: p.stock !== undefined ? Number(p.stock) : 50,
      taken: taken,
      sales: sales,
      return: ret,
      salesPrice: roundMoney(sales * rate)
    };
  });
}

function ensureDailyTakenEntry(prod) {
  const norm = normalizeProductName(prod.name);
  let item = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
  if (!item) {
    item = {
      productName: prod.name,
      rate: Number(prod.rate) || 0,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    };
    state.dailyTaken.push(item);
  }
  return item;
}

function addProductToDailyGoodsLogic(productId, rawQty) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return { ok: false };

  const qty = parsePositiveInt(rawQty);
  if (qty === null) {
    emitEvent('toast', { message: 'Please enter a valid positive whole-number quantity.', isError: true });
    emitEvent('data:inventory');
    return { ok: false, error: 'Invalid positive whole-number quantity' };
  }

  const avail = Number(prod.stock) || 0;
  if (qty > avail) {
    emitEvent('toast', { message: `Insufficient warehouse stock for ${prod.name} (Available: ${avail}).`, isError: true });
    return { ok: false, error: 'Insufficient warehouse stock' };
  }

  const item = ensureDailyTakenEntry(prod);
  prod.stock = avail - qty;
  item.taken = (Number(item.taken) || 0) + qty;
  item.rate = Number(prod.rate) || item.rate || 0;
  item.sales = Number(item.sales) || 0;
  item.return = Math.max(0, item.taken - item.sales);
  item.salesPrice = roundMoney(item.sales * item.rate);

  saveToStorage();
  emitEvent('data:inventory');

  syncWithGoogleSheet(
    { action: 'ADD_DAILY_GOOD', productName: prod.name, qty: qty },
    { successMessage: `Added ${qty} of "${prod.name}" to Daily Goods & updated Warehouse Stock!` }
  );
  emitEvent('toast', { message: `Added ${qty} of ${prod.name} to Daily Goods.` });
  return { ok: true, qty };
}

function adjustDailyGoodQty(productId, rawNextTaken) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  if (rawNextTaken === '' || rawNextTaken === null || rawNextTaken === undefined) {
    emitEvent('data:inventory');
    return;
  }
  const numVal = Number(rawNextTaken);
  if (!Number.isFinite(numVal) || numVal < 0 || !Number.isInteger(numVal)) {
    emitEvent('toast', { message: 'Daily taken quantity must be a whole number.', isError: true });
    emitEvent('data:inventory');
    return;
  }

  const nextTaken = numVal;
  const item = ensureDailyTakenEntry(prod);
  const prevTaken = Number(item.taken) || 0;
  const soldQty = Number(item.sales) || 0;

  if (nextTaken < soldQty) {
    emitEvent('toast', { message: `Cannot reduce Taken below already sold quantity (${soldQty}).`, isError: true });
    emitEvent('data:inventory');
    return;
  }

  const delta = nextTaken - prevTaken;
  if (delta === 0) return;

  const availWarehouse = Number(prod.stock) || 0;
  if (delta > availWarehouse) {
    emitEvent('toast', { message: `Only ${availWarehouse} unit(s) left in Warehouse Stock for ${prod.name}.`, isError: true });
    emitEvent('data:inventory');
    return;
  }

  prod.stock = availWarehouse - delta;
  item.taken = nextTaken;
  item.rate = Number(prod.rate) || item.rate || 0;
  item.return = Math.max(0, nextTaken - soldQty);
  item.salesPrice = roundMoney(soldQty * item.rate);

  const norm = normalizeProductName(prod.name);
  const maxForCart = Math.max(0, nextTaken - soldQty);
  state.cart = state.cart
    .map(c => {
      if (c.productId === prod.id || normalizeProductName(c.name) === norm) {
        return { ...c, qty: Math.min(c.qty, maxForCart) };
      }
      return c;
    })
    .filter(c => c.qty > 0);

  saveToStorage();
  emitEvent('data:inventory');

  if (delta > 0) {
    syncWithGoogleSheet(
      { action: 'ADD_DAILY_GOOD', productName: prod.name, qty: delta },
      { successMessage: `Updated "${prod.name}" Daily Goods (+${delta}) in Google Sheet!` }
    );
  } else {
    syncWithGoogleSheet(
      { action: 'REMOVE_DAILY_GOOD', productName: prod.name, qty: Math.abs(delta) },
      { successMessage: `Returned ${Math.abs(delta)} of "${prod.name}" to Warehouse Stock!` }
    );
  }
}

function removeDailyGood(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;
  const item = ensureDailyTakenEntry(prod);
  const soldQty = Number(item.sales) || 0;
  const removable = Math.max(0, (Number(item.taken) || 0) - soldQty);

  if (removable === 0) {
    emitEvent('toast', { message: `All taken units of ${prod.name} are already sold today.`, isError: true });
    return;
  }

  prod.stock = (Number(prod.stock) || 0) + removable;
  item.taken = soldQty;
  item.return = 0;
  item.salesPrice = roundMoney(soldQty * (Number(prod.rate) || item.rate || 0));

  const norm = normalizeProductName(prod.name);
  state.cart = state.cart.filter(c => c.productId !== prod.id && normalizeProductName(c.name) !== norm);

  saveToStorage();
  emitEvent('data:inventory');

  syncWithGoogleSheet(
    { action: 'REMOVE_DAILY_GOOD', productName: prod.name, qty: removable },
    { successMessage: `Removed ${removable} of "${prod.name}" back to Warehouse Stock!` }
  );
  emitEvent('toast', { message: `Returned ${removable} of ${prod.name} to Warehouse Stock.` });
}

function updateDailyTakenItem(productIdOrName, val) {
  const prod = state.products.find(p => p.id === productIdOrName || normalizeProductName(p.name) === normalizeProductName(productIdOrName));
  if (prod) {
    adjustDailyGoodQty(prod.id, val);
  }
}

function saveDailyGoodsSheet() {
  state.dailyTaken.forEach(item => {
    const prod = state.products.find(p => normalizeProductName(p.name) === normalizeProductName(item.productName));
    if (prod) item.rate = Number(prod.rate) || item.rate;
    const t = Number(item.taken) || 0;
    const s = Number(item.sales) || 0;
    item.return = Math.max(0, t - s);
    item.salesPrice = roundMoney(s * (Number(item.rate) || 0));
  });

  saveToStorage();
  emitEvent('data:inventory');
  syncWithGoogleSheet(
    { action: 'SET_DAILY_GOODS', items: state.dailyTaken },
    { successMessage: 'Daily Goods synced with Google Sheet!' }
  );
  emitEvent('toast', { message: 'Syncing Daily Goods with Google Sheet...' });
}

function saveDailyLoadSheet() {
  saveDailyGoodsSheet();
}

function performClearDailyGoods() {
  state.dailyTaken.forEach(d => {
    const unsold = Math.max(0, (Number(d.taken) || 0) - (Number(d.sales) || 0));
    if (unsold > 0) {
      const prod = state.products.find(p => normalizeProductName(p.name) === normalizeProductName(d.productName));
      if (prod) {
        prod.stock = (Number(prod.stock) || 0) + unsold;
      }
    }
    d.taken = 0;
    d.sales = 0;
    d.return = 0;
    d.salesPrice = 0;
  });

  state.cart = [];
  saveToStorage();
  emitEvent('data:inventory');

  syncWithGoogleSheet(
    { action: 'RESET_DAILY_GOODS' },
    { successMessage: 'All Daily Taken cleared & unsold stock returned to Warehouse Stock!' }
  );
  emitEvent('toast', { message: 'Daily Goods cleared & made fresh! Unsold stock returned to Warehouse.' });
}

function getFilteredCatalogProducts() {
  const cat = state.prodCategory || 'All';
  const q = (state.prodQuery || '').toLowerCase().trim();
  return (state.products || []).filter(p => {
    const matchCat = cat === 'All' || p.category === cat;
    const matchQuery = !q ||
      p.name.toLowerCase().includes(q) ||
      (p.category && p.category.toLowerCase().includes(q));
    return matchCat && matchQuery;
  });
}

function addOrUpdateCatalogProductLogic({ name, category, rawRate, unit, rawStock }) {
  const cleanName = String(name || '').trim();
  const rate = Number(rawRate);
  const cleanUnit = String(unit || '').trim() || 'pkt';
  const parsedStock = rawStock !== '' && rawStock !== undefined && rawStock !== null ? Number(rawStock) : 50;

  if (!cleanName || rawRate === '' || !Number.isFinite(rate) || rate < 0) {
    return { ok: false, error: 'Please enter a valid product name and non-negative rate.' };
  }
  if (!Number.isFinite(parsedStock) || parsedStock < 0 || !Number.isInteger(parsedStock)) {
    return { ok: false, error: 'Please enter a valid whole-number warehouse stock (>= 0).' };
  }
  const stock = parsedStock;
  const norm = normalizeProductName(cleanName);
  const existingProd = state.products.find(p => normalizeProductName(p.name) === norm);

  if (existingProd) {
    existingProd.rate = rate;
    existingProd.category = category;
    existingProd.unit = cleanUnit;
    existingProd.stock = stock;

    const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
    if (dt) {
      dt.rate = rate;
      dt.salesPrice = roundMoney((Number(dt.sales) || 0) * rate);
    }
    state.cart.forEach(c => {
      if (c.productId === existingProd.id || normalizeProductName(c.name) === norm) {
        c.rate = rate;
      }
    });

    saveToStorage();
    emitEvent('data:inventory');
    syncWithGoogleSheet(
      { action: 'UPDATE_PRODUCT_PRICE', productId: existingProd.id, name: existingProd.name, rate: rate, category: category, stock: stock },
      { successMessage: `Product "${existingProd.name}" price updated in Google Sheet (₹${rate})!` }
    );
    emitEvent('toast', { message: `Product "${existingProd.name}" updated to ₹${rate} locally — syncing to sheet...` });
    return { ok: true, updated: true, product: existingProd };
  }

  const newProd = {
    id: nextEntityId(state.products, 'PRD'),
    slNo: state.products.length + 1,
    name: cleanName,
    category: category,
    rate: rate,
    unit: cleanUnit,
    stock: stock
  };

  state.products.push(newProd);

  if (!state.dailyTaken.some(d => normalizeProductName(d.productName) === norm)) {
    state.dailyTaken.push({
      productName: cleanName,
      rate: rate,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    });
  }

  saveToStorage();
  emitEvent('data:inventory');
  syncWithGoogleSheet(
    { action: 'ADD_PRODUCT', product: newProd },
    { successMessage: `Product "${cleanName}" (₹${rate}) added to Google Sheet!` }
  );
  emitEvent('toast', { message: `Product "${cleanName}" added locally — syncing to sheet...` });
  return { ok: true, updated: false, product: newProd };
}

function editCatalogProductLogic(productId, { rawRate, rawStock }) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return { ok: false, error: 'Product not found.' };

  const newRate = Number(rawRate);
  if (rawRate === '' || !Number.isFinite(newRate) || newRate < 0) {
    return { ok: false, error: 'Please enter a valid non-negative price.' };
  }

  const fallbackStock = prod.stock !== undefined ? prod.stock : 50;
  const stockStr = (rawStock !== undefined && rawStock !== null) ? String(rawStock) : String(fallbackStock);
  const newStock = Number(stockStr);
  if (stockStr === '' || !Number.isFinite(newStock) || newStock < 0 || !Number.isInteger(newStock)) {
    return { ok: false, error: 'Please enter a valid whole-number warehouse stock quantity (>= 0).' };
  }

  prod.rate = newRate;
  prod.stock = newStock;

  const normName = normalizeProductName(prod.name);
  const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normName);
  if (dt) {
    dt.rate = newRate;
    dt.salesPrice = roundMoney((Number(dt.sales) || 0) * newRate);
  } else {
    state.dailyTaken.push({
      productName: prod.name,
      rate: newRate,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    });
  }

  state.cart.forEach(c => {
    if (c.productId === prod.id || normalizeProductName(c.name) === normName) {
      c.rate = newRate;
    }
  });

  saveToStorage();
  emitEvent('data:inventory');
  syncWithGoogleSheet(
    { action: 'UPDATE_PRODUCT_PRICE', productId: prod.id, name: prod.name, rate: newRate, category: prod.category, stock: prod.stock },
    { successMessage: `Rate (₹${newRate}) & stock (${prod.stock}) for "${prod.name}" updated in Google Sheet!` }
  );
  emitEvent('toast', { message: `Updated "${prod.name}" to ₹${newRate} & ${prod.stock} warehouse stock — syncing...` });
  return { ok: true, product: prod };
}

Object.assign(MTLogic, {
  getDailyGoodsSummaryList,
  ensureDailyTakenEntry,
  addProductToDailyGoodsLogic,
  adjustDailyGoodQty,
  removeDailyGood,
  updateDailyTakenItem,
  saveDailyGoodsSheet,
  saveDailyLoadSheet,
  performClearDailyGoods,
  getFilteredCatalogProducts,
  addOrUpdateCatalogProductLogic,
  editCatalogProductLogic
});
