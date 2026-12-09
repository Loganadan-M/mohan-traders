/**
 * MOHANA TRADERS — ROUTE POS, BILLING CHECKOUT, RECEIPTS & WHATSAPP SHARE
 * Domain module: Taken-goods POS cart, Credit/Cash/UPI mode transitions, float-safe totals,
 * overpayment/change calculation, deleted-shop safety, and multi-device receipt printing.
 */

function getBuyableDailyProducts() {
  const cartQtyByNorm = {};
  (state.cart || []).forEach(c => {
    const norm = normalizeProductName(c.name);
    cartQtyByNorm[norm] = (cartQtyByNorm[norm] || 0) + (Number(c.qty) || 0);
  });

  return state.products
    .map(p => {
      const norm = normalizeProductName(p.name);
      const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === norm);
      const takenQty = dt ? (Number(dt.taken) || 0) : 0;
      const soldQty = dt ? (Number(dt.sales) || 0) : 0;
      const remainingBeforeCart = Math.max(0, takenQty - soldQty);
      const inCart = cartQtyByNorm[norm] || 0;
      const remainingAfterCart = Math.max(0, remainingBeforeCart - inCart);
      return {
        ...p,
        takenQty,
        soldQty,
        remainingBeforeCart,
        inCart,
        remainingAfterCart
      };
    })
    .filter(p => p.takenQty > 0);
}

function getFilteredPOSProducts() {
  const buyable = getBuyableDailyProducts();
  const cat = state.posCategory || 'All';
  const query = (state.posSearchQuery || '').toLowerCase().trim();

  return buyable.filter(p => {
    const matchCat = cat === 'All' || p.category === cat;
    const matchQuery = !query || p.name.toLowerCase().includes(query) || (p.category && p.category.toLowerCase().includes(query));
    return matchCat && matchQuery;
  });
}

