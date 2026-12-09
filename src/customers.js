/**
 * MOHANA TRADERS — CUSTOMER SHOPS DIRECTORY, DUPLICATE BRANCHES, DUES LEDGER & SUPPLIERS
 * Domain module: Shop search/filtering, Landmark & Shop ID management, Add/Edit Shop modals,
 * Due collection validation, Shop Ledger history, and synced Suppliers directory.
 */

function renderShopsView() {
  const counts = {
    All: state.shops.length,
    Tollgate: state.shops.filter(s => s.area === 'Tollgate').length,
    Samayapuram: state.shops.filter(s => s.area === 'Samayapuram').length,
    Manachanallur: state.shops.filter(s => s.area === 'Manachanallur').length
  };

  const currentRoute = state.activeRoute;
  const routeFiltered = currentRoute === 'All' ? state.shops : state.shops.filter(s => s.area === currentRoute);
  const dueShopsInRoute = routeFiltered.filter(s => (Number(s.previousBalance) || 0) > 0);
  const remindableDueShops = dueShopsInRoute.filter(s => Boolean(formatWhatsAppPhone(s.phone)));
  const totalRouteDue = roundMoney(dueShopsInRoute.reduce((acc, s) => acc + (Number(s.previousBalance) || 0), 0));
  const dupShopNames = getShopDuplicateNameSet(state.shops);

  const query = (state.shopSearchQuery || '').toLowerCase().trim();
  const list = routeFiltered.filter(s => {
    const matchDue = !state.shopsDueOnly || (Number(s.previousBalance) || 0) > 0;
    const matchQuery = !query ||
      String(s.name || '').toLowerCase().includes(query) ||
      String(s.landmark || '').toLowerCase().includes(query) ||
      String(s.area || '').toLowerCase().includes(query) ||
      String(s.phone || '').toLowerCase().includes(query);
    return matchDue && matchQuery;
  });

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="text-2xl font-bold text-slate-900">Customer Shops Directory (${state.shops.length} Shops)</h1>
          <p class="text-sm text-slate-500">Tea stalls, bakeries, and coffee bars across delivery routes with live due balances.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${remindableDueShops.length > 0 ? `
            <button type="button" onclick="openDueRemindersModal()" class="inline-flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-3.5 py-2.5 rounded-xl text-xs sm:text-sm shadow transition">
              ${uiIcon('message-circle', 'w-4 h-4')}
              <span>Due Reminders (${remindableDueShops.length})</span>
            </button>
          ` : ''}
          <button type="button" onclick="openAddShopModal()" class="inline-flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 rounded-xl text-sm shadow transition">
            ${uiIcon('plus-circle', 'w-4 h-4')}
            <span>Add New Shop</span>
          </button>
        </div>
      </div>

      <!-- Shops Dues Summary -->
      <div id="shops-summary-strip">
        ${renderShopsSummaryCardsHtml(currentRoute, routeFiltered.length, dueShopsInRoute.length, totalRouteDue)}
      </div>

      <!-- Route Tabs & Search -->
      <div class="bg-white p-4 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col md:flex-row gap-3 justify-between items-center">
        <div class="flex flex-wrap gap-1.5 text-xs w-full md:w-auto items-center">
          ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
            <button type="button" data-shop-route="${escapeHtml(r)}" onclick="setShopTabRoute('${safeJsArg(r)}')" class="px-3 py-1.5 rounded-lg font-semibold transition ${currentRoute === r ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">
              ${escapeHtml(r)} (${counts[r]})
            </button>
          `).join('')}
          <button type="button" id="shops-due-toggle-btn" onclick="toggleShopsDueFilter()" class="px-3 py-1.5 rounded-lg font-semibold transition ${state.shopsDueOnly ? 'bg-amber-600 text-white shadow-sm' : 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'}">
            With Due Only (${dueShopsInRoute.length})
          </button>
        </div>

        <div class="relative w-full md:w-80">
          ${uiIcon('search', 'w-4 h-4 text-slate-400 absolute left-3 top-3 pointer-events-none')}
          <input type="text" id="shops-search-input" value="${escapeHtml(state.shopSearchQuery || '')}" oninput="filterShopsDirectory(this.value)" placeholder="Search shop name, landmark or phone..." class="w-full pl-9 pr-8 py-2 text-base sm:text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500">
          <button type="button" id="shops-search-clear" onclick="filterShopsDirectory('')" aria-label="Clear shop search" class="${state.shopSearchQuery ? '' : 'hidden '}absolute right-1 top-1 px-2 py-1 text-slate-400 hover:text-slate-700 text-xs font-bold">&times;</button>
        </div>
      </div>

      <!-- Shops Table -->
      <div class="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden">
        <div class="overflow-x-auto -mx-3 px-3 sm:mx-0 sm:px-0">
          <div class="table-wrapper" tabindex="0" role="region" aria-label="Customer Shops Table">
            <table id="shops-directory-table">
              <thead>
                <tr>
                  <th>Sl.</th>
                  <th>Shop / Bakery Name</th>
                  <th>Route / Area</th>
                  <th>Contact</th>
                  <th>Outstanding Dues (₹)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody id="shops-table-body">
                ${renderShopRowsHtml(list, dupShopNames)}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  `;
}

function getFilteredShopsList() {
  const currentRoute = state.activeRoute;
  const routeFiltered = currentRoute === 'All' ? state.shops : state.shops.filter(s => s.area === currentRoute);
  const query = (state.shopSearchQuery || '').toLowerCase().trim();
  return routeFiltered.filter(s => {
    const matchDue = !state.shopsDueOnly || (Number(s.previousBalance) || 0) > 0;
    const matchQuery = !query ||
      String(s.name || '').toLowerCase().includes(query) ||
      String(s.landmark || '').toLowerCase().includes(query) ||
      String(s.area || '').toLowerCase().includes(query) ||
      String(s.phone || '').toLowerCase().includes(query);
    return matchDue && matchQuery;
  });
}

