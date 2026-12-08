/**
 * MOHANA TRADERS — EDITORIAL SPLIT ROUTE POS & THERMAL RECEIPT VIEW
 * High-contrast 60/40 split desktop workspace, inline steppers, keyboard shortcuts
 * (/ search, Enter quick-add, Ctrl+Enter complete), and print/PDF/WhatsApp receipt modal.
 */

let isSubmittingSale = false;

function renderPOSView() {
  const currentShop = state.shops.find(s => s.id === state.currentShopId);
  const filteredShops = getFilteredPOSShopsList();
  const dupShopNames = getShopDuplicateNameSet(state.shops);
  const currentShopMeta = currentShop ? formatShopDisplayMeta(currentShop, dupShopNames) : null;
  const currentShopWaUrl = (currentShop && currentShop.phone)
    ? buildWhatsAppChatUrl(currentShop.phone, `Hello *${currentShop.name}*,\nCurrent pending balance with *Mohana Traders* is *₹${formatCurrency(currentShop.previousBalance)}*.\nThank you!\nMohana Traders • Ph: ${(state.settings && state.settings.phone) || DEFAULT_SHOP_PHONE}`)
    : '';

  const buyableAll = getBuyableDailyProducts();
  const filteredBuyable = getFilteredPOSProducts();
  const shopPrevBalance = currentShop ? roundMoney(currentShop.previousBalance) : 0;

  return `
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <!-- Left Column (62% Desktop): Route Customer + Daily Goods Catalog -->
      <div class="lg:col-span-7 space-y-5">
        <!-- Customer Selection Card -->
        <div class="mt-card p-5 space-y-4">
          <div class="flex items-center justify-between flex-wrap gap-2">
            <h2 class="mt-section-title flex items-center gap-2">
              <i data-lucide="user-check" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
              <span>Select Customer / Shop</span>
            </h2>
            <div class="mt-segmented overflow-x-auto">
              ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
                <button type="button" data-active="${state.activeRoute === r}" onclick="setPOSRoute('${safeJsArg(r)}')" class="mt-seg-btn">
                  ${escapeHtml(r)}
                </button>
              `).join('')}
            </div>
          </div>

          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label for="pos-shop-search" id="pos-shop-count-label" class="text-xs font-semibold mt-text-secondary">Quick Search or Choose from ${filteredShops.length} Shops</label>
            </div>
            <div class="relative flex items-center">
              <i data-lucide="search" class="w-3.5 h-3.5 mt-text-muted absolute left-3 pointer-events-none" aria-hidden="true"></i>
              <input type="text" id="pos-shop-search" value="${escapeHtml(state.posShopQuery || '')}" oninput="filterPOSShops(this.value)" placeholder="Filter shop name, landmark or phone..." aria-label="Filter customer shops" class="mt-input w-full pl-8 pr-9 py-2 text-xs">
              <button type="button" id="pos-shop-search-clear" onclick="filterPOSShops('')" aria-label="Clear shop search" class="${state.posShopQuery ? '' : 'hidden '}absolute right-2 px-1.5 mt-text-muted text-xs font-bold">&times;</button>
            </div>
            <select id="pos-shop-select" onchange="onSelectPOSShop(this.value)" aria-label="Select Customer Shop" class="mt-select w-full px-3 py-2 text-sm font-medium">
              ${renderPOSShopSelectOptionsHtml(filteredShops, currentShop, dupShopNames, currentShopMeta)}
            </select>
          </div>

          ${currentShop ? `
            <div class="${shopPrevBalance > 0 ? 'mt-box-amber' : 'mt-box-blue'} p-3.5 flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-2.5">
              <div class="space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-semibold mt-text-primary text-sm">${escapeHtml(currentShop.name)}</span>
                  ${renderStatusPill('neutral', currentShopMeta.area)}
                  ${currentShopMeta.subLabel ? renderStatusPill('neutral', currentShopMeta.subLabel) : ''}
                </div>
                ${currentShop.phone ? `
                  <div class="flex flex-wrap items-center gap-2 text-[11px]">
                    <a href="tel:${escapeHtml(currentShop.phone)}" class="inline-flex items-center gap-1 mt-text-secondary font-medium hover:underline">
                      <i data-lucide="phone" class="w-3 h-3" aria-hidden="true"></i>
                      <span>${escapeHtml(currentShop.phone)}</span>
                    </a>
                    ${shopPrevBalance > 0 && currentShopWaUrl ? `
                      <a href="${escapeHtml(currentShopWaUrl)}" target="_blank" rel="noopener noreferrer" class="mt-btn-tint-emerald px-2 py-0.5 text-[11px]">
                        <i data-lucide="message-circle" class="w-3 h-3" aria-hidden="true"></i>
                        <span>Remind Due</span>
                      </a>
                    ` : ''}
                  </div>
                ` : ''}
                ${shopPrevBalance > 0 ? `<span class="block text-[11px] font-medium mt-text-due">Pending due will be included in Net Payable</span>` : ''}
              </div>
              <div class="text-left sm:text-right shrink-0 space-y-1">
                <span class="mt-text-muted block text-[11px]">Previous Balance</span>
                ${renderStatusPill(shopPrevBalance > 0 ? 'due' : 'paid', `₹${formatCurrency(shopPrevBalance)}`)}
              </div>
            </div>
          ` : ''}
        </div>

        <!-- Daily Goods Product Grid -->
        <div class="mt-card p-5 space-y-4">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h2 class="mt-section-title flex items-center gap-2">
                <i data-lucide="package-check" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
                <span>Daily Goods for Sale (${buyableAll.length} Taken)</span>
              </h2>
              <p class="text-[11px] mt-text-muted">Only items loaded in Daily Goods can be billed. <span class="mt-kbd">/</span> search &bull; <span class="mt-kbd">Enter</span> quick-add top item</p>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <div class="relative flex-1 sm:flex-initial flex items-center">
                <input type="text" id="pos-product-search" value="${escapeHtml(state.posSearchQuery || '')}" oninput="filterPOSProducts(this.value)" onkeydown="handlePOSProductSearchKeydown(event)" placeholder="Search product... (/)" aria-label="Search taken product" class="mt-input pl-3 pr-8 py-1.5 text-xs w-full sm:w-48">
                <button type="button" id="pos-product-search-clear" onclick="filterPOSProducts('')" aria-label="Clear product search" class="${state.posSearchQuery ? '' : 'hidden '}absolute right-1.5 px-1.5 mt-text-muted text-xs font-bold">&times;</button>
              </div>
              <button type="button" onclick="switchTab('daily-goods')" class="mt-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap">
                Manage
              </button>
            </div>
          </div>

          <div class="mt-segmented overflow-x-auto" id="pos-category-filters">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(cat => `
              <button type="button" data-active="${(state.posCategory || 'All') === cat}" onclick="filterPOSCategory('${safeJsArg(cat)}')" class="mt-seg-btn" data-cat-btn="${escapeHtml(cat)}">${escapeHtml(cat)}</button>
            `).join('')}
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-3 gap-2.5 max-h-[390px] overflow-y-auto pr-1" id="pos-product-grid">
            ${renderPOSProductCards(filteredBuyable, buyableAll.length)}
          </div>
        </div>
      </div>

      <!-- Right Column (38% Desktop): Sticky Cart & Payment Checkout -->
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

  return `
        <div class="mt-card p-5 space-y-4 lg:sticky lg:top-20">
          <div class="flex items-center justify-between border-b border-slate-200/80 pb-3">
            <h2 class="mt-section-title flex items-center gap-2">
              <i data-lucide="shopping-cart" class="w-4 h-4 mt-text-secondary" aria-hidden="true"></i>
              <span>Current Order Bill</span>
            </h2>
            ${state.cart.length > 0 ? `
              <button type="button" onclick="clearCart()" class="text-xs mt-text-due font-semibold hover:underline">Clear All</button>
            ` : renderStatusPill('neutral', 'Ctrl+Enter Save')}
          </div>

          <!-- Cart Item List -->
          <div class="space-y-2 min-h-[150px] max-h-[260px] overflow-y-auto pr-1">
            ${state.cart.length === 0 ? `
              <div class="py-10 text-center mt-text-muted">
                <p class="text-xs">No items added yet. Tap any Daily Good to add.</p>
              </div>
            ` : state.cart.map(item => `
              <div class="flex items-center justify-between p-2.5 mt-subtle-box text-xs gap-2">
                <div class="flex-1 min-w-0">
                  <div class="font-semibold mt-text-primary truncate">${escapeHtml(item.name)}</div>
                  <div class="mt-text-muted">₹${item.rate} / ${escapeHtml(item.unit || 'pkt')}</div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button type="button" onclick="updateCartQty('${safeJsArg(item.productId)}', ${item.qty - 1})" aria-label="Decrease quantity of ${escapeHtml(item.name)}" class="mt-btn-secondary w-9 h-9 font-bold">-</button>
                  <input type="number" min="1" step="1" inputmode="numeric" value="${item.qty}" onchange="updateCartQty('${safeJsArg(item.productId)}', this.value)" aria-label="Quantity of ${escapeHtml(item.name)}" class="mt-input w-12 text-center font-bold text-xs sm:text-sm py-1">
                  <button type="button" onclick="updateCartQty('${safeJsArg(item.productId)}', ${item.qty + 1})" aria-label="Increase quantity of ${escapeHtml(item.name)}" class="mt-btn-secondary w-9 h-9 font-bold">+</button>
                </div>
                <div class="w-20 text-right font-semibold mt-text-primary text-sm shrink-0">
                  ₹${formatCurrency(item.qty * item.rate)}
                </div>
              </div>
            `).join('')}
          </div>

          <!-- Billing Calculation Summary -->
          <div class="border-t border-slate-200/80 pt-3 space-y-2 text-xs">
            <div class="flex justify-between mt-text-secondary">
              <span>Today's Items Subtotal:</span>
              <span class="font-semibold mt-text-primary text-sm">₹${formatCurrency(cartSubtotal)}</span>
            </div>
            <div class="flex justify-between mt-text-secondary">
              <span>Shop Previous Due:</span>
              <span class="font-semibold ${shopPrevBalance > 0 ? 'mt-text-partial' : 'mt-text-muted'} text-sm">₹${formatCurrency(shopPrevBalance)}</span>
            </div>
            <div class="flex justify-between mt-text-primary font-bold text-base border-t border-slate-200/80 pt-2">
              <span>Total Payable (Bill + Due):</span>
              <span>₹${formatCurrency(netTotalPayable)}</span>
            </div>
          </div>

          <!-- Payment Section -->
          <div class="mt-subtle-box p-3.5 space-y-3">
            <div>
              <label for="pos-amount-paid" class="block text-xs font-semibold mt-text-secondary mb-1">Amount Paid (₹)</label>
              <div class="flex gap-2">
                <input type="number" step="any" min="0" inputmode="decimal" id="pos-amount-paid" oninput="updateChangeCalculation()" placeholder="Enter amount received" value="${defaultPaid}" class="mt-input flex-1 px-3 py-2 text-sm font-bold">
                <button type="button" onclick="setFullPayment(${netTotalPayable})" class="mt-btn-secondary px-3 py-1.5 text-xs whitespace-nowrap">Full (₹${formatCurrency(netTotalPayable)})</button>
              </div>
              ${shopPrevBalance > 0 && cartSubtotal > 0 ? `
                <div class="flex flex-wrap gap-1.5 mt-2">
                  <button type="button" onclick="setFullPayment(${cartSubtotal})" class="mt-btn-secondary px-2.5 py-1 text-[11px]">Today's Bill Only (₹${formatCurrency(cartSubtotal)})</button>
                  <button type="button" onclick="onChangePaymentMode('Credit'); const r=Array.from(document.getElementsByName('pos-payment-mode')).find(x=>x.value==='Credit'); if(r)r.checked=true;" class="mt-btn-secondary px-2.5 py-1 text-[11px]">Credit (₹0)</button>
                </div>
              ` : ''}
            </div>

            <div class="flex items-center justify-between gap-2 text-xs">
              <span class="mt-text-secondary font-medium">Payment Mode:</span>
              <div class="mt-segmented">
                ${['Cash', 'UPI', 'Credit'].map(mode => `
                  <label class="mt-seg-btn inline-flex items-center gap-1 cursor-pointer" data-active="${activeMode === mode}">
                    <input type="radio" name="pos-payment-mode" value="${mode}" ${activeMode === mode ? 'checked' : ''} onchange="onChangePaymentMode('${mode}')" class="accent-slate-900">
                    <span>${mode}</span>
                  </label>
                `).join('')}
              </div>
            </div>

            <div class="flex justify-between items-center text-xs pt-2 border-t border-slate-200/80" id="pos-balance-display">
              <span class="mt-text-secondary font-medium" id="pos-balance-label">New Remaining Due (Added to Shop):</span>
              <span class="font-bold text-sm ${initialRem > 0 ? 'mt-text-partial' : 'mt-text-paid'}" id="pos-remaining-bal-text">
                ₹${formatCurrency(initialRem)}
              </span>
            </div>
          </div>

          <!-- Vibrant Field-Ready Action Hierarchy -->
          <div class="space-y-2 pt-1">
            <button type="button" onclick="completeSale('print')" class="mt-btn-primary w-full py-3 text-sm">
              ${UI_ICONS.printer}
              <span>Save &amp; Print Bill</span>
            </button>
            <button type="button" onclick="completeSale('whatsapp')" class="mt-btn-emerald w-full py-2.5 text-xs sm:text-sm">
              ${UI_ICONS.share}
              <span>Save &amp; Share PDF via WhatsApp</span>
            </button>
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
      <div class="col-span-2 sm:col-span-3">
        ${renderEmptyState(
          'No Daily Goods are marked as "Taken" yet.',
          'Choose products from Warehouse Stock in Daily Goods before creating a bill.',
          '<button type="button" onclick="switchTab(\'daily-goods\')" class="mt-btn-primary px-4 py-2 text-xs">Open Daily Goods</button>'
        )}
      </div>
    `;
  }
  if (!productsList || productsList.length === 0) {
    return `<div class="col-span-2 sm:col-span-3 text-center py-6 mt-text-muted text-xs">No matching taken products</div>`;
  }
  return productsList.map(p => {
    const soldOut = p.remainingAfterCart <= 0;
    const stockVariant = soldOut ? 'due' : p.remainingAfterCart < 5 ? 'partial' : 'paid';
    return `
      <button type="button" ${soldOut ? 'disabled' : `onclick="addToCart('${safeJsArg(p.id)}')"`} class="mt-pos-card select-none ${
        soldOut ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'
      }">
        <div>
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-semibold mt-text-muted uppercase tracking-wider truncate">${escapeHtml(p.category)}</span>
            ${renderStatusPill(stockVariant, soldOut ? 'Sold Out' : `${p.remainingAfterCart} left`)}
          </div>
          <div class="font-semibold mt-text-primary text-xs mt-1.5 line-clamp-2">${escapeHtml(p.name)}</div>
        </div>
        <div class="mt-2.5 flex items-center justify-between">
          <div>
            <span class="text-xs font-bold mt-text-primary block">₹${p.rate}</span>
            <span class="text-[10px] mt-text-muted">Taken: ${p.takenQty}</span>
          </div>
          <span class="mt-btn-secondary w-7 h-7 text-xs font-bold">${soldOut ? '0' : '+'}</span>
        </div>
      </button>
    `;
  }).join('');
}

