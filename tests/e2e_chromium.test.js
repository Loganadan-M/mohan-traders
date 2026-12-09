const assert = require('assert');
const {
  ROOT,
  createMockSheet,
  makeGasContext
} = require('./helpers/mock_env');
const {
  launchHeadlessChrome,
  createWorkspaceAndGasServer
} = require('./helpers/cdp_browser');

function buildE2ESheets() {
  return {
    'PRODUCT RATE': createMockSheet('PRODUCT RATE', [
      ['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'],
      [1, '200GM BOOST(B)', 150, 'Health Drink', 50],
      [2, '3ROSE', 620, 'Tea', 50],
      [3, 'A B C MALT-200G', 75, 'Health Drink', 50],
      [4, 'COLD COFFEE', 37.3, 'Coffee', 50]
    ]),
    'DAILY TAKEN': createMockSheet('DAILY TAKEN', [
      ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'],
      [1, '200GM BOOST(B)', 150, 0, 0, 0, 0],
      [2, '3ROSE', 620, 0, 0, 0, 0],
      [3, 'A B C MALT-200G', 75, 0, 0, 0, 0],
      [4, 'COLD COFFEE', 37.3, 0, 0, 0, 0],
      ['TOTAL', '', '', 0, 0, 0, 0]
    ]),
    'SHOPS': createMockSheet('SHOPS', [
      ['SL', 'NAME', 'AREA'],
      [1, 'SRI BALAJI BHAVAN', 'Tollgate'],
      [2, 'ANNAPOORNA TEA', 'Samayapuram']
    ]),
    'SALES LOG': createMockSheet('SALES LOG', [
      ['DATE', 'BILL ID', 'SHOP NAME', 'AREA / ROUTE', 'ITEMS COUNT', 'TOTAL BILL (₹)', 'PAID (₹)', 'BALANCE (₹)', 'MODE'],
      ['Tue Jan 13 2026', 'BILL-OLD1', 'MANI COFFEE', 'Tollgate', 1, 150, 150, 0, 'Cash']
    ])
  };
}

function extractCardVal(text, label) {
  const idx = text.indexOf(label);
  if (idx === -1) return '';
  const slice = text.slice(idx, idx + 120);
  const m = slice.match(/₹[\d,]+\.\d{2}/);
  return m ? m[0] : '';
}

