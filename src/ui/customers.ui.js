/**
 * MOHANA TRADERS — EDITORIAL SHOPS KHATA TABLE, PAY DUES, REMINDERS & SUPPLIERS UI
 * Keeps the familiar compact #shops-directory-table on desktop and mobile while applying
 * Lovable + The Daily Edition surfaces, dot badges, and accessible dialogs.
 */

let isSubmittingPayment = false;
const dueReminderSentIds = new Set();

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
  const list = getFilteredShopsList();

  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="mt-page-title">Customer Shops Directory (${state.shops.length} Shops)</h1>
          <p class="mt-subtitle">Tea stalls, bakeries, and coffee bars across delivery routes with live due balances.</p>
        </div>
        <div class="flex flex-wrap gap-2">
          ${remindableDueShops.length > 0 ? `
            <button type="button" onclick="openDueRemindersModal()" class="mt-btn-emerald px-3.5 py-2 text-xs sm:text-sm">
              <i data-lucide="message-circle" class="w-4 h-4" aria-hidden="true"></i>
              <span>Due Reminders (${remindableDueShops.length})</span>
            </button>
          ` : ''}
          <button type="button" onclick="openAddShopModal()" class="mt-btn-primary px-4 py-2 text-xs sm:text-sm">
            <i data-lucide="plus" class="w-4 h-4" aria-hidden="true"></i>
            <span>Add New Shop</span>
          </button>
        </div>
      </div>

      <!-- Compact 2-Per-Row Mobile / 3-Per-Row Desktop Summary -->
      <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Shops (${escapeHtml(currentRoute)})</span>
            <span class="mt-icon-chip mt-icon-blue"><i data-lucide="store" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val">${routeFiltered.length}</div>
        </div>
        <div class="mt-kpi-card">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Pending Due</span>
            <span class="mt-icon-chip mt-icon-amber"><i data-lucide="clock" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val ${dueShopsInRoute.length > 0 ? 'mt-text-partial' : ''}">${dueShopsInRoute.length} Shops</div>
        </div>
        <div class="mt-kpi-card col-span-2 sm:col-span-1">
          <div class="flex items-center justify-between gap-1.5">
            <span class="mt-kpi-label">Total Outstanding Dues</span>
            <span class="mt-icon-chip ${totalRouteDue > 0 ? 'mt-icon-amber' : 'mt-icon-emerald'}"><i data-lucide="wallet" class="w-4 h-4" aria-hidden="true"></i></span>
          </div>
          <div class="mt-kpi-val ${totalRouteDue > 0 ? 'mt-text-due' : 'mt-text-paid'}">₹${formatCurrency(totalRouteDue)}</div>
        </div>
      </div>

      <!-- Filter Bar -->
      <div class="mt-card p-4 flex flex-col md:flex-row gap-3 justify-between items-stretch md:items-center">
        <div class="flex flex-wrap gap-2 items-center">
          <div class="mt-segmented overflow-x-auto">
            ${['All', 'Tollgate', 'Samayapuram', 'Manachanallur'].map(r => `
              <button type="button" data-active="${currentRoute === r}" onclick="setShopTabRoute('${safeJsArg(r)}')" class="mt-seg-btn">
                ${escapeHtml(r)} (${counts[r]})
              </button>
            `).join('')}
          </div>
          <button type="button" onclick="toggleShopsDueFilter()" class="px-3 py-1.5 text-xs ${state.shopsDueOnly ? 'mt-btn-amber' : 'mt-btn-tint-amber'}">
            With Due Only (${dueShopsInRoute.length})
          </button>
        </div>

        <div class="relative w-full md:w-80 flex items-center">
          <i data-lucide="search" class="w-4 h-4 mt-text-muted absolute left-3 pointer-events-none" aria-hidden="true"></i>
          <input type="text" id="shops-search-input" value="${escapeHtml(state.shopSearchQuery || '')}" oninput="filterShopsDirectory(this.value)" placeholder="Search shop, landmark or phone... (/)" aria-label="Search customer shops" class="mt-input w-full pl-9 pr-8 py-2 text-xs">
          <button type="button" id="shops-search-clear" onclick="filterShopsDirectory('')" aria-label="Clear shop search" class="${state.shopSearchQuery ? '' : 'hidden '}absolute right-2 px-1.5 mt-text-muted text-xs font-bold">&times;</button>
        </div>
      </div>

      <!-- Familiar Compact Table Preserved Across Desktop & Mobile -->
      <div class="mt-card overflow-hidden">
        <div class="table-wrapper sticky-first-col border-0 rounded-none shadow-none" tabindex="0" role="region" aria-label="Customer Shops Table">
          <table id="shops-directory-table">
            <thead>
              <tr>
                <th scope="col">Shop / Bakery Name</th>
                <th scope="col">Sl.</th>
                <th scope="col">Route / Area</th>
                <th scope="col">Contact</th>
                <th scope="col" class="text-right">Outstanding Dues (₹)</th>
                <th scope="col" class="text-right">Actions</th>
              </tr>
            </thead>
            <tbody id="shops-table-body">
              ${renderShopRowsHtml(list, dupShopNames)}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderShopRowsHtml(list, dupShopNames) {
  if (!list || list.length === 0) {
    return `
      <tr>
        <td colspan="6" class="text-center py-8 mt-text-muted text-xs">No matching shops found.</td>
      </tr>
    `;
  }
  return list.map((s, idx) => {
    const due = roundMoney(s.previousBalance);
    const sMeta = formatShopDisplayMeta(s, dupShopNames);
    const waDuePhone = due > 0 ? formatWhatsAppPhone(s.phone) : '';
    return `
      <tr data-shop-name="${escapeHtml(s.name.toLowerCase())}" data-shop-key="${escapeHtml(s.shopKey || '')}">
        <th scope="row" class="font-semibold mt-text-primary">
          <div>${escapeHtml(s.name)}</div>
          ${sMeta.subLabel ? `<div class="text-[11px] font-normal mt-text-muted mt-0.5">${escapeHtml(sMeta.subLabel)}</div>` : ''}
        </th>
        <td class="mt-text-muted text-xs">${escapeHtml(s.slNo || idx + 1)}</td>
        <td>${renderStatusPill('neutral', sMeta.area)}</td>
        <td class="mt-text-secondary text-xs">
          ${s.phone ? `<a href="tel:${escapeHtml(s.phone)}" class="hover:underline font-medium">${escapeHtml(s.phone)}</a>` : '—'}
        </td>
        <td class="text-right">
          ${renderStatusPill(due > 0 ? 'due' : 'paid', due > 0 ? `Due: ₹${formatCurrency(due)}` : '₹0.00 Cleared')}
        </td>
        <td>
          <div class="flex items-center justify-end gap-1.5">
            <button type="button" onclick="startSaleForShop('${safeJsArg(s.id)}')" class="mt-btn-tint-emerald px-2.5 py-1.5 text-xs">
              Bill
            </button>
            <button type="button" onclick="openCollectPaymentModal('${safeJsArg(s.id)}')" class="mt-btn-tint-blue px-2.5 py-1.5 text-xs">
              Pay Dues
            </button>
            ${waDuePhone ? `
              <button type="button" onclick="sendShopDueWhatsApp('${safeJsArg(s.id)}')" title="Send Free WhatsApp Due Reminder" aria-label="Send WhatsApp reminder to ${escapeHtml(s.name)}" class="mt-btn-tint-emerald p-1.5">
                ${UI_ICONS.message}
              </button>
            ` : ''}
            <button type="button" onclick="openEditShopModal('${safeJsArg(s.id)}')" class="mt-btn-secondary p-1.5" title="Edit Shop / Landmark" aria-label="Edit Shop">
              ${UI_ICONS.pencil}
            </button>
            <button type="button" onclick="openShopLedger('${safeJsArg(s.id)}')" class="mt-btn-secondary p-1.5" title="Ledger History" aria-label="Ledger History">
              ${UI_ICONS.eye}
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function setShopTabRoute(route) {
  state.activeRoute = route;
  saveToStorage();
  renderCurrentTab();
}

function toggleShopsDueFilter() {
  state.shopsDueOnly = !state.shopsDueOnly;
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

  previewEl.textContent = getBranchPreviewHint(
    nameEl ? nameEl.value : '',
    areaEl ? areaEl.value : 'Tollgate',
    landmarkEl ? landmarkEl.value : '',
    excludeShopId
  );
}

function openAddShopModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Customer Shop">
      <div class="mt-modal-panel max-w-md w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="store" class="w-5 h-5" aria-hidden="true"></i>
          <span>Add New Customer Shop</span>
        </h2>

        <form id="add-shop-form" onsubmit="handleAddShopSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label for="new-shop-name" class="block font-semibold mt-text-secondary mb-1">Shop / Bakery Name *</label>
            <input type="text" id="new-shop-name" required oninput="previewShopKey('new')" placeholder="e.g. SIVA TEA" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-shop-area" class="block font-semibold mt-text-secondary mb-1">Route / Area *</label>
              <select id="new-shop-area" required onchange="previewShopKey('new')" class="mt-select w-full px-3 py-2 text-xs">
                <option value="Tollgate">Tollgate</option>
                <option value="Samayapuram">Samayapuram</option>
                <option value="Manachanallur">Manachanallur</option>
              </select>
            </div>
            <div>
              <label for="new-shop-phone" class="block font-semibold mt-text-secondary mb-1">Phone Number</label>
              <input type="tel" id="new-shop-phone" placeholder="9876543210" class="mt-input w-full px-3 py-2 text-xs">
            </div>
          </div>

          <div>
            <label for="new-shop-landmark" class="block font-semibold mt-text-secondary mb-1">Landmark / Street (Separates same-name shops)</label>
            <input type="text" id="new-shop-landmark" oninput="previewShopKey('new')" placeholder="e.g. Near Temple / Main Road / Bus Stand" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="mt-subtle-box px-3 py-2 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold mt-text-secondary">Branch Isolation:</span>
            <span id="new-shop-key-preview" class="text-[11px] font-semibold mt-text-primary">Separate ledger &amp; billing by Route + Landmark</span>
          </div>

          <div>
            <label for="new-shop-balance" class="block font-semibold mt-text-secondary mb-1">Initial Outstanding Balance (₹)</label>
            <input type="number" step="0.01" min="0" inputmode="decimal" id="new-shop-balance" value="0" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 mt-btn-secondary text-xs">Cancel</button>
            <button type="submit" class="flex-1 py-2 mt-btn-primary text-xs">Save Shop</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function handleAddShopSubmit(e) {
  e.preventDefault();
  const phoneEl = document.getElementById('new-shop-phone');
  const landmarkEl = document.getElementById('new-shop-landmark');
  const balanceEl = document.getElementById('new-shop-balance');
  const res = addShopLogic({
    name: document.getElementById('new-shop-name').value,
    area: document.getElementById('new-shop-area').value,
    phone: phoneEl ? phoneEl.value : '',
    landmark: landmarkEl ? landmarkEl.value : '',
    rawBalance: balanceEl ? balanceEl.value : '0'
  });
  if (!res.ok) {
    if (res.error) alert(res.error);
    return;
  }
  closeModal();
}

function openEditShopModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Edit Shop Details">
      <div class="mt-modal-panel max-w-md w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="pencil" class="w-5 h-5" aria-hidden="true"></i>
          <span>Edit Shop &amp; Landmark</span>
        </h2>

        <form id="edit-shop-form" onsubmit="handleEditShopSubmit(event, '${safeJsArg(shop.id)}')" class="space-y-3 text-xs">
          <div>
            <label for="edit-shop-name" class="block font-semibold mt-text-secondary mb-1">Shop / Bakery Name *</label>
            <input type="text" id="edit-shop-name" required value="${escapeHtml(shop.name)}" oninput="previewShopKey('edit', '${safeJsArg(shop.id)}')" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="edit-shop-area" class="block font-semibold mt-text-secondary mb-1">Route / Area *</label>
              <select id="edit-shop-area" required onchange="previewShopKey('edit', '${safeJsArg(shop.id)}')" class="mt-select w-full px-3 py-2 text-xs">
                <option value="Tollgate" ${shop.area === 'Tollgate' ? 'selected' : ''}>Tollgate</option>
                <option value="Samayapuram" ${shop.area === 'Samayapuram' ? 'selected' : ''}>Samayapuram</option>
                <option value="Manachanallur" ${shop.area === 'Manachanallur' ? 'selected' : ''}>Manachanallur</option>
              </select>
            </div>
            <div>
              <label for="edit-shop-phone" class="block font-semibold mt-text-secondary mb-1">Phone Number</label>
              <input type="tel" id="edit-shop-phone" value="${escapeHtml(shop.phone || '')}" placeholder="9876543210" class="mt-input w-full px-3 py-2 text-xs">
            </div>
          </div>

          <div>
            <label for="edit-shop-landmark" class="block font-semibold mt-text-secondary mb-1">Landmark / Street</label>
            <input type="text" id="edit-shop-landmark" value="${escapeHtml(shop.landmark || '')}" oninput="previewShopKey('edit', '${safeJsArg(shop.id)}')" placeholder="e.g. Near Bus Stand / Opposite Temple" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="mt-subtle-box px-3 py-2 flex items-center justify-between gap-2">
            <span class="text-[11px] font-semibold mt-text-secondary">Branch Isolation:</span>
            <span id="edit-shop-key-preview" class="text-[11px] font-semibold mt-text-primary">${escapeHtml(shop.area)}${shop.landmark ? ` &bull; ${escapeHtml(shop.landmark)}` : ''}</span>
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

function handleEditShopSubmit(e, shopId) {
  e.preventDefault();
  const phoneEl = document.getElementById('edit-shop-phone');
  const landmarkEl = document.getElementById('edit-shop-landmark');
  const res = editShopLogic(shopId, {
    name: document.getElementById('edit-shop-name').value,
    area: document.getElementById('edit-shop-area').value,
    phone: phoneEl ? phoneEl.value : '',
    landmark: landmarkEl ? landmarkEl.value : ''
  });
  if (!res.ok) {
    if (res.error) alert(res.error);
    return;
  }
  closeModal();
}

function openCollectPaymentModal(shopId) {
  const shop = state.shops.find(s => s.id === shopId);
  if (!shop) return;

  const container = document.getElementById('modal-container');
  if (!container) return;

  const currentDue = roundMoney(shop.previousBalance);

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Collect Outstanding Dues">
      <div class="mt-modal-panel max-w-sm w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="wallet" class="w-5 h-5" aria-hidden="true"></i>
          <span>Collect Outstanding Dues</span>
        </h2>

        <div class="mt-subtle-box p-3.5 text-xs space-y-1">
          <div class="font-semibold mt-text-primary text-sm">${escapeHtml(shop.name)}</div>
          <div class="mt-text-muted">${escapeHtml(shop.area)}${shop.landmark ? ` &bull; ${escapeHtml(shop.landmark)}` : ''}</div>
          <div class="pt-1.5 flex justify-between items-center font-semibold">
            <span class="mt-text-secondary">Current Outstanding Due:</span>
            ${renderStatusPill(currentDue > 0 ? 'due' : 'paid', `₹${formatCurrency(currentDue)}`)}
          </div>
        </div>

        <form id="collect-payment-form" onsubmit="handleCollectPaymentSubmit(event, '${safeJsArg(shop.id)}')" class="space-y-3 text-xs">
          <div>
            <label for="payment-amount" class="block font-semibold mt-text-secondary mb-1">Amount Collected (₹) *</label>
            <div class="flex gap-1.5">
              <input type="number" step="any" min="0.01" ${currentDue > 0 ? `max="${currentDue}"` : ''} inputmode="decimal" id="payment-amount" required placeholder="Enter amount paid" value="${currentDue > 0 ? currentDue : ''}" oninput="updatePaymentDuePreview(${currentDue})" class="mt-input flex-1 px-3 py-2 text-sm font-bold">
              ${currentDue > 0 ? `
                <button type="button" onclick="setPaymentQuickAmount(${currentDue}, ${currentDue})" class="mt-btn-secondary px-2.5 py-1.5 text-[11px] whitespace-nowrap">Clear Full</button>
              ` : ''}
            </div>
            <div id="payment-due-preview" class="mt-1.5 flex justify-between text-[11px] px-1">
              <span class="mt-text-muted">Remaining Due After Payment:</span>
              <span id="payment-due-preview-text" class="font-semibold mt-text-paid">₹0.00 (All Cleared)</span>
            </div>
          </div>

          <div>
            <label for="payment-mode" class="block font-semibold mt-text-secondary mb-1">Payment Mode</label>
            <select id="payment-mode" class="mt-select w-full px-3 py-2 text-xs">
              <option value="Cash">Cash</option>
              <option value="UPI">UPI / GPay</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </select>
          </div>

          <div>
            <label for="payment-notes" class="block font-semibold mt-text-secondary mb-1">Notes / Remark</label>
            <input type="text" id="payment-notes" placeholder="e.g. Partial payment, ₹500 balance remaining" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 mt-btn-secondary text-xs">Cancel</button>
            <button type="submit" class="flex-1 py-2 mt-btn-primary text-xs">Save Payment</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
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
    preview.className = 'font-semibold mt-text-due';
    return;
  }
  const rem = roundMoney(Math.max(0, due - paid));
  preview.textContent = rem > 0 ? `₹${formatCurrency(rem)} Still Due` : '₹0.00 (All Cleared)';
  preview.className = `font-semibold ${rem > 0 ? 'mt-text-partial' : 'mt-text-paid'}`;
}

function handleCollectPaymentSubmit(e, shopId) {
  e.preventDefault();
  if (isSubmittingPayment) return;
  isSubmittingPayment = true;
  try {
    const res = collectPaymentLogic(shopId, {
      rawAmount: document.getElementById('payment-amount').value,
      mode: document.getElementById('payment-mode').value,
      notes: document.getElementById('payment-notes').value
    });
    if (!res.ok) {
      if (res.error) alert(res.error);
      return;
    }
    closeModal();
  } finally {
    isSubmittingPayment = false;
  }
}

function openShopLedger(shopId) {
  const hist = getShopLedgerHistory(shopId);
  if (!hist) return;
  const { shop, meta, shopSales, shopPayments } = hist;
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Customer Ledger History">
      <div class="mt-modal-panel max-w-lg w-full p-6 relative space-y-4 max-h-[85vh] overflow-y-auto">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <div>
          <h2 class="text-base font-semibold mt-text-primary">${escapeHtml(shop.name)} — Customer Ledger</h2>
          <p class="text-xs mt-text-muted">${escapeHtml(meta.locationLabel)}${shop.phone ? ` &bull; ${escapeHtml(shop.phone)}` : ''}</p>
        </div>

        <div class="grid grid-cols-3 gap-2 text-center text-xs mt-subtle-box p-3">
          <div>
            <span class="block mt-text-muted text-[10px] uppercase font-semibold">Pending Due</span>
            <span class="font-bold text-sm ${Number(shop.previousBalance) > 0 ? 'mt-text-due' : 'mt-text-paid'}">₹${formatCurrency(shop.previousBalance)}</span>
          </div>
          <div>
            <span class="block mt-text-muted text-[10px] uppercase font-semibold">Billed Items</span>
            <span class="font-bold text-sm mt-text-primary">${shopSales.length} Bills</span>
          </div>
          <div>
            <span class="block mt-text-muted text-[10px] uppercase font-semibold">Dues Paid</span>
            <span class="font-bold text-sm mt-text-paid">${shopPayments.length} Receipts</span>
          </div>
        </div>

        <div class="space-y-2">
          <h3 class="font-semibold mt-text-primary text-xs">Past Delivery Bills (${shopSales.length})</h3>
          ${shopSales.length === 0 ? `
            <p class="text-xs mt-text-muted py-2 text-center">No bills recorded yet.</p>
          ` : `
            <div class="space-y-1.5 max-h-40 overflow-y-auto">
              ${shopSales.map(s => {
                const sDate = parseFlexibleDate(s.date);
                const sDateStr = sDate ? escapeHtml(formatDateTimeIST(sDate)) : escapeHtml(s.displayDate || s.date || '');
                const subInfo = s.subtotal !== undefined
                  ? `Items: ₹${formatCurrency(s.subtotal)}${Number(s.previousBalance) > 0 ? ` + Prev Due: ₹${formatCurrency(s.previousBalance)}` : ''}`
                  : `${s.items ? s.items.length : 0} item(s)`;
                return `
                  <div class="p-2.5 mt-subtle-box flex justify-between items-center text-xs">
                    <div>
                      <span class="font-semibold mt-text-primary">${escapeHtml(s.id)}</span>
                      <span class="mt-text-muted text-[10px] block">${sDateStr} &bull; ${subInfo}</span>
                    </div>
                    <div class="text-right">
                      <span class="font-bold mt-text-primary">Net: ₹${formatCurrency(s.totalAmount)}</span>
                      <span class="text-[10px] block">
                        <span class="mt-text-paid">Paid: ₹${formatCurrency(s.amountPaid)}</span>
                        ${Number(s.remainingBalance) > 0 ? ` &bull; <span class="mt-text-due font-semibold">Due: ₹${formatCurrency(s.remainingBalance)}</span>` : ' &bull; <span class="mt-text-muted">Cleared</span>'}
                      </span>
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <div class="space-y-2">
          <h3 class="font-semibold mt-text-primary text-xs">Due Payments Collected (${shopPayments.length})</h3>
          ${shopPayments.length === 0 ? `
            <p class="text-xs mt-text-muted py-2 text-center">No separate due payments collected yet.</p>
          ` : `
            <div class="space-y-1.5 max-h-36 overflow-y-auto">
              ${shopPayments.map(p => {
                const pDate = parseFlexibleDate(p.date);
                const pDateStr = pDate ? escapeHtml(formatDateTimeIST(pDate)) : escapeHtml(p.date || '');
                return `
                  <div class="p-2.5 mt-subtle-box flex justify-between items-center text-xs">
                    <div>
                      <span class="font-semibold mt-text-primary">${escapeHtml(p.id)}</span>
                      <span class="mt-text-muted text-[10px] block">${pDateStr} &bull; ${escapeHtml(p.mode || 'Cash')}${p.notes ? ' &bull; ' + escapeHtml(p.notes) : ''}</span>
                    </div>
                    <div class="text-right">
                      <span class="font-semibold mt-text-paid">+ Paid ₹${formatCurrency(p.amount)}</span>
                      ${p.remainingBalance !== undefined ? `<span class="text-[10px] block ${Number(p.remainingBalance) > 0 ? 'mt-text-partial' : 'mt-text-paid'}">${Number(p.remainingBalance) > 0 ? `Rem Due: ₹${formatCurrency(p.remainingBalance)}` : 'Cleared'}</span>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>

        <div class="pt-3 flex flex-wrap gap-2 border-t border-slate-200/80">
          <button type="button" onclick="startSaleForShop('${safeJsArg(shop.id)}'); closeModal();" class="mt-btn-primary flex-1 min-w-[110px] py-2 text-xs">
            Create New Bill
          </button>
          <button type="button" onclick="openCollectPaymentModal('${safeJsArg(shop.id)}')" class="mt-btn-secondary flex-1 min-w-[90px] py-2 text-xs">
            Pay Dues
          </button>
          <button type="button" onclick="sendShopDueWhatsApp('${safeJsArg(shop.id)}')" class="mt-btn-secondary flex-1 min-w-[90px] py-2 text-xs">
            WhatsApp
          </button>
          <button type="button" onclick="closeModal()" class="mt-btn-secondary px-4 py-2 text-xs">
            Close
          </button>
        </div>
      </div>
    </div>
  `;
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

function openDueRemindersModal() {
  const list = getOverdueReminderShops();
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Free WhatsApp Due Reminders">
      <div class="mt-modal-panel max-w-lg w-full p-6 relative space-y-4 max-h-[85vh] overflow-y-auto">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <div>
          <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
            <i data-lucide="message-circle" class="w-5 h-5" aria-hidden="true"></i>
            <span>Free WhatsApp Due Reminders (${list.length})</span>
          </h2>
          <p class="text-xs mt-text-muted mt-0.5">₹0.00 cost: Tap Send beside any shop to open their pre-filled WhatsApp chat directly.</p>
        </div>

        ${list.length === 0 ? `
          ${renderEmptyState('No pending-due reminders queued', 'No overdue shops in this route currently have a valid phone number saved.')}
        ` : `
          <div class="space-y-2 max-h-96 overflow-y-auto pr-1">
            ${list.map(s => {
              const sent = dueReminderSentIds.has(s.id);
              return `
                <div class="p-3 mt-subtle-box flex items-center justify-between gap-3 text-xs">
                  <div class="min-w-0">
                    <div class="font-semibold mt-text-primary truncate">${escapeHtml(s.name)}</div>
                    <div class="text-[11px] mt-text-muted truncate">${escapeHtml(s.area)}${s.landmark ? ` &bull; ${escapeHtml(s.landmark)}` : ''} &bull; ${escapeHtml(s.phone)}</div>
                    <div class="font-semibold mt-text-due mt-0.5">Due: ₹${formatCurrency(s.previousBalance)}</div>
                  </div>
                  <button type="button" onclick="triggerQueuedDueReminder('${safeJsArg(s.id)}')" class="px-3 py-2 text-xs whitespace-nowrap ${
                    sent ? 'mt-btn-secondary' : 'mt-btn-emerald'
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
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function triggerQueuedDueReminder(shopId) {
  dueReminderSentIds.add(shopId);
  sendShopDueWhatsApp(shopId);
  openDueRemindersModal();
}

function renderSuppliersView() {
  return `
    <div class="space-y-6">
      <div class="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 class="mt-page-title">Suppliers &amp; Inward Purchases</h1>
          <p class="mt-subtitle">Manage beverage manufacturers, tea estates, and record restock shipments.</p>
        </div>
        <button type="button" onclick="openAddSupplierModal()" class="mt-btn-primary px-4 py-2 text-xs sm:text-sm">
          <i data-lucide="plus" class="w-4 h-4" aria-hidden="true"></i>
          <span>Add New Supplier</span>
        </button>
      </div>

      ${(!state.suppliers || state.suppliers.length === 0) ? renderEmptyState('No suppliers yet', 'Add wholesale distributors and tea estates to sync with your Suppliers tab.') : `
        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          ${state.suppliers.map(sup => `
            <div class="mt-card p-5 space-y-3">
              <div class="flex items-center justify-between">
                ${renderStatusPill('neutral', 'Supplier')}
                <span class="text-xs mt-text-muted font-mono">${escapeHtml(sup.id)}</span>
              </div>
              <div>
                <h3 class="font-semibold mt-text-primary text-base">${escapeHtml(sup.name)}</h3>
                <p class="text-xs mt-text-secondary mt-0.5">${escapeHtml(sup.contactPerson || '')}</p>
              </div>
              <div class="text-xs mt-text-secondary space-y-1 pt-2 border-t border-slate-200/80">
                <div class="flex items-center gap-1.5">
                  <i data-lucide="phone" class="w-3.5 h-3.5 mt-text-muted" aria-hidden="true"></i>
                  <span>${escapeHtml(sup.phone || '—')}</span>
                </div>
                <div class="flex items-center gap-1.5">
                  <i data-lucide="map-pin" class="w-3.5 h-3.5 mt-text-muted" aria-hidden="true"></i>
                  <span>${escapeHtml(sup.address || '—')}</span>
                </div>
                <div class="flex items-center gap-1.5">
                  <i data-lucide="package" class="w-3.5 h-3.5 mt-text-muted" aria-hidden="true"></i>
                  <span>${escapeHtml(sup.productsSupplied || 'All')}</span>
                </div>
              </div>
            </div>
          `).join('')}
        </div>
      `}
    </div>
  `;
}

function openAddSupplierModal() {
  const container = document.getElementById('modal-container');
  if (!container) return;

  container.innerHTML = `
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm" role="dialog" aria-modal="true" aria-label="Add New Supplier">
      <div class="mt-modal-panel max-w-md w-full p-6 relative space-y-4">
        <button type="button" onclick="closeModal()" aria-label="Close modal" class="mt-btn-secondary p-1.5 absolute top-4 right-4">
          <i data-lucide="x" class="w-4 h-4" aria-hidden="true"></i>
        </button>

        <h2 class="text-base font-semibold mt-text-primary flex items-center gap-2">
          <i data-lucide="truck" class="w-5 h-5" aria-hidden="true"></i>
          <span>Add New Supplier</span>
        </h2>

        <form id="add-supplier-form" onsubmit="handleAddSupplierSubmit(event)" class="space-y-3 text-xs">
          <div>
            <label for="new-sup-name" class="block font-semibold mt-text-secondary mb-1">Company / Supplier Name *</label>
            <input type="text" id="new-sup-name" required placeholder="e.g. Tata Consumer Products Depot" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="new-sup-contact" class="block font-semibold mt-text-secondary mb-1">Contact Person</label>
              <input type="text" id="new-sup-contact" placeholder="Area Sales Executive" class="mt-input w-full px-3 py-2 text-xs">
            </div>
            <div>
              <label for="new-sup-phone" class="block font-semibold mt-text-secondary mb-1">Phone Number</label>
              <input type="tel" id="new-sup-phone" placeholder="9876543210" class="mt-input w-full px-3 py-2 text-xs">
            </div>
          </div>

          <div>
            <label for="new-sup-prods" class="block font-semibold mt-text-secondary mb-1">Products Supplied</label>
            <input type="text" id="new-sup-prods" placeholder="e.g. Tea Dust, Boost, Horlicks" class="mt-input w-full px-3 py-2 text-xs">
          </div>

          <div class="pt-3 flex gap-2">
            <button type="button" onclick="closeModal()" class="flex-1 py-2 mt-btn-secondary text-xs">Cancel</button>
            <button type="submit" class="flex-1 py-2 mt-btn-primary text-xs">Save Supplier</button>
          </div>
        </form>
      </div>
    </div>
  `;
  if (typeof window !== 'undefined' && window.lucide) window.lucide.createIcons();
}

function handleAddSupplierSubmit(e) {
  e.preventDefault();
  const res = addOrUpdateSupplierLogic({
    name: document.getElementById('new-sup-name').value,
    contact: document.getElementById('new-sup-contact')?.value || '',
    phone: document.getElementById('new-sup-phone')?.value || '',
    prods: document.getElementById('new-sup-prods')?.value || ''
  });
  if (!res.ok) return;
  closeModal();
}

Object.assign(MTUI, {
  renderShopsView,
  renderShopRowsHtml,
  setShopTabRoute,
  toggleShopsDueFilter,
  filterShopsDirectory,
  startSaleForShop,
  filterRouteAndOpenShops,
  previewShopKey,
  openAddShopModal,
  handleAddShopSubmit,
  openEditShopModal,
  handleEditShopSubmit,
  openCollectPaymentModal,
  setPaymentQuickAmount,
  updatePaymentDuePreview,
  handleCollectPaymentSubmit,
  openShopLedger,
  sendShopDueWhatsApp,
  openDueRemindersModal,
  triggerQueuedDueReminder,
  renderSuppliersView,
  openAddSupplierModal,
  handleAddSupplierSubmit
});