function setupPOSEvents() {
  // Hook preserved cleanly for keyboard bindings & view lifecycle
}

function setPOSRoute(route) {
  setPOSRouteLogic(route);
}

function onSelectPOSShop(shopId) {
  selectPOSShopLogic(shopId);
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
  document.querySelectorAll('#pos-checkout-card .mt-seg-btn').forEach(lbl => {
    const r = lbl.querySelector('input[name="pos-payment-mode"]');
    if (r) lbl.setAttribute('data-active', r.value === state.posPaymentMode ? 'true' : 'false');
  });
  saveToStorage();
}

function addToCart(productId) {
  return addToCartLogic(productId);
}

function updateCartQty(productId, qty) {
  return updateCartQtyLogic(productId, qty);
}

function clearCart() {
  clearCartLogic();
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
  const paidInput = document.getElementById('pos-amount-paid');
  const summary = computePOSCheckoutSummary(paidInput ? paidInput.value : 0);
  const labelEl = document.getElementById('pos-balance-label');
  const display = document.getElementById('pos-remaining-bal-text');
  if (summary.excess > 0) {
    if (labelEl) labelEl.textContent = 'Change to Return (Excess Paid):';
    if (display) {
      display.textContent = '₹' + formatCurrency(summary.excess);
      display.className = 'font-bold mt-text-paid text-sm';
    }
  } else {
    if (labelEl) labelEl.textContent = 'New Remaining Due (Added to Shop):';
    if (display) {
      display.textContent = '₹' + formatCurrency(summary.remaining);
      display.className = `font-bold text-sm ${summary.remaining > 0 ? 'mt-text-partial' : 'mt-text-paid'}`;
    }
  }
}

