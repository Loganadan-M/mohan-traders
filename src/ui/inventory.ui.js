/**
 * MOHANA TRADERS — EDITORIAL INVENTORY, DAILY GOODS & PRODUCT CATALOG UI
 * Pure presentation & DOM controller delegating mutations to src/logic/inventory.js.
 */

function renderDailyLoadView() {
  return renderDailyGoodsView();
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
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="mt-page-title">Daily Goods &amp; Warehouse Dispatch</h1>
          <p class="mt-subtitle">Load products from Warehouse Stock for today's route deliveries. Only taken goods appear in Route POS.</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="switchTab('pos')" class="mt-btn-emerald px-4 py-2 text-xs">
            <i data-lucide="shopping-cart" class="w-4 h-4" aria-hidden="true"></i>
            <span>Go to Billing (${chosenEntries.length})</span>
          </button>
          <button type="button" onclick="saveDailyGoodsSheet()" class="mt-btn-primary px-3.5 py-2 text-xs">
            <i data-lucide="save" class="w-4 h-4" aria-hidden="true"></i>
            <span>Save &amp; Sync</span>
          </button>
          <button type="button" onclick="openClearDailyGoodsDialog()" class="mt-btn-danger-outline px-3.5 py-2 text-xs">
            <i data-lucide="trash-2" class="w-4 h-4" aria-hidden="true"></i>
            <span>Clear &amp; Make Fresh</span>
          </button>
        </div>
      </div>

      <!-- Daily Load KPI Summary -->
      <div class="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Taken Today</span>
            <span class="mt-icon-chip mt-icon-blue"><i data-lucide="package" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val">${totalTakenQty} Units</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Sold Today</span>
            <span class="mt-icon-chip mt-icon-emerald"><i data-lucide="check-circle" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val mt-text-paid">${totalSoldQty} Units</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Return / Left</span>
            <span class="mt-icon-chip mt-icon-amber"><i data-lucide="rotate-ccw" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val ${totalReturnQty > 0 ? 'mt-text-partial' : ''}">${totalReturnQty} Units</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1">
            <span class="mt-kpi-label">Sales Price Total</span>
            <span class="mt-icon-chip mt-icon-purple"><i data-lucide="indian-rupee" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val mt-text-brand">₹${formatCurrency(totalSalesPrice)}</div>
        </div>
      </div>

      <!-- Chosen Daily Goods Table -->
      <div class="mt-card overflow-hidden">
        <div class="p-4 border-b border-slate-200/80 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
          <div>
            <h2 id="chosen-daily-goods-heading" class="mt-section-title">Chosen Daily Goods (Active in Billing)</h2>
            <p class="mt-subtitle">Adjust taken quantities or return unsold items to Warehouse Stock.</p>
          </div>
          <div class="flex items-center gap-3">
            ${renderStatusPill('neutral', `Warehouse Total: ${totalWarehouseUnits} units`)}
            ${chosenEntries.length > 0 ? `
              <button type="button" onclick="openClearDailyGoodsDialog()" class="mt-btn-danger-outline px-2.5 py-1.5 text-xs">
                <i data-lucide="rotate-ccw" class="w-3.5 h-3.5" aria-hidden="true"></i>
                <span>Clear Taken</span>
              </button>
            ` : ''}
          </div>
        </div>

        ${chosenEntries.length === 0 ? `
          <div class="p-6">
            ${renderEmptyState(
              'No products chosen for Daily Goods yet.',
              'Pick products from the Warehouse Stock directory below to make them billable in Route POS.'
            )}
          </div>
        ` : `
          <div class="table-wrapper sticky-first-col border-0 rounded-none shadow-none" tabindex="0" role="region" aria-labelledby="chosen-daily-goods-heading">
            <table id="daily-goods-table">
              <thead>
                <tr>
                  <th scope="col">Brand / Product</th>
                  <th scope="col" class="text-right">Rate (₹)</th>
                  <th scope="col" class="text-right">Warehouse</th>
                  <th scope="col">Daily Taken</th>
                  <th scope="col" class="text-right">Sales</th>
                  <th scope="col" class="text-right">Return</th>
                  <th scope="col" class="text-right">Sales Price (₹)</th>
                  <th scope="col" class="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                ${chosenEntries.map(e => {
                  const p = e.product;
                  const canRemove = e.taken > e.sales;
                  return `
                    <tr>
                      <th scope="row" class="font-semibold mt-text-primary">${escapeHtml(p.name)}</th>
                      <td class="text-right mt-text-secondary">₹${p.rate}</td>
                      <td class="text-right font-semibold ${e.warehouseStock < 10 ? 'mt-text-partial' : 'mt-text-secondary'}">${e.warehouseStock}</td>
                      <td>
                        <div class="flex items-center gap-1">
                          <button type="button" onclick="adjustDailyGoodQty('${safeJsArg(p.id)}', ${e.taken - 1})" aria-label="Decrease taken quantity for ${escapeHtml(p.name)}" class="mt-btn-secondary w-9 h-9 font-bold">-</button>
                          <input type="number" step="1" min="${e.sales}" max="${e.taken + e.warehouseStock}" value="${e.taken}" aria-label="Daily taken quantity for ${escapeHtml(p.name)}" onchange="adjustDailyGoodQty('${safeJsArg(p.id)}', this.value)" class="mt-input w-16 px-2 py-1 text-center text-xs font-bold">
                          <button type="button" onclick="adjustDailyGoodQty('${safeJsArg(p.id)}', ${e.taken + 1})" aria-label="Increase taken quantity for ${escapeHtml(p.name)}" class="mt-btn-secondary w-9 h-9 font-bold">+</button>
                        </div>
                      </td>
                      <td class="text-right font-semibold mt-text-paid">${e.sales}</td>
                      <td class="text-right font-semibold ${e.return > 0 ? 'mt-text-partial' : 'mt-text-muted'}">${e.return}</td>
                      <td class="text-right font-semibold mt-text-primary">₹${formatCurrency(e.salesPrice)}</td>
                      <td class="text-right">
                        <button type="button" ${canRemove ? `onclick="removeDailyGood('${safeJsArg(p.id)}')"` : 'disabled'} class="px-2.5 py-1.5 text-xs ${
                          canRemove ? 'mt-btn-danger-outline' : 'mt-btn-secondary opacity-50 cursor-not-allowed'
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
        `}
      </div>

      <!-- Warehouse Picker -->
      <div class="mt-card overflow-hidden">
        <div class="p-4 border-b border-slate-200/80 space-y-3">
          <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2">
            <div>
              <h2 id="warehouse-picker-heading" class="mt-section-title">Add Products from Warehouse Stock</h2>
              <p class="mt-subtitle">Adding to Daily Goods automatically deducts from Warehouse Stock.</p>
            </div>
            <div class="relative w-full sm:w-64 flex items-center">
              <i data-lucide="search" class="w-3.5 h-3.5 mt-text-muted absolute left-3 pointer-events-none" aria-hidden="true"></i>
              <input type="text" id="daily-warehouse-search" value="${escapeHtml(state.dailyGoodsQuery || '')}" oninput="filterDailyGoodsCatalog(this.value)" placeholder="Search warehouse product... (/)" aria-label="Search warehouse product" class="mt-input pl-8 pr-8 py-1.5 text-xs w-full">
              <button type="button" onclick="document.getElementById('daily-warehouse-search').value=''; filterDailyGoodsCatalog('');" aria-label="Clear warehouse search" class="absolute right-1 px-2 mt-text-muted text-xs font-bold">&times;</button>
            </div>
          </div>
          <div class="mt-segmented overflow-x-auto">
            ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
              <button type="button" data-active="${cat === c}" onclick="setDailyGoodsCategory('${safeJsArg(c)}')" class="mt-seg-btn">
                ${escapeHtml(c)}
              </button>
            `).join('')}
          </div>
        </div>

        <div class="table-wrapper sticky-first-col border-0 rounded-none shadow-none" tabindex="0" role="region" aria-labelledby="warehouse-picker-heading">
          <table id="daily-load-table">
            <thead>
              <tr>
                <th scope="col">Brand / Product</th>
                <th scope="col">Category</th>
                <th scope="col" class="text-right">Rate (₹)</th>
                <th scope="col" class="text-right">Warehouse Stock</th>
                <th scope="col" class="text-right">Currently Taken</th>
                <th scope="col" class="text-right">Add Qty</th>
              </tr>
            </thead>
            <tbody>
              ${warehouseFiltered.map(e => {
                const p = e.product;
                const noStock = e.warehouseStock <= 0;
                const stockVariant = noStock ? 'due' : e.warehouseStock < 15 ? 'partial' : 'neutral';
                return `
                  <tr data-brand="${escapeHtml((p.name + ' ' + p.category).toLowerCase())}">
                    <th scope="row" class="font-semibold mt-text-primary">${escapeHtml(p.name)}</th>
                    <td>${renderStatusPill('neutral', p.category)}</td>
                    <td class="text-right mt-text-secondary">₹${p.rate}</td>
                    <td class="text-right">${renderStatusPill(stockVariant, String(e.warehouseStock))}</td>
                    <td class="text-right font-semibold ${e.taken > 0 ? 'mt-text-paid' : 'mt-text-muted'}">${e.taken}</td>
                    <td>
                      <div class="flex items-center justify-end gap-1.5">
                        <input type="number" step="1" min="1" max="${Math.max(1, e.warehouseStock)}" inputmode="numeric" value="1" id="wh-take-qty-${escapeHtml(p.id)}" ${noStock ? 'disabled' : ''} aria-label="Quantity of ${escapeHtml(p.name)} to add to Daily Goods" class="mt-input w-16 px-2 py-1 text-center text-xs font-bold">
                        <button type="button" ${noStock ? 'disabled' : `onclick="addProductToDailyGoods('${safeJsArg(p.id)}')"`} class="px-3 py-1.5 text-xs whitespace-nowrap ${
                          noStock ? 'mt-btn-secondary opacity-50 cursor-not-allowed' : 'mt-btn-primary'
                        }">
                          ${noStock ? 'Out of Stock' : '+ Add'}
                        </button>
                      </div>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function addProductToDailyGoods(productId, qtyOverride) {
  const inputEl = typeof document !== 'undefined' ? document.getElementById(`wh-take-qty-${productId}`) : null;
  const rawQty = qtyOverride !== undefined ? qtyOverride : (inputEl ? inputEl.value : 1);
  return addProductToDailyGoodsLogic(productId, rawQty);
}

function openClearDailyGoodsDialog() {
  let dialog = document.getElementById('clear-daily-goods-dialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'clear-daily-goods-dialog';
    dialog.setAttribute('closedby', 'any');
    dialog.setAttribute('aria-labelledby', 'clear-daily-dialog-title');
    document.body.appendChild(dialog);
  }

  const chosenCount = state.dailyTaken.filter(d => (Number(d.taken) || 0) > 0).length;
  const unsoldTotal = state.dailyTaken.reduce((acc, d) => acc + Math.max(0, (Number(d.taken) || 0) - (Number(d.sales) || 0)), 0);

  dialog.innerHTML = `
    <div class="mt-modal-panel p-6 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 id="clear-daily-dialog-title" class="text-base font-semibold mt-text-primary">Clear Daily Goods &amp; Return Stock?</h3>
          <p class="text-xs mt-text-secondary mt-0.5">This returns unsold daily goods back to Warehouse Stock.</p>
        </div>
        <button type="button" onclick="closeClearDailyGoodsDialog()" aria-label="Close dialog" class="mt-btn-secondary p-1.5">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>
      </div>

      <div class="mt-subtle-box p-3.5 text-xs space-y-1">
        <div class="flex justify-between">
          <span class="mt-text-secondary">Active Daily Products:</span>
          <span class="font-semibold mt-text-primary">${chosenCount} items</span>
        </div>
        <div class="flex justify-between">
          <span class="mt-text-secondary">Unsold Units Returning to Warehouse:</span>
          <span class="font-semibold mt-text-paid">${unsoldTotal} units</span>
        </div>
      </div>

      <form method="dialog" class="pt-1 flex gap-2">
        <button type="submit" value="cancel" onclick="closeClearDailyGoodsDialog()" autofocus class="flex-1 py-2 mt-btn-secondary text-xs">
          Cancel
        </button>
        <button type="submit" value="confirm" onclick="performClearDailyGoods(); closeClearDailyGoodsDialog();" class="flex-1 py-2 mt-btn-danger-outline text-xs">
          Confirm Clear &amp; Return
        </button>
      </form>
    </div>
  `;

  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
  if (typeof dialog.showModal === 'function') {
    dialog.showModal();
  } else {
    dialog.setAttribute('open', 'true');
  }
}

function closeClearDailyGoodsDialog() {
  const dialog = document.getElementById('clear-daily-goods-dialog');
  if (dialog && dialog.open && typeof dialog.close === 'function') {
    dialog.close('cancel');
  } else if (dialog) {
    dialog.removeAttribute('open');
  }
}

function resetDailyGoods() {
  if (typeof confirm === 'function' && !confirm('Would you like to clear all Taken daily goods, return unsold stock to Warehouse, and make it fresh?')) {
    return;
  }
  performClearDailyGoods();
}

function resetDailyLoad() {
  resetDailyGoods();
}

function setDailyGoodsCategory(cat) {
  state.dailyGoodsCategory = cat || 'All';
  renderCurrentTab();
}

function filterDailyGoodsCatalog(val) {
  state.dailyGoodsQuery = val || '';
  const query = state.dailyGoodsQuery.toLowerCase().trim();
  const rows = document.querySelectorAll('#daily-load-table tbody tr');
  if (rows.length > 0) {
    rows.forEach(r => {
      const brand = r.getAttribute('data-brand') || '';
      r.style.display = brand.includes(query) ? '' : 'none';
    });
    return;
  }
  renderCurrentTab();
}

function filterDailyLoadTable(val) {
  filterDailyGoodsCatalog(val);
}

function renderProductsView() {
  const prodCat = state.prodCategory || 'All';
  const visibleProducts = getFilteredCatalogProducts();

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="mt-page-title">Product Rate &amp; Warehouse Catalog (${state.products.length})</h1>
          <p class="mt-subtitle">Manage item pricing and wholesale warehouse stock synchronized with Google Sheets.</p>
        </div>
        <button type="button" onclick="openAddProductModal()" class="mt-btn-primary px-4 py-2 text-xs sm:text-sm">
          <i data-lucide="plus" class="w-4 h-4" aria-hidden="true"></i>
          <span>Add New Product</span>
        </button>
      </div>

      <div class="mt-card p-4 flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <div class="mt-segmented overflow-x-auto">
          ${['All', 'Tea', 'Health Drink', 'Milk Drink', 'Coffee', 'Other'].map(c => `
            <button type="button" data-active="${prodCat === c}" onclick="filterProductCatPill('${safeJsArg(c)}')" class="mt-seg-btn" data-prod-pill="${escapeHtml(c)}">
              ${escapeHtml(c)}
            </button>
          `).join('')}
        </div>

        <div class="relative w-full md:w-72 flex items-center">
          <i data-lucide="search" class="w-4 h-4 mt-text-muted absolute left-3 pointer-events-none" aria-hidden="true"></i>
          <input type="text" id="product-search-input" value="${escapeHtml(state.prodQuery || '')}" oninput="filterProductCatalog(this.value)" placeholder="Search brand name or category... (/)" aria-label="Search products catalog" class="mt-input pl-9 pr-8 py-2 text-xs w-full">
          <button type="button" id="product-search-clear" onclick="filterProductCatalog('')" aria-label="Clear product search" class="${state.prodQuery ? '' : 'hidden '}absolute right-2 px-1.5 mt-text-muted text-xs font-bold">&times;</button>
        </div>
      </div>

      <div class="mt-card overflow-hidden">
        <div class="table-wrapper sticky-first-col border-0 rounded-none shadow-none" tabindex="0" role="region" aria-label="Product Rate Catalog Table">
          <table id="products-catalog-table">
            <thead>
              <tr>
                <th scope="col">Brand / Product</th>
                <th scope="col">Sl.</th>
                <th scope="col">Category</th>
                <th scope="col" class="text-right">Rate (₹)</th>
                <th scope="col">Unit</th>
                <th scope="col" class="text-right">Warehouse Stock</th>
                <th scope="col" class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="products-table-body">
              ${renderProductRowsHtml(visibleProducts)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderProductRowsHtml(visibleProducts) {
  if (!visibleProducts || visibleProducts.length === 0) {
    return `
      <tr>
        <td colspan="7" class="text-center py-8 mt-text-muted text-xs">No matching products found.</td>
      </tr>
    `;
  }
  return visibleProducts.map((p, idx) => {
    const stock = p.stock !== undefined ? Number(p.stock) : 50;
    const stockVariant = stock <= 0 ? 'due' : stock < 15 ? 'partial' : 'neutral';
    return `
      <tr data-prod-name="${escapeHtml(p.name.toLowerCase())}" data-prod-cat="${escapeHtml(p.category)}">
        <th scope="row" class="font-semibold mt-text-primary">${escapeHtml(p.name)}</th>
        <td class="mt-text-muted text-xs">${escapeHtml(p.slNo || idx + 1)}</td>
        <td>${renderStatusPill('neutral', p.category)}</td>
        <td class="text-right font-semibold mt-text-primary">₹${p.rate}</td>
        <td class="mt-text-muted text-xs">${escapeHtml(p.unit || 'pkt')}</td>
        <td class="text-right">${renderStatusPill(stockVariant, String(stock))}</td>
        <td class="text-right">
          <button type="button" onclick="openEditPriceModal('${safeJsArg(p.id)}')" class="mt-btn-tint-blue px-2.5 py-1.5 text-xs">
            Edit Rate / Stock
          </button>
        </td>
      </tr>
    `;
  }).join('');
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
      btn.setAttribute('data-active', active ? 'true' : 'false');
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
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Product">
      <div class="mt-modal-panel max-w-md w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="package-plus" class="w-5 h-5" aria-hidden="true"></i>
          <span>Add New Product / Brand</span>
        </h2>

        <form id="add-product-form" onsubmit="handleAddProductSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label for="new-prod-name" class="block font-semibold mt-text-secondary mb-1">Product / Brand Name *</label>
            <input type="text" id="new-prod-name" required placeholder="e.g. 500GM 3ROSES" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-prod-cat" class="block font-semibold mt-text-secondary mb-1">Category *</label>
              <select id="new-prod-cat" required class="mt-select w-full px-3 py-2 text-xs">
                <option value="Tea">Tea</option>
                <option value="Health Drink">Health Drink</option>
                <option value="Milk Drink">Milk Drink</option>
                <option value="Coffee">Coffee</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div>
              <label for="new-prod-rate" class="block font-semibold mt-text-secondary mb-1">Rate (₹) *</label>
              <input type="number" step="any" min="0" inputmode="decimal" id="new-prod-rate" required placeholder="0.00" class="mt-input w-full px-3 py-2 text-xs">
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-prod-unit" class="block font-semibold mt-text-secondary mb-1">Unit (pkt / btl)</label>
              <input type="text" id="new-prod-unit" value="pkt" placeholder="pkt" class="mt-input w-full px-3 py-2 text-xs">
            </div>
            <div>
              <label for="new-prod-stock" class="block font-semibold mt-text-secondary mb-1">Initial Warehouse Stock</label>
              <input type="number" step="1" min="0" inputmode="numeric" id="new-prod-stock" value="50" class="mt-input w-full px-3 py-2 text-xs">
            </div>
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 mt-btn-secondary text-xs">Cancel</button>
            <button type="submit" class="flex-1 py-2 mt-btn-primary text-xs">Save Product</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function handleAddProductSubmit(e) {
  e.preventDefault();
  const rawStockEl = document.getElementById('new-prod-stock');
  const res = addOrUpdateCatalogProductLogic({
    name: document.getElementById('new-prod-name').value,
    category: document.getElementById('new-prod-cat').value,
    rawRate: document.getElementById('new-prod-rate').value,
    unit: document.getElementById('new-prod-unit').value,
    rawStock: rawStockEl ? rawStockEl.value : ''
  });
  if (!res.ok) {
    if (res.error) alert(res.error);
    return;
  }
  closeModal();
}

function openEditPriceModal(productId) {
  const prod = state.products.find(p => p.id === productId);
  if (!prod) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="edit-price-modal-title">
      <div class="mt-modal-panel max-w-sm w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 id="edit-price-modal-title" class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="edit-3" class="w-5 h-5" aria-hidden="true"></i>
          <span>Update Rate &amp; Warehouse Stock</span>
        </h2>

        <div>
          <span class="text-xs mt-text-muted">Product:</span>
          <div class="font-semibold mt-text-primary text-sm">${escapeHtml(prod.name)}</div>
        </div>

        <form id="edit-price-form" onsubmit="handleEditPriceSubmit(event, '${safeJsArg(prod.id)}')" class="space-y-3 text-xs">
          <div>
            <label for="edit-prod-rate" class="block font-semibold mt-text-secondary mb-1">New Rate (₹) *</label>
            <input type="number" step="any" min="0" inputmode="decimal" id="edit-prod-rate" name="rate" value="${prod.rate}" required autofocus class="mt-input w-full px-3 py-2 text-sm font-bold">
          </div>

          <div>
            <label for="edit-prod-stock" class="block font-semibold mt-text-secondary mb-1">Warehouse Stock *</label>
            <input type="number" step="1" min="0" inputmode="numeric" id="edit-prod-stock" name="stock" value="${prod.stock !== undefined ? prod.stock : 50}" required class="mt-input w-full px-3 py-2 text-sm font-bold">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 mt-btn-secondary text-xs">Cancel</button>
            <button type="submit" class="flex-1 py-2 mt-btn-primary text-xs">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function handleEditPriceSubmit(e, productId) {
  e.preventDefault();
  const rawStockEl = document.getElementById('edit-prod-stock');
  const res = editCatalogProductLogic(productId, {
    rawRate: document.getElementById('edit-prod-rate').value,
    rawStock: rawStockEl ? rawStockEl.value : undefined
  });
  if (!res.ok) {
    if (res.error) alert(res.error);
    return;
  }
  closeModal();
}

Object.assign(MTUI, {
  renderDailyLoadView,
  renderDailyGoodsView,
  addProductToDailyGoods,
  openClearDailyGoodsDialog,
  closeClearDailyGoodsDialog,
  resetDailyGoods,
  resetDailyLoad,
  setDailyGoodsCategory,
  filterDailyGoodsCatalog,
  filterDailyLoadTable,
  renderProductsView,
  renderProductRowsHtml,
  applyProductCatalogDOMFilter,
  filterProductCatalog,
  filterProductCatPill,
  openAddProductModal,
  handleAddProductSubmit,
  openEditPriceModal,
  handleEditPriceSubmit
});
