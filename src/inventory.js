/**
 * MOHANA TRADERS — WAREHOUSE INVENTORY & DAILY GOODS DISPATCH
 * Domain module: Daily Goods allocation from Warehouse Stock, integer validation,
 * Clear Taken reconciliation, and Product Catalog rate/stock editing.
 */

function renderDailyLoadView() {
  return renderDailyGoodsView();
}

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

function renderDailyGoodsView() {
  const summaryList = getDailyGoodsSummaryList();
  const chosenEntries = summaryList.filter(e => e.taken > 0);
  const cat = state.dailyGoodsCategory || 'All';
  const query = (state.dailyGoodsQuery || '').toLowerCase().trim();

  const warehouseFiltered = summaryList.filter(e => {
    const matchCat = cat === 'All' || e.product.category === cat;
    const matchQ = !query || e.product.name.toLowerCase().includes(query) || (e.product.category && e.product.category.toLowerCase().includes(query));
    return matchCat && matchQ;
  });

  const totalTakenQty = chosenEntries.reduce((acc, e) => acc + e.taken, 0);
  const totalSoldQty = chosenEntries.reduce((acc, e) => acc + e.sales, 0);
  const totalReturnQty = chosenEntries.reduce((acc, e) => acc + e.return, 0);
  const totalSalesPrice = roundMoney(chosenEntries.reduce((acc, e) => acc + e.salesPrice, 0));
  const totalWarehouseUnits = summaryList.reduce((acc, e) => acc + e.warehouseStock, 0);

  return `
    <div class="space-y-5 sm:space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold text-slate-900">Daily Goods &amp; Warehouse Dispatch</h1>
          <p class="text-xs sm:text-sm text-slate-500">Choose products from Warehouse Stock for today's sales. Only chosen Daily Goods appear in Route POS.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <button type="button" onclick="switchTab('pos')" class="inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm shadow transition">
            ${uiIcon('shopping-cart', 'w-4 h-4')}
            <span>Go to Billing (${chosenEntries.length})</span>
          </button>
          <button type="button" onclick="saveDailyGoodsSheet()" class="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm shadow transition">
            ${uiIcon('save', 'w-4 h-4')}
            <span>Save &amp; Sync</span>
          </button>
          <button type="button" onclick="openClearDailyGoodsDialog()" class="inline-flex items-center justify-center gap-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold px-3.5 py-2 min-h-[40px] rounded-xl text-xs sm:text-sm transition">
            ${uiIcon('trash-2', 'w-4 h-4')}
            <span>Clear &amp; Make Fresh</span>
          </button>
        </div>
      </div>

      <!-- Daily Load KPI Summary -->
      <div class="grid grid-cols-1 xs:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200 min-w-0">
          <div class="text-xs text-slate-500 font-semibold uppercase">Taken Today</div>
          <div class="text-lg sm:text-xl font-bold text-slate-900 mt-1 tabular-nums">${totalTakenQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200 min-w-0">
          <div class="text-xs text-slate-500 font-semibold uppercase">Sold Today</div>
          <div class="text-lg sm:text-xl font-bold text-emerald-600 mt-1 tabular-nums">${totalSoldQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200 min-w-0">
          <div class="text-xs text-slate-500 font-semibold uppercase">Return / Left</div>
          <div class="text-lg sm:text-xl font-bold text-amber-600 mt-1 tabular-nums">${totalReturnQty} Units</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200 min-w-0">
          <div class="text-xs text-slate-500 font-semibold uppercase">Sales Price Total</div>
          <div class="text-lg sm:text-xl font-bold text-slate-900 mt-1 tabular-nums">₹${formatCurrency(totalSalesPrice)}</div>
        </div>
      </div>

      <!-- Chosen Daily Goods Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="p-4 border-b border-slate-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h2 id="chosen-daily-goods-heading" class="text-sm font-bold text-slate-900">Chosen Daily Goods (Active in Billing / POS)</h2>
            <p class="text-xs text-slate-500">Adjust Taken quantities or Remove unsold items back to Warehouse Stock.</p>
          </div>
          <div class="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto">
            <span class="text-xs font-semibold text-slate-500 tabular-nums">Warehouse Total: ${totalWarehouseUnits} units</span>
            ${chosenEntries.length > 0 ? `
              <button type="button" onclick="openClearDailyGoodsDialog()" class="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold rounded-lg text-xs transition whitespace-nowrap">
                ${uiIcon('rotate-ccw', 'w-3.5 h-3.5')}
                <span>Clear Taken</span>
              </button>
            ` : ''}
          </div>
        </div>

        ${chosenEntries.length === 0 ? `
          <div class="text-center py-10 px-4 text-slate-500 text-xs">
            <p class="font-semibold text-slate-700 text-sm">No products chosen for Daily Goods yet.</p>
            <p class="mt-1">Add products from the Warehouse Stock picker below to make them available in Route POS billing.</p>
          </div>
        ` : `
          <div class="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
            <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="chosen-daily-goods-heading">
              <table id="daily-goods-table">
                <thead>
                  <tr>
                    <th scope="col" class="whitespace-nowrap">Sl.</th>
                    <th scope="col" class="whitespace-nowrap">Brand / Product</th>
                    <th scope="col" class="whitespace-nowrap">Rate (₹)</th>
                    <th scope="col" class="whitespace-nowrap">Warehouse</th>
                    <th scope="col" class="whitespace-nowrap">Daily Taken</th>
                    <th scope="col" class="whitespace-nowrap">Sales</th>
                    <th scope="col" class="whitespace-nowrap">Return</th>
                    <th scope="col" class="whitespace-nowrap">Sales Price (₹)</th>
                    <th scope="col" class="whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody>
                  ${chosenEntries.map((e, idx) => {
                    const p = e.product;
                    const canRemove = e.taken > e.sales;
                    return `
                      <tr>
                        <td class="text-slate-400 text-xs whitespace-nowrap tabular-nums">${idx + 1}</td>
                        <th scope="row" class="font-bold text-slate-900 min-w-[140px]">${escapeHtml(p.name)}</th>
                        <td class="text-slate-700 whitespace-nowrap tabular-nums">₹${p.rate}</td>
                        <td class="font-semibold whitespace-nowrap tabular-nums ${e.warehouseStock < 10 ? 'text-amber-600' : 'text-slate-600'}">${e.warehouseStock}</td>
                        <td>
                          <div class="flex items-center gap-1.5">
                            <button type="button" onclick="adjustDailyGoodQty('${safeJsArg(p.id)}', ${e.taken - 1})" aria-label="Decrease taken quantity for ${escapeHtml(p.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-lg font-bold text-slate-700 shrink-0">-</button>
                            <input type="number" step="1" min="${e.sales}" max="${e.taken + e.warehouseStock}" value="${e.taken}" aria-label="Daily taken quantity for ${escapeHtml(p.name)}" onchange="adjustDailyGoodQty('${safeJsArg(p.id)}', this.value)" class="w-16 px-2 py-1 text-center text-base sm:text-xs font-bold border border-slate-300 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums">
                            <button type="button" onclick="adjustDailyGoodQty('${safeJsArg(p.id)}', ${e.taken + 1})" aria-label="Increase taken quantity for ${escapeHtml(p.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-slate-100 hover:bg-slate-200 rounded-lg font-bold text-slate-700 shrink-0">+</button>
                          </div>
                        </td>
                        <td class="font-bold text-emerald-600 whitespace-nowrap tabular-nums">${e.sales}</td>
                        <td class="font-semibold whitespace-nowrap tabular-nums ${e.return > 0 ? 'text-amber-600' : 'text-slate-400'}">${e.return}</td>
                        <td class="font-bold text-slate-900 whitespace-nowrap tabular-nums">₹${formatCurrency(e.salesPrice)}</td>
                        <td class="whitespace-nowrap">
                          <button type="button" ${canRemove ? `onclick="removeDailyGood('${safeJsArg(p.id)}')"` : 'disabled'} class="px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition whitespace-nowrap ${
                            canRemove
                              ? 'bg-rose-50 hover:bg-rose-100 text-rose-700'
                              : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                          }">
                            ${e.sales > 0 && canRemove ? 'Return Unsold' : 'Remove'}
                          </button>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `}
      </div>

      <!-- Warehouse Picker -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="p-4 border-b border-slate-100 space-y-3">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
            <div>
              <h2 id="warehouse-picker-heading" class="text-sm font-bold text-slate-900">Add Products from Warehouse Stock</h2>
              <p class="text-xs text-slate-500">Adding to Daily Goods deducts from Warehouse Stock automatically.</p>
            </div>
            <div class="relative w-full sm:w-64">
              ${uiIcon('search', 'w-4 h-4 sm:w-3.5 sm:h-3.5 text-slate-400 absolute left-3 top-3 sm:top-2.5 pointer-events-none')}
              <input type="text" id="daily-warehouse-search" value="${escapeHtml(state.dailyGoodsQuery || '')}" oninput="filterDailyGoodsCatalog(this.value)" placeholder="Search warehouse product..." aria-label="Search warehouse product" class="bg-slate-50 border border-slate-200 rounded-lg pl-9 sm:pl-8 pr-8 py-2 sm:py-1.5 text-base sm:text-xs w-full focus:outline-none focus:ring-2 focus:ring-blue-500">
              <button type="button" onclick="document.getElementById('daily-warehouse-search').value=''; filterDailyGoodsCatalog('');" aria-label="Clear warehouse search" class="absolute right-1 top-1.5 sm:top-0.5 px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
            </div>
          </div>
          <div class="flex flex-wrap gap-1.5 text-xs">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
              <button type="button" data-dg-cat="${escapeHtml(c)}" onclick="setDailyGoodsCategory('${safeJsArg(c)}')" class="px-2.5 py-1.5 rounded-lg font-medium whitespace-nowrap ${cat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                ${escapeHtml(c)}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
          <div class="table-wrapper" tabindex="0" role="region" aria-labelledby="warehouse-picker-heading">
            <table id="daily-load-table">
              <thead>
                <tr>
                  <th scope="col" class="whitespace-nowrap">Sl.</th>
                  <th scope="col" class="whitespace-nowrap">Brand / Product</th>
                  <th scope="col" class="whitespace-nowrap">Category</th>
                  <th scope="col" class="whitespace-nowrap">Rate (₹)</th>
                  <th scope="col" class="whitespace-nowrap">Warehouse Stock</th>
                  <th scope="col" class="whitespace-nowrap">Currently Taken</th>
                  <th scope="col" class="whitespace-nowrap">Add Qty</th>
                </tr>
              </thead>
              <tbody id="daily-wh-tbody">
                ${renderDailyGoodsWarehouseRowsHtml(warehouseFiltered)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}

function getDailyGoodsWarehouseFiltered(catVal, queryVal) {
  const summaryList = getDailyGoodsSummaryList();
  const cat = catVal !== undefined ? catVal : (state.dailyGoodsCategory || 'All');
  const query = (queryVal !== undefined ? queryVal : (state.dailyGoodsQuery || '')).toLowerCase().trim();
  return summaryList.filter(e => {
    const matchCat = cat === 'All' || e.product.category === cat;
    const matchQ = !query || e.product.name.toLowerCase().includes(query) || (e.product.category && e.product.category.toLowerCase().includes(query));
    return matchCat && matchQ;
  });
}

function renderDailyGoodsWarehouseRowsHtml(warehouseFiltered) {
  return (warehouseFiltered || []).map((e, idx) => {
    const p = e.product;
    const noStock = e.warehouseStock <= 0;
    return `
      <tr data-brand="${escapeHtml((p.name + ' ' + p.category).toLowerCase())}">
        <td class="text-slate-400 text-xs whitespace-nowrap tabular-nums">${idx + 1}</td>
        <th scope="row" class="font-bold text-slate-900 min-w-[140px]">${escapeHtml(p.name)}</th>
        <td class="whitespace-nowrap"><span class="px-2 py-0.5 text-xs rounded-full bg-slate-100 text-slate-700">${escapeHtml(p.category)}</span></td>
        <td class="text-slate-700 whitespace-nowrap tabular-nums">₹${p.rate}</td>
        <td class="font-bold whitespace-nowrap tabular-nums ${noStock ? 'text-rose-600' : e.warehouseStock < 15 ? 'text-amber-600' : 'text-slate-900'}">${e.warehouseStock}</td>
        <td class="font-semibold whitespace-nowrap tabular-nums ${e.taken > 0 ? 'text-blue-600' : 'text-slate-400'}">${e.taken}</td>
        <td class="whitespace-nowrap">
          <div class="flex items-center gap-2">
            <input type="number" step="1" min="1" max="${Math.max(1, e.warehouseStock)}" inputmode="numeric" value="1" id="wh-take-qty-${escapeHtml(p.id)}" ${noStock ? 'disabled' : ''} aria-label="Quantity of ${escapeHtml(p.name)} to add to Daily Goods" class="w-16 px-2 py-1 text-base sm:text-xs font-bold border border-slate-300 rounded-lg bg-slate-50 focus:bg-white tabular-nums">
            <button type="button" ${noStock ? 'disabled' : `onclick="addProductToDailyGoods('${safeJsArg(p.id)}')"`} class="px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg transition whitespace-nowrap ${
              noStock
                ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-sm'
            }">
              ${noStock ? 'Out of Stock' : '+ Add'}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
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

function addProductToDailyGoods(productId, qtyOverride) {
  const activeEvt = typeof event !== 'undefined' ? event : null;
  const triggerBtn = (activeEvt && activeEvt.currentTarget && activeEvt.currentTarget.tagName === 'BUTTON')
    ? activeEvt.currentTarget
    : null;
  if (triggerBtn && triggerBtn.disabled) return;
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const inputEl = document.getElementById(`wh-take-qty-${productId}`);
  const rawQty = qtyOverride !== undefined ? qtyOverride : (inputEl ? inputEl.value : 1);
  const qty = parsePositiveInt(rawQty);
  if (qty === null) {
    showToast('Please enter a valid positive whole-number quantity.', true);
    renderCurrentTab();
    return;
  }

  const avail = Number(prod.stock) || 0;
  if (qty > avail) {
    showToast(`Insufficient warehouse stock for ${prod.name} (Available: ${avail}).`, true);
    return;
  }
  if (triggerBtn) triggerBtn.disabled = true;

  const item = ensureDailyTakenEntry(prod);
  prod.stock = avail - qty;
  item.taken = (Number(item.taken) || 0) + qty;
  item.rate = Number(prod.rate) || item.rate || 0;
  item.sales = Number(item.sales) || 0;
  item.return = Math.max(0, item.taken - item.sales);
  item.salesPrice = roundMoney(item.sales * item.rate);

  saveToStorage();
  renderCurrentTab();

  syncWithGoogleSheet(
    { action: 'ADD_DAILY_GOOD', productName: prod.name, qty: qty },
    { successMessage: `Added ${qty} of "${prod.name}" to Daily Goods & updated Warehouse Stock!` }
  );
  showToast(`Added ${qty} of ${prod.name} to Daily Goods.`);
}

function adjustDailyGoodQty(productId, rawNextTaken) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  if (rawNextTaken === '' || rawNextTaken === null || rawNextTaken === undefined) {
    renderCurrentTab();
    return;
  }
  const numVal = Number(rawNextTaken);
  if (!Number.isFinite(numVal) || numVal < 0 || !Number.isInteger(numVal)) {
    showToast('Daily taken quantity must be a whole number.', true);
    renderCurrentTab();
    return;
  }

  const nextTaken = numVal;
  const item = ensureDailyTakenEntry(prod);
  const prevTaken = Number(item.taken) || 0;
  const soldQty = Number(item.sales) || 0;

  if (nextTaken < soldQty) {
    showToast(`Cannot reduce Taken below already sold quantity (${soldQty}).`, true);
    renderCurrentTab();
    return;
  }

  const delta = nextTaken - prevTaken;
  if (delta === 0) return;

  const availWarehouse = Number(prod.stock) || 0;
  if (delta > availWarehouse) {
    showToast(`Only ${availWarehouse} unit(s) left in Warehouse Stock for ${prod.name}.`, true);
    renderCurrentTab();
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
  renderCurrentTab();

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
    showToast(`All taken units of ${prod.name} are already sold today.`, true);
    return;
  }

  prod.stock = (Number(prod.stock) || 0) + removable;
  item.taken = soldQty;
  item.return = 0;
  item.salesPrice = roundMoney(soldQty * (Number(prod.rate) || item.rate || 0));

  const norm = normalizeProductName(prod.name);
  state.cart = state.cart.filter(c => c.productId !== prod.id && normalizeProductName(c.name) !== norm);

  saveToStorage();
  renderCurrentTab();

  syncWithGoogleSheet(
    { action: 'REMOVE_DAILY_GOOD', productName: prod.name, qty: removable },
    { successMessage: `Removed ${removable} of "${prod.name}" back to Warehouse Stock!` }
  );
  showToast(`Returned ${removable} of ${prod.name} to Warehouse Stock.`);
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
  renderCurrentTab();
  syncWithGoogleSheet(
    { action: 'SET_DAILY_GOODS', items: state.dailyTaken },
    { successMessage: 'Daily Goods synced with Google Sheet!' }
  );
  showToast('Syncing Daily Goods with Google Sheet...');
}

function saveDailyLoadSheet() {
  saveDailyGoodsSheet();
}

function openClearDailyGoodsDialog() {
  let dialog = document.getElementById('clear-daily-goods-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'clear-daily-goods-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'clear-dg-dialog-title');
    document.body.appendChild(dialog);
  }

  const activeItems = state.dailyTaken.filter(d => (Number(d.taken) || 0) > 0 || (Number(d.sales) || 0) > 0);
  const totalTaken = activeItems.reduce((a, d) => a + (Number(d.taken) || 0), 0);
  const totalUnsold = activeItems.reduce((a, d) => a + Math.max(0, (Number(d.taken) || 0) - (Number(d.sales) || 0)), 0);
  const cartCount = (state.cart || []).length;

  dialog.innerHTML = `
    <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl border border-slate-200 text-slate-900">
      <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-3 shrink-0">
        <div class="flex items-center gap-2.5 min-w-0">
          <div class="p-2 bg-amber-50 text-amber-600 rounded-xl border border-amber-200 shrink-0">
            ${uiIcon('alert-triangle', 'w-5 h-5')}
          </div>
          <div class="min-w-0">
            <h1 id="clear-dg-dialog-title" class="text-base font-bold text-slate-900">Clear All Daily Taken &amp; Make Fresh?</h1>
            <p class="text-xs text-slate-500">Would you like to clear it and start a fresh Daily Goods list?</p>
          </div>
        </div>
        <button type="button" onclick="closeClearDailyGoodsDialog()" aria-label="Close dialog" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
          ${uiIcon('x', 'w-5 h-5')}
        </button>
      </div>

      <div class="p-5 overflow-y-auto flex-1 space-y-3">
        <div class="bg-amber-50/70 border border-amber-200 rounded-xl p-3.5 text-xs text-slate-700 space-y-1.5">
          <p class="font-semibold text-amber-900">Warning: This will clear all Taken items and make the Daily Goods list fresh.</p>
          <ul class="list-disc pl-4 space-y-1 text-slate-600">
            <li><strong>${activeItems.length} product(s)</strong> (${totalTaken} Taken units) will be reset to <strong>0 Taken / 0 Sales / 0 Return</strong>.</li>
            <li><strong>${totalUnsold} unsold unit(s)</strong> will be returned back to Warehouse Stock automatically.</li>
            ${cartCount > 0 ? `<li class="text-rose-700 font-medium">${cartCount} pending item(s) in Route POS cart will be cleared.</li>` : ''}
          </ul>
        </div>
      </div>

      <form method="dialog" class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-col-reverse sm:flex-row gap-2 shrink-0">
        <button type="submit" value="cancel" autofocus class="flex-1 py-2.5 min-h-[44px] px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl text-sm sm:text-xs transition">
          Cancel
        </button>
        <button type="submit" value="confirm" class="flex-1 py-2.5 min-h-[44px] px-4 bg-rose-600 hover:bg-rose-700 text-white font-semibold rounded-xl text-sm sm:text-xs shadow transition inline-flex items-center justify-center gap-1.5">
          ${uiIcon('trash-2', 'w-4 h-4')}
          <span>Yes, Clear &amp; Make Fresh</span>
        </button>
      </form>
    </div>
  `;

  if (!dialog.dataset.boundClose) {
    dialog.addEventListener('close', () => {
      const choice = dialog.returnValue;
      dialog.returnValue = '';
      if (choice === 'confirm') {
        performClearDailyGoods();
      }
    });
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
    dialog.dataset.boundClose = 'true';
  }

  dialog.showModal();
}

function closeClearDailyGoodsDialog() {
  const dialog = document.getElementById('clear-daily-goods-dialog');
  if (dialog && dialog.open) {
    dialog.close('cancel');
  }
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
  renderCurrentTab();

  syncWithGoogleSheet(
    { action: 'RESET_DAILY_GOODS' },
    { successMessage: 'All Daily Taken cleared & unsold stock returned to Warehouse Stock!' }
  );
  showToast('Daily Goods cleared & made fresh! Unsold stock returned to Warehouse.');
}

function resetDailyGoods() {
  if (!confirm('Would you like to clear all Taken daily goods, return unsold stock to Warehouse, and make it fresh?')) {
    return;
  }
  performClearDailyGoods();
}

function resetDailyLoad() {
  resetDailyGoods();
}

function setDailyGoodsCategory(cat) {
  state.dailyGoodsCategory = cat || 'All';
  const tbody = document.getElementById('daily-wh-tbody');
  if (tbody) {
    document.querySelectorAll('[data-dg-cat]').forEach(btn => {
      const isMatch = btn.getAttribute('data-dg-cat') === state.dailyGoodsCategory;
      btn.className = `px-2.5 py-1 rounded-lg font-medium ${isMatch ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
    });
    tbody.innerHTML = renderDailyGoodsWarehouseRowsHtml(getDailyGoodsWarehouseFiltered(state.dailyGoodsCategory, state.dailyGoodsQuery));
    return;
  }
  renderCurrentTab();
}

function filterDailyGoodsCatalog(val) {
  state.dailyGoodsQuery = val || '';
  const query = state.dailyGoodsQuery.toLowerCase().trim();
  const rows = document.querySelectorAll('#daily-load-table tbody tr');
  rows.forEach(r => {
    const brand = r.getAttribute('data-brand') || '';
    r.style.display = brand.includes(query) ? '' : 'none';
  });
}

function filterDailyLoadTable(val) {
  filterDailyGoodsCatalog(val);
}

// -------------------------------------------------------------
// PRODUCTS & PRICING CATALOG VIEW
// -------------------------------------------------------------
function renderProductsView() {
  const prodCat = state.prodCategory || 'All';
  const prodQuery = (state.prodQuery || '').toLowerCase().trim();
  const visibleProducts = state.products.filter(p => {
    const matchCat = prodCat === 'All' || p.category === prodCat;
    const matchQ = !prodQuery || p.name.toLowerCase().includes(prodQuery) || (p.category && p.category.toLowerCase().includes(prodQuery));
    return matchCat && matchQ;
  });

  return `
    <div class="space-y-5 sm:space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold text-slate-900">Products &amp; Warehouse Inventory</h1>
          <p class="text-xs sm:text-sm text-slate-500">Manage ${state.products.length} beverages, FMCG brands, wholesale prices and warehouse stock.</p>
        </div>
        <div class="flex flex-wrap gap-2 w-full sm:w-auto">
          <button type="button" onclick="switchTab('suppliers')" class="inline-flex items-center justify-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold px-3.5 py-2.5 min-h-[44px] rounded-xl text-sm transition">
            ${uiIcon('building', 'w-4 h-4')}
            <span>Suppliers (${(state.suppliers || []).length})</span>
          </button>
          <button type="button" onclick="openAddProductModal()" class="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 min-h-[44px] rounded-xl text-sm shadow transition">
            ${uiIcon('plus-circle', 'w-4 h-4')}
            <span>Add New Product</span>
          </button>
        </div>
      </div>

      <!-- Product Search & Filter Bar -->
      <div class="bg-white p-3.5 sm:p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <div class="relative w-full md:w-80">
          ${uiIcon('search', 'w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none')}
          <input type="text" id="product-search-input" value="${escapeHtml(state.prodQuery || '')}" oninput="filterProductCatalog(this.value)" placeholder="Search product name or category..." class="w-full pl-9 pr-8 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
          <button type="button" id="product-search-clear" onclick="filterProductCatalog('')" aria-label="Clear product catalog search" class="${state.prodQuery ? '' : 'hidden '}absolute right-1 top-1.5 px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
        </div>
        <div class="flex flex-wrap gap-1.5 text-xs w-full md:w-auto">
          ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
            <button type="button" onclick="filterProductCatPill('${safeJsArg(c)}')" class="px-3 py-1.5 rounded-lg font-medium whitespace-nowrap ${prodCat === c ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}" data-prod-pill="${escapeHtml(c)}">${escapeHtml(c)}</button>
          `).join('')}
        </div>
      </div>

      <!-- Products Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
          <div class="table-wrapper" tabindex="0" role="region" aria-label="Product Catalog">
            <table id="products-catalog-table">
              <thead>
                <tr>
                  <th class="whitespace-nowrap">Sl.</th>
                  <th class="whitespace-nowrap">Brand Name</th>
                  <th class="whitespace-nowrap">Category</th>
                  <th class="whitespace-nowrap">Wholesale Rate (₹)</th>
                  <th class="whitespace-nowrap">Unit</th>
                  <th class="whitespace-nowrap">Warehouse Stock</th>
                  <th class="whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody id="products-table-body">
                ${renderProductRowsHtml(visibleProducts)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}

function getFilteredCatalogProducts() {
  const prodCat = state.prodCategory || 'All';
  const prodQuery = (state.prodQuery || '').toLowerCase().trim();
  return state.products.filter(p => {
    const matchCat = prodCat === 'All' || p.category === prodCat;
    const matchQ = !prodQuery || p.name.toLowerCase().includes(prodQuery) || (p.category && p.category.toLowerCase().includes(prodQuery));
    return matchCat && matchQ;
  });
}

function renderProductRowsHtml(visibleProducts) {
  if (!visibleProducts || visibleProducts.length === 0) {
    return `
      <tr>
        <td colspan="7" class="text-center py-8 text-slate-400 text-xs">No matching products found.</td>
      </tr>
    `;
  }
  return visibleProducts.map((p, idx) => `
    <tr data-prod-name="${escapeHtml(p.name.toLowerCase())}" data-prod-cat="${escapeHtml(p.category)}">
      <td class="text-slate-400 text-xs whitespace-nowrap tabular-nums">${escapeHtml(p.slNo || idx + 1)}</td>
      <td class="font-bold text-slate-900 min-w-[140px]">${escapeHtml(p.name)}</td>
      <td class="whitespace-nowrap"><span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700">${escapeHtml(p.category)}</span></td>
      <td class="font-extrabold text-blue-600 text-sm whitespace-nowrap tabular-nums">₹${p.rate}</td>
      <td class="text-slate-500 text-xs whitespace-nowrap">${escapeHtml(p.unit || 'pkt')}</td>
      <td class="whitespace-nowrap tabular-nums">
        <span class="font-semibold ${(Number(p.stock) || 0) < 15 ? 'text-amber-600' : 'text-slate-700'}">
          ${p.stock !== undefined ? p.stock : 50}
        </span>
      </td>
      <td class="whitespace-nowrap">
        <button type="button" onclick="openEditPriceModal('${safeJsArg(p.id)}')" class="px-3 py-1.5 min-h-[36px] text-xs font-semibold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-lg transition whitespace-nowrap">
          Edit Rate / Stock
        </button>
      </td>
    </tr>
  `).join('');
}

function applyProductCatalogDOMFilter() {
  const q = (state.prodQuery || '').toLowerCase().trim();
  const cat = state.prodCategory || 'All';
  const rows = document.querySelectorAll('#products-catalog-table tbody tr');
  rows.forEach(r => {
    const name = r.getAttribute('data-prod-name') || '';
    const c = r.getAttribute('data-prod-cat') || '';
    const matchQ = !q || name.includes(q) || c.toLowerCase().includes(q);
    const matchCat = cat === 'All' || c === cat;
    r.style.display = (matchQ && matchCat) ? '' : 'none';
  });
}

function filterProductCatalog(query) {
  state.prodQuery = query || '';
  const input = document.getElementById('product-search-input');
  if (input && input.value !== state.prodQuery) {
    input.value = state.prodQuery;
  }
  const clearBtn = document.getElementById('product-search-clear');
  if (clearBtn && clearBtn.classList) {
    clearBtn.classList.toggle('hidden', !state.prodQuery);
  }
  const tbody = document.getElementById('products-table-body');
  if (tbody) {
    tbody.innerHTML = renderProductRowsHtml(getFilteredCatalogProducts());
    return;
  }
  renderCurrentTab();
  const refocused = document.getElementById('product-search-input');
  if (refocused) {
    refocused.focus();
    refocused.setSelectionRange(refocused.value.length, refocused.value.length);
  }
}

function filterProductCatPill(cat) {
  state.prodCategory = cat || 'All';
  const pills = document.querySelectorAll('[data-prod-pill]');
  const tbody = document.getElementById('products-table-body');
  if (tbody && pills && pills.length > 0) {
    pills.forEach(btn => {
      const active = btn.getAttribute('data-prod-pill') === state.prodCategory;
      btn.className = `px-3 py-1.5 rounded-lg font-medium ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
    });
    tbody.innerHTML = renderProductRowsHtml(getFilteredCatalogProducts());
    return;
  }
  renderCurrentTab();
}

function openAddProductModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Product">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('package-plus', 'w-5 h-5 text-blue-600')}
            <span>Add New Product / Brand</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="add-product-form" onsubmit="handleAddProductSubmit(event)" class="flex flex-col flex-1 min-h-0 text-sm sm:text-xs">
          <div class="flex-1 overflow-y-auto px-5 py-4 space-y-3">
            <div>
              <label for="new-prod-name" class="block font-semibold text-slate-700 mb-1">Product / Brand Name *</label>
              <input type="text" id="new-prod-name" required placeholder="e.g. 500GM 3ROSES" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="new-prod-cat" class="block font-semibold text-slate-700 mb-1">Category *</label>
                <select id="new-prod-cat" required class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                  <option value="Tea">Tea</option>
                  <option value="Health Drink">Health Drink</option>
                  <option value="Milk Drink">Milk Drink</option>
                  <option value="Coffee">Coffee</option>
                  <option value="Other">Other</option>
                </select>
              </div>
              <div>
                <label for="new-prod-rate" class="block font-semibold text-slate-700 mb-1">Rate (₹) *</label>
                <input type="number" step="any" min="0" inputmode="decimal" id="new-prod-rate" required placeholder="0.00" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums">
              </div>
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="new-prod-unit" class="block font-semibold text-slate-700 mb-1">Unit (pkt / btl)</label>
                <input type="text" id="new-prod-unit" value="pkt" placeholder="pkt" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              </div>
              <div>
                <label for="new-prod-stock" class="block font-semibold text-slate-700 mb-1">Initial Warehouse Stock</label>
                <input type="number" step="1" min="0" inputmode="numeric" id="new-prod-stock" value="50" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums">
              </div>
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex gap-2 shrink-0">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Product</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function handleAddProductSubmit(e) {
  e.preventDefault();
  const formEl = (e && e.target && e.target.dataset) ? e.target : document.getElementById('add-product-form');
  if (formEl && formEl.dataset && formEl.dataset.submitting === 'true') return;
  const name = document.getElementById('new-prod-name').value.trim();
  const category = document.getElementById('new-prod-cat').value;
  const rawRate = document.getElementById('new-prod-rate').value;
  const rate = Number(rawRate);
  const unit = document.getElementById('new-prod-unit').value.trim() || 'pkt';
  const rawStockEl = document.getElementById('new-prod-stock');
  const rawStock = rawStockEl ? rawStockEl.value : '';
  const parsedStock = rawStock !== '' ? Number(rawStock) : 50;

  if (!name || rawRate === '' || !Number.isFinite(rate) || rate < 0) {
    alert('Please enter a valid product name and non-negative rate.');
    return;
  }
  if (!Number.isFinite(parsedStock) || parsedStock < 0 || !Number.isInteger(parsedStock)) {
    alert('Please enter a valid whole-number warehouse stock (>= 0).');
    return;
  }
  if (formEl && formEl.dataset) {
    formEl.dataset.submitting = 'true';
    const submitBtn = typeof formEl.querySelector === 'function' ? formEl.querySelector('button[type="submit"]') : null;
    if (submitBtn) submitBtn.disabled = true;
  }
  const stock = parsedStock;

  const norm = normalizeProductName(name);
  const existingProd = state.products.find(p => normalizeProductName(p.name) === norm);

  if (existingProd) {
    existingProd.rate = rate;
    existingProd.category = category;
    existingProd.unit = unit;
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
    closeModal();
    renderCurrentTab();
    syncWithGoogleSheet(
      { action: 'UPDATE_PRODUCT_PRICE', productId: existingProd.id, name: existingProd.name, rate: rate, category: category, stock: stock },
      { successMessage: `Product "${existingProd.name}" price updated in Google Sheet (₹${rate})!` }
    );
    showToast(`Product "${existingProd.name}" updated to ₹${rate} locally — syncing to sheet...`);
    return;
  }

  const newProd = {
    id: nextEntityId(state.products, 'PRD'),
    slNo: state.products.length + 1,
    name: name,
    category: category,
    rate: rate,
    unit: unit,
    stock: stock
  };

  state.products.push(newProd);

  if (!state.dailyTaken.some(d => normalizeProductName(d.productName) === norm)) {
    state.dailyTaken.push({
      productName: name,
      rate: rate,
      taken: 0,
      sales: 0,
      return: 0,
      salesPrice: 0
    });
  }

  saveToStorage();
  closeModal();
  renderCurrentTab();
  syncWithGoogleSheet(
    { action: 'ADD_PRODUCT', product: newProd },
    { successMessage: `Product "${name}" (₹${rate}) added to Google Sheet!` }
  );
  showToast(`Product "${name}" added locally — syncing to sheet...`);
}

function openEditPriceModal(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-price-modal-title">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-sm max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 id="edit-price-modal-title" class="text-base font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('edit-3', 'w-5 h-5 text-blue-600')}
            <span>Update Rate &amp; Warehouse Stock</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="edit-price-form" onsubmit="handleEditPriceSubmit(event, '${safeJsArg(prod.id)}')" class="flex flex-col flex-1 min-h-0 text-sm sm:text-xs">
          <div class="flex-1 overflow-y-auto px-5 py-4 space-y-3">
            <div>
              <span class="text-xs text-slate-500">Product:</span>
              <div class="font-bold text-slate-900 text-sm">${escapeHtml(prod.name)}</div>
            </div>

            <div>
              <label for="edit-prod-rate" class="block font-semibold text-slate-700 mb-1">New Rate (₹) *</label>
              <input type="number" step="any" min="0" inputmode="decimal" id="edit-prod-rate" name="rate" value="${prod.rate}" required autofocus class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums">
            </div>

            <div>
              <label for="edit-prod-stock" class="block font-semibold text-slate-700 mb-1">Warehouse Stock *</label>
              <input type="number" step="1" min="0" inputmode="numeric" id="edit-prod-stock" name="stock" value="${prod.stock !== undefined ? prod.stock : 50}" required class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 tabular-nums">
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex gap-2 shrink-0">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function handleEditPriceSubmit(e, productId) {
  e.preventDefault();
  const formEl = (e && e.target && e.target.dataset) ? e.target : document.getElementById('edit-price-form');
  if (formEl && formEl.dataset && formEl.dataset.submitting === 'true') return;
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const rawRate = document.getElementById('edit-prod-rate').value;
  const newRate = Number(rawRate);
  if (rawRate === '' || !Number.isFinite(newRate) || newRate < 0) {
    alert('Please enter a valid non-negative price.');
    return;
  }

  const rawStockEl = document.getElementById('edit-prod-stock');
  const rawStock = rawStockEl ? rawStockEl.value : String(prod.stock !== undefined ? prod.stock : 50);
  const newStock = Number(rawStock);
  if (rawStock === '' || !Number.isFinite(newStock) || newStock < 0 || !Number.isInteger(newStock)) {
    alert('Please enter a valid whole-number warehouse stock quantity (>= 0).');
    return;
  }
  if (formEl && formEl.dataset) {
    formEl.dataset.submitting = 'true';
    const submitBtn = typeof formEl.querySelector === 'function' ? formEl.querySelector('button[type="submit"]') : null;
    if (submitBtn) submitBtn.disabled = true;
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
  closeModal();
  renderCurrentTab();
  syncWithGoogleSheet(
    { action: 'UPDATE_PRODUCT_PRICE', productId: prod.id, name: prod.name, rate: newRate, category: prod.category, stock: prod.stock },
    { successMessage: `Rate (₹${newRate}) & stock (${prod.stock}) for "${prod.name}" updated in Google Sheet!` }
  );
  showToast(`Updated "${prod.name}" to ₹${newRate} & ${prod.stock} warehouse stock — syncing...`);
}