function filterPOSCategory(cat) {
  state.posCategory = cat || 'All';
  document.querySelectorAll('[data-cat-btn]').forEach(btn => {
    btn.setAttribute('data-active', btn.getAttribute('data-cat-btn') === state.posCategory ? 'true' : 'false');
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

function handlePOSProductSearchKeydown(e) {
  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const matches = getFilteredPOSProducts().filter(p => p.remainingAfterCart > 0);
    if (matches.length > 0) {
      e.preventDefault();
      addToCart(matches[0].id);
    }
  }
}

function completeSale(actionType) {
  if (isSubmittingSale) return;
  isSubmittingSale = true;
  try {
    const paidInput = document.getElementById('pos-amount-paid');
    const rawPaidStr = paidInput ? String(paidInput.value).trim() : '0';
    const modeRadios = Array.from(document.getElementsByName('pos-payment-mode'));
    let paymentMode = state.posPaymentMode || 'Cash';
    for (const r of modeRadios) {
      if (r.checked) paymentMode = r.value;
    }

    const res = executeCompleteSaleLogic({ rawPaidStr, paymentMode });
    if (!res.ok) {
      if (res.error) alert(res.error);
      return;
    }

    if (actionType === 'print') {
      viewReceipt(res.saleRecord.id);
    } else if (actionType === 'whatsapp') {
      shareViaWhatsApp(res.saleRecord.id);
      switchTab('pos');
    } else {
      switchTab('pos');
    }
  } finally {
    isSubmittingSale = false;
  }
}

function viewReceipt(saleId) {
  const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === saleId) ||
    state.sales.find(s => s.id === saleId);
  if (!sale) return;

  const modalContainer = document.getElementById('modal-container');
  if (!modalContainer) return;

  const vm = buildReceiptViewModel(sale);

  modalContainer.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Sales Receipt">
      <div class="mt-modal-panel max-w-md w-full p-6 relative space-y-4 max-h-[90vh] overflow-y-auto">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <div id="printable-receipt" class="receipt-paper p-4 text-xs mt-text-primary space-y-2">
          <div class="text-center pb-2 border-b border-dashed border-slate-300">
            <h2 class="text-base font-extrabold uppercase tracking-wide">${escapeHtml(vm.businessName)}</h2>
            <p class="text-[10px] mt-text-secondary">${escapeHtml(vm.businessSubtitle)}</p>
            <p class="text-[10px] mt-text-muted">Tollgate / Samayapuram &bull; Ph: ${escapeHtml(vm.businessPhone)}</p>
          </div>

          <div class="flex justify-between text-[11px] py-1 border-b border-dashed border-slate-300">
            <div>
              <span class="block font-bold">To: ${escapeHtml(vm.shopName)}</span>
              <span class="mt-text-muted">Route: ${escapeHtml(vm.area)}${(vm.landmark || vm.branchTag) ? ` &bull; ${escapeHtml(vm.landmark || vm.branchTag)}` : ''}</span>
            </div>
            <div class="text-right">
              <span class="block">Bill #: ${escapeHtml(vm.billId)}</span>
              <span class="mt-text-muted">${escapeHtml(vm.dateLabel)}</span>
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
                <div class="flex justify-between mt-text-partial">
                  <span>Previous Balance:</span>
                  <span>₹${formatCurrency(vm.previousBalance)}</span>
                </div>
              ` : ''}
            ` : ''}
            <div class="flex justify-between font-extrabold text-sm border-t border-slate-200 pt-1">
              <span>Net Payable:</span>
              <span>₹${formatCurrency(vm.totalAmount)}</span>
            </div>
            <div class="flex justify-between mt-text-paid font-bold">
              <span>Amount Paid (${escapeHtml(vm.paymentMode)}):</span>
              <span>₹${formatCurrency(vm.amountPaid)}</span>
            </div>
            ${vm.changeReturned > 0 ? `
              <div class="flex justify-between mt-text-secondary">
                <span>Change Returned:</span>
                <span>₹${formatCurrency(vm.changeReturned)}</span>
              </div>
            ` : ''}
            <div class="flex justify-between font-bold border-t border-dashed border-slate-300 pt-1 mt-text-primary">
              <span>Balance Remaining:</span>
              <span>₹${formatCurrency(vm.remainingBalance)}</span>
            </div>
          </div>

          <div class="text-center pt-3 text-[10px] mt-text-muted border-t border-dashed border-slate-300">
            <p>${escapeHtml(vm.footerLines[0])}</p>
            <p>Mohana Traders &bull; Wholesale &amp; Retail Delivery</p>
          </div>
        </div>

        <div class="flex flex-wrap gap-2 pt-2 no-print">
          <button type="button" onclick="window.print()" class="mt-btn-primary flex-1 min-w-[96px] py-2.5 text-xs">
            <i data-lucide="printer" class="w-4 h-4" aria-hidden="true"></i>
            <span>Print</span>
          </button>
          <button type="button" onclick="downloadReceiptPdf('${safeJsArg(vm.billId)}')" class="mt-btn-tint-blue flex-1 min-w-[96px] py-2.5 text-xs">
            <i data-lucide="file-down" class="w-4 h-4" aria-hidden="true"></i>
            <span>PDF Bill</span>
          </button>
          <button type="button" onclick="shareViaWhatsApp('${safeJsArg(vm.billId)}')" class="mt-btn-emerald flex-1 min-w-[110px] py-2.5 text-xs">
            <i data-lucide="share-2" class="w-4 h-4" aria-hidden="true"></i>
            <span>WhatsApp PDF</span>
          </button>
        </div>
      </div>
    </div>
  `;

  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function shareViaWhatsApp(saleId) {
  return shareReceiptAsPdf(saleId);
}

Object.assign(MTUI, {
  renderPOSView,
  renderPOSCheckoutInnerHtml,
  refreshPOSCartAndGridDOM,
  renderPOSShopSelectOptionsHtml,
  filterPOSShops,
  renderPOSProductCards,
  setupPOSEvents,
  setPOSRoute,
  onSelectPOSShop,
  onChangePaymentMode,
  addToCart,
  updateCartQty,
  clearCart,
  setFullPayment,
  updateChangeCalculation,
  filterPOSCategory,
  filterPOSProducts,
  handlePOSProductSearchKeydown,
  completeSale,
  viewReceipt,
  shareViaWhatsApp
});