function renderShopRowsHtml(list, dupShopNames) {
  if (!list || list.length === 0) {
    return `
      <tr>
        <td colspan="6" class="text-center py-8 text-slate-400 text-xs">No matching shops found.</td>
      </tr>
    `;
  }
  const icons = typeof UI_ICONS !== 'undefined' ? UI_ICONS : { message: 'WA', pencil: 'Edit', eye: 'View' };
  return list.map((s, idx) => {
    const due = roundMoney(s.previousBalance);
    const sMeta = formatShopDisplayMeta(s, dupShopNames);
    const waDuePhone = due > 0 ? formatWhatsAppPhone(s.phone) : '';
    return `
      <tr data-shop-name="${escapeHtml(s.name.toLowerCase())}" data-shop-key="${escapeHtml(s.shopKey || '')}">
        <td class="text-slate-500 text-xs whitespace-nowrap tabular-nums">${escapeHtml(s.slNo || idx + 1)}</td>
        <th scope="row" class="font-bold text-slate-900">
          <div>${escapeHtml(s.name)}</div>
          ${sMeta.subLabel ? `<div class="text-[11px] font-medium text-slate-500 mt-0.5">${escapeHtml(sMeta.subLabel)}</div>` : ''}
        </th>
        <td><span class="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-slate-100 text-slate-700 whitespace-nowrap">${escapeHtml(sMeta.area)}</span></td>
        <td class="text-slate-600 text-xs whitespace-nowrap tabular-nums">
          ${s.phone ? `<a href="tel:${escapeHtml(s.phone)}" class="hover:text-blue-600 font-medium">${escapeHtml(s.phone)}</a>` : '—'}
        </td>
        <td>
          <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold whitespace-nowrap tabular-nums ${due > 0 ? 'bg-amber-50 text-amber-700 border border-amber-200' : 'bg-emerald-50 text-emerald-700'}">
            ${due > 0 ? `Due: ₹${formatCurrency(due)}` : '₹0.00 Cleared'}
          </span>
        </td>
        <td>
          <div class="flex items-center gap-2">
            <button type="button" onclick="startSaleForShop('${safeJsArg(s.id)}')" class="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold rounded-lg text-xs whitespace-nowrap transition">
              Bill
            </button>
            <button type="button" onclick="openCollectPaymentModal('${safeJsArg(s.id)}')" class="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-semibold rounded-lg text-xs whitespace-nowrap transition">
              Pay Dues
            </button>
            ${waDuePhone ? `
              <button type="button" onclick="sendShopDueWhatsApp('${safeJsArg(s.id)}')" title="Send Free WhatsApp Due Reminder" aria-label="Send WhatsApp reminder to ${escapeHtml(s.name)}" class="p-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg">
                ${icons.message}
              </button>
            ` : ''}
            <button type="button" onclick="openEditShopModal('${safeJsArg(s.id)}')" class="p-2 hover:bg-slate-100 text-slate-600 rounded-lg" title="Edit Shop / Landmark" aria-label="Edit Shop">
              ${icons.pencil}
            </button>
            <button type="button" onclick="openShopLedger('${safeJsArg(s.id)}')" class="p-2 hover:bg-slate-100 text-slate-600 rounded-lg" title="Ledger History" aria-label="Ledger History">
              ${icons.eye}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function renderShopsSummaryCardsHtml(currentRoute, routeFilteredCount, dueCount, totalRouteDue) {
  return `
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Shops (${escapeHtml(currentRoute)})</div>
          <div class="text-xl font-bold text-slate-900 mt-1">${routeFilteredCount}</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Shops with Pending Due</div>
          <div class="text-xl font-bold text-amber-600 mt-1">${dueCount} Shops</div>
        </div>
        <div class="bg-white p-4 rounded-xl border border-slate-200">
          <div class="text-xs text-slate-500 font-semibold uppercase">Total Outstanding Dues</div>
          <div class="text-xl font-bold ${totalRouteDue > 0 ? 'text-rose-600' : 'text-emerald-600'} mt-1">₹${formatCurrency(totalRouteDue)}</div>
        </div>
      </div>
  `;
}

function refreshShopsDirectoryDOM() {
  const tbody = document.getElementById('shops-table-body');
  if (!tbody) return false;
  const currentRoute = state.activeRoute || 'All';
  const routeFiltered = currentRoute === 'All' ? state.shops : state.shops.filter(s => s.area === currentRoute);
  const dueShopsInRoute = routeFiltered.filter(s => (Number(s.previousBalance) || 0) > 0);
  const totalRouteDue = roundMoney(dueShopsInRoute.reduce((acc, s) => acc + (Number(s.previousBalance) || 0), 0));
  const summaryStrip = document.getElementById('shops-summary-strip');
  if (summaryStrip) {
    summaryStrip.innerHTML = renderShopsSummaryCardsHtml(currentRoute, routeFiltered.length, dueShopsInRoute.length, totalRouteDue);
  }
  document.querySelectorAll('[data-shop-route]').forEach(btn => {
    const isMatch = btn.getAttribute('data-shop-route') === currentRoute;
    btn.className = `px-3 py-1.5 rounded-lg font-semibold transition ${isMatch ? 'bg-blue-600 text-white shadow-sm' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`;
  });
  const dueBtn = document.getElementById('shops-due-toggle-btn');
  if (dueBtn) {
    dueBtn.className = `px-3 py-1.5 rounded-lg font-semibold transition ${state.shopsDueOnly ? 'bg-amber-600 text-white shadow-sm' : 'bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100'}`;
    dueBtn.textContent = `With Due Only (${dueShopsInRoute.length})`;
  }
  tbody.innerHTML = renderShopRowsHtml(getFilteredShopsList(), getShopDuplicateNameSet(state.shops));
  return true;
}

function setShopTabRoute(route) {
  state.activeRoute = route;
  saveToStorage();
  if (refreshShopsDirectoryDOM()) return;
  renderCurrentTab();
}

function toggleShopsDueFilter() {
  state.shopsDueOnly = !state.shopsDueOnly;
  if (refreshShopsDirectoryDOM()) return;
  renderCurrentTab();
}

function filterShopsDirectory(val) {
  state.shopSearchQuery = val || '';
  const tbody = document.getElementById('shops-table-body');
  const clearBtn = document.getElementById('shops-search-clear');
  const input = document.getElementById('shops-search-input');
  if (input && input.value !== state.shopSearchQuery) {
    input.value = state.shopSearchQuery;
  }
  if (clearBtn && clearBtn.classList) {
    clearBtn.classList.toggle('hidden', !state.shopSearchQuery);
  }
  if (tbody) {
    tbody.innerHTML = renderShopRowsHtml(getFilteredShopsList(), getShopDuplicateNameSet(state.shops));
    return;
  }
  renderCurrentTab();
  const refocused = document.getElementById('shops-search-input');
  if (refocused) {
    refocused.focus();
    refocused.setSelectionRange(refocused.value.length, refocused.value.length);
  }
}

function startSaleForShop(shopId) {
  state.currentShopId = shopId;
  const shop = state.shops.find(s => s.id === shopId);
  state.currentShopKey = shop ? normalizeShopKey(shop.shopKey) : '';
  saveToStorage();
  switchTab('pos');
}

function filterRouteAndOpenShops(route) {
  state.activeRoute = route;
  saveToStorage();
  switchTab('shops');
}

function previewShopKey(mode, excludeShopId = '') {
  const prefix = mode === 'edit' ? 'edit-shop' : 'new-shop';
  const nameEl = document.getElementById(`${prefix}-name`);
  const areaEl = document.getElementById(`${prefix}-area`);
  const landmarkEl = document.getElementById(`${prefix}-landmark`);
  const previewEl = document.getElementById(`${prefix}-key-preview`);
  if (!previewEl) return;

  const name = nameEl ? nameEl.value.trim() : '';
  const area = areaEl ? normalizeAreaName(areaEl.value) : 'Tollgate';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';
  if (!name) {
    previewEl.textContent = 'Separate ledger & billing by Route + Landmark';
    return;
  }
  const normName = normalizeProductName(name);
  const dupCount = (state.shops || []).filter(s => (!excludeShopId || s.id !== excludeShopId) && normalizeProductName(s.name) === normName).length;
  if (dupCount > 0) {
    previewEl.textContent = landmark
      ? `Separate branch active (${area} • ${landmark})`
      : `${dupCount} shop(s) share this name — add Landmark if needed`;
  } else {
    previewEl.textContent = landmark ? `${area} • ${landmark}` : `${area} route`;
  }
}

function openAddShopModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Customer Shop">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('store', 'w-5 h-5 text-blue-600')}
            <span>Add New Customer Shop</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="add-shop-form" onsubmit="handleAddShopSubmit(event)" class="flex flex-col flex-1 min-h-0">
          <div class="p-5 overflow-y-auto flex-1 space-y-3 text-xs">
            <div>
              <label for="new-shop-name" class="block font-semibold text-slate-700 mb-1">Shop / Bakery Name *</label>
              <input type="text" id="new-shop-name" required oninput="previewShopKey('new')" placeholder="e.g. SIVA TEA" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="new-shop-area" class="block font-semibold text-slate-700 mb-1">Route / Area *</label>
                <select id="new-shop-area" required onchange="previewShopKey('new')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                  <option value="Tollgate">Tollgate</option>
                  <option value="Samayapuram">Samayapuram</option>
                  <option value="Manachanallur">Manachanallur</option>
                </select>
              </div>
              <div>
                <label for="new-shop-phone" class="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <input type="tel" id="new-shop-phone" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              </div>
            </div>

            <div>
              <label for="new-shop-landmark" class="block font-semibold text-slate-700 mb-1">Landmark / Street (Separates same-name shops)</label>
              <input type="text" id="new-shop-landmark" oninput="previewShopKey('new')" placeholder="e.g. Near Temple / Main Road / Bus Stand" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-semibold text-slate-600">Branch Isolation:</span>
              <span id="new-shop-key-preview" class="text-[11px] font-semibold text-blue-700">Separate ledger &amp; billing by Route + Landmark</span>
            </div>

            <div>
              <label for="new-shop-balance" class="block font-semibold text-slate-700 mb-1">Initial Outstanding Balance (₹)</label>
              <input type="number" step="0.01" min="0" inputmode="decimal" id="new-shop-balance" value="0" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex gap-2 shrink-0 text-xs">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Shop</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function handleAddShopSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('new-shop-name').value.trim();
  const area = normalizeAreaName(document.getElementById('new-shop-area').value);
  const phoneEl = document.getElementById('new-shop-phone');
  const landmarkEl = document.getElementById('new-shop-landmark');
  const balanceEl = document.getElementById('new-shop-balance');
  const phone = phoneEl ? phoneEl.value.trim() : '';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';
  const rawBalStr = balanceEl ? String(balanceEl.value).trim() : '0';
  const rawBalance = rawBalStr === '' ? 0 : Number(rawBalStr);

  if (!name) return;
  if (!Number.isFinite(rawBalance) || rawBalance < 0) {
    alert('Initial outstanding balance cannot be negative.');
    return;
  }
  const balance = roundMoney(rawBalance);

  const normName = normalizeProductName(name);
  const normLm = normalizeProductName(landmark);
  const exactDup = (state.shops || []).find(s =>
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === area &&
    normalizeProductName(s.landmark) === normLm
  );
  if (exactDup) {
    alert(`Shop "${name}" in ${area}${landmark ? ' (' + landmark + ')' : ''} already exists. Add a different Landmark to separate them.`);
    return;
  }

  const usedKeys = new Set((state.shops || []).map(s => normalizeShopKey(s.shopKey)).filter(Boolean));
  const shopKey = buildShopKey(name, area, landmark, usedKeys);

  const newShop = {
    id: nextEntityId(state.shops, 'SHP'),
    slNo: state.shops.length + 1,
    name: name,
    area: area,
    phone: phone,
    landmark: landmark,
    shopKey: shopKey,
    previousBalance: balance,
    _preserveBalance: balance > 0,
    totalPurchased: 0,
    totalPaid: 0
  };

  state.shops.push(newShop);
  saveToStorage();
  updateNavCounts();
  closeModal();
  renderCurrentTab();
  syncWithGoogleSheet(
    { action: 'ADD_SHOP', shop: newShop },
    { successMessage: `Shop "${name}" (${area}${landmark ? ' • ' + landmark : ''}) added to Google Sheet!` }
  );
  showToast(`Shop ${name} added to ${area}${landmark ? ' (' + landmark + ')' : ''} — syncing to sheet...`);
}

function openEditShopModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Edit Shop Details">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('pencil', 'w-5 h-5 text-blue-600')}
            <span>Edit Shop &amp; Landmark</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="edit-shop-form" onsubmit="handleEditShopSubmit(event, '${safeJsArg(shop.id)}')" class="flex flex-col flex-1 min-h-0">
          <div class="p-5 overflow-y-auto flex-1 space-y-3 text-xs">
            <div>
              <label for="edit-shop-name" class="block font-semibold text-slate-700 mb-1">Shop / Bakery Name *</label>
              <input type="text" id="edit-shop-name" required value="${escapeHtml(shop.name)}" oninput="previewShopKey('edit', '${safeJsArg(shop.id)}')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="edit-shop-area" class="block font-semibold text-slate-700 mb-1">Route / Area *</label>
                <select id="edit-shop-area" required onchange="previewShopKey('edit', '${safeJsArg(shop.id)}')" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                  <option value="Tollgate" ${shop.area === 'Tollgate' ? 'selected' : ''}>Tollgate</option>
                  <option value="Samayapuram" ${shop.area === 'Samayapuram' ? 'selected' : ''}>Samayapuram</option>
                  <option value="Manachanallur" ${shop.area === 'Manachanallur' ? 'selected' : ''}>Manachanallur</option>
                </select>
              </div>
              <div>
                <label for="edit-shop-phone" class="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <input type="tel" id="edit-shop-phone" value="${escapeHtml(shop.phone || '')}" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              </div>
            </div>

            <div>
              <label for="edit-shop-landmark" class="block font-semibold text-slate-700 mb-1">Landmark / Street</label>
              <input type="text" id="edit-shop-landmark" value="${escapeHtml(shop.landmark || '')}" oninput="previewShopKey('edit', '${safeJsArg(shop.id)}')" placeholder="e.g. Near Bus Stand / Opposite Temple" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="bg-blue-50/70 border border-blue-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span class="text-[11px] font-semibold text-slate-600">Branch Isolation:</span>
              <span id="edit-shop-key-preview" class="text-[11px] font-semibold text-blue-700">${escapeHtml(shop.area)}${shop.landmark ? ` • ${escapeHtml(shop.landmark)}` : ''}</span>
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex gap-2 shrink-0 text-xs">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Changes</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function handleEditShopSubmit(e, shopId) {
  e.preventDefault();
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const name = document.getElementById('edit-shop-name').value.trim();
  const area = normalizeAreaName(document.getElementById('edit-shop-area').value);
  const phoneEl = document.getElementById('edit-shop-phone');
  const landmarkEl = document.getElementById('edit-shop-landmark');
  const phone = phoneEl ? phoneEl.value.trim() : '';
  const landmark = landmarkEl ? landmarkEl.value.trim() : '';

  if (!name) return;

  const normName = normalizeProductName(name);
  const normLm = normalizeProductName(landmark);
  const conflict = (state.shops || []).find(s =>
    s.id !== shop.id &&
    normalizeProductName(s.name) === normName &&
    normalizeAreaName(s.area) === area &&
    normalizeProductName(s.landmark) === normLm
  );
  if (conflict) {
    alert(`Another shop named "${name}" in ${area}${landmark ? ' (' + landmark + ')' : ''} already exists. Add a different Landmark to keep them separate.`);
    return;
  }

  const oldShopKey = normalizeShopKey(shop.shopKey);
  const usedKeys = new Set(
    (state.shops || [])
      .filter(s => s.id !== shop.id)
      .map(s => normalizeShopKey(s.shopKey))
      .filter(Boolean)
  );
  const newShopKey = buildShopKey(name, area, landmark, usedKeys);

  shop.name = name;
  shop.area = area;
  shop.phone = phone;
  shop.landmark = landmark;
  shop.shopKey = newShopKey;
  if (state.currentShopId === shop.id) {
    state.currentShopKey = newShopKey;
  }

  const matchesUpdatedShop = (rec) =>
    rec && ((oldShopKey && normalizeShopKey(rec.shopKey) === oldShopKey) || (!rec.shopKey && rec.shopId === shop.id));

  (state.sales || []).forEach(s => {
    if (matchesUpdatedShop(s)) {
      s.shopKey = newShopKey;
      s.shopName = name;
      s.area = area;
      s.landmark = landmark;
    }
  });
  (state.salesLog || []).forEach(r => {
    if (r && oldShopKey && normalizeShopKey(r.shopKey) === oldShopKey) {
      r.shopKey = newShopKey;
      r.shopName = name;
      r.area = area;
    }
  });
  (state.payments || []).forEach(p => {
    if (matchesUpdatedShop(p)) {
      p.shopKey = newShopKey;
      p.shopName = name;
      p.area = area;
      p.landmark = landmark;
    }
  });

  saveToStorage();
  updateNavCounts();
  closeModal();
  renderCurrentTab();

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
  showToast(`Updated "${shop.name}" (${shop.area}${shop.landmark ? ' • ' + shop.landmark : ''})`);
}

function openCollectPaymentModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  const currentDue = roundMoney(shop.previousBalance);

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Collect Outstanding Dues">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-md max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 class="text-base font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('wallet', 'w-5 h-5 text-emerald-600')}
            <span>Collect Outstanding Dues</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="collect-payment-form" onsubmit="handleCollectPaymentSubmit(event, '${safeJsArg(shop.id)}')" class="flex flex-col flex-1 min-h-0">
          <div class="p-5 overflow-y-auto flex-1 space-y-3 text-xs">
            <div class="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
              <div class="font-bold text-slate-900 text-sm">${escapeHtml(shop.name)}</div>
              <div class="text-slate-500">${escapeHtml(shop.area)}${shop.landmark ? ` • ${escapeHtml(shop.landmark)}` : ''}</div>
              <div class="mt-2 flex justify-between font-bold tabular-nums">
                <span class="text-slate-600">Current Outstanding Due:</span>
                <span class="${currentDue > 0 ? 'text-amber-600' : 'text-emerald-600'} text-sm">₹${formatCurrency(currentDue)}</span>
              </div>
            </div>

            <div>
              <label for="payment-amount" class="block font-semibold text-slate-700 mb-1">Amount Collected (₹) *</label>
              <div class="flex flex-wrap sm:flex-nowrap gap-1.5">
                <input type="number" step="any" min="0.01" ${currentDue > 0 ? `max="${currentDue}"` : ''} inputmode="decimal" id="payment-amount" required placeholder="Enter amount paid" value="${currentDue > 0 ? currentDue : ''}" oninput="updatePaymentDuePreview(${currentDue})" class="flex-1 min-w-[140px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500">
                ${currentDue > 0 ? `
                  <button type="button" onclick="setPaymentQuickAmount(${currentDue}, ${currentDue})" class="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 font-semibold rounded-lg text-xs whitespace-nowrap">Clear Full</button>
                ` : ''}
              </div>
              <div id="payment-due-preview" class="mt-1.5 flex justify-between text-[11px] px-1 tabular-nums">
                <span class="text-slate-500">Remaining Due After Payment:</span>
                <span id="payment-due-preview-text" class="font-bold text-emerald-600">₹0.00 (All Cleared)</span>
              </div>
            </div>

            <div>
              <label for="payment-mode" class="block font-semibold text-slate-700 mb-1">Payment Mode</label>
              <select id="payment-mode" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
                <option value="Cash">Cash</option>
                <option value="UPI">UPI / GPay</option>
                <option value="Bank Transfer">Bank Transfer</option>
              </select>
            </div>

            <div>
              <label for="payment-notes" class="block font-semibold text-slate-700 mb-1">Notes / Remark</label>
              <input type="text" id="payment-notes" placeholder="e.g. Partial payment, ₹500 balance remaining" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex gap-2 shrink-0 text-xs">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl shadow transition">Save Payment</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function setPaymentQuickAmount(amount, currentDue) {
  const input = document.getElementById('payment-amount');
  if (input) {
    input.value = roundMoney(amount);
    updatePaymentDuePreview(currentDue);
  }
}

function updatePaymentDuePreview(currentDue) {
  const input = document.getElementById('payment-amount');
  const preview = document.getElementById('payment-due-preview-text');
  if (!preview) return;
  const due = roundMoney(currentDue);
  const paid = roundMoney(Math.max(0, Number(input ? input.value : 0) || 0));
  if (paid > due) {
    const over = roundMoney(paid - due);
    preview.textContent = `Exceeds due by ₹${formatCurrency(over)}!`;
    preview.className = 'font-bold text-rose-600';
    return;
  }
  const rem = roundMoney(Math.max(0, due - paid));
  preview.textContent = rem > 0 ? `₹${formatCurrency(rem)} Still Due` : '₹0.00 (All Cleared)';
  preview.className = rem > 0 ? 'font-bold text-amber-600' : 'font-bold text-emerald-600';
}

function handleCollectPaymentSubmit(e, shopId) {
  e.preventDefault();
  if (isSubmittingPayment) return;
  isSubmittingPayment = true;
  try {
    const shop = state.shops.find(s => s.id === shopId);
    if (!shop) return;

    const currentDue = roundMoney(shop.previousBalance);
    if (currentDue <= 0) {
      alert('This shop currently has ₹0.00 pending due balance.');
      return;
    }

    const amount = roundMoney(Number(document.getElementById('payment-amount').value) || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      alert('Please enter a valid payment amount greater than 0.');
      return;
    }
    if (amount > currentDue) {
      alert(`Collected amount (₹${formatCurrency(amount)}) exceeds current outstanding due (₹${formatCurrency(currentDue)}). Enter up to ₹${formatCurrency(currentDue)}.`);
      return;
    }

    const mode = document.getElementById('payment-mode').value;
    const notes = document.getElementById('payment-notes').value.trim();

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
      mode: mode,
      notes: notes
    };

    state.payments.push(paymentRecord);
    saveToStorage();
    closeModal();
    renderCurrentTab();
    syncWithGoogleSheet(
      { action: 'RECORD_PAYMENT', payment: paymentRecord },
      { successMessage: `Payment ₹${formatCurrency(amount)} saved! Remaining due for "${shop.name}": ₹${formatCurrency(remainingDue)}` }
    );
    showToast(remainingDue > 0
      ? `Collected ₹${formatCurrency(amount)} from ${shop.name}. Remaining due: ₹${formatCurrency(remainingDue)}`
      : `Collected ₹${formatCurrency(amount)} from ${shop.name}. Dues cleared!`);
  } finally {
    isSubmittingPayment = false;
  }
}

function openShopLedger(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const shopSales = getMergedBills({ ignoreRecentReset: true }).filter(s => billMatchesShop(s, shop));
  const shopPayments = state.payments.filter(p => billMatchesShop({
    shopName: p.shopName,
    shopId: p.shopId,
    shopKey: p.shopKey || '',
    area: p.area || '',
    landmark: p.landmark || ''
  }, shop));

  const computedPurchases = shopSales.reduce((acc, s) => acc + (Number(s.subtotal !== undefined ? s.subtotal : s.totalAmount) || 0), 0);
  const computedPaid = shopSales.reduce((acc, s) => acc + (Number(s.amountPaid) || 0), 0) +
    shopPayments.reduce((acc, p) => acc + (Number(p.amount) || 0), 0);
  const displayPurchased = Math.max(roundMoney(shop.totalPurchased), roundMoney(computedPurchases));
  const displayPaid = Math.max(roundMoney(shop.totalPaid), roundMoney(computedPaid));

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Shop Ledger">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-2xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-2 shrink-0">
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-base sm:text-lg font-bold text-slate-900">${escapeHtml(shop.name)}</h2>
              <span class="px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-100 text-blue-800">${escapeHtml(shop.area)}</span>
              ${shop.landmark ? `<span class="px-2 py-0.5 text-[11px] font-medium rounded-full bg-slate-100 text-slate-700">${escapeHtml(shop.landmark)}</span>` : ''}
            </div>
            <p class="text-xs text-slate-500 mt-0.5">Contact: ${shop.phone ? `<a href="tel:${escapeHtml(shop.phone)}" class="underline text-blue-600 font-medium">${escapeHtml(shop.phone)}</a>` : 'Not specified'}</p>
          </div>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <div class="p-5 overflow-y-auto flex-1 space-y-4">
          <div class="grid grid-cols-1 xs:grid-cols-3 gap-3 p-3 bg-slate-50 rounded-xl border border-slate-200 text-center tabular-nums">
            <div>
              <span class="text-[10px] text-slate-500 uppercase font-semibold">Total Purchases</span>
              <div class="font-bold text-slate-900 text-sm mt-0.5">₹${formatCurrency(displayPurchased)}</div>
            </div>
            <div>
              <span class="text-[10px] text-slate-500 uppercase font-semibold">Total Paid</span>
              <div class="font-bold text-emerald-600 text-sm mt-0.5">₹${formatCurrency(displayPaid)}</div>
            </div>
            <div>
              <span class="text-[10px] text-slate-500 uppercase font-semibold">Current Due</span>
              <div class="font-bold ${(Number(shop.previousBalance) || 0) > 0 ? 'text-amber-600' : 'text-emerald-600'} text-sm mt-0.5">
                ₹${formatCurrency(shop.previousBalance)}
              </div>
            </div>
          </div>

          <div class="space-y-2">
            <h3 class="font-bold text-slate-900 text-xs">Past Delivery Bills (${shopSales.length})</h3>
            ${shopSales.length === 0 ? `
              <p class="text-xs text-slate-400 py-2 text-center">No bills recorded yet.</p>
            ` : `
              <div class="space-y-1.5 max-h-44 overflow-y-auto">
                ${shopSales.slice().reverse().sort((a, b) => ((parseFlexibleDate(b.date) ? parseFlexibleDate(b.date).getTime() : 0) - (parseFlexibleDate(a.date) ? parseFlexibleDate(a.date).getTime() : 0))).map(s => {
                  const sDate = parseFlexibleDate(s.date);
                  const sDateStr = sDate ? escapeHtml(formatDateTimeIST(sDate)) : escapeHtml(s.displayDate || s.date || '');
                  const subInfo = s.subtotal !== undefined
                    ? `Items: ₹${formatCurrency(s.subtotal)}${Number(s.previousBalance) > 0 ? ` + Prev Due: ₹${formatCurrency(s.previousBalance)}` : ''}`
                    : `${s.items ? s.items.length : 0} item(s)`;
                  return `
                    <div class="p-2.5 bg-slate-50 rounded-lg border border-slate-100 flex flex-wrap justify-between items-center gap-2 text-xs">
                      <div>
                        <span class="font-semibold text-slate-900">${escapeHtml(s.id)}</span>
                        <span class="text-slate-500 text-[10px] block">${sDateStr} • ${subInfo}</span>
                      </div>
                      <div class="text-right tabular-nums">
                        <span class="font-bold text-slate-900">Net: ₹${formatCurrency(s.totalAmount)}</span>
                        <span class="text-[10px] block">
                          <span class="text-emerald-600">Paid: ₹${formatCurrency(s.amountPaid)}</span>
                          ${Number(s.remainingBalance) > 0 ? ` • <span class="text-amber-600 font-semibold">Due: ₹${formatCurrency(s.remainingBalance)}</span>` : ' • <span class="text-slate-400">Cleared</span>'}
                        </span>
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </div>

          <div class="space-y-2">
            <h3 class="font-bold text-slate-900 text-xs">Due Payments Collected (${shopPayments.length})</h3>
            ${shopPayments.length === 0 ? `
              <p class="text-xs text-slate-400 py-2 text-center">No separate due payments collected yet.</p>
            ` : `
              <div class="space-y-1.5 max-h-40 overflow-y-auto">
                ${shopPayments.slice().reverse().sort((a, b) => ((parseFlexibleDate(b.date) ? parseFlexibleDate(b.date).getTime() : 0) - (parseFlexibleDate(a.date) ? parseFlexibleDate(a.date).getTime() : 0))).map(p => {
                  const pDate = parseFlexibleDate(p.date);
                  const pDateStr = pDate ? escapeHtml(formatDateTimeIST(pDate)) : escapeHtml(p.date || '');
                  return `
                    <div class="p-2.5 bg-emerald-50/50 rounded-lg border border-emerald-100 flex flex-wrap justify-between items-center gap-2 text-xs">
                      <div>
                        <span class="font-semibold text-slate-900">${escapeHtml(p.id)}</span>
                        <span class="text-slate-500 text-[10px] block">${pDateStr} • ${escapeHtml(p.mode || 'Cash')}${p.notes ? ' • ' + escapeHtml(p.notes) : ''}</span>
                      </div>
                      <div class="text-right tabular-nums">
                        <span class="font-bold text-emerald-700">+ Paid ₹${formatCurrency(p.amount)}</span>
                        ${p.remainingBalance !== undefined ? `<span class="text-[10px] block ${Number(p.remainingBalance) > 0 ? 'text-amber-600' : 'text-emerald-600'}">${Number(p.remainingBalance) > 0 ? `Rem Due: ₹${formatCurrency(p.remainingBalance)}` : 'Cleared'}</span>` : ''}
                      </div>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
          </div>
        </div>

        <div class="px-5 py-3.5 flex flex-wrap gap-2 border-t border-slate-100 bg-slate-50/60 shrink-0">
          <button type="button" onclick="startSaleForShop('${safeJsArg(shop.id)}'); closeModal();" class="flex-1 min-w-[110px] py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl text-xs transition">
            Create New Bill
          </button>
          <button type="button" onclick="openCollectPaymentModal('${safeJsArg(shop.id)}')" class="flex-1 min-w-[90px] py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition">
            Pay Dues
          </button>
          ${roundMoney(shop.previousBalance) > 0 ? `
            <button type="button" onclick="sendShopDueWhatsApp('${safeJsArg(shop.id)}')" class="flex-1 min-w-[120px] py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold rounded-xl text-xs transition inline-flex items-center justify-center gap-1">
              ${uiIcon('message-circle', 'w-3.5 h-3.5')}
              <span>WhatsApp Reminder</span>
            </button>
          ` : ''}
        </div>
      </div>
    </div>
  `;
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

function sendShopDueWhatsApp(shopId) {
  const shop = (state.shops || []).find(s => s.id === shopId);
  if (!shop) return;
  const text = buildDueReminderMessage(shop);
  const url = buildWhatsAppChatUrl(shop.phone, text);
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(url, '_blank');
  }
  return url;
}

const dueReminderSentIds = new Set();

function openDueRemindersModal() {
  const routeFiltered = state.activeRoute === 'All'
    ? state.shops
    : state.shops.filter(s => s.area === state.activeRoute);
  const list = routeFiltered
    .filter(s => roundMoney(s.previousBalance) > 0 && Boolean(formatWhatsAppPhone(s.phone)))
    .sort((a, b) => roundMoney(b.previousBalance) - roundMoney(a.previousBalance));

  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Free WhatsApp Due Reminders">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-start justify-between gap-2 shrink-0">
          <div>
            <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
              ${uiIcon('message-circle', 'w-5 h-5 text-emerald-600')}
              <span>Free WhatsApp Due Reminders (${list.length})</span>
            </h2>
            <p class="text-xs text-slate-500 mt-0.5">₹0.00 cost: Tap Send beside any shop to open their pre-filled WhatsApp chat directly.</p>
          </div>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <div class="p-5 overflow-y-auto flex-1">
          ${list.length === 0 ? `
            <div class="text-center py-8 text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
              No pending-due shops have a saved phone number in this route yet.
            </div>
          ` : `
            <div class="space-y-2">
              ${list.map(s => {
                const sent = dueReminderSentIds.has(s.id);
                return `
                  <div class="p-3 rounded-xl border ${sent ? 'bg-emerald-50/50 border-emerald-200' : 'bg-slate-50 border-slate-200'} flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 text-xs">
                    <div class="min-w-0 flex-1">
                      <div class="font-bold text-slate-900 truncate">${escapeHtml(s.name)}</div>
                      <div class="text-[11px] text-slate-500 truncate">${escapeHtml(s.area)}${s.landmark ? ` • ${escapeHtml(s.landmark)}` : ''} • ${escapeHtml(s.phone)}</div>
                      <div class="font-bold text-amber-700 mt-0.5 tabular-nums">Due: ₹${formatCurrency(s.previousBalance)}</div>
                    </div>
                    <button type="button" onclick="triggerQueuedDueReminder('${safeJsArg(s.id)}')" class="px-3 py-2 rounded-xl font-bold text-xs whitespace-nowrap transition shrink-0 ${
                      sent ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm'
                    }">
                      ${sent ? 'Sent ✓ (Resend)' : 'Send WhatsApp'}
                    </button>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      </div>
    </div>
  `;
}

function triggerQueuedDueReminder(shopId) {
  dueReminderSentIds.add(shopId);
  sendShopDueWhatsApp(shopId);
  openDueRemindersModal();
}

// -------------------------------------------------------------
// SUPPLIERS & STOCK PURCHASES (Synced with SUPPLIERS sheet)
// -------------------------------------------------------------
function renderSuppliersView() {
  return `
    <div class="space-y-5 sm:space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
        <div>
          <h1 class="text-xl sm:text-2xl font-bold text-slate-900">Suppliers &amp; Inward Purchases</h1>
          <p class="text-xs sm:text-sm text-slate-500">Manage beverage manufacturers, tea estates, and record restock shipments.</p>
        </div>
        <button type="button" onclick="openAddSupplierModal()" class="inline-flex items-center justify-center gap-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold px-4 py-2.5 min-h-[44px] w-full sm:w-auto rounded-xl text-sm shadow transition">
          ${uiIcon('plus-circle', 'w-4 h-4')}
          <span>Add New Supplier</span>
        </button>
      </div>

      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
        ${state.suppliers.map(sup => `
          <div class="bg-white p-4 sm:p-5 rounded-2xl border border-slate-200/80 shadow-sm space-y-3 min-w-0">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 whitespace-nowrap">Supplier</span>
              <span class="text-xs text-slate-400 tabular-nums truncate">${escapeHtml(sup.id)}</span>
            </div>
            <div class="min-w-0">
              <h3 class="font-bold text-slate-900 text-base break-words">${escapeHtml(sup.name)}</h3>
              <p class="text-xs text-slate-500 mt-0.5 break-words">${escapeHtml(sup.contactPerson || '')}</p>
            </div>
            <div class="text-xs text-slate-600 space-y-1.5 pt-2 border-t border-slate-100">
              <div class="flex items-center gap-1.5 min-w-0">
                ${uiIcon('phone', 'w-3.5 h-3.5 text-slate-400 shrink-0')}
                <span class="tabular-nums truncate">${escapeHtml(sup.phone || '—')}</span>
              </div>
              <div class="flex items-start gap-1.5 min-w-0">
                ${uiIcon('map-pin', 'w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5')}
                <span class="break-words">${escapeHtml(sup.address || '—')}</span>
              </div>
              <div class="flex items-start gap-1.5 min-w-0">
                ${uiIcon('package', 'w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5')}
                <span class="break-words">${escapeHtml(sup.productsSupplied || 'All')}</span>
              </div>
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

function openAddSupplierModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Supplier">
      <div class="bg-white rounded-2xl w-[95vw] sm:w-full sm:max-w-lg max-h-[90vh] flex flex-col overflow-hidden shadow-2xl relative">
        <div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
          <h2 class="text-base sm:text-lg font-bold text-slate-900 flex items-center gap-2">
            ${uiIcon('truck', 'w-5 h-5 text-blue-600')}
            <span>Add New Supplier</span>
          </h2>
          <button type="button" onclick="closeModal()" aria-label="Close modal" class="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0">
            ${uiIcon('x', 'w-5 h-5')}
          </button>
        </div>

        <form id="add-supplier-form" onsubmit="handleAddSupplierSubmit(event)" class="flex flex-col flex-1 min-h-0">
          <div class="p-5 overflow-y-auto flex-1 space-y-3 text-xs">
            <div>
              <label for="new-sup-name" class="block font-semibold text-slate-700 mb-1">Company / Supplier Name *</label>
              <input type="text" id="new-sup-name" required placeholder="e.g. Tata Consumer Products Depot" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label for="new-sup-contact" class="block font-semibold text-slate-700 mb-1">Contact Person</label>
                <input type="text" id="new-sup-contact" placeholder="Area Sales Executive" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              </div>
              <div>
                <label for="new-sup-phone" class="block font-semibold text-slate-700 mb-1">Phone Number</label>
                <input type="tel" id="new-sup-phone" placeholder="9876543210" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
              </div>
            </div>

            <div>
              <label for="new-sup-prods" class="block font-semibold text-slate-700 mb-1">Products Supplied</label>
              <input type="text" id="new-sup-prods" placeholder="e.g. Tea Dust, Boost, Horlicks" class="w-full bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500">
            </div>
          </div>

          <div class="px-5 py-3.5 border-t border-slate-100 bg-slate-50/60 flex gap-2 shrink-0 text-xs">
            <button type="button" onclick="closeModal()" class="flex-1 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-xl transition">Cancel</button>
            <button type="submit" class="flex-1 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow transition">Save Supplier</button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function handleAddSupplierSubmit(e) {
  e.preventDefault();
  const name = document.getElementById('new-sup-name').value.trim();
  const contact = (document.getElementById('new-sup-contact')?.value || '').trim();
  const phone = (document.getElementById('new-sup-phone')?.value || '').trim();
  const prods = (document.getElementById('new-sup-prods')?.value || '').trim();

  if (!name) return;

  const existing = (state.suppliers || []).find(s => normalizeProductName(s.name) === normalizeProductName(name));
  if (existing) {
    existing.contactPerson = contact;
    existing.phone = phone;
    existing.productsSupplied = prods;
    saveToStorage();
    closeModal();
    renderCurrentTab();
    syncWithGoogleSheet(
      { action: 'ADD_SUPPLIER', supplier: existing },
      { successMessage: `Supplier "${name}" updated in Google Sheet!` }
    );
    showToast(`Supplier ${name} updated!`);
    return;
  }

  const newSup = {
    id: nextEntityId(state.suppliers, 'SUP'),
    name: name,
    contactPerson: contact,
    phone: phone,
    productsSupplied: prods
  };

  state.suppliers.push(newSup);
  saveToStorage();
  closeModal();
  renderCurrentTab();
  syncWithGoogleSheet(
    { action: 'ADD_SUPPLIER', supplier: newSup },
    { successMessage: `Supplier "${name}" synced to Google Sheet!` }
  );
  showToast(`Supplier ${name} added & syncing...`);
}