function renderPOSView() {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const routeFilteredShops = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const shopFilterQuery = (state.posShopQuery || '').toLowerCase().trim();
  const filteredShops = routeFilteredShops.filter(s => {
    if (!shopFilterQuery) return true;
    return String(s.name || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.landmark || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.area || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.phone || '').toLowerCase().includes(shopFilterQuery);
  });
  const dupShopNames = getShopDuplicateNameSet(state.shops);
  const currentShopMeta = currentShop ? formatShopDisplayMeta(currentShop, dupShopNames) : null;
  const currentShopWaUrl = (currentShop && currentShop.phone)
    ? buildWhatsAppChatUrl(currentShop.phone, `Hello *${currentShop.name}*,\nCurrent pending balance with *Mohana Traders* is *₹${formatCurrency(currentShop.previousBalance)}*.\nThank you!\nMohana Traders • Ph: ${(state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE}`)
    : '';

  const buyableAll = getBuyableDailyProducts();
  const filteredBuyable = getFilteredPOSProducts();

  const shopPrevBalance = currentShop ? roundMoney(currentShop.previousBalance) : 0;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <!-- Left Column: Customer & Product Selector -->
      <div class="lg:col-span-7 space-y-5">
        <!-- Customer Selection Box -->
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h2 class="font-bold text-slate-900 flex items-center gap-2">
              ${uiIcon('user-check', 'w-5 h-5 text-blue-600')}
              <span>Select Customer / Shop</span>
            </h2>
            <div class="flex flex-wrap gap-1 text-xs">
              ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
                <button type="button" onclick="setPOSRoute('${safeJsArg(r)}')" class="px-2.5 py-1 rounded-lg font-medium transition ${state.activeRoute === r ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
                  ${escapeHtml(r)}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label for="pos-shop-search" id="pos-shop-count-label" class="text-xs font-semibold text-slate-500">Quick Search or Choose from ${filteredShops.length} Shops</label>
            </div>
            <div class="relative">
              ${uiIcon('search', 'w-3.5 h-3.5 text-slate-400 absolute left-3 top-3 pointer-events-none')}
              <input type="text" id="pos-shop-search" value="${escapeHtml(state.posShopQuery || '')}" oninput="filterPOSShops(this.value)" placeholder="Filter shop name, landmark or phone..." aria-label="Filter customer shops" class="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-9 py-2 text-base sm:text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              <button type="button" id="pos-shop-search-clear" onclick="filterPOSShops('')" aria-label="Clear shop search" class="${state.posShopQuery ? '' : 'hidden '}absolute right-1 top-1 px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
            </div>
            <select id="pos-shop-select" onchange="onSelectPOSShop(this.value)" aria-label="Select Customer Shop" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2.5 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium">
              ${renderPOSShopSelectOptionsHtml(filteredShops, currentShop, dupShopNames, currentShopMeta)}
            </select>
          </div>

          <div id="pos-shop-info-container">
            ${renderPOSShopInfoBoxHtml(currentShop, dupShopNames, currentShopMeta)}
          </div>
        </div>

        <!-- Daily Goods Picker (Taken Products Only) -->
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h2 class="font-bold text-slate-900 flex items-center gap-2">
                ${uiIcon('package-check', 'w-5 h-5 text-emerald-600')}
                <span>Daily Goods for Sale (${buyableAll.length} Taken)</span>
              </h2>
              <p class="text-[11px] text-slate-500">Only products marked as Taken in Daily Goods appear here.</p>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <div class="relative flex-1 sm:flex-initial">
                <input type="text" id="pos-product-search" value="${escapeHtml(state.posSearchQuery || '')}" oninput="filterPOSProducts(this.value)" placeholder="Search taken product..." aria-label="Search taken product" class="bg-slate-50 border border-slate-300 rounded-lg pl-3 pr-8 py-1.5 text-base sm:text-xs w-full sm:w-48 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <button type="button" id="pos-product-search-clear" onclick="filterPOSProducts('')" aria-label="Clear product search" class="${state.posSearchQuery ? '' : 'hidden '}absolute right-1 top-1 px-1.5 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
              </div>
              <button type="button" onclick="switchTab('daily-goods')" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg text-xs whitespace-nowrap">
                Manage
              </button>
            </div>
          </div>

          <div class="flex flex-wrap gap-1 text-xs" id="pos-category-filters">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(cat => `
              <button type="button" onclick="filterPOSCategory('${safeJsArg(cat)}')" class="px-2.5 py-1 rounded-md font-medium ${(state.posCategory || 'All') === cat ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}" data-cat-btn="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
            `).join('')}
          </div>

          <div class="grid grid-cols-1 xs:grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[380px] overflow-y-auto pr-1" id="pos-product-grid">
            ${renderPOSProductCards(filteredBuyable, buyableAll.length)}
          </div>
        </div>
      </div>

      <!-- Right Column: Cart & Billing Screen -->
      <div class="lg:col-span-5 space-y-5" id="pos-checkout-card">
        ${renderPOSCheckoutInnerHtml(currentShop)}
      </div>
    </div>
  `;
}

function renderPOSCheckoutInnerHtml(currentShop) {
  const cartSubtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
  const shopPrevBalance = currentShop ? roundMoney(currentShop.previousBalance) : 0;
  const netTotalPayable = roundMoney(cartSubtotal + shopPrevBalance);
  const activeMode = ['Cash', 'UPI', 'Credit'].includes(state.posPaymentMode) ? state.posPaymentMode : 'Cash';
  const defaultPaid = activeMode === 'Credit' ? 0 : (cartSubtotal > 0 ? cartSubtotal : '');
  const numericDefaultPaid = defaultPaid === '' ? 0 : Number(defaultPaid);
  const initialRem = roundMoney(Math.max(0, netTotalPayable - numericDefaultPaid));
  const icons = typeof UI_ICONS !== 'undefined' ? UI_ICONS : { printer: '', message: '' };

  return `
        <div class="bg-white p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-4 sticky top-4">
          <div class="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 class="font-bold text-slate-900 flex items-center gap-2">
              <svg class="w-5 h-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12"/></svg>
              <span>Current Order Bill</span>
            </h2>
            ${state.cart.length > 0 ? `
              <button type="button" onclick="clearCart()" class="text-xs text-rose-600 hover:text-rose-800 font-medium">Clear All</button>
            ` : ''}
          </div>

          <!-- Cart Item List -->
          <div class="space-y-2 min-h-[160px] max-h-[260px] overflow-y-auto pr-1">
            ${state.cart.length === 0 ? `
              <div class="text-center py-10 text-slate-400">
                <p class="text-xs">No items added yet. Tap any Daily Good to add.</p>
              </div>
            ` : state.cart.map(item => `
              <div class="flex items-center justify-between p-2.5 bg-slate-50 rounded-xl border border-slate-200/60 text-xs">
                <div class="flex-1 pr-2">
                  <div class="font-bold text-slate-900">${escapeHtml(item.name)}</div>
                  <div class="text-slate-500">₹${item.rate} / ${escapeHtml(item.unit || 'pkt')}</div>
                </div>
                <div class="flex items-center gap-1.5">
                  <button type="button" onclick="updateCartQty('${safeJsArg(item.productId)}', ${item.qty - 1})" aria-label="Decrease quantity of ${escapeHtml(item.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-white border border-slate-200 rounded-lg font-bold text-slate-700 hover:bg-slate-100 active:scale-95">-</button>
                  <input type="number" min="1" step="1" inputmode="numeric" value="${item.qty}" onchange="updateCartQty('${safeJsArg(item.productId)}', this.value)" aria-label="Quantity of ${escapeHtml(item.name)}" class="w-12 text-center font-bold text-slate-900 text-base sm:text-sm bg-white border border-slate-200 rounded-lg py-1 tabular-nums">
                  <button type="button" onclick="updateCartQty('${safeJsArg(item.productId)}', ${item.qty + 1})" aria-label="Increase quantity of ${escapeHtml(item.name)}" class="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center bg-white border border-slate-200 rounded-lg font-bold text-slate-700 hover:bg-slate-100 active:scale-95">+</button>
                </div>
                <div class="w-20 text-right font-bold text-slate-900 text-sm tabular-nums whitespace-nowrap">
                  ₹${formatCurrency(item.qty * item.rate)}
                </div>
              </div>
            `).join('')}
          </div>

          <!-- Billing Calculation Summary -->
          <div class="border-t border-slate-200 pt-3 space-y-2 text-xs tabular-nums">
            <div class="flex justify-between text-slate-600">
              <span>Today's Items Subtotal:</span>
              <span class="font-bold text-slate-900 text-sm whitespace-nowrap">₹${formatCurrency(cartSubtotal)}</span>
            </div>
            <div class="flex justify-between text-slate-600">
              <span>Shop Previous Due:</span>
              <span class="font-bold ${shopPrevBalance > 0 ? 'text-amber-600' : 'text-slate-500'} text-sm whitespace-nowrap">₹${formatCurrency(shopPrevBalance)}</span>
            </div>
            <div class="flex justify-between text-slate-900 font-extrabold text-base border-t border-slate-100 pt-2">
              <span>Total Payable (Bill + Due):</span>
              <span class="text-blue-600 whitespace-nowrap">₹${formatCurrency(netTotalPayable)}</span>
            </div>
          </div>

          <!-- Payment Input Section -->
          <div class="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
            <div>
              <label for="pos-amount-paid" class="block text-xs font-bold text-slate-700 mb-1">Amount Paid (₹)</label>
              <div class="flex flex-wrap sm:flex-nowrap gap-2">
                <input type="number" step="any" min="0" inputmode="decimal" id="pos-amount-paid" oninput="updateChangeCalculation()" placeholder="Enter amount received" value="${defaultPaid}" class="flex-1 min-w-[140px] bg-white border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500">
                <button type="button" onclick="setFullPayment(${netTotalPayable})" class="px-3 py-2 bg-slate-200 hover:bg-slate-300 rounded-lg text-xs font-semibold text-slate-700 whitespace-nowrap tabular-nums">Full (₹${formatCurrency(netTotalPayable)})</button>
              </div>
              ${shopPrevBalance > 0 && cartSubtotal > 0 ? `
                <div class="flex flex-wrap gap-1.5 mt-2">
                  <button type="button" onclick="setFullPayment(${cartSubtotal})" class="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-semibold text-slate-700">Today's Bill Only (₹${formatCurrency(cartSubtotal)})</button>
                  <button type="button" onclick="onChangePaymentMode('Credit'); const r=Array.from(document.getElementsByName('pos-payment-mode')).find(x=>x.value==='Credit'); if(r)r.checked=true;" class="px-2.5 py-1 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg text-[11px] font-semibold text-slate-700">Credit (₹0)</button>
                </div>
              ` : ''}
            </div>

            <div class="flex items-center justify-between text-xs">
              <span class="text-slate-600">Payment Mode:</span>
              <div class="flex gap-2">
                ${['Cash', 'UPI', 'Credit'].map(mode => `
                  <label class="inline-flex items-center gap-1 cursor-pointer">
                    <input type="radio" name="pos-payment-mode" value="${mode}" ${activeMode === mode ? 'checked' : ''} onchange="onChangePaymentMode('${mode}')" class="text-blue-600">
                    <span>${mode}</span>
                  </label>
                `).join('')}
              </div>
            </div>

            <div class="flex justify-between items-center text-xs pt-1 border-t border-slate-200" id="pos-balance-display">
              <span class="text-slate-600 font-medium" id="pos-balance-label">New Remaining Due (Added to Shop):</span>
              <span class="font-bold text-amber-600 text-sm" id="pos-remaining-bal-text">
                ₹${formatCurrency(initialRem)}
              </span>
            </div>
          </div>

          <!-- Action Buttons -->
          <div class="space-y-2 pt-1">
            <button type="button" onclick="completeSale('print', this)" class="w-full py-3 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow transition flex items-center justify-center gap-2 active:scale-98 disabled:opacity-60 disabled:cursor-not-allowed">
              ${icons.printer}
              <span>Save &amp; Print Bill</span>
            </button>
            <button type="button" onclick="completeSale('whatsapp', this)" class="w-full py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl transition flex items-center justify-center gap-2 active:scale-98 text-sm disabled:opacity-60 disabled:cursor-not-allowed">
              ${icons.message}
              <span>Save &amp; Share PDF via WhatsApp</span>
            </button>
          </div>
        </div>
  `;
}

function renderPOSShopInfoBoxHtml(currentShop, dupShopNames, currentShopMeta) {
  if (!currentShop) return '';
  const meta = currentShopMeta || formatShopDisplayMeta(currentShop, dupShopNames || getShopDuplicateNameSet(state.shops));
  const shopPrevBalance = roundMoney(currentShop.previousBalance);
  const currentShopWaUrl = currentShop.phone
    ? buildWhatsAppChatUrl(currentShop.phone, `Hello *${currentShop.name}*,\nCurrent pending balance with *Mohana Traders* is *₹${formatCurrency(currentShop.previousBalance)}*.\nThank you!\nMohana Traders • Ph: ${(state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE}`)
    : '';
  return `
    <div class="p-3.5 ${shopPrevBalance > 0 ? 'bg-amber-50 border-amber-300' : 'bg-blue-50/70 border-blue-200'} border rounded-xl flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-2.5">
      <div class="space-y-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="font-bold text-slate-900 text-sm">${escapeHtml(currentShop.name)}</span>
          <span class="px-2 py-0.5 text-[11px] font-semibold rounded-full bg-white/90 border border-slate-200 text-slate-700">${escapeHtml(meta.area)}</span>
          ${meta.subLabel ? `<span class="px-2 py-0.5 text-[11px] font-medium rounded-full bg-blue-100/80 text-blue-800">${escapeHtml(meta.subLabel)}</span>` : ''}
        </div>
        ${currentShop.phone ? `
          <div class="flex flex-wrap items-center gap-2 text-[11px]">
            <a href="tel:${escapeHtml(currentShop.phone)}" class="inline-flex items-center gap-1 text-slate-700 hover:text-blue-700 font-medium">
              ${uiIcon('phone', 'w-3 h-3')}
              <span>${escapeHtml(currentShop.phone)}</span>
            </a>
            ${shopPrevBalance > 0 && currentShopWaUrl ? `
              <a href="${escapeHtml(currentShopWaUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-semibold">
                ${uiIcon('message-circle', 'w-3 h-3')}
                <span>Remind Due</span>
              </a>
            ` : ''}
          </div>
        ` : ''}
        ${shopPrevBalance > 0 ? `<span class="block text-[11px] font-semibold text-amber-800">Pending Due will be added to today's bill</span>` : ''}
      </div>
      <div class="text-left sm:text-right shrink-0">
        <span class="text-slate-600 block text-[11px]">Previous Balance Due:</span>
        <span class="font-extrabold text-base ${shopPrevBalance > 0 ? 'text-amber-700' : 'text-emerald-600'}">
          ₹${formatCurrency(shopPrevBalance)}
        </span>
      </div>
    </div>
  `;
}

function refreshPOSCartAndGridDOM() {
  const grid = document.getElementById('pos-product-grid');
  const checkoutCard = document.getElementById('pos-checkout-card');
  if (grid && checkoutCard) {
    grid.innerHTML = renderPOSProductCards(getFilteredPOSProducts());
    const currentShop = state.shops.find(s => s.id === state.currentShopId);
    checkoutCard.innerHTML = renderPOSCheckoutInnerHtml(currentShop);
    return;
  }
  renderCurrentTab();
}

function getFilteredPOSShopsList() {
  const routeFilteredShops = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const shopFilterQuery = (state.posShopQuery || '').toLowerCase().trim();
  return routeFilteredShops.filter(s => {
    if (!shopFilterQuery) return true;
    return String(s.name || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.landmark || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.area || '').toLowerCase().includes(shopFilterQuery) ||
      String(s.phone || '').toLowerCase().includes(shopFilterQuery);
  });
}

function renderPOSShopSelectOptionsHtml(filteredShops, currentShop, dupShopNames, currentShopMeta) {
  const extraSelected = (currentShop && !filteredShops.some(s => s.id === currentShop.id))
    ? `<option value="${escapeHtml(currentShop.id)}" selected>${escapeHtml(currentShopMeta.optionLabel)}${Number(currentShop.previousBalance) > 0 ? ' • Due: ₹' + roundMoney(currentShop.previousBalance) : ''}</option>`
    : '';
  const opts = filteredShops.map(s => {
    const sMeta = formatShopDisplayMeta(s, dupShopNames);
    return `<option value="${escapeHtml(s.id)}" ${s.id === state.currentShopId ? 'selected' : ''}>${escapeHtml(sMeta.optionLabel)}${Number(s.previousBalance) > 0 ? ' • Due: ₹' + roundMoney(s.previousBalance) : ''}</option>`;
  }).join('');
  return `<option value="">-- Choose a Shop --</option>${extraSelected}${opts}`;
}

function filterPOSShops(val) {
  state.posShopQuery = val || '';
  const selEl = document.getElementById('pos-shop-select');
  const countLabel = document.getElementById('pos-shop-count-label');
  const clearBtn = document.getElementById('pos-shop-search-clear');
  const input = document.getElementById('pos-shop-search');
  if (input && input.value !== state.posShopQuery) {
    input.value = state.posShopQuery;
  }
  if (clearBtn && clearBtn.classList) {
    clearBtn.classList.toggle('hidden', !state.posShopQuery);
  }
  if (selEl) {
    const filtered = getFilteredPOSShopsList();
    const dupShopNames = getShopDuplicateNameSet(state.shops);
    const currentShop = state.shops.find(s => s.id === state.currentShopId);
    const currentShopMeta = currentShop ? formatShopDisplayMeta(currentShop, dupShopNames) : null;
    selEl.innerHTML = renderPOSShopSelectOptionsHtml(filtered, currentShop, dupShopNames, currentShopMeta);
    if (countLabel) countLabel.textContent = `Quick Search or Choose from ${filtered.length} Shops`;
    return;
  }
  renderCurrentTab();
  const refocused = document.getElementById('pos-shop-search');
  if (refocused) {
    refocused.focus();
    refocused.setSelectionRange(refocused.value.length, refocused.value.length);
  }
}

function renderPOSProductCards(productsList, totalBuyableCount) {
  const buyableTotal = totalBuyableCount !== undefined ? totalBuyableCount : getBuyableDailyProducts().length;
  if (buyableTotal === 0) {
    return `
      <div class="col-span-2 sm:col-span-3 text-center py-8 px-4 border border-dashed border-amber-300 bg-amber-50/50 rounded-xl space-y-2.5">
        <p class="text-xs font-bold text-slate-800">No Daily Goods are marked as "Taken" yet.</p>
        <p class="text-[11px] text-slate-600">Choose products from Warehouse Stock in the Daily Goods page before creating a bill.</p>
        <button type="button" onclick="switchTab('daily-goods')" class="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-lg text-xs shadow transition">
          ${uiIcon('truck', 'w-3.5 h-3.5')}
          <span>Open Daily Goods</span>
        </button>
      </div>
    `;
  }
  if (!productsList || productsList.length === 0) {
    return `<div class="col-span-2 sm:col-span-3 text-center py-6 text-slate-400 text-xs">No matching taken products</div>`;
  }
  return productsList.map(p => {
    const soldOut = p.remainingAfterCart <= 0;
    return `
      <button type="button" ${soldOut ? 'disabled' : `onclick="addToCart('${safeJsArg(p.id)}')"`} class="text-left p-3 rounded-xl border transition select-none flex flex-col justify-between group ${
        soldOut
          ? 'bg-slate-100 border-slate-200 opacity-60 cursor-not-allowed'
          : 'bg-slate-50 hover:bg-blue-50/60 border-slate-200/80 hover:border-blue-300 cursor-pointer'
      }">
        <div>
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">${escapeHtml(p.category)}</span>
            <span class="px-1.5 py-0.5 text-[10px] font-bold rounded-full ${soldOut ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'}">
              ${soldOut ? 'Sold Out' : `Left: ${p.remainingAfterCart}`}
            </span>
          </div>
          <div class="font-bold text-slate-900 text-xs mt-1 line-clamp-2 group-hover:text-blue-700">${escapeHtml(p.name)}</div>
        </div>
        <div class="mt-2 flex items-center justify-between tabular-nums">
          <div>
            <span class="text-xs font-extrabold text-blue-600 block">₹${p.rate}</span>
            <span class="text-[10px] text-slate-400">Taken: ${p.takenQty}</span>
          </div>
          <span class="w-6 h-6 flex items-center justify-center rounded-md bg-white border border-slate-200 ${soldOut ? '' : 'group-hover:bg-blue-600 group-hover:text-white'} transition text-xs font-bold">${soldOut ? '0' : '+'}</span>
        </div>
      </button>
    `;
  }).join('');
}

function setupPOSEvents() {
  // Placeholder hook preserved for backward compatibility
}

function setPOSRoute(route) {
  state.activeRoute = route;
  if (route !== 'All' && state.currentShopId) {
    const curShop = state.shops.find(s => s.id === state.currentShopId);
    if (curShop && curShop.area !== route) {
      state.currentShopId = '';
      state.currentShopKey = '';
    }
  }
  saveToStorage();
  renderCurrentTab();
}

function onSelectPOSShop(shopId) {
  state.currentShopId = shopId;
  const shop = state.shops.find(s => s.id === shopId);
  state.currentShopKey = shop ? normalizeShopKey(shop.shopKey) : '';
  saveToStorage();
  const infoBox = document.getElementById('pos-shop-info-container');
  const checkoutCard = document.getElementById('pos-checkout-card');
  if (infoBox && checkoutCard) {
    const dupShopNames = getShopDuplicateNameSet(state.shops);
    const currentShopMeta = shop ? formatShopDisplayMeta(shop, dupShopNames) : null;
    infoBox.innerHTML = renderPOSShopInfoBoxHtml(shop || null, dupShopNames, currentShopMeta);
    checkoutCard.innerHTML = renderPOSCheckoutInnerHtml(shop || null);
    return;
  }
  renderCurrentTab();
}

function onChangePaymentMode(mode) {
  state.posPaymentMode = ['Cash', 'UPI', 'Credit'].includes(mode) ? mode : 'Cash';
  const paidInput = document.getElementById('pos-amount-paid');
  if (paidInput) {
    if (state.posPaymentMode === 'Credit') {
      paidInput.value = '0';
    } else {
      const subtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
      const curPaid = Number(paidInput.value);
      if (paidInput.value === '' || paidInput.value === '0' || !Number.isFinite(curPaid) || curPaid === 0) {
        paidInput.value = subtotal > 0 ? String(subtotal) : '';
      }
    }
    updateChangeCalculation();
  }
  saveToStorage();
}

function addToCart(productId) {
  const buyable = getBuyableDailyProducts();
  const prod = buyable.find(p => p.id === productId);
  if (!prod) {
    showToast('Only products marked as Taken in Daily Goods can be sold.', true);
    return;
  }
  if (prod.remainingAfterCart <= 0) {
    showToast(`No remaining Daily Taken stock left for ${prod.name}.`, true);
    return;
  }

  const existing = state.cart.find(c => c.productId === productId || normalizeProductName(c.name) === normalizeProductName(prod.name));
  if (existing) {
    if (existing.qty + 1 > prod.remainingBeforeCart) {
      showToast(`Only ${prod.remainingBeforeCart} unit(s) of ${prod.name} available in Daily Goods.`, true);
      return;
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
  refreshPOSCartAndGridDOM();
}

function updateCartQty(productId, qty) {
  const numQty = Number(qty);
  if (!Number.isFinite(numQty) || numQty <= 0) {
    state.cart = state.cart.filter(c => c.productId !== productId);
  } else {
    const cleanQty = Math.round(numQty);
    const item = state.cart.find(c => c.productId === productId);
    if (!item) return;
    const buyable = getBuyableDailyProducts();
    const prod = buyable.find(p => p.id === productId || normalizeProductName(p.name) === normalizeProductName(item.name));
    const maxAvail = prod ? prod.remainingBeforeCart : 0;
    if (cleanQty > maxAvail) {
      showToast(`Maximum ${maxAvail} available for ${item.name} in Daily Goods.`, true);
      return;
    }
    item.qty = cleanQty;
  }
  saveToStorage();
  refreshPOSCartAndGridDOM();
}

function clearCart() {
  state.cart = [];
  saveToStorage();
  refreshPOSCartAndGridDOM();
}

function setFullPayment(amount) {
  const input = document.getElementById('pos-amount-paid');
  if (input) {
    const cleanAmt = roundMoney(amount);
    input.value = cleanAmt;
    if (state.posPaymentMode === 'Credit' && cleanAmt > 0) {
      state.posPaymentMode = 'Cash';
      const cashRadio = Array.from(document.getElementsByName('pos-payment-mode')).find(r => r.value === 'Cash');
      if (cashRadio) cashRadio.checked = true;
    }
    updateChangeCalculation();
  }
}

function updateChangeCalculation() {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const cartSubtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
  const shopPrevBalance = currentShop ? roundMoney(currentShop.previousBalance) : 0;
  const netTotalPayable = roundMoney(cartSubtotal + shopPrevBalance);

  const paidInput = document.getElementById('pos-amount-paid');
  const paid = roundMoney(Math.max(0, Number(paidInput ? paidInput.value : 0) || 0));
  const rem = roundMoney(Math.max(0, netTotalPayable - paid));
  const excess = paid > netTotalPayable ? roundMoney(paid - netTotalPayable) : 0;

  const labelEl = document.getElementById('pos-balance-label');
  const display = document.getElementById('pos-remaining-bal-text');
  if (excess > 0) {
    if (labelEl) labelEl.textContent = 'Change to Return (Excess Paid):';
    if (display) {
      display.textContent = '₹' + formatCurrency(excess);
      display.className = 'font-bold text-emerald-600 text-sm';
    }
  } else {
    if (labelEl) labelEl.textContent = 'New Remaining Due (Added to Shop):';
    if (display) {
      display.textContent = '₹' + formatCurrency(rem);
      display.className = rem > 0 ? 'font-bold text-amber-600 text-sm' : 'font-bold text-emerald-600 text-sm';
    }
  }
}

function filterPOSCategory(cat) {
  state.posCategory = cat || 'All';
  document.querySelectorAll('[data-cat-btn]').forEach(btn => {
    if (btn.getAttribute('data-cat-btn') === state.posCategory) {
      btn.className = 'px-2.5 py-1 rounded-md font-medium bg-slate-900 text-white';
    } else {
      btn.className = 'px-2.5 py-1 rounded-md font-medium bg-slate-100 text-slate-600 hover:bg-slate-200';
    }
  });

  const grid = document.getElementById('pos-product-grid');
  if (grid) {
    const cards = getFilteredPOSProducts();
    grid.innerHTML = renderPOSProductCards(cards);
  }
}

function filterPOSProducts(searchStr) {
  state.posSearchQuery = searchStr || '';
  const input = document.getElementById('pos-product-search');
  if (input && input.value !== state.posSearchQuery) {
    input.value = state.posSearchQuery;
  }
  const clearBtn = document.getElementById('pos-product-search-clear');
  if (clearBtn && clearBtn.classList) {
    clearBtn.classList.toggle('hidden', !state.posSearchQuery);
  }
  const grid = document.getElementById('pos-product-grid');
  if (grid) {
    const cards = getFilteredPOSProducts();
    grid.innerHTML = renderPOSProductCards(cards);
  }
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

function completeSale(actionType, btnEl) {
  if (isSubmittingSale || (btnEl && btnEl.disabled)) return;
  isSubmittingSale = true;
  if (btnEl) btnEl.disabled = true;
  let saleCommitted = false;
  try {
    if (!state.currentShopId) {
      alert('Please select a customer / shop first!');
      return;
    }

    const shop = state.shops.find(s => s.id === state.currentShopId);
    if (!shop) {
      state.currentShopId = '';
      state.currentShopKey = '';
      saveToStorage();
      alert('The selected shop is no longer in the directory (it may have been removed in Google Sheets). Please select a shop again.');
      renderCurrentTab();
      return;
    }

    if (state.cart.length === 0) {
      alert('Please add at least one product to the bill!');
      return;
    }

    // Validate cart quantities (positive integers <= Daily Goods available)
    const buyableMap = new Map(
      getBuyableDailyProducts().map(p => [normalizeProductName(p.name), p])
    );
    const requestedQtyByNorm = {};
    for (const item of state.cart) {
      const cleanQty = parsePositiveInt(item.qty);
      if (cleanQty === null) {
        alert(`Invalid quantity for "${item.name}". Quantity must be a whole number >= 1.`);
        return;
      }
      const norm = normalizeProductName(item.name);
      requestedQtyByNorm[norm] = (requestedQtyByNorm[norm] || 0) + cleanQty;
    }
    for (const item of state.cart) {
      const norm = normalizeProductName(item.name);
      const dailyProd = buyableMap.get(norm);
      if (!dailyProd || dailyProd.takenQty <= 0) {
        alert(`"${item.name}" is not marked as Taken in Daily Goods today and cannot be billed.`);
        renderCurrentTab();
        return;
      }
      if (requestedQtyByNorm[norm] > dailyProd.remainingBeforeCart) {
        alert(`Insufficient Daily Goods remaining for "${item.name}". Available to sell: ${dailyProd.remainingBeforeCart}, requested: ${requestedQtyByNorm[norm]}.`);
        renderCurrentTab();
        return;
      }
    }

    const cartSubtotal = roundMoney(state.cart.reduce((acc, item) => acc + (item.qty * item.rate), 0));
    const prevBal = roundMoney(shop.previousBalance);
    const netTotal = roundMoney(cartSubtotal + prevBal);

    const paidInput = document.getElementById('pos-amount-paid');
    const rawPaidStr = paidInput ? String(paidInput.value).trim() : '0';
    const rawPaidNum = rawPaidStr === '' ? 0 : Number(rawPaidStr);
    if (!Number.isFinite(rawPaidNum) || rawPaidNum < 0) {
      alert('Amount paid cannot be negative.');
      return;
    }

    const modeRadios = Array.from(document.getElementsByName('pos-payment-mode'));
    let paymentMode = state.posPaymentMode || 'Cash';
    for (const r of modeRadios) {
      if (r.checked) paymentMode = r.value;
    }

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
      paymentMode: paymentMode
    };

    state.sales.push(saleRecord);

    shop.previousBalance = remainingBalance;
    shop.totalPurchased = roundMoney((Number(shop.totalPurchased) || 0) + cartSubtotal);
    shop.totalPaid = roundMoney((Number(shop.totalPaid) || 0) + appliedPaid);

    state.cart.forEach(item => {
      const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normalizeProductName(item.name));
      if (dt) {
        dt.sales = (Number(dt.sales) || 0) + item.qty;
        dt.return = Math.max(0, (Number(dt.taken) || 0) - dt.sales);
        dt.salesPrice = roundMoney(dt.sales * (Number(dt.rate) || item.rate || 0));
      }
    });

    if (!Array.isArray(state.salesLog)) state.salesLog = [];
    state.salesLog.push(...saleToLogRows(saleRecord));

    state.cart = [];
    saleCommitted = true;
    saveToStorage();

    syncWithGoogleSheet(
      { action: 'RECORD_SALE', sale: saleRecord },
      { successMessage: `Bill ${saleRecord.id} synced to Sales Log & Daily Taken!` }
    );

    const toastMsg = changeReturned > 0
      ? `Bill ${saleRecord.id} saved! Return change: ₹${formatCurrency(changeReturned)}`
      : `Bill ${saleRecord.id} generated successfully!`;
    showToast(toastMsg);

    if (actionType === 'print') {
      viewReceipt(saleRecord.id);
    } else if (actionType === 'whatsapp') {
      switchTab('pos');
      shareViaWhatsApp(saleRecord.id);
    } else {
      switchTab('pos');
    }
  } finally {
    isSubmittingSale = false;
    if (btnEl && !saleCommitted) {
      btnEl.disabled = false;
    }
  }
}

// -------------------------------------------------------------
// RECEIPT MODAL & WHATSAPP GENERATION
// -------------------------------------------------------------
function viewReceipt(saleId, options = {}) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const modalContainer = document.getElementById('modal-container');
  if (!modalContainer) return;

  const vm = buildReceiptViewModel(sale);
  const showWaSyncBanner = Boolean(options && options.waSyncBanner);

  modalContainer.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Sales Receipt">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0 no-print">
          <span class="text-sm font-bold text-slate-900 truncate">Bill Receipt • ${escapeHtml(vm.billId)}</span>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <div class="p-4 sm:p-5 overflow-y-auto flex-1 space-y-4">
        <div id="printable-receipt" class="receipt-paper p-4 text-xs font-mono text-slate-800 space-y-2 tabular-nums">
          <div class="text-center pb-2 border-b border-dashed border-slate-300">
            <h2 class="text-base font-extrabold uppercase tracking-wide">${escapeHtml(vm.businessName)}</h2>
            <p class="text-[10px] text-slate-600">${escapeHtml(vm.businessSubtitle)}</p>
            <p class="text-[10px] text-slate-500">Tollgate / Samayapuram • Ph: ${escapeHtml(vm.businessPhone)}</p>
          </div>

          <div class="flex justify-between text-[11px] py-1 border-b border-dashed border-slate-300">
            <div>
              <span class="block font-bold">To: ${escapeHtml(vm.shopName)}</span>
              <span class="text-slate-500">Route: ${escapeHtml(vm.area)}${(vm.landmark || vm.branchTag) ? ` • ${escapeHtml(vm.landmark || vm.branchTag)}` : ''}</span>
            </div>
            <div class="text-right">
              <span class="block">Bill #: ${escapeHtml(vm.billId)}</span>
              <span class="text-slate-500">${escapeHtml(vm.dateLabel)}</span>
            </div>
          </div>

          <table class="w-full text-left my-2 text-[11px]">
            <thead>
              <tr class="border-b border-slate-300">
                <th class="py-1">Item</th>
                <th class="text-center">Qty</th>
                <th class="text-right">Rate</th>
                <th class="text-right">Total</th>
              </tr>
            </thead>
            <tbody>
              ${vm.items.map(it => `
                <tr class="border-b border-slate-100">
                  <td class="py-1">${escapeHtml(it.name)}</td>
                  <td class="text-center font-bold">${it.qty}</td>
                  <td class="text-right">₹${it.displayRate}</td>
                  <td class="text-right font-bold">₹${formatCurrency(it.lineTotal)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>

          <div class="border-t border-dashed border-slate-300 pt-2 space-y-1 text-[11px]">
            ${vm.hasSeparateSubtotal ? `
              <div class="flex justify-between">
                <span>Items Total:</span>
                <span class="font-bold">₹${formatCurrency(vm.subtotal)}</span>
              </div>
              ${vm.previousBalance > 0 ? `
                <div class="flex justify-between text-amber-700">
                  <span>Previous Balance:</span>
                  <span>₹${formatCurrency(vm.previousBalance)}</span>
                </div>
              ` : ''}
            ` : ''}
            <div class="flex justify-between font-extrabold text-sm border-t border-slate-200 pt-1">
              <span>Net Payable:</span>
              <span>₹${formatCurrency(vm.totalAmount)}</span>
            </div>
            <div class="flex justify-between text-emerald-700 font-bold">
              <span>Amount Paid (${escapeHtml(vm.paymentMode)}):</span>
              <span>₹${formatCurrency(vm.amountPaid)}</span>
            </div>
            ${vm.changeReturned > 0 ? `
              <div class="flex justify-between text-slate-600">
                <span>Change Returned:</span>
                <span>₹${formatCurrency(vm.changeReturned)}</span>
              </div>
            ` : ''}
            <div class="flex justify-between font-bold border-t border-dashed border-slate-300 pt-1 text-slate-900">
              <span>Balance Remaining:</span>
              <span>₹${formatCurrency(vm.remainingBalance)}</span>
            </div>
          </div>

          <div class="text-center pt-3 text-[10px] text-slate-500 border-t border-dashed border-slate-300">
            <p>${escapeHtml(vm.footerLines[0])}</p>
            <p>Mohana Traders • Wholesale &amp; Retail Delivery</p>
          </div>
        </div>

        ${showWaSyncBanner ? `
          <div id="receipt-wa-sync-banner" class="no-print bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs space-y-2">
            <div class="font-bold text-emerald-900">WhatsApp opened for ${escapeHtml(vm.shopName)}</div>
            <p class="text-emerald-800 leading-relaxed">Browsers cannot attach PDF files into WhatsApp web links automatically. Copy the exact print image below and paste (<kbd class="px-1 py-0.5 bg-white border border-emerald-200 rounded text-[10px]">Ctrl+V</kbd>) in WhatsApp, or download the PDF file to attach:</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" id="receipt-copy-img-btn" onclick="copyReceiptImageAction('${safeJsArg(vm.billId)}')" class="flex-1 min-w-[130px] py-2 px-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg text-xs transition">
                Copy Bill Image
              </button>
              <button type="button" onclick="downloadReceiptPdf('${safeJsArg(vm.billId)}')" class="flex-1 min-w-[110px] py-2 px-3 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold rounded-lg text-xs transition">
                Save PDF to Attach
              </button>
            </div>
          </div>
        ` : ''}

        </div>

        <div class="px-4 sm:px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex flex-wrap gap-2 shrink-0 no-print">
          <button type="button" onclick="window.print()" class="flex-1 min-w-[82px] py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow">
            ${uiIcon('printer', 'w-4 h-4')}
            <span>Print</span>
          </button>
          <button type="button" onclick="copyReceiptImageAction('${safeJsArg(vm.billId)}')" class="flex-1 min-w-[96px] py-2.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5">
            ${uiIcon('copy', 'w-4 h-4')}
            <span>Copy Image</span>
          </button>
          <button type="button" onclick="downloadReceiptPdf('${safeJsArg(vm.billId)}')" class="flex-1 min-w-[86px] py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow">
            ${uiIcon('file-down', 'w-4 h-4')}
            <span>PDF Bill</span>
          </button>
          <button type="button" onclick="shareViaWhatsApp('${safeJsArg(vm.billId)}')" class="flex-1 min-w-[104px] py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 shadow">
            ${uiIcon('share-2', 'w-4 h-4')}
            <span>WhatsApp PDF</span>
          </button>
        </div>
      </div>
    </div>
  `;
}

function shareViaWhatsApp(saleId) {
  return shareReceiptAsPdf(saleId);
}