(async () => {
  const sheetsMap = buildE2ESheets();
  const { ctx: gasCtx } = makeGasContext(sheetsMap);
  const { server } = createWorkspaceAndGasServer(ROOT, gasCtx);

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const gasUrl = `${baseUrl}/mock-gas`;

  let browser = null;
  const passLog = (id, msg) => console.log(`  [PASS] ${id}: ${msg}`);

  try {
    browser = await launchHeadlessChrome({
      viewportWidth: 1280,
      viewportHeight: 900,
      mobile: false,
      profilePrefix: 'mohan-e2e-'
    });
    const { cdp } = browser;

    await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        if (!localStorage.getItem('mohan_traders_store_v1')) {
          localStorage.setItem('mohan_traders_store_v1', JSON.stringify({
            settings: { googleSheetUrl: ${JSON.stringify(gasUrl)} }
          }));
        }
        window.__alerts = [];
        window.alert = (m) => window.__alerts.push(String(m));
        window.confirm = () => true;
      `
    });

    await cdp.send('Page.navigate', { url: `${baseUrl}/index.html` });
    await new Promise(r => setTimeout(r, 800));

    const waitStateReady = async () => {
      for (let i = 0; i < 80; i++) {
        if (await cdp.eval(`typeof state !== 'undefined'`)) return;
        await new Promise(r => setTimeout(r, 100));
      }
      throw new Error('Timed out waiting for app bootstrap');
    };

    const waitOnline = async () => {
      for (let i = 0; i < 100; i++) {
        const s = await cdp.eval(`(typeof state === 'undefined' ? null : { status: state.syncStatus, prods: state.products.length, pending: state.pendingSyncQueue.length })`);
        if (s && s.status === 'online' && s.pending === 0 && s.prods >= 4) return s;
        await new Promise(r => setTimeout(r, 150));
      }
      throw new Error('Timed out waiting for sync online (errors=' + JSON.stringify(cdp.errors) + ')');
    };

    const initStatus = await waitOnline();
    assert.strictEqual(initStatus.prods, 4);
    console.log('\n=== Chromium CDP End-to-End Test Suite ===');

    // E2E-01: Add New Product via UI Modal (#products), normal + 0-stock
    await cdp.eval(`document.querySelector('[data-nav-tab="products"]').click()`);
    assert.strictEqual(await cdp.eval(`window.location.hash`), '#products');
    await cdp.eval(`document.querySelector('button[onclick="openAddProductModal()"]').click()`);
    const addModalDialogAttr = await cdp.eval(`(() => {
      const dlg = document.querySelector('#modal-container [role="dialog"]');
      return dlg ? dlg.getAttribute('aria-modal') : '';
    })()`);
    assert.strictEqual(addModalDialogAttr, 'true', 'R2-06: Add Product modal sets role="dialog" aria-modal="true"');
    await cdp.eval(`(() => {
      document.getElementById('new-prod-name').value = 'E2E GREEN TEA';
      document.getElementById('new-prod-cat').value = 'Tea';
      document.getElementById('new-prod-rate').value = '88.5';
      document.getElementById('new-prod-unit').value = 'pkt';
      document.getElementById('new-prod-stock').value = '40';
      document.querySelector('#add-product-form button[type="submit"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows.length, 6);
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][1], 'E2E GREEN TEA');
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][2], 88.5);
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][4], 40);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[6][0], 'TOTAL');

    await cdp.eval(`document.querySelector('button[onclick="openAddProductModal()"]').click()`);
    await cdp.eval(`(() => {
      document.getElementById('new-prod-name').value = 'ZERO STOCK TEST';
      document.getElementById('new-prod-cat').value = 'Other';
      document.getElementById('new-prod-rate').value = '15';
      document.getElementById('new-prod-unit').value = 'pkt';
      document.getElementById('new-prod-stock').value = '0';
      document.querySelector('#add-product-form button[type="submit"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[6][1], 'ZERO STOCK TEST');
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[6][4], 0);
    passLog('E2E-01', 'Add Product (standard + 0-stock) & accessible dialog attributes');

    // E2E-02: Edit Rate & Stock + filter persistence + reload
    await cdp.eval(`(() => {
      document.getElementById('product-search-input').value = 'E2E GREEN';
      document.getElementById('product-search-input').dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.strictEqual(await cdp.eval(`document.querySelectorAll('#products-catalog-table tbody tr').length`), 1);
    await cdp.eval(`document.querySelector('#products-catalog-table tbody button').click()`);
    await cdp.eval(`(() => {
      document.getElementById('edit-prod-rate').value = '95.25';
      document.getElementById('edit-prod-stock').value = '60';
      document.querySelector('#edit-price-form button[type="submit"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][2], 95.25);
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][4], 60);

    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();
    const afterReloadProd = await cdp.eval(`state.products.find(p => p.name === 'E2E GREEN TEA')`);
    assert.strictEqual(afterReloadProd.rate, 95.25);
    assert.strictEqual(afterReloadProd.stock, 60);
    passLog('E2E-02', 'Edit Rate & Stock persists to sheet and survives Page.reload');

    // E2E-03: Add & Adjust in #daily-goods
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.getElementById('wh-take-qty-' + green.id).value = '10';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + green.id + '\\')"]').click();
    })()`);
    await waitOnline();
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      document.getElementById('wh-take-qty-' + boost.id).value = '5';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + boost.id + '\\')"]').click();
    })()`);
    await waitOnline();
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.querySelector('button[onclick="adjustDailyGoodQty(\\'' + green.id + '\\', 11)"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][4], 49);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][3], 11);
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[1][4], 45);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][3], 5);
    passLog('E2E-03', 'Daily Goods add & adjust conserve warehouse stock');

    // E2E-04: POS Filtering & Multi-Item Billing
    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    assert.strictEqual(await cdp.eval(`document.querySelectorAll('#pos-product-grid > button').length`), 2);
    const posGridText = await cdp.eval(`document.getElementById('pos-product-grid').innerText`);
    assert.ok(posGridText.includes('E2E GREEN TEA') && posGridText.includes('200GM BOOST(B)'));
    assert.ok(!posGridText.includes('3ROSE') && !posGridText.includes('COLD COFFEE'));

    await cdp.eval(`(() => {
      const sel = document.getElementById('pos-shop-select');
      const shopOpt = Array.from(sel.options).find(o => o.value);
      sel.value = shopOpt.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      addToCart(boost.id);
      updateCartQty(boost.id, 2);
      addToCart(green.id);
      updateCartQty(green.id, 3);
      document.getElementById('pos-amount-paid').value = '500';
      document.querySelector('input[name="pos-payment-mode"][value="UPI"]').checked = true;
      completeSale('save');
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[1][4], 45);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][4], 2);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][5], 3);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][6], 300);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][4], 3);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][6], 285.75);
    passLog('E2E-04', 'POS taken-only filter & multi-item UPI bill with zero double deduction');

    // E2E-05: 12-Col Sales Log UI + 13-Col Sheet Migration (separate Total vs Net Payable)
    await cdp.eval(`document.querySelector('[data-nav-tab="sales-log"]').click()`);
    const slHeaders = await cdp.eval(`Array.from(document.querySelectorAll('#sales-log-table thead th')).map(th => th.innerText.trim())`);
    assert.strictEqual(slHeaders.length, 12);
    assert.ok(slHeaders.includes('Total (₹)') && slHeaders.includes('Net Payable (₹)'));
    const slSheet = sheetsMap['SALES LOG']._rows;
    assert.strictEqual(slSheet[0].length, 13);
    assert.strictEqual(slSheet[0][12], 'Net Payable');
    assert.strictEqual(slSheet.length, 4);
    assert.strictEqual(slSheet[2][6], 3);
    assert.strictEqual(slSheet[3][6], 8);
    passLog('E2E-05', '12-col Sales Log UI + 13-col Sheet migration (separate Net Payable)');

    // E2E-06: Return Unsold Item + Clear & Make Fresh Cancel/Confirm + Save & Sync
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      document.querySelector('button[onclick="removeDailyGood(\\'' + boost.id + '\\')"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[1][4], 48);

    await cdp.eval(`document.querySelector('button[onclick="openClearDailyGoodsDialog()"]').click()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('clear-daily-goods-dialog').open`), true);
    await cdp.eval(`document.querySelector('#clear-daily-goods-dialog button[value="cancel"]').click()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('clear-daily-goods-dialog').open`), false);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][3], 11);

    await cdp.eval(`document.querySelector('button[onclick="openClearDailyGoodsDialog()"]').click()`);
    await cdp.eval(`document.querySelector('#clear-daily-goods-dialog button[value="confirm"]').click()`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][4], 57);
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][3], 0);

    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + green.id + '\\')"]').click();
    })()`);
    await waitOnline();
    await cdp.eval(`document.querySelector('button[onclick="saveDailyGoodsSheet()"]').click()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][4], 0);
    passLog('E2E-06', 'Return Unsold + Clear & Make Fresh Cancel/Confirm + Save & Sync');

    // E2E-08: Blank Daily Taken input guard & decrement to 0
    await cdp.eval(`adjustDailyGoodQty(state.products.find(p => p.name === 'E2E GREEN TEA').id, '')`);
    assert.strictEqual(await cdp.eval(`state.dailyTaken.find(d => d.productName === 'E2E GREEN TEA').taken`), 1);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.querySelector('button[onclick="adjustDailyGoodQty(\\'' + green.id + '\\', 0)"]').click();
    })()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[5][3], 0);
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[5][4], 57);
    passLog('E2E-08', 'Blank quantity guard & decrement to 0 returns stock');

    // E2E-09: Empty POS CTA -> Shops -> Bill carries previousBalance across reload
    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    assert.ok((await cdp.eval(`document.getElementById('pos-product-grid').innerText`)).includes('Open Daily Goods'));
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      document.getElementById('wh-take-qty-' + boost.id).value = '3';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + boost.id + '\\')"]').click();
    })()`);
    await waitOnline();
    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`startSaleForShop('SHP-002')`);
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      addToCart(boost.id);
      document.getElementById('pos-amount-paid').value = '100';
      completeSale('save');
    })()`);
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), 50);

    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), 50);
    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`startSaleForShop('SHP-002')`);
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      addToCart(boost.id);
      document.getElementById('pos-amount-paid').value = '200';
      completeSale('save');
    })()`);
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), 0);
    passLog('E2E-09', 'Previous balance persists across reload & settles cleanly');

    // E2E-10: Multi-day 5000/3000 -> 2000 due -> next bill pay less -> Collect 1500 -> 500 -> Ledger -> Clear
    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`openCollectPaymentModal('SHP-001')`);
    await cdp.eval(`document.querySelector('#collect-payment-form button[type="submit"]').click()`);
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-nav-tab="products"]').click()`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      openEditPriceModal(green.id);
      document.getElementById('edit-prod-rate').value = '500';
      document.getElementById('edit-prod-stock').value = '40';
      document.querySelector('#edit-price-form button[type="submit"]').click();
    })()`);
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.getElementById('wh-take-qty-' + green.id).value = '20';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + green.id + '\\')"]').click();
    })()`);
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    await cdp.eval(`onSelectPOSShop('SHP-002')`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      updateCartQty(green.id, 10);
      document.getElementById('pos-amount-paid').value = '3000';
      updateChangeCalculation();
    })()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('pos-remaining-bal-text').innerText.trim()`), '₹2,000.00');
    await cdp.eval(`completeSale('print')`);
    await waitOnline();
    const recText = await cdp.eval(`document.getElementById('printable-receipt').innerText`);
    assert.ok(recText.includes('5,000.00') && recText.includes('3,000.00') && recText.includes('2,000.00'));
    await cdp.eval(`closeModal()`);

    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`toggleShopsDueFilter()`);
    assert.strictEqual(await cdp.eval(`document.querySelectorAll('#shops-directory-table tbody tr').length`), 1);
    await cdp.eval(`toggleShopsDueFilter()`);

    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();
    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    await cdp.eval(`onSelectPOSShop('SHP-002')`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      updateCartQty(green.id, 2);
      document.getElementById('pos-amount-paid').value = '500';
      updateChangeCalculation();
    })()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('pos-remaining-bal-text').innerText.trim()`), '₹2,500.00');
    await cdp.eval(`completeSale('save')`);
    await waitOnline();
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], 2500);

    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`openCollectPaymentModal('SHP-002')`);
    await cdp.eval(`(() => {
      document.getElementById('payment-amount').value = '1500';
      document.getElementById('payment-amount').dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok((await cdp.eval(`document.getElementById('payment-due-preview-text').innerText`)).includes('1,000.00 Still Due'));
    await cdp.eval(`document.querySelector('#collect-payment-form button[type="submit"]').click()`);
    await waitOnline();

    await cdp.eval(`openCollectPaymentModal('SHP-002')`);
    await cdp.eval(`(() => {
      document.getElementById('payment-amount').value = '500';
      document.getElementById('payment-amount').dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.ok((await cdp.eval(`document.getElementById('payment-due-preview-text').innerText`)).includes('500.00 Still Due'));
    await cdp.eval(`document.querySelector('#collect-payment-form button[type="submit"]').click()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], 500);

    await cdp.eval(`openShopLedger('SHP-002')`);
    const ledgerText = await cdp.eval(`document.getElementById('modal-container').innerText`);
    assert.ok(ledgerText.includes('Past Delivery Bills (4)') && ledgerText.includes('Due Payments Collected (2)'));
    await cdp.eval(`closeModal()`);

    await cdp.eval(`openCollectPaymentModal('SHP-002')`);
    await cdp.eval(`document.querySelector('#collect-payment-form button[onclick*="setPaymentQuickAmount"]').click()`);
    await cdp.eval(`document.querySelector('#collect-payment-form button[type="submit"]').click()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], 0);

    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`document.querySelector('button[onclick="openClearDailyGoodsDialog()"]').click()`);
    await cdp.eval(`document.querySelector('#clear-daily-goods-dialog button[value="confirm"]').click()`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();
    passLog('E2E-10', 'Multi-day billing, partial collection, ledger history & full clearance');

    // E2E-07 (incl QA-UI-01 & QA-UI-02): Mobile 375x812 + 360x780 Responsive, Overflow across ALL 8 views & Suppliers access
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`document.querySelector('[data-mobile-tab="sales-log"]').click()`);
    await new Promise(r => setTimeout(r, 150));
    const mobileMetrics = await cdp.eval(`(() => ({
      theadDisplay: getComputedStyle(document.querySelector('#sales-log-table thead')).display,
      docOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
      innerWidth: window.innerWidth,
      tabs: Array.from(document.querySelectorAll('[data-mobile-tab]')).map(el => {
        const r = el.getBoundingClientRect();
        return { tab: el.getAttribute('data-mobile-tab'), left: r.left, right: r.right, width: r.width, height: r.height };
      })
    }))()`);
    assert.strictEqual(mobileMetrics.theadDisplay, 'none');
    assert.strictEqual(mobileMetrics.docOverflow, true);
    assert.strictEqual(mobileMetrics.tabs.length, 7);
    mobileMetrics.tabs.forEach(t => {
      assert.ok(t.left >= -1 && t.right <= mobileMetrics.innerWidth + 1, `Tab ${t.tab} clipped`);
      assert.ok(t.width >= 44 && t.height >= 44, `Tab ${t.tab} smaller than 44px`);
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`switchTab('overview')`);
    await new Promise(r => setTimeout(r, 120));
    const suppliersReachableMobile = await cdp.eval(`Array.from(document.querySelectorAll('a,button')).some(el => /suppliers/i.test(el.getAttribute('onclick') || el.getAttribute('href') || '') && el.offsetParent !== null)`);
    assert.strictEqual(suppliersReachableMobile, true, 'QA-UI-01: Suppliers accessible from 360px mobile UI');

    for (const tab of ['overview', 'daily-goods', 'pos', 'sales-log', 'products', 'shops', 'suppliers', 'settings']) {
      await cdp.eval(`switchTab('${tab}')`);
      await new Promise(r => setTimeout(r, 100));
      const ov = await cdp.eval(`({ sw: document.documentElement.scrollWidth, iw: window.innerWidth })`);
      assert.ok(ov.sw <= ov.iw + 2, `QA-UI-02: Horizontal overflow on mobile tab ${tab} (${ov.sw} > ${ov.iw})`);
    }
    passLog('E2E-07', 'Mobile 375px & 360px zero overflow across all 8 views + Suppliers mobile access + 44px touch tabs');

    // E2E-11: Multi-Device Laptop <-> Mobile Sync Parity
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.getElementById('wh-take-qty-' + green.id).value = '10';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + green.id + '\\')"]').click();
    })()`);
    await waitOnline();
    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    await cdp.eval(`onSelectPOSShop('SHP-002')`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      updateCartQty(green.id, 4);
      document.getElementById('pos-amount-paid').value = '1200';
      completeSale('save');
    })()`);
    await waitOnline();

    const laptopSnapshot = await cdp.eval(`localStorage.getItem('mohan_traders_store_v1')`);
    await cdp.eval(`document.querySelector('[data-nav-tab="overview"]').click()`);
    const laptopOverviewText = await cdp.eval(`document.getElementById('main-content').innerText`);
    const latestLaptopBillId = await cdp.eval(`state.sales[state.sales.length - 1].id`);
    assert.ok(laptopOverviewText.includes('800.00'));

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`localStorage.clear()`);
    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-mobile-tab="overview"]').click()`);
    const mobileOverviewText = await cdp.eval(`document.getElementById('main-content').innerText`);
    assert.strictEqual(extractCardVal(mobileOverviewText, "TODAY'S SALES"), extractCardVal(laptopOverviewText, "TODAY'S SALES"));
    assert.strictEqual(extractCardVal(mobileOverviewText, 'CASH COLLECTED'), extractCardVal(laptopOverviewText, 'CASH COLLECTED'));
    assert.strictEqual(extractCardVal(mobileOverviewText, 'TOTAL CUSTOMER DUES'), extractCardVal(laptopOverviewText, 'TOTAL CUSTOMER DUES'));

    await cdp.eval(`viewReceipt('${latestLaptopBillId}')`);
    const mobileRecText = await cdp.eval(`document.getElementById('printable-receipt').innerText`);
    assert.ok(mobileRecText.includes('2,000.00'));
    assert.ok(mobileRecText.includes('9092941154'));
    assert.ok(!mobileRecText.includes('9677353982'));
    await cdp.eval(`closeModal()`);

    await cdp.eval(`document.querySelector('[data-mobile-tab="shops"]').click()`);
    await cdp.eval(`openCollectPaymentModal('SHP-002')`);
    await cdp.eval(`document.querySelector('#collect-payment-form button[type="submit"]').click()`);
    await waitOnline();
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], 0);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.eval(`localStorage.setItem('mohan_traders_store_v1', ${JSON.stringify(laptopSnapshot)})`);
    await cdp.send('Page.reload');
    await waitStateReady();
    await cdp.eval(`autoSyncFromSheet(false)`);
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), 0);
    await cdp.eval(`document.querySelector('[data-nav-tab="overview"]').click()`);
    assert.strictEqual(extractCardVal(await cdp.eval(`document.getElementById('main-content').innerText`), 'TOTAL CUSTOMER DUES'), '₹0.00');
    passLog('E2E-11', 'Laptop <-> 360px Mobile Sync Parity & Receipt Phone Verification');

    // E2E-12 + E2E-17 (R2-01): Direct Google Sheet Edits & Row Deletion (SALES LOG + PAYMENTS LOG) Sync to Web App
    sheetsMap['SHOPS']._rows[2][4] = 432.5;
    sheetsMap['SHOPS']._rows[2][3] = '9111222333';
    sheetsMap['PRODUCT RATE']._rows[1][2] = 175;
    sheetsMap['PRODUCT RATE']._rows[1][4] = 77;
    sheetsMap['DAILY TAKEN']._rows[1][3] = 9;
    const logCountBefore = sheetsMap['SALES LOG']._rows.length;
    sheetsMap['SALES LOG']._rows.pop();
    assert.strictEqual(sheetsMap['SALES LOG']._rows.length, logCountBefore - 1);

    // Record initial synced PAYMENTS LOG count in SHP-002 ledger before deleting the newest payment row in Google Sheet
    await cdp.eval(`openShopLedger('SHP-002')`);
    const payCountBefore = await cdp.eval(`state.payments.filter(p => p.shopName === 'ANNAPOORNA TEA').length`);
    assert.ok(payCountBefore >= 1);
    await cdp.eval(`closeModal()`);
    sheetsMap['PAYMENTS LOG']._rows.pop();

    await cdp.eval(`autoSyncFromSheet(true, { forceFresh: true })`);
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), 432.5);
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').phone`), '9111222333');
    assert.strictEqual(await cdp.eval(`state.products.find(p => p.name === '200GM BOOST(B)').rate`), 175);
    assert.strictEqual(await cdp.eval(`state.products.find(p => p.name === '200GM BOOST(B)').stock`), 77);
    assert.strictEqual(await cdp.eval(`state.dailyTaken.find(d => d.productName === '200GM BOOST(B)').taken`), 9);
    const payCountAfter = await cdp.eval(`state.payments.filter(p => p.shopName === 'ANNAPOORNA TEA').length`);
    assert.strictEqual(payCountAfter, payCountBefore - 1, 'R2-01: Deleted PAYMENTS LOG row pruned in browser UI after sync');
    assert.strictEqual(extractCardVal(await cdp.eval(`document.getElementById('main-content').innerText`), 'TOTAL CUSTOMER DUES'), '₹0.00', 'Manual old balance edit does not inflate today-only Dashboard dues');
    await cdp.eval(`switchTab('shops')`);
    assert.ok((await cdp.eval(`document.getElementById('main-content').innerText`)).includes('₹432.50'), 'Shops directory reflects manual Sheet ledger balance ₹432.50');

    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`document.querySelector('button[onclick="openClearDailyGoodsDialog()"]').click()`);
    await cdp.eval(`document.querySelector('#clear-daily-goods-dialog button[value="confirm"]').click()`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();
    passLog('E2E-12/17', 'Direct Google Sheet edits & deleted SALES LOG / PAYMENTS LOG rows sync & prune cleanly');

    // E2E-13 (incl QA-UI-03 & R2-02): Same-Name Shop Isolation + Cross-Route Shop Selection Reset
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      document.getElementById('wh-take-qty-' + green.id).value = '10';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + green.id + '\\')"]').click();
    })()`);
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    const addDupShop = async (area, landmark) => {
      await cdp.eval(`openAddShopModal()`);
      await cdp.eval(`(() => {
        document.getElementById('new-shop-name').value = 'SIVA TEA';
        document.getElementById('new-shop-area').value = ${JSON.stringify(area)};
        document.getElementById('new-shop-landmark').value = ${JSON.stringify(landmark)};
        document.querySelector('#add-shop-form button[type="submit"]').click();
      })()`);
      await waitOnline();
    };
    await addDupShop('Tollgate', 'Bus Stand');
    await addDupShop('Tollgate', 'Railway Gate');
    await addDupShop('Samayapuram', 'Temple Road');

    const sivaSheetRows = sheetsMap['SHOPS']._rows.filter(r => r[1] === 'SIVA TEA');
    assert.strictEqual(sivaSheetRows.length, 3);
    assert.strictEqual(sivaSheetRows[0][6], 'SIVA-TEA__TOLLGATE__BUS-STAND');
    assert.strictEqual(sivaSheetRows[1][6], 'SIVA-TEA__TOLLGATE__RAILWAY-GATE');
    assert.strictEqual(sivaSheetRows[2][6], 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');

    await cdp.eval(`(() => {
      const samShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');
      startSaleForShop(samShop.id);
    })()`);
    const posSivaOptions = await cdp.eval(`Array.from(document.querySelectorAll('#pos-shop-select option')).filter(o => o.textContent.includes('SIVA TEA')).map(o => o.textContent.trim())`);
    assert.strictEqual(posSivaOptions.length, 3, 'QA-UI-03: POS dropdown distinguishes all 3 SIVA TEA shops');
    assert.strictEqual(new Set(posSivaOptions).size, 3);

    // R2-02: Switch POS route from All/Samayapuram -> Tollgate -> verify previously selected Samayapuram shop clears
    await cdp.eval(`setPOSRoute('Tollgate')`);
    assert.strictEqual(await cdp.eval(`state.currentShopId`), '', 'R2-02: Switching to Tollgate cleared Samayapuram shop');

    // Bill Samayapuram Temple Road -> 1000 / paid 400 -> 600 due
    await cdp.eval(`setPOSRoute('All')`);
    await cdp.eval(`(() => {
      const samShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');
      onSelectPOSShop(samShop.id);
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      updateCartQty(green.id, 2);
      document.getElementById('pos-amount-paid').value = '400';
      completeSale('save');
    })()`);
    await waitOnline();

    // Bill Tollgate Railway Gate -> 500 / paid 250 -> 250 due
    await cdp.eval(`(() => {
      const railShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__TOLLGATE__RAILWAY-GATE');
      onSelectPOSShop(railShop.id);
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      document.getElementById('pos-amount-paid').value = '250';
      completeSale('save');
    })()`);
    await waitOnline();

    // Collect 200 on Samayapuram -> leaves 400
    await cdp.eval(`document.querySelector('[data-nav-tab="shops"]').click()`);
    await cdp.eval(`(() => {
      const samShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');
      openCollectPaymentModal(samShop.id);
      document.getElementById('payment-amount').value = '200';
      document.getElementById('payment-amount').dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('#collect-payment-form button[type="submit"]').click();
    })()`);
    await waitOnline();

    // Edit Landmark Bus Stand -> Main Arch
    await cdp.eval(`(() => {
      const busShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__TOLLGATE__BUS-STAND');
      openEditShopModal(busShop.id);
      document.getElementById('edit-shop-landmark').value = 'Main Arch';
      document.querySelector('#edit-shop-form button[type="submit"]').click();
    })()`);
    await waitOnline();

    await cdp.send('Page.reload');
    await waitStateReady();
    await cdp.eval(`autoSyncFromSheet(false)`);
    await waitOnline();

    const finalSivaState = await cdp.eval(`state.shops.filter(s => s.name === 'SIVA TEA').map(s => ({ key: s.shopKey, bal: s.previousBalance }))`);
    assert.strictEqual(finalSivaState.find(x => x.key === 'SIVA-TEA__TOLLGATE__MAIN-ARCH').bal, 0);
    assert.strictEqual(finalSivaState.find(x => x.key === 'SIVA-TEA__TOLLGATE__RAILWAY-GATE').bal, 250);
    assert.strictEqual(finalSivaState.find(x => x.key === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD').bal, 400);
    passLog('E2E-13/16', 'Duplicate SIVA TEA isolation, landmark cascade & cross-route shop reset');

    // E2E-14 (QA-UI-05): Credit Mode Auto-Zero & Interrupted Mobile POS Draft Survival Across Reload
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`(() => {
      switchTab('pos');
      setPOSRoute('Samayapuram');
      const samShop = state.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');
      onSelectPOSShop(samShop.id);
      const green = state.products.find(p => p.name === 'E2E GREEN TEA');
      addToCart(green.id);
      updateCartQty(green.id, 2);
      document.querySelector('input[name="pos-payment-mode"][value="Credit"]').click();
    })()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('pos-amount-paid').value`), '0');
    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();
    const afterMobileReload = await cdp.eval(`({
      tab: state.currentTab,
      route: state.activeRoute,
      shopKey: state.currentShopKey,
      cartQty: state.cart[0] ? state.cart[0].qty : 0,
      mode: state.posPaymentMode,
      paidVal: document.getElementById('pos-amount-paid') ? document.getElementById('pos-amount-paid').value : ''
    })`);
    assert.strictEqual(afterMobileReload.tab, 'pos');
    assert.strictEqual(afterMobileReload.route, 'Samayapuram');
    assert.strictEqual(afterMobileReload.shopKey, 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD');
    assert.strictEqual(afterMobileReload.cartQty, 2);
    assert.strictEqual(afterMobileReload.mode, 'Credit');
    assert.strictEqual(afterMobileReload.paidVal, '0');
    await cdp.eval(`clearCart()`);
    passLog('E2E-14', 'Mobile POS Credit auto-zero + interrupted cart/route/shop session survives reload');

    // E2E-15 (QA-UI-06 + R2-06): Escape Closes Dialogs & Modals + Modal ARIA Dialog Check
    await cdp.eval(`openFreshListDialog()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('fresh-list-dialog').open`), true);
    await cdp.pressKey('Escape', 'Escape', 27);
    assert.strictEqual(await cdp.eval(`document.getElementById('fresh-list-dialog').open`), false);

    await cdp.eval(`openAddShopModal()`);
    assert.strictEqual(await cdp.eval(`document.querySelector('#modal-container [role="dialog"]').getAttribute('aria-modal')`), 'true');
    await cdp.pressKey('Escape', 'Escape', 27);
    assert.strictEqual(await cdp.eval(`document.getElementById('modal-container').innerHTML`), '');
    passLog('E2E-15', 'Escape key & ARIA role="dialog" verified across modal and native dialog');

    // E2E-18: Real-Time Cross-Device Shared Session (Zero Instant Sheet Writes -> Live Mobile Sync -> Batch Sheet Flush)
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    await cdp.eval(`switchTab('settings')`);
    await cdp.eval(`document.getElementById('toggle-shared-session-btn').click()`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.settings.sharedSessionEnabled`), true);

    const sheetRowsBeforeShared = sheetsMap['SALES LOG']._rows.length;
    const sheetStockBeforeShared = sheetsMap['PRODUCT RATE']._rows[1][4];
    const sheetShopBalBeforeShared = sheetsMap['SHOPS']._rows[2][4];

    // Add 3 BOOST in Daily Goods & Bill ANNAPOORNA TEA while Shared Session is ON -> Sheet rows MUST remain untouched!
    await cdp.eval(`document.querySelector('[data-nav-tab="daily-goods"]').click()`);
    await cdp.eval(`(() => {
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      document.getElementById('wh-take-qty-' + boost.id).value = '3';
      document.querySelector('button[onclick="addProductToDailyGoods(\\'' + boost.id + '\\')"]').click();
    })()`);
    await waitOnline();

    await cdp.eval(`document.querySelector('[data-nav-tab="pos"]').click()`);
    await cdp.eval(`(() => {
      onSelectPOSShop('SHP-002');
      const boost = state.products.find(p => p.name === '200GM BOOST(B)');
      addToCart(boost.id);
      updateCartQty(boost.id, 2); // 2 * 175 = 350 (plus prevBalance from earlier step)
      document.getElementById('pos-amount-paid').value = '100';
      completeSale('save');
    })()`);
    await waitOnline();

    // Verify Google Sheets were NOT written instantaneously during Shared Session work!
    assert.strictEqual(sheetsMap['SALES LOG']._rows.length, sheetRowsBeforeShared, 'Shared Session eliminated instant SALES LOG write');
    assert.strictEqual(sheetsMap['PRODUCT RATE']._rows[1][4], sheetStockBeforeShared, 'Shared Session eliminated instant warehouse write');
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], sheetShopBalBeforeShared, 'Shared Session eliminated instant SHOPS balance write');
    assert.ok((await cdp.eval(`state.settings.sharedSessionDirtyCount`)) >= 2, 'Shared session tracks uncommitted ops cleanly');
    const expectedSharedShopBal = await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`);
    const latestSharedBillId = await cdp.eval(`state.sales[state.sales.length - 1].id`);

    // Switch to a brand-new 360px Mobile device joining Shared Session -> receives uncommitted bill & dues immediately!
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await cdp.eval(`localStorage.setItem('mohan_traders_store_v1', JSON.stringify({ settings: { googleSheetUrl: ${JSON.stringify(gasUrl)}, sharedSessionEnabled: true } }))`);
    await cdp.send('Page.reload');
    await waitStateReady();
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.shops.find(s => s.id === 'SHP-002').previousBalance`), expectedSharedShopBal, 'Mobile sees Laptop Shared Session due immediately without Sheet write');
    assert.ok(await cdp.eval(`state.salesLog.some(r => r.id === ${JSON.stringify(latestSharedBillId)})`), 'Mobile receives real-time uncommitted bill via Shared Session');

    // Verify 360px Mobile Receipt + HD Print-Sheet Canvas PDF Generation (₹, zero Rs.) + Non-Downloading WhatsApp Share!
    await cdp.eval(`viewReceipt(${JSON.stringify(latestSharedBillId)})`);
    const mobileReceiptOverflow = await cdp.eval(`document.documentElement.scrollWidth <= window.innerWidth + 2`);
    assert.strictEqual(mobileReceiptOverflow, true, 'Receipt modal + PDF/WhatsApp buttons fit 360px cleanly');
    const pdfCheck = await cdp.eval(`(() => {
      const sale = getMergedBills({ ignoreRecentReset: true }).find(s => s.id === ${JSON.stringify(latestSharedBillId)});
      const pdf = createReceiptPdfFile(sale);
      const text = new TextDecoder('latin1').decode(pdf.bytes);
      const sxMatch = text.match(/startxref\\n(\\d+)\\n%%EOF$/);
      const xrefOffset = sxMatch ? Number(sxMatch[1]) : -1;
      const xrefValid = xrefOffset > 0 && text.slice(xrefOffset, xrefOffset + 4) === 'xref';
      let downloadCount = 0;
      let sharedFileType = '';
      let sharedFileName = '';
      let openedUrl = '';
      const origCreateObj = URL.createObjectURL;
      const origOpen = window.open;
      URL.createObjectURL = () => { downloadCount++; return 'blob:test'; };
      window.open = (u) => { openedUrl = u || ''; };
      navigator.canShare = ({ files }) => Array.isArray(files) && files.length === 1;
      navigator.share = async (d) => { sharedFileType = d.files[0].type; sharedFileName = d.files[0].name; };
      shareViaWhatsApp(sale.id);
      const pdfSharedType = sharedFileType;
      const pdfSharedName = sharedFileName;
      const dlAfterShare = downloadCount;
      // Simulate browser disallowing application/pdf share while allowing image/png print bill share!
      navigator.canShare = (p) => Boolean(p && Array.isArray(p.files) && p.files[0] && p.files[0].type === 'image/png');
      shareViaWhatsApp(sale.id);
      const pngSharedType = sharedFileType;
      const pngSharedName = sharedFileName;
      const dlAfterPngShare = downloadCount;
      // Now simulate desktop without Web Share API -> MUST still NOT auto-download PDF, and opens synced banner!
      navigator.canShare = () => false;
      shareViaWhatsApp(sale.id);
      const dlAfterDesktopWa = downloadCount;
      const hasWaSyncBanner = Boolean(document.getElementById('receipt-wa-sync-banner'));
      const hasCopyImgBtn = Boolean(document.getElementById('receipt-copy-img-btn'));
      // Explicit downloadReceiptPdf DOES download!
      downloadReceiptPdf(sale.id);
      const dlAfterExplicit = downloadCount;
      URL.createObjectURL = origCreateObj;
      window.open = origOpen;
      return {
        startsWithPdf: text.startsWith('%PDF-1.4'),
        endsWithEof: text.endsWith('%%EOF'),
        xrefValid,
        hasCanvasJpeg: text.includes('/Subtype /Image') && text.includes('/Filter /DCTDecode'),
        hasRsPlaceholder: text.includes('Rs.'),
        hasBillId: text.includes(sale.id),
        hasShop: text.includes('ANNAPOORNA TEA'),
        pdfSharedType,
        pdfSharedName,
        pngSharedType,
        pngSharedName,
        dlAfterPngShare,
        hasWaSyncBanner,
        hasCopyImgBtn,
        openedUrl,
        dlAfterShare,
        dlAfterDesktopWa,
        dlAfterExplicit
      };
    })()`);
    assert.strictEqual(pdfCheck.startsWithPdf, true, 'Generated real %PDF-1.4 file in browser');
    assert.strictEqual(pdfCheck.endsWithEof, true);
    assert.strictEqual(pdfCheck.xrefValid, true, 'Byte-exact xref offset holds cleanly with binary JPEG XObject');
    assert.strictEqual(pdfCheck.hasCanvasJpeg, true, 'Browser PDF embeds high-DPI print-sheet Canvas JPEG matching #printable-receipt');
    assert.strictEqual(pdfCheck.hasRsPlaceholder, false, 'PDF uses crisp ₹ symbols and zero "Rs." placeholders');
    assert.strictEqual(pdfCheck.hasBillId, true);
    assert.strictEqual(pdfCheck.hasShop, true);
    assert.strictEqual(pdfCheck.pdfSharedType, 'application/pdf', 'Primary Web Share API sends valid PDF file');
    assert.ok(pdfCheck.pdfSharedName.endsWith('.pdf'));
    assert.strictEqual(pdfCheck.pngSharedType, 'image/png', 'Falls back to sharing Print Receipt PNG when PDF Web Share is disallowed');
    assert.ok(pdfCheck.pngSharedName.endsWith('.png'));
    assert.strictEqual(pdfCheck.dlAfterPngShare, 0);
    assert.strictEqual(pdfCheck.hasWaSyncBanner, true, 'Desktop WA fallback shows synchronized Copy Image & PDF helper banner');
    assert.strictEqual(pdfCheck.hasCopyImgBtn, true);
    assert.strictEqual(pdfCheck.dlAfterShare, 0, 'WhatsApp Web Share does NOT trigger local PDF download');
    assert.strictEqual(pdfCheck.dlAfterDesktopWa, 0, 'Desktop WA fallback opens WhatsApp WITHOUT auto-downloading PDF');
    assert.ok(/(?:wa\.me\/|whatsapp\.com\/send)/.test(pdfCheck.openedUrl) && !decodeURIComponent(pdfCheck.openedUrl).includes('Rs.'), 'Desktop WA link uses ₹ summary');
    assert.strictEqual(pdfCheck.dlAfterExplicit, 1, 'Explicit PDF Bill button downloads cleanly');
    const mobileBannerOverflow = await cdp.eval(`document.documentElement.scrollWidth <= window.innerWidth + 2`);
    assert.strictEqual(mobileBannerOverflow, true, 'Receipt modal with WhatsApp Sync banner fits 360px cleanly');
    await cdp.eval(`closeModal()`);
    passLog('E2E-18/19', 'Real-Time Shared Session cross-device sync (0 instant Sheet writes) + Print-matched %PDF-1.4 & WhatsApp File Share');

    // E2E-20: Atomic Batch Flush to Google Sheet + Disabling Shared Session cleanly restores Direct Mode
    await cdp.eval(`switchTab('settings')`);
    await cdp.eval(`document.getElementById('flush-shared-session-btn').click()`);
    await new Promise(r => setTimeout(r, 300));
    await waitOnline();
    assert.strictEqual(await cdp.eval(`state.settings.sharedSessionDirtyCount`), 0);
    assert.strictEqual(sheetsMap['SHOPS']._rows[2][4], expectedSharedShopBal, 'FLUSH_SESSION_TO_SHEET persisted shop balance to Google Sheet');
    assert.ok(sheetsMap['SALES LOG']._rows.some(r => r[1] === latestSharedBillId), 'FLUSH_SESSION_TO_SHEET wrote bill row to SALES LOG');
    await cdp.eval(`document.getElementById('toggle-shared-session-btn').click()`);
    await new Promise(r => setTimeout(r, 250));
    assert.strictEqual(await cdp.eval(`state.settings.sharedSessionEnabled`), false);
    passLog('E2E-20', 'Atomic Session Flush to Google Sheets + Clean Return to Direct Mode');

    // E2E-21: Familiar Shops Table, Hidden Shop IDs, Instant In-Place Filtering & Inline Cart Reflection
    await cdp.eval(`state.activeRoute = 'All'; switchTab('shops');`);
    await new Promise(r => setTimeout(r, 150));
    const shopsMobileCheck = await cdp.eval(`(() => {
      const text = document.getElementById('main-content').innerText;
      const thead = document.querySelector('#shops-directory-table thead');
      const inputEl = document.getElementById('shops-search-input');
      inputEl.focus();
      filterShopsDirectory('SIVA');
      const sameInput = document.getElementById('shops-search-input') === inputEl;
      const tbodyRows = document.querySelectorAll('#shops-table-body tr').length;
      filterShopsDirectory('');
      return {
        hasRawKey: text.includes('SIVA-TEA__'),
        theadDisplay: thead ? getComputedStyle(thead).display : 'missing',
        overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
        sameInput,
        filteredCount: tbodyRows
      };
    })()`);
    assert.strictEqual(shopsMobileCheck.hasRawKey, false, 'Shops Directory hides raw SIVA-TEA__ key');
    assert.strictEqual(shopsMobileCheck.theadDisplay, 'table-header-group', 'Shops Directory preserves familiar compact table layout on mobile');
    assert.strictEqual(shopsMobileCheck.overflow, false, 'Shops directory has zero page horizontal overflow at 360px');
    assert.strictEqual(shopsMobileCheck.sameInput, true, 'Typing in Shops search updates rows in-place without recreating search input');
    assert.ok(shopsMobileCheck.filteredCount >= 1 && shopsMobileCheck.filteredCount <= 10, 'Shops in-place filter narrows matching rows');

    await cdp.eval(`openDueRemindersModal()`);
    await new Promise(r => setTimeout(r, 120));
    const remCheck = await cdp.eval(`(() => {
      const m = document.getElementById('modal-container').innerText;
      return { hasHeader: m.includes('Free WhatsApp Due Reminders'), hasRawKey: m.includes('SIVA-TEA__') };
    })()`);
    assert.strictEqual(remCheck.hasHeader, true, 'Due Reminders modal renders');
    assert.strictEqual(remCheck.hasRawKey, false, 'Due Reminders modal hides raw SIVA-TEA__ key');
    await cdp.eval(`closeModal()`);

    await cdp.eval(`switchTab('daily-goods')`);
    await cdp.eval(`(() => {
      const p = state.products.find(x => Number(x.stock) >= 5);
      if (p) {
        const inp = document.getElementById('wh-take-qty-' + p.id);
        const btn = document.querySelector('button[onclick="addProductToDailyGoods(\\'' + p.id + '\\')"]');
        if (inp && btn) { inp.value = '5'; btn.click(); }
      }
    })()`);
    await new Promise(r => setTimeout(r, 150));

    await cdp.eval(`switchTab('pos')`);
    await new Promise(r => setTimeout(r, 150));
    const posUiCheck = await cdp.eval(`(() => {
      const samShop = state.shops.find(s => s.name === 'SIVA TEA' && s.area === 'Samayapuram') || state.shops.find(s => s.name === 'SIVA TEA');
      if (samShop) onSelectPOSShop(samShop.id);
      const shopSearchBefore = document.getElementById('pos-shop-search');
      const shopSelectBefore = document.getElementById('pos-shop-select');
      const buyable = getBuyableDailyProducts().find(p => p.remainingBeforeCart >= 3) || getBuyableDailyProducts()[0];
      if (buyable) {
        addToCart(buyable.id);
        const qtyInput = document.querySelector('#pos-checkout-card input[type="number"][inputmode="numeric"]');
        if (qtyInput) {
          qtyInput.value = '3';
          qtyInput.dispatchEvent(new Event('change'));
        }
      }
      const cartPreservedShopNode = document.getElementById('pos-shop-select') === shopSelectBefore;
      const q = (samShop && samShop.landmark) ? samShop.landmark : 'SIVA TEA';
      filterPOSShops(q);
      const filterPreservedInputNode = document.getElementById('pos-shop-search') === shopSearchBefore;
      const posText = document.getElementById('main-content').innerText;
      const sel = document.getElementById('pos-shop-select');
      const optTexts = sel ? Array.from(sel.options).map(o => o.text) : [];
      return {
        hasRawKey: posText.includes('SIVA-TEA__'),
        anyOptHasRawKey: optTexts.some(t => t.includes('SIVA-TEA__')),
        hasSamOption: samShop ? optTexts.some(t => t.includes(samShop.name) && (!samShop.landmark || t.includes(samShop.landmark))) : true,
        hasMobileBar: !!document.getElementById('pos-mobile-bar'),
        cartQty: state.cart[0] ? state.cart[0].qty : 0,
        cartPreservedShopNode,
        filterPreservedInputNode
      };
    })()`);
    assert.strictEqual(posUiCheck.hasRawKey, false, 'POS view hides raw SIVA-TEA__ key');
    assert.strictEqual(posUiCheck.anyOptHasRawKey, false, 'POS shop dropdown options hide raw SIVA-TEA__ key');
    assert.strictEqual(posUiCheck.hasSamOption, true, 'POS quick shop filter locates SIVA TEA branch');
    assert.strictEqual(posUiCheck.hasMobileBar, false, 'Familiar POS layout avoids unplanned floating bottom bar');
    assert.strictEqual(posUiCheck.cartQty, 3, 'Inline numeric cart quantity input updates cart accurately');
    assert.strictEqual(posUiCheck.cartPreservedShopNode, true, 'Cart qty updates in-place without rebuilding shop selector');
    assert.strictEqual(posUiCheck.filterPreservedInputNode, true, 'POS shop filter updates dropdown in-place without resetting input');
    passLog('E2E-21', 'Familiar Shops Table + Hidden Shop IDs + Instant In-Place Filtering & Cart Updates');

    // E2E-22: Two same-day purchases on one shop with previous due never over-count Dashboard TODAY'S SALES or Sales Log Total
    await cdp.eval(`(() => {
      state.activeRoute = 'All';
      const boost = state.products.find(x => x.name === '200GM BOOST(B)');
      if (boost) {
        addProductToDailyGoods(boost.id, 10);
      }
    })()`);
    await waitOnline();
    // Set SHP-002 starting balance to 100 in both local state and mock SHOPS sheet for exact deterministic accounting check
    sheetsMap['SHOPS']._rows[2][4] = 100;
    const e22Info = await cdp.eval(`(() => {
      const shop = state.shops.find(x => x.id === 'SHP-002');
      if (shop) shop.previousBalance = 100;
      const boost = state.products.find(x => x.name === '200GM BOOST(B)');
      const rate = boost ? Number(boost.rate) : 100;
      const prevSalesBefore = getMergedBills().filter(s => isSameCalendarDay(s.date, getSyncedNow())).reduce((a, s) => a + getBillProductSales(s), 0);
      switchTab('pos');
      onSelectPOSShop('SHP-002');
      clearCart();
      addToCart(boost.id);
      updateCartQty(boost.id, 2); // Bill 1 products = 2 * rate, net = 2*rate + 100
      document.getElementById('pos-amount-paid').value = '150';
      completeSale('save');
      return { rate, prevSalesBefore };
    })()`);
    await waitOnline();
    await cdp.eval(`(() => {
      const boost = state.products.find(x => x.name === '200GM BOOST(B)');
      clearCart();
      addToCart(boost.id);
      updateCartQty(boost.id, 3); // Bill 2 products = 3 * rate, net = 3*rate + rem1
      document.getElementById('pos-amount-paid').value = '200';
      completeSale('save');
      switchTab('overview');
    })()`);
    await waitOnline();
    const afterTwoBills = await cdp.eval(`(() => {
      const ov = document.getElementById('main-content').innerText;
      const bills = getMergedBills().filter(s => isSameCalendarDay(s.date, getSyncedNow()));
      const prodSum = bills.reduce((a, s) => a + getBillProductSales(s), 0);
      const bHeaders = Array.from(document.querySelectorAll('#home-bills-table thead th')).map(th => th.innerText.trim());
      return { ov, prodSum, bHeaders };
    })()`);
    const expectedAddedSales = roundMoneyDiff(e22Info.rate * 5);
    const expectedNet1 = roundMoneyDiff(e22Info.rate * 2 + 100);
    const expectedNet2 = roundMoneyDiff(e22Info.rate * 3 + Math.max(0, expectedNet1 - 150));
    assert.strictEqual(roundMoneyDiff(afterTwoBills.prodSum - e22Info.prevSalesBefore), expectedAddedSales, 'Two same-day purchases add pure product total without carried-due over-counting');
    assert.ok(afterTwoBills.bHeaders.includes('Total (₹)') && afterTwoBills.bHeaders.includes('Net Payable (₹)'), 'Home Bills displays separate Total vs Net Payable columns');
    await cdp.eval(`switchTab('sales-log')`);
    const slE22Text = await cdp.eval(`document.getElementById('main-content').innerText`);
    const fmt = v => v.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    assert.ok(slE22Text.includes(fmt(expectedNet1)) && slE22Text.includes(fmt(expectedNet2)), 'Sales Log preserves per-bill Net Payable alongside pure product Total');
    assert.strictEqual(sheetsMap['SALES LOG']._rows[sheetsMap['SALES LOG']._rows.length - 1][12], expectedNet2, 'Sheet Col M stores exact Bill 2 Net Payable');
    assert.strictEqual(sheetsMap['SALES LOG']._rows[sheetsMap['SALES LOG']._rows.length - 1][7], roundMoneyDiff(e22Info.rate * 3), 'Sheet Col H Total stores only pure Bill 2 product amount');
    passLog('E2E-22', 'Zero multi-bill previous-due over-counting + separate Net Payable columns verified in Chromium');

    // E2E-23: Dashboard Total Customer Dues excludes untouched historical balances (e.g. ₹1,094.05) and reflects today's unpaid due only
    await cdp.eval(`(() => {
      const sh1 = state.shops.find(s => s.id === 'SHP-001');
      if (sh1) sh1.previousBalance = 1094.05;
      switchTab('overview');
    })()`);
    const e23DashDue = extractCardVal(await cdp.eval(`document.getElementById('main-content').innerText`), 'TOTAL CUSTOMER DUES');
    assert.ok(!e23DashDue.includes('1,094.05'), 'Dashboard Total Customer Dues ignores untouched historical balance ₹1,094.05');
    await cdp.eval(`switchTab('shops')`);
    const e23ShopsText = await cdp.eval(`document.getElementById('main-content').innerText`);
    assert.ok(e23ShopsText.includes('1,094.05'), 'Shops Directory still reports full historical ledger balance');
    passLog('E2E-23', 'Dashboard Total Customer Dues shows today outstanding amount only (excludes old balances)');

    // E2E-24: Cross-Device Sync: Phone 1 Direct purchase + skewed Sheet date immediately reflects on Phone 2 Dashboard (Direct & Shared)
    const preE24Sales = await cdp.eval(`getMergedBills().filter(s => isDashboardTodayDate(s.date, getSyncedNow())).reduce((a, s) => a + getBillProductSales(s), 0)`);
    // Enable Shared Session on Phone 2 at seq=N, while Phone 1 writes a Direct bill + skewed clock bill straight to Sheet!
    await cdp.eval(`switchTab('settings')`);
    await cdp.eval(`document.getElementById('toggle-shared-session-btn').click()`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();

    const p1Res = await fetch(gasUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-CROSS-P1',
          date: new Date(Date.now() + 13 * 3600 * 1000).toISOString(),
          shopName: 'ANNAPOORNA TEA',
          area: 'Samayapuram',
          shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
          previousBalance: 0,
          subtotal: 300,
          totalAmount: 300,
          amountPaid: 100,
          remainingBalance: 200,
          paymentMode: 'Cash',
          items: [{ name: '200GM BOOST(B)', qty: 3, rate: 100 }]
        }
      })
    }).then(r => r.json());
    assert.strictEqual(p1Res.status, 'success');

    // Phone 2 switches to Dashboard & syncs while in Shared Session mode -> MUST pick up Phone 1's Direct purchase!
    await cdp.eval(`switchTab('overview'); autoSyncFromSheet(true);`);
    await new Promise(r => setTimeout(r, 250));
    await waitOnline();
    const postE24Sales = await cdp.eval(`getMergedBills().filter(s => isDashboardTodayDate(s.date, getSyncedNow())).reduce((a, s) => a + getBillProductSales(s), 0)`);
    assert.strictEqual(roundMoneyDiff(postE24Sales - preE24Sales), 300, 'Phone 2 Dashboard in Shared mode reflects Phone 1 Direct purchase');
    await cdp.eval(`switchTab('settings'); document.getElementById('toggle-shared-session-btn').click();`);
    await new Promise(r => setTimeout(r, 200));
    passLog('E2E-24', 'Cross-device Dashboard sync works cleanly across clock skew & Direct <-> Shared modes');

    // E2E-25: Sales Log shows latest sale on top and formats all timestamps strictly in IST (+05:30)
    await cdp.eval(`(() => {
      state.salesLog.unshift({
        date: '2025-05-10T06:00:00.000Z',
        id: 'BILL-OLD-MAY-E25',
        shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
        shopName: 'ANNAPOORNA TEA',
        area: 'Samayapuram',
        productName: '200GM BOOST(B)',
        qty: 1,
        remainingStock: 10,
        total: 100,
        netPayable: 100,
        amountPaid: 100,
        balance: 0,
        cashType: 'Cash'
      });
      state.salesLog.push({
        date: '2099-01-01T17:56:30.000Z',
        id: 'BILL-NEWEST-E25',
        shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
        shopName: 'ANNAPOORNA TEA',
        area: 'Samayapuram',
        productName: '200GM BOOST(B)',
        qty: 1,
        remainingStock: 9,
        total: 100,
        netPayable: 100,
        amountPaid: 100,
        balance: 0,
        cashType: 'Cash'
      });
      switchTab('sales-log');
    })()`);
    const e25Dom = await cdp.eval(`(() => {
      const trs = Array.from(document.querySelectorAll('#sales-log-table tbody tr'));
      return trs.map(tr => ({
        date: (tr.cells[0] ? tr.cells[0].innerText.trim() : ''),
        id: (tr.cells[1] ? tr.cells[1].innerText.trim() : '')
      }));
    })()`);
    assert.ok(e25Dom.length >= 2, 'Sales Log has rendered rows');
    assert.strictEqual(e25Dom[0].id, 'BILL-NEWEST-E25', 'Latest sale appears on the very first row of Sales Log');
    assert.strictEqual(e25Dom[0].date, '01 Jan 2099, 11:26:30 pm', 'Latest sale renders exact IST time (+05:30)');
    assert.strictEqual(e25Dom[e25Dom.length - 1].id, 'BILL-OLD-MAY-E25', 'Oldest May 2025 row sits at the bottom of Sales Log');
    assert.strictEqual(e25Dom[e25Dom.length - 1].date, '10 May 2025, 11:30:00 am', 'Old row also converts from UTC to IST');
    e25Dom.forEach(r => {
      assert.ok(!r.date.includes('GMT') && !r.date.includes('.000Z'), 'No raw GMT/UTC string exposed in Sales Log: ' + r.date);
    });
    passLog('E2E-25', 'Sales Log renders latest purchase on top with IST (+05:30) formatting in Chromium');

    // E2E-26: Verify cleaned Dashboard/Header/Footer across 1024px Desktop & 360px Mobile + Clear/Restore/Delete
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    await cdp.eval(`(() => {
      switchTab('overview');
    })()`);
    const beforeClearOverview = await cdp.eval(`(() => ({
      salesCount: getMergedBills({ respectDashboardClear: true }).filter(s => isDashboardTodayDate(s.date, getSyncedNow())).length,
      logCount: getConsolidatedSalesLogRows().length,
      shopBal: state.shops[0] ? Number(state.shops[0].previousBalance) : 0
    }))()`);
    assert.ok(beforeClearOverview.logCount >= 1, 'Sales Log has existing rows before Dashboard clear');

    // Verify desktop 1024px header (no wrapping/clipping), KPI-above-actions, footer & zero Clear Dashboard button
    const dashLayout = await cdp.eval(`(() => {
      const text = document.getElementById('main-content').innerText || '';
      const kpi = document.getElementById('dashboard-kpi-grid');
      const qa = document.getElementById('dashboard-quick-actions');
      const kpiRect = kpi ? kpi.getBoundingClientRect() : null;
      const qaRect = qa ? qa.getBoundingClientRect() : null;
      const header = document.querySelector('header');
      const footer = document.querySelector('footer');
      const hRect = header ? header.getBoundingClientRect() : null;
      const headerNavWrapped = Array.from(document.querySelectorAll('[data-nav-tab]')).some(btn => {
        const r = btn.getBoundingClientRect();
        return r.height > 48 || (hRect && r.bottom > hRect.bottom + 1);
      });
      const brandSub = document.querySelector('header p');
      const brandSubClipped = Boolean(brandSub && hRect && brandSub.getBoundingClientRect().bottom > hRect.bottom + 1);
      const syncPill = document.getElementById('live-sync-pill');
      const syncPillClipped = Boolean(syncPill && hRect && syncPill.getBoundingClientRect().bottom > hRect.bottom + 1);
      return {
        hasHeroHeading: text.includes('Mohana Traders Dashboard') || text.includes('Wholesale Route Operations'),
        hasClearBtn: Boolean(document.querySelector('button[onclick="openClearDashboardDialog()"]')),
        hasFreshBtn: Boolean(document.querySelector('button[onclick="openFreshListDialog()"]')),
        kpiAboveActions: Boolean(kpiRect && qaRect && kpiRect.bottom <= qaRect.top + 2),
        headerNavWrapped,
        brandSubClipped,
        syncPillClipped,
        hasDesktopFooter: Boolean(footer && footer.offsetParent !== null && (footer.innerText || '').includes('Tollgate')),
        docOverflowDesktop: document.documentElement.scrollWidth <= window.innerWidth + 1
      };
    })()`);
    assert.strictEqual(dashLayout.hasHeroHeading, false, 'Top dark-blue hero banner removed cleanly');
    assert.strictEqual(dashLayout.hasClearBtn, false, 'Standalone red Clear Dashboard button removed cleanly');
    assert.strictEqual(dashLayout.hasFreshBtn, true, 'Make Fresh List button preserved in Daily Bills header');
    assert.strictEqual(dashLayout.kpiAboveActions, true, 'KPI summary cards appear cleanly above quick-action buttons');
    assert.strictEqual(dashLayout.headerNavWrapped, false, 'Desktop navigation tabs fit cleanly inside header without 2-line wrapping or clipping');
    assert.strictEqual(dashLayout.brandSubClipped, false, 'Header route subtitle stays inside header bounds without bleeding below');
    assert.strictEqual(dashLayout.syncPillClipped, false, 'Sync status pill stays neatly inside header bounds');
    assert.strictEqual(dashLayout.hasDesktopFooter, true, 'Desktop footer displays route details cleanly at page bottom');
    assert.strictEqual(dashLayout.docOverflowDesktop, true, 'Zero horizontal overflow on 1024px desktop');

    // Also verify 360px mobile header, 2x2 quick-actions grid & bottom nav clearance
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 780, deviceScaleFactor: 2, mobile: true });
    await new Promise(r => setTimeout(r, 80));
    const mobDashCheck = await cdp.eval(`(() => {
      const hRect = document.querySelector('header').getBoundingClientRect();
      const brand = document.querySelector('header span');
      const bNav = document.querySelector('.mobile-bottom-nav');
      const qaBtns = Array.from(document.querySelectorAll('#dashboard-quick-actions button'));
      const distinctTops = new Set(qaBtns.map(b => Math.round(b.getBoundingClientRect().top / 10)));
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        headerClean: hRect.height <= 76 && (!brand || brand.getBoundingClientRect().bottom <= hRect.bottom + 1),
        bottomNavVisible: Boolean(bNav && getComputedStyle(bNav).display !== 'none' && bNav.getBoundingClientRect().height >= 44),
        qaIsTwoRows: distinctTops.size === 2
      };
    })()`);
    assert.strictEqual(mobDashCheck.overflow, false, '360px mobile Dashboard has zero horizontal overflow');
    assert.strictEqual(mobDashCheck.headerClean, true, '360px mobile header stays compact without spilling below border');
    assert.strictEqual(mobDashCheck.bottomNavVisible, true, 'Mobile bottom nav bar visible at 360px');
    assert.strictEqual(mobDashCheck.qaIsTwoRows, true, 'Quick action buttons wrap cleanly into a 2x2 grid on 360px mobile');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    // Open Make Fresh List dialog -> verify Current User & All Users options -> test Current User clear first
    await cdp.eval(`document.querySelector('button[onclick="openFreshListDialog()"]').click()`);
    const clearModalInfo = await cdp.eval(`(() => ({
      title: document.getElementById('fresh-dialog-title') ? document.getElementById('fresh-dialog-title').innerText.trim() : '',
      hasLocal: Boolean(document.querySelector('#fresh-list-dialog button[onclick="confirmClearDashboardView(\\'local\\')"]')),
      hasAll: Boolean(document.querySelector('#fresh-list-dialog button[onclick="confirmClearDashboardView(\\'all\\')"]'))
    }))()`);
    assert.strictEqual(clearModalInfo.title, 'Start a Fresh Bills List', 'Make Fresh List button opens fresh/clear options dialog');
    assert.ok(clearModalInfo.hasLocal && clearModalInfo.hasAll, 'Dialog offers both Current User and All Users options');
    await cdp.eval(`document.querySelector('#fresh-list-dialog button[onclick="confirmClearDashboardView(\\'local\\')"]').click()`);
    const clearedCheck = await cdp.eval(`(() => ({
      dashBanner: Boolean(document.getElementById('dashboard-cleared-banner')),
      dashMeta: JSON.parse(localStorage.getItem('mohan_traders_dashboard_meta_v1') || '{}'),
      homeRows: document.querySelectorAll('#home-bills-table tbody tr').length,
      salesKpiText: document.body.innerText.includes("TODAY'S SALES") ? document.querySelector('#main-content').innerText : '',
      salesLogAfterClear: getConsolidatedSalesLogRows().length
    }))()`);
    assert.strictEqual(clearedCheck.dashBanner, true, 'Dashboard cleared banner visible in Chromium');
    assert.ok(clearedCheck.dashMeta.dashboardClearedAt, 'Separate dashboardClearedAt persisted in localStorage');
    assert.strictEqual(clearedCheck.homeRows, 0, 'Home daily bills table cleared to 0 rows');
    assert.strictEqual(clearedCheck.salesLogAfterClear, beforeClearOverview.logCount, 'Sales Log rows stay 100% intact after Dashboard clear');
    assert.ok(clearedCheck.salesKpiText.includes('0 orders delivered today'), 'Today Sales KPI resets cleanly to 0 after Dashboard clear');

    // Create a post-clear bill on Dashboard -> Dashboard reflects ONLY that new bill, then test Action Trash Delete modal
    await cdp.eval(`(() => {
      const targetShop = state.shops.find(s => s.name === 'ANNAPOORNA TEA') || state.shops[0];
      const targetProd = state.products.find(p => p.name === '200GM BOOST(B)');
      const dt = state.dailyTaken.find(d => normalizeProductName(d.productName) === normalizeProductName(targetProd.name));
      if (!dt || (dt.taken - dt.sales) < 2) {
        addProductToDailyGoods(targetProd.id, 3);
      }
      switchTab('pos');
      state.currentShopId = targetShop.id;
      addToCart(targetProd.id);
      updateCartQty(targetProd.id, 1);
      renderCurrentTab();
      document.getElementById('pos-amount-paid').value = '50';
      completeSale('save');
      switchTab('overview');
    })()`);
    await waitOnline();

    const postClearBillCount = await cdp.eval(`document.querySelectorAll('#home-bills-table tbody tr').length`);
    assert.strictEqual(postClearBillCount, 1, 'Only post-clear bill appears on cleared Dashboard');
    const createdBillId = await cdp.eval(`getDailyFreshBills()[0].id`);

    // Click Action Trash button to open Delete modal -> Permanent Delete -> Sheet SALES LOG deletes row & syncs cleanly
    await cdp.eval(`document.querySelector('#home-bills-table button[title="Delete Bill"]').click()`);
    const deleteModalTitle = await cdp.eval(`document.getElementById('delete-bill-title') ? document.getElementById('delete-bill-title').innerText.trim() : ''`);
    assert.strictEqual(deleteModalTitle, 'Delete or Remove Bill', 'Action Trash icon opens Delete Bill confirmation dialog');
    await cdp.eval(`document.querySelector('button[onclick*="confirmDeleteBill"][onclick*="\\'permanent\\'"]').click()`);
    await waitOnline();
    assert.strictEqual(
      sheetsMap['SALES LOG']._rows.some(r => String(r[1] || '').trim() === createdBillId),
      false,
      'Deleted duplicate bill removed from Sheet SALES LOG'
    );

    // Click Restore Dashboard -> restores earlier today bills cleanly
    await cdp.eval(`document.querySelector('#dashboard-cleared-banner button[onclick*="restoreDashboardView"]').click()`);
    const afterRestoreBanner = await cdp.eval(`Boolean(document.getElementById('dashboard-cleared-banner'))`);
    assert.strictEqual(afterRestoreBanner, false, 'Restore Dashboard removes cleared banner and restores view');

    // Now test Clear for All Users via Make Fresh List -> syncs CLEAR_DASHBOARD_ALL -> Restore for All Users
    await cdp.eval(`document.querySelector('button[onclick="openFreshListDialog()"]').click()`);
    await cdp.eval(`document.querySelector('#fresh-list-dialog button[onclick="confirmClearDashboardView(\\'all\\')"]').click()`);
    await waitOnline();
    const allClearedBannerText = await cdp.eval(`document.getElementById('dashboard-cleared-banner') ? document.getElementById('dashboard-cleared-banner').innerText : ''`);
    assert.ok(allClearedBannerText.includes('Dashboard Cleared for All Users'), 'All Users banner displayed cleanly');
    const serverMetaAfterAllClear = await cdp.eval(`fetch((state.settings.googleSheetUrl || DEFAULT_GOOGLE_SHEET_URL) + '?action=GET_ALL&force=1').then(r => r.json()).then(d => d.globalDashboardMeta)`);
    assert.ok(serverMetaAfterAllClear && serverMetaAfterAllClear.dashboardClearedAt, 'Global Dashboard clear persisted on Google Sheet backend for all users');

    // Click Restore Dashboard -> opens two-scope restore modal -> choose Restore for All Users
    await cdp.eval(`document.querySelector('#dashboard-cleared-banner button[onclick*="restoreDashboardView"]').click()`);
    assert.strictEqual(await cdp.eval(`document.getElementById('restore-dash-title') ? document.getElementById('restore-dash-title').innerText.trim() : ''`), 'Restore Dashboard Data');
    await cdp.eval(`document.querySelector('button[onclick="restoreDashboardView(\\'all\\')"]').click()`);
    await waitOnline();
    assert.strictEqual(await cdp.eval(`Boolean(document.getElementById('dashboard-cleared-banner'))`), false, 'Restore for All Users clears banner cleanly');
    passLog('E2E-26', 'Dashboard Clear/Restore (Current User & All Users) & Action Trash Delete verified end-to-end in Chromium');

    // E2E-27: Verify Vite + Tailwind production bundle (dist/ served at /mohan-traders/) & warm-cache GET_IF_CHANGED startup
    const fs = require('node:fs');
    const path = require('node:path');
    const distDir = path.join(ROOT, 'dist');
    if (!fs.existsSync(path.join(distDir, 'index.html'))) {
      require('child_process').execSync('npm run build', { cwd: ROOT, stdio: 'pipe' });
    }
    const distHtml = fs.readFileSync(path.join(distDir, 'index.html'), 'utf8');
    assert.ok(!distHtml.includes('cdn.tailwindcss.com'), 'Production dist/index.html excludes Tailwind CDN');
    assert.ok(!distHtml.includes('unpkg.com/lucide'), 'Production dist/index.html excludes Lucide CDN');
    assert.ok(!distHtml.includes('src="src/core.js"'), 'Production dist/index.html excludes unbundled source scripts');
    assert.strictEqual((distHtml.match(/<script\b/gi) || []).length, 1, 'Production dist/index.html loads single bundled JS file');
    assert.ok(/\/mohan-traders\/assets\/app-[a-f0-9]+\.js/.test(distHtml), 'Production bundle path uses /mohan-traders/ base');

    const distGetActions = [];
    const distServer = require('node:http').createServer((req, res) => {
      const u = new URL(req.url, 'http://127.0.0.1');
      if (u.pathname === '/mock-gas') {
        if (req.method === 'GET') {
          const params = Object.fromEntries(u.searchParams.entries());
          distGetActions.push(params.action || '');
          const out = gasCtx.doGet({ parameter: params });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(out._str);
          return;
        }
        let body = '';
        req.on('data', c => { body += c; });
        req.on('end', () => {
          const out = gasCtx.doPost({ postData: { contents: body } });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(out._str);
        });
        return;
      }
      let subPath = u.pathname === '/mohan-traders' || u.pathname === '/mohan-traders/'
        ? 'index.html'
        : u.pathname.replace(/^\/mohan-traders\//, '').replace(/^\//, '');
      const full = path.resolve(distDir, decodeURIComponent(subPath));
      if (!full.startsWith(path.resolve(distDir)) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const ext = path.extname(full);
      const ct = ext === '.html' ? 'text/html; charset=utf-8'
        : ext === '.js' ? 'application/javascript; charset=utf-8'
        : ext === '.css' ? 'text/css; charset=utf-8'
        : ext === '.svg' ? 'image/svg+xml'
        : 'application/octet-stream';
      res.writeHead(200, { 'Content-Type': ct });
      fs.createReadStream(full).pipe(res);
    });
    await new Promise(resolve => distServer.listen(0, '127.0.0.1', resolve));
    try {
      const distPort = distServer.address().port;
      const distBase = `http://127.0.0.1:${distPort}`;
      const distGasUrl = `${distBase}/mock-gas`;
      await cdp.send('Page.navigate', { url: `${distBase}/mohan-traders/index.html` });
      await waitStateReady();
      await waitOnline();
      await cdp.eval(`state.settings.googleSheetUrl = ${JSON.stringify(distGasUrl)}; saveToStorage();`);
      await cdp.eval(`autoSyncFromSheet(true, { forceFresh: true })`);
      await waitOnline();
      await cdp.eval(`saveToStorage()`);
      distGetActions.length = 0;

      await cdp.send('Page.reload', { ignoreCache: true });
      await waitStateReady();
      assert.ok(await cdp.eval(`Boolean(document.getElementById('dashboard-kpi-grid') && document.getElementById('dashboard-quick-actions'))`), 'Warm production cache renders immediately');
      for (let i = 0; i < 60 && distGetActions.length === 0; i++) {
        await new Promise(r => setTimeout(r, 50));
      }
      await waitOnline();

      assert.ok(distGetActions.includes('GET_IF_CHANGED'), `Production warm reload fetches lightweight GET_IF_CHANGED (got ${JSON.stringify(distGetActions)})`);
      assert.strictEqual(distGetActions.includes('GET_ALL'), false, 'Production warm reload skips heavy GET_ALL dump');
      assert.strictEqual(distGetActions.includes('PING'), false, 'Production warm reload skips duplicate PING');
      assert.strictEqual(await cdp.eval(`getComputedStyle(document.body).display`), 'flex', 'Minified CSS bundle styles apply on dist build');
      await cdp.eval(`switchTab('pos')`);
      assert.ok(await cdp.eval(`document.getElementById('main-content').innerText.includes('Select Customer / Shop')`), 'Bundled interactive navigation works');
      await cdp.eval(`switchTab('overview')`);
      passLog('E2E-27', 'Production Vite+Tailwind dist bundle & warm-cache GET_IF_CHANGED boot verified in Chromium');
    } finally {
      distServer.close();
    }

    // E2E-28: Multi-breakpoint responsive layout audit across Mobile (360x800), Tablet (768x1024), and Desktop (1440x900)
    await cdp.send('Page.navigate', { url: `${baseUrl}/index.html` });
    await waitStateReady();
    await waitOnline();

    const responsiveViewports = [
      { name: 'Mobile-360', width: 360, height: 800, dpr: 2, mobile: true },
      { name: 'Tablet-768', width: 768, height: 1024, dpr: 1, mobile: false },
      { name: 'Desktop-1440', width: 1440, height: 900, dpr: 1, mobile: false }
    ];
    const allTabs = ['overview', 'daily-load', 'pos', 'sales-log', 'products', 'shops', 'suppliers', 'settings'];

    for (const vp of responsiveViewports) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: vp.width,
        height: vp.height,
        deviceScaleFactor: vp.dpr,
        mobile: vp.mobile
      });
      await new Promise(r => setTimeout(r, 80));

      for (const tabId of allTabs) {
        await cdp.eval(`switchTab(${JSON.stringify(tabId)})`);
        await new Promise(r => setTimeout(r, 40));

        const tabCheck = await cdp.eval(`(() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const docW = document.documentElement.clientWidth;
          const scrollW = document.documentElement.scrollWidth;
          const issues = [];

          if (scrollW > docW + 1) {
            issues.push('page-overflow:' + scrollW + '>' + docW);
          }

          const header = document.querySelector('header');
          if (header) {
            const hr = header.getBoundingClientRect();
            if (hr.right > vw + 1) issues.push('header-right:' + Math.round(hr.right));
            const headerBtns = Array.from(header.querySelectorAll('a, button')).filter(el => {
              const s = getComputedStyle(el);
              if (s.display === 'none' || s.visibility === 'hidden') return false;
              const r = el.getBoundingClientRect();
              return r.width > 0 && r.height > 0 && !el.closest('nav');
            });
            for (let i = 0; i < headerBtns.length; i++) {
              const a = headerBtns[i].getBoundingClientRect();
              if (a.right > vw + 1 || a.left < -1) issues.push('header-btn-bounds:' + Math.round(a.left) + '..' + Math.round(a.right));
              for (let j = i + 1; j < headerBtns.length; j++) {
                const b = headerBtns[j].getBoundingClientRect();
                const overlap = Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
                if (overlap) issues.push('header-btn-overlap');
              }
            }
          }

          const mobileNav = document.querySelector('.mobile-bottom-nav');
          if (mobileNav && getComputedStyle(mobileNav).display !== 'none') {
            const mr = mobileNav.getBoundingClientRect();
            if (mr.bottom > vh + 1 || mr.right > vw + 1) issues.push('mobile-nav-bounds');
          }

          // Check mobile auto-zoom protection on visible inputs
          if (vw < 640) {
            const inputs = Array.from(document.querySelectorAll('main input:not([type="checkbox"]):not([type="radio"]), main select, main textarea')).filter(el => {
              const s = getComputedStyle(el);
              const r = el.getBoundingClientRect();
              return s.display !== 'none' && s.visibility !== 'hidden' && r.width > 0 && r.height > 0;
            });
            for (const inp of inputs) {
              const fs = parseFloat(getComputedStyle(inp).fontSize);
              if (fs < 15.9) issues.push('small-input-font:' + inp.id + '=' + fs);
            }
          }

          return { docW, scrollW, issues };
        })()`);
        assert.deepStrictEqual(
          tabCheck.issues,
          [],
          `${vp.name} (${vp.width}x${vp.height}) tab "${tabId}" layout issues: ${JSON.stringify(tabCheck)}`
        );
      }

      // Dashboard-specific layout checks (KPI grid columns, Quick Actions tap height/overlap, tables inside scroll wrappers)
      await cdp.eval(`switchTab('overview')`);
      await new Promise(r => setTimeout(r, 40));
      const dashCheck = await cdp.eval(`(() => {
        const vw = window.innerWidth;
        const issues = [];
        const kpis = Array.from(document.querySelectorAll('#dashboard-kpi-grid > div'));
        if (kpis.length !== 4) issues.push('kpi-count:' + kpis.length);
        const kpiRects = kpis.map(k => k.getBoundingClientRect());
        kpiRects.forEach((r, idx) => {
          if (r.right > vw + 1 || r.left < -1) issues.push('kpi-bounds:' + idx);
        });
        for (let i = 0; i < kpiRects.length; i++) {
          for (let j = i + 1; j < kpiRects.length; j++) {
            const a = kpiRects[i], b = kpiRects[j];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) {
              issues.push('kpi-overlap:' + i + '-' + j);
            }
          }
        }
        if (vw === 360 || vw === 768) {
          if (Math.abs(kpiRects[0].top - kpiRects[1].top) > 6) issues.push('kpi-not-2col-row1');
          if (kpiRects[2].top <= kpiRects[0].bottom - 4) issues.push('kpi-row2-overlap');
        } else if (vw === 1440) {
          if (Math.abs(kpiRects[0].top - kpiRects[3].top) > 6) issues.push('kpi-not-4col-desktop');
        }

        const qas = Array.from(document.querySelectorAll('#dashboard-quick-actions > button'));
        if (qas.length !== 4) issues.push('qa-count:' + qas.length);
        const qaRects = qas.map(b => b.getBoundingClientRect());
        qaRects.forEach((r, idx) => {
          if (r.height < 43.5) issues.push('qa-tap-height:' + idx + '=' + r.height);
          if (r.right > vw + 1 || r.left < -1) issues.push('qa-bounds:' + idx);
        });
        for (let i = 0; i < qaRects.length; i++) {
          for (let j = i + 1; j < qaRects.length; j++) {
            const a = qaRects[i], b = qaRects[j];
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
                Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) {
              issues.push('qa-overlap:' + i + '-' + j);
            }
          }
        }
        return issues;
      })()`);
      assert.deepStrictEqual(dashCheck, [], `${vp.name} dashboard grid/action issues: ${JSON.stringify(dashCheck)}`);

      // Modal responsiveness checks: Add Shop, Add Product, Edit Price, Receipt modal
      const modalChecks = await cdp.eval(`(async () => {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const results = [];

        function checkCurrentModal(label) {
          const dialog = document.querySelector('#modal-container [role="dialog"] > div');
          if (!dialog) return [label + ':missing'];
          const dr = dialog.getBoundingClientRect();
          const errs = [];
          if (dr.width > vw + 1 || dr.left < -1 || dr.right > vw + 1) errs.push(label + ':width:' + Math.round(dr.width) + '/' + vw);
          if (dr.height > vh * 0.92 + 2 || dr.bottom > vh + 1) errs.push(label + ':height:' + Math.round(dr.height) + '/' + vh);
          const submitBtn = dialog.querySelector('button[type="submit"], button');
          if (submitBtn) {
            const sr = submitBtn.getBoundingClientRect();
            if (sr.bottom > vh + 1) errs.push(label + ':btn-offscreen');
          }
          if (vw < 640) {
            const inputs = Array.from(dialog.querySelectorAll('input:not([type="checkbox"]):not([type="radio"]), select, textarea'));
            for (const inp of inputs) {
              const fs = parseFloat(getComputedStyle(inp).fontSize);
              if (fs < 15.9) errs.push(label + ':small-input:' + inp.id + '=' + fs);
            }
          }
          return errs;
        }

        openAddShopModal();
        results.push(...checkCurrentModal('add-shop'));
        closeModal();

        openAddProductModal();
        results.push(...checkCurrentModal('add-product'));
        closeModal();

        if (state.products && state.products[0]) {
          openEditPriceModal(state.products[0].id);
          results.push(...checkCurrentModal('edit-price'));
          closeModal();
        }

        const anySale = (getMergedBills() || [])[0] || (state.sales || [])[0];
        if (anySale) {
          viewReceipt(anySale.id);
          results.push(...checkCurrentModal('receipt'));
          closeModal();
        }
        return results;
      })()`);
      assert.deepStrictEqual(modalChecks, [], `${vp.name} modal layout issues: ${JSON.stringify(modalChecks)}`);
    }

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
    passLog('E2E-28', 'Responsive layout verified across 360x800 mobile, 768x1024 tablet & 1440x900 desktop');

    function roundMoneyDiff(v) { return Math.round((Number(v) + Number.EPSILON) * 100) / 100; }

    assert.strictEqual(cdp.errors.length, 0, 'Zero uncaught browser runtime errors: ' + cdp.errors.join('; '));
    assert.strictEqual(cdp.consoleErrors.length, 0, 'Zero browser console errors: ' + cdp.consoleErrors.join('; '));

    console.log('\nALL CHROMIUM CDP E2E & MOBILE QA TESTS PASSED!');
  } finally {
    if (browser) browser.cleanup();
    server.close();
  }
})().catch(err => {
  console.error('\nE2E TEST FAILURE:', err);
  process.exit(1);
});
