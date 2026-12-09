const assert = require('assert');
const {
  createMockSheet,
  makeGasContext,
  callGasGet,
  callGasPost,
  makeAppContext,
  drainMicrotasks
} = require('./helpers/mock_env');

let passedCount = 0;
const failures = [];

function testSync(id, description, fn) {
  try {
    fn();
    passedCount++;
    console.log(`  [PASS] ${id}: ${description}`);
  } catch (err) {
    failures.push({ id, description, error: err });
    console.error(`  [FAIL] ${id}: ${description}\n${err && err.message ? err.message : err}`);
  }
}

async function testAsync(id, description, fn) {
  try {
    await fn();
    passedCount++;
    console.log(`  [PASS] ${id}: ${description}`);
  } catch (err) {
    failures.push({ id, description, error: err });
    console.error(`  [FAIL] ${id}: ${description}\n${err && err.message ? err.message : err}`);
  }
}

(async () => {
  console.log('\n=== Suite A: Google Apps Script (Code.gs v8) Backend Regression ===');

  const prodSheet = createMockSheet('PRODUCT RATE', [
    ['SL', 'BRAND', 'RATE', 'CATEGORY'],
    [1, '200GM BOOST(B)', 11, 'Health Drink'],
    [2, 'TAJ  2  KG', 515, 'Tea'],
    ['', '', '', '']
  ], {}, 1);

  const dtSheet = createMockSheet('DAILY TAKEN', [
    ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'],
    [1, '200GM BOOST(B)', 11, 0, 0, 0, 0],
    [2, 'TAJ 2 KG', 515, 0, 0, 0, 0],
    ['TOTAL', '', '', 0, 0, 0, 0]
  ], { '3:3': '=VLOOKUP(B3,\'PRODUCT RATE\'!B:C,2,FALSE)' }, 2);

  const shopsSheet = createMockSheet('SHOPS', [
    ['SL', 'NAME', 'AREA'],
    [1, 'SRI BALAJI BHAVAN', 'TOLGATE'],
    [2, 'ANNAPOORNA TEA', 'SAMAYAPURAM']
  ], {}, 3);

  const sheetsMap = {
    'PRODUCT RATE': prodSheet,
    'DAILY TAKEN': dtSheet,
    'SHOPS': shopsSheet
  };

  const { ctx: gasContext } = makeGasContext(sheetsMap);

  testSync('GAS-01', 'PING GET & POST report API v8 and syncVersion', () => {
    const resPost = callGasPost(gasContext, { action: 'PING' });
    assert.strictEqual(resPost.status, 'success');
    assert.strictEqual(resPost.version, 8);
    const resGet = callGasGet(gasContext, { action: 'PING' });
    assert.strictEqual(resGet.status, 'success');
    assert.strictEqual(resGet.version, 8);
    assert.ok(resGet.syncVersion);
  });

  let curSyncVer = '';
  testSync('GAS-02', 'SETUP_HEADERS initializes canonical schemas across all 6 sheets', () => {
    const res = callGasPost(gasContext, { action: 'SETUP_HEADERS' });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(res.version, 8);
    curSyncVer = res.syncVersion;
    assert.ok(curSyncVer);
    assert.deepStrictEqual(prodSheet._rows[0], ['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK']);
    assert.deepStrictEqual(dtSheet._rows[0], ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE']);
    assert.deepStrictEqual(shopsSheet._rows[0], ['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID']);
    assert.deepStrictEqual(sheetsMap['SALES LOG']._rows[0], ['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable']);
    assert.deepStrictEqual(sheetsMap['PAYMENTS LOG']._rows[0], ['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']);
    assert.deepStrictEqual(sheetsMap['SUPPLIERS']._rows[0], ['SL', 'SUPPLIER ID', 'NAME', 'CONTACT PERSON', 'PHONE', 'ADDRESS', 'PRODUCTS SUPPLIED']);
    const hdrRes = callGasGet(gasContext, { action: 'GET_HEADERS' });
    assert.strictEqual(hdrRes.status, 'success');
    assert.strictEqual(hdrRes.sheets.length, 6);
  });

  testSync('GAS-03', 'GET_IF_CHANGED delta check & ScriptCache caching', () => {
    const deltaUnchanged = callGasGet(gasContext, { action: 'GET_IF_CHANGED', since: curSyncVer });
    assert.strictEqual(deltaUnchanged.status, 'success');
    assert.strictEqual(deltaUnchanged.changed, false);
    const deltaChanged = callGasGet(gasContext, { action: 'GET_IF_CHANGED', since: '0' });
    assert.strictEqual(deltaChanged.changed, true);
    assert.ok(deltaChanged.products.length >= 2);
    const cachedAll = callGasGet(gasContext, { action: 'GET_ALL' });
    assert.strictEqual(cachedAll.cached, true);
  });

  testSync('GAS-04', 'UPDATE_PRODUCT_PRICE preserves formula cells and rejects negative rates (QA-07)', () => {
    let res = callGasPost(gasContext, { action: 'UPDATE_PRODUCT_PRICE', name: '200GM BOOST(B)', rate: 114.81, stock: 50 });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[1][2], 114.81);
    assert.strictEqual(prodSheet._rows[1][4], 50);
    assert.strictEqual(dtSheet._rows[1][2], 114.81);

    res = callGasPost(gasContext, { action: 'UPDATE_PRODUCT_PRICE', name: 'TAJ 2 KG', rate: 530 });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[2][2], 530);
    assert.strictEqual(dtSheet._rows[2][2], 515, 'Formula cell in DAILY TAKEN should not be overwritten');

    res = callGasPost(gasContext, { action: 'UPDATE_PRODUCT_PRICE', name: '200GM BOOST(B)', rate: -50 });
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(prodSheet._rows[1][2], 114.81);
  });

  testSync('GAS-05', 'UPDATE_PRODUCT_STOCK updates warehouse stock and rejects negatives', () => {
    let res = callGasPost(gasContext, { action: 'UPDATE_PRODUCT_STOCK', name: 'TAJ 2 KG', stock: 30 });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[2][4], 30);

    res = callGasPost(gasContext, { action: 'UPDATE_PRODUCT_STOCK', name: 'TAJ 2 KG', stock: -5 });
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(prodSheet._rows[2][4], 30);
  });

  testSync('GAS-06', 'ADD_PRODUCT inserts cleanly above blank & TOTAL rows and rejects negative rate', () => {
    let res = callGasPost(gasContext, { action: 'ADD_PRODUCT', product: { name: 'NEW BRAND 100G', rate: 45.75, category: 'Tea', stock: 25 } });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[3][1], 'NEW BRAND 100G');
    assert.strictEqual(prodSheet._rows[3][2], 45.75);
    assert.strictEqual(prodSheet._rows[3][4], 25);
    assert.strictEqual(dtSheet._rows[3][1], 'NEW BRAND 100G');
    assert.strictEqual(dtSheet._rows[4][0], 'TOTAL', 'TOTAL row stays at bottom');

    res = callGasPost(gasContext, { action: 'ADD_PRODUCT', product: { name: 'BAD NEG ITEM', rate: -10, category: 'Tea', stock: 5 } });
    assert.strictEqual(res.status, 'error');
  });

  testSync('GAS-07', 'ADD_DAILY_GOOD & REMOVE_DAILY_GOOD conserve warehouse stock and guard overdrafts', () => {
    let res = callGasPost(gasContext, { action: 'ADD_DAILY_GOOD', productName: 'NEW BRAND 100G', qty: 10 });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[3][4], 15);
    assert.strictEqual(dtSheet._rows[3][3], 10);
    assert.strictEqual(dtSheet._rows[3][5], 10);

    res = callGasPost(gasContext, { action: 'ADD_DAILY_GOOD', productName: 'NEW BRAND 100G', qty: 99 });
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(prodSheet._rows[3][4], 15);

    res = callGasPost(gasContext, { action: 'REMOVE_DAILY_GOOD', productName: 'NEW BRAND 100G', qty: 4 });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[3][4], 19);
    assert.strictEqual(dtSheet._rows[3][3], 6);
    assert.strictEqual(dtSheet._rows[3][5], 6);
  });

  testSync('GAS-08', 'SYNC_ALL writes DAILY TAKEN Col D-G accurately', () => {
    const res = callGasPost(gasContext, {
      action: 'SYNC_ALL',
      products: [
        { name: '200GM BOOST(B)', rate: 118, category: 'Health Drink', stock: 50 },
        { name: 'EXTRA ITEM', rate: 12.345, category: 'Other', stock: 40 }
      ],
      shops: [{ name: 'NEW TEA STALL', area: 'Samayapuram' }],
      dailyTaken: [{ productName: '200GM BOOST(B)', taken: 10, sales: 4, return: 6 }]
    });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(res.productsUpdated, 1);
    assert.strictEqual(res.productsAdded, 1);
    assert.strictEqual(res.shopsAdded, 1);
    assert.strictEqual(prodSheet._rows[1][2], 118);
    assert.strictEqual(dtSheet._rows[1][3], 10);
    assert.strictEqual(dtSheet._rows[1][4], 4);
    assert.strictEqual(dtSheet._rows[1][5], 6);
    assert.strictEqual(dtSheet._rows[1][6], 472);
  });

  testSync('GAS-09', 'Atomic guards prevent partial mutations on UPDATE_DAILY_TAKEN and SET_DAILY_GOODS errors', () => {
    const beforeBoostTaken = dtSheet._rows[1][3];
    let res = callGasPost(gasContext, {
      action: 'UPDATE_DAILY_TAKEN',
      items: [
        { productName: '200GM BOOST(B)', taken: 99, sales: 1 },
        { productName: 'NEW BRAND 100G', taken: 2, sales: 5 }
      ]
    });
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(dtSheet._rows[1][3], beforeBoostTaken);

    const stockBeforeFail = prodSheet._rows[1][4];
    res = callGasPost(gasContext, {
      action: 'SET_DAILY_GOODS',
      items: [
        { productName: '200GM BOOST(B)', taken: 15, sales: 4 },
        { productName: 'NEW BRAND 100G', taken: 999, sales: 0 }
      ]
    });
    assert.strictEqual(res.status, 'error');
    assert.strictEqual(prodSheet._rows[1][4], stockBeforeFail);
    assert.strictEqual(dtSheet._rows[1][3], beforeBoostTaken);
  });

  testSync('GAS-10', 'RECORD_SALE migrates legacy log, enforces Sales<=Taken (QA-09), and handles empty id (R2-05)', () => {
    sheetsMap['SALES LOG'] = createMockSheet('SALES LOG', [
      ['DATE', 'BILL ID', 'SHOP NAME', 'AREA / ROUTE', 'ITEMS SUMMARY', 'TOTAL BILL (₹)', 'PAID (₹)', 'BALANCE (₹)', 'MODE'],
      ['2026-12-01', 'BILL-LEGACY', 'OLD SHOP', 'TOLGATE', '200GM BOOST(B) x1', 118, 100, 18, 'Cash']
    ]);
    let res = callGasPost(gasContext, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-101',
        date: '2026-12-04T10:00:00.000Z',
        shopName: 'SRI BALAJI BHAVAN',
        area: 'Tollgate',
        previousBalance: 20,
        totalAmount: 431.75,
        amountPaid: 300,
        remainingBalance: 131.75,
        paymentMode: 'UPI',
        items: [
          { name: '200GM BOOST(B)', qty: 2, rate: 118 },
          { name: 'NEW BRAND 100G', qty: 3, rate: 45.75 }
        ]
      }
    });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(dtSheet._rows[1][4], 6);
    assert.strictEqual(dtSheet._rows[1][5], 4);
    assert.strictEqual(dtSheet._rows[1][6], 708);
    assert.strictEqual(dtSheet._rows[3][4], 3);
    assert.strictEqual(dtSheet._rows[3][5], 3);
    assert.strictEqual(dtSheet._rows[3][6], 137.25);

    const slRows = sheetsMap['SALES LOG']._rows;
    assert.strictEqual(slRows[0].length, 13);
    assert.strictEqual(slRows[0][12], 'Net Payable');
    assert.strictEqual(slRows.length, 4);
    assert.strictEqual(slRows[2][6], 4);
    assert.strictEqual(slRows[2][7], 236, 'SALES LOG Col H Total stores pure product sale without prevBal inflation');
    assert.strictEqual(slRows[2][12], 431.75, 'SALES LOG Col M stores separate bill Net Payable');
    assert.strictEqual(slRows[3][7], 137.25);
    assert.strictEqual(slRows[3][8], 0);
    assert.strictEqual(slRows[3][12], 0);
    assert.strictEqual(shopsSheet._rows[1][4], 131.75);

    // QA-09 + R2-05: Sale when remaining daily return=0 reconciles warehouse stock & keeps Sales <= Taken; empty bill id auto-generates BILL-*
    dtSheet._rows[1][3] = 0;
    dtSheet._rows[1][4] = 0;
    dtSheet._rows[1][5] = 0;
    const stockBeforeAutoReconcile = prodSheet._rows[1][4];
    res = callGasPost(gasContext, {
      action: 'RECORD_SALE',
      sale: {
        id: '',
        shopName: 'SRI BALAJI BHAVAN',
        area: 'Tollgate',
        previousBalance: 131.75,
        totalAmount: 367.75,
        amountPaid: 236,
        remainingBalance: 131.75,
        items: [{ name: '200GM BOOST(B)', qty: 2, rate: 118 }]
      }
    });
    assert.strictEqual(res.status, 'success');
    assert.ok(String(res.saleId).startsWith('BILL-'), 'Blank sale.id generates fallback BILL-* id');
    assert.strictEqual(dtSheet._rows[1][3], 2, 'Taken auto-reconciled to cover sales');
    assert.strictEqual(dtSheet._rows[1][4], 2);
    assert.ok(dtSheet._rows[1][4] <= dtSheet._rows[1][3], 'Invariant Sales <= Taken preserved');
    assert.strictEqual(prodSheet._rows[1][4], stockBeforeAutoReconcile - 2);
  });

  testSync('GAS-11', 'RECORD_PAYMENT updates balance, rejects missing shop identifier (R2-05), and GET_ALL returns payments (QA-16)', () => {
    let res = callGasPost(gasContext, {
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-1', shopName: 'SRI BALAJI BHAVAN', amount: 31.75, notes: 'Cash due', mode: 'Cash' }
    });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(shopsSheet._rows[1][4], 100);

    res = callGasPost(gasContext, {
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-BAD', amount: 50 }
    });
    assert.strictEqual(res.status, 'error');

    const getAll = callGasGet(gasContext, { action: 'GET_ALL', force: '1' });
    assert.ok(Array.isArray(getAll.payments) && getAll.payments.length === 1);
    assert.strictEqual(getAll.payments[0].id, 'PAY-1');
  });

  testSync('GAS-12', 'ADD_SHOP writes phone/balance in Col 4-5 and GET_DAILY_GOODS / GET_SALES_LOG work', () => {
    const res = callGasPost(gasContext, {
      action: 'ADD_SHOP',
      shop: { name: 'NEW BAKERY', area: 'Samayapuram', phone: '9998887776', previousBalance: 250 }
    });
    assert.strictEqual(res.status, 'success');
    const nbRow = shopsSheet._rows.find(r => r[1] === 'NEW BAKERY');
    assert.strictEqual(nbRow[3], '9998887776');
    assert.strictEqual(nbRow[4], 250);

    const dgRes = callGasGet(gasContext, { action: 'GET_DAILY_GOODS' });
    assert.strictEqual(dgRes.status, 'success');
    assert.ok(dgRes.dailyGoods.every(d => d.taken > 0));
    const slRes = callGasGet(gasContext, { action: 'GET_SALES_LOG' });
    assert.strictEqual(slRes.status, 'success');
    assert.ok(slRes.salesLog.length >= 4);
  });

  testSync('GAS-13', 'RESET_DAILY_GOODS returns unsold RETURN back to warehouse stock', () => {
    const stockBeforeReset = prodSheet._rows[3][4];
    const unsoldReturn = dtSheet._rows[3][5];
    const res = callGasPost(gasContext, { action: 'RESET_DAILY_GOODS' });
    assert.strictEqual(res.status, 'success');
    assert.strictEqual(prodSheet._rows[3][4], stockBeforeReset + unsoldReturn);
    assert.strictEqual(dtSheet._rows[3][3], 0);
    assert.strictEqual(dtSheet._rows[3][4], 0);
    assert.strictEqual(dtSheet._rows[3][5], 0);
    assert.strictEqual(dtSheet._rows[3][6], 0);
  });

  testSync('GAS-14', 'Direct Google Sheet manual edits trigger GET_IF_CHANGED and onEdit recalculates', () => {
    const tokenBefore = callGasGet(gasContext, { action: 'PING' }).syncVersion;
    callGasGet(gasContext, { action: 'GET_ALL' });
    prodSheet._rows[1][2] = 199.5;
    prodSheet._rows[1][4] = 88;
    shopsSheet._rows[1][3] = '9092941154';
    shopsSheet._rows[1][4] = 777;
    dtSheet._rows[1][3] = 15;
    dtSheet._rows[1][4] = 5;

    const delta = callGasGet(gasContext, { action: 'GET_IF_CHANGED', since: tokenBefore });
    assert.strictEqual(delta.changed, true);
    assert.strictEqual(delta.products[0].rate, 199.5);
    assert.strictEqual(delta.products[0].stock, 88);
    assert.strictEqual(delta.shops[0].phone, '9092941154');
    assert.strictEqual(delta.shops[0].previousBalance, 777);
    assert.strictEqual(delta.dailyTaken[0].taken, 15);
    assert.strictEqual(delta.dailyTaken[0].sales, 5);

    gasContext.onEdit({ source: gasContext.SpreadsheetApp.getActiveSpreadsheet(), range: dtSheet.getRange(2, 4, 1, 1) });
    assert.strictEqual(dtSheet._rows[1][5], 10);
  });

  testSync('GAS-15', 'Duplicate-name Shop IDs, pre-backfill routing (R2-07a), and UPDATE_SHOP key cascade', () => {
    shopsSheet.appendRow([4, 'SRI BALAJI BHAVAN', 'SAMAYAPURAM', '', 45]);
    callGasPost(gasContext, {
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-BRANCH', shopName: 'SRI BALAJI BHAVAN', area: 'Samayapuram', amount: 25, remainingBalance: 20, mode: 'Cash' }
    });
    assert.strictEqual(shopsSheet._rows[1][4], 777);
    const samBalaji = shopsSheet._rows.find(r => r[1] === 'SRI BALAJI BHAVAN' && r[2] === 'SAMAYAPURAM');
    assert.strictEqual(samBalaji[4], 20);

    let r1 = callGasPost(gasContext, { action: 'ADD_SHOP', shop: { name: 'SIVA TEA', area: 'Tollgate', landmark: '' } });
    assert.strictEqual(r1.shop.shopKey, 'SIVA-TEA__TOLLGATE');
    let r2 = callGasPost(gasContext, { action: 'ADD_SHOP', shop: { name: 'SIVA TEA', area: 'Tollgate', landmark: 'Bypass Road' } });
    assert.strictEqual(r2.shop.shopKey, 'SIVA-TEA__TOLLGATE__BYPASS-ROAD');
    let r3 = callGasPost(gasContext, { action: 'ADD_SHOP', shop: { name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Gate' } });
    assert.strictEqual(r3.shop.shopKey, 'SIVA-TEA__SAMAYAPURAM__TEMPLE-GATE');

    // Append duplicate SIVA TEA Tollgate WITHOUT Col G Shop ID (pre-backfill!) and verify RECORD_SALE still targets __2 cleanly!
    shopsSheet.appendRow([8, 'SIVA TEA', 'Tollgate', '', 0, '', '']);
    const preBackfillSale = callGasPost(gasContext, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-PREBACKFILL-2',
        shopName: 'SIVA TEA',
        area: 'Tollgate',
        shopKey: 'SIVA-TEA__TOLLGATE__2',
        previousBalance: 0,
        totalAmount: 199.5,
        amountPaid: 0,
        remainingBalance: 199.5,
        paymentMode: 'Credit',
        items: [{ name: '200GM BOOST(B)', qty: 1, rate: 199.5 }]
      }
    });
    assert.strictEqual(preBackfillSale.status, 'success');
    const sivaRowsPre = shopsSheet._rows.filter(r => r[1] === 'SIVA TEA');
    assert.strictEqual(sivaRowsPre[0][4], 0, 'Pre-backfill #1 must stay 0');
    assert.strictEqual(sivaRowsPre[3][4], 199.5, 'Pre-backfill #2 received ₹199.5 due directly');
    assert.strictEqual(sivaRowsPre[3][6], 'SIVA-TEA__TOLLGATE__2', 'Col G backfilled on write');

    callGasPost(gasContext, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-SIVA-SAM',
        shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-GATE',
        shopName: 'SIVA TEA',
        area: 'Samayapuram',
        landmark: 'Temple Gate',
        previousBalance: 0,
        totalAmount: 500,
        amountPaid: 200,
        remainingBalance: 300,
        paymentMode: 'Cash',
        items: [{ name: '200GM BOOST(B)', qty: 2, rate: 250 }]
      }
    });
    callGasPost(gasContext, {
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-SIVA-SAM', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-GATE', shopName: 'SIVA TEA', area: 'Samayapuram', amount: 200, remainingBalance: 100, mode: 'UPI' }
    });
    const updRes = callGasPost(gasContext, {
      action: 'UPDATE_SHOP',
      oldShopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-GATE',
      shop: { name: 'SIVA TEA', area: 'Samayapuram', phone: '9876500001', landmark: 'East Tower', shopKey: 'SIVA-TEA__SAMAYAPURAM__EAST-TOWER' }
    });
    assert.strictEqual(updRes.status, 'success');
    const refreshedSiva = shopsSheet._rows.filter(r => r[1] === 'SIVA TEA');
    assert.strictEqual(refreshedSiva[2][4], 100);
    assert.strictEqual(refreshedSiva[2][6], 'SIVA-TEA__SAMAYAPURAM__EAST-TOWER');
    const sivaLog = sheetsMap['SALES LOG']._rows.find(r => r[1] === 'BILL-SIVA-SAM');
    assert.strictEqual(sivaLog[11], 'SIVA-TEA__SAMAYAPURAM__EAST-TOWER');
    const sivaPay = sheetsMap['PAYMENTS LOG']._rows.find(r => r[1] === 'PAY-SIVA-SAM');
    assert.strictEqual(sivaPay[6], 'SIVA-TEA__SAMAYAPURAM__EAST-TOWER');
  });

  testSync('GAS-16', 'LockService acquires and releases lock cleanly on success and failure (QA-19)', () => {
    const sheets = {
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '200GM BOOST(B)', 100, 'Health Drink', 50]]),
      'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID']])
    };
    const { ctx: gas } = makeGasContext(sheets);
    callGasPost(gas, { action: 'UPDATE_PRODUCT_STOCK', name: '200GM BOOST(B)', stock: 45 });
    callGasPost(gas, { action: 'UPDATE_PRODUCT_PRICE', name: '200GM BOOST(B)', rate: -10 });
    const counts = gas.__getLockCounts();
    assert.strictEqual(counts.acquire, 2);
    assert.strictEqual(counts.release, 2);
  });

  testSync('GAS-17', 'Formula injection cells prefixed cleanly before Sheet write (QA-21)', () => {
    const sheets = { 'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID']]) };
    const { ctx: gas } = makeGasContext(sheets);
    callGasPost(gas, { action: 'ADD_SHOP', shop: { name: '=1+1', area: 'Tollgate' } });
    assert.strictEqual(sheets['SHOPS']._rows[1][1], "'=1+1");
  });

  testSync('GAS-18', 'ADD_SUPPLIER persists supplier to SUPPLIERS sheet and returns updated list', () => {
    const supRes = callGasPost(gasContext, {
      action: 'ADD_SUPPLIER',
      supplier: { id: 'SUP-90', name: 'TATA DEPOT', contact: 'Ramesh', phone: '9000111222', address: 'Trichy', products: 'Tea' }
    });
    assert.strictEqual(supRes.status, 'success');
    assert.ok(supRes.suppliers.some(s => s.name === 'TATA DEPOT' && s.id === 'SUP-90'));
  });

  console.log('\n=== Suite B: Frontend Domain Logic, Offline Queue, Sync & Round-1/2 QA ===');

  testSync('FE-01', 'Seed Data Integrity: 212 unique shopKeys & 52 valid products (QA-04)', () => {
    const ctx = makeAppContext();
    const st = ctx.__stateRef;
    const keySet = new Set(st.shops.map(s => s.shopKey));
    assert.strictEqual(st.shops.length, 212);
    assert.strictEqual(keySet.size, 212);
    assert.strictEqual(st.products.length, 52);
    assert.ok(st.shops.every(s => Number(s.previousBalance) >= 0 && Number.isFinite(Number(s.previousBalance))));
    assert.ok(st.products.every(p => Number(p.rate) > 0 && Number(p.stock) >= 0));
  });

  testSync('FE-02', 'Stock conservation across Daily Take -> Adjust -> Sale -> Remove Unsold -> Reset (QA-05)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'TEST SHOP', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 0, sales: 0, return: 0, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;
    ctx.addProductToDailyGoods('PRD-001', 15);
    assert.strictEqual(st.products[0].stock, 35);
    assert.strictEqual(st.dailyTaken[0].taken, 15);
    ctx.adjustDailyGoodQty('PRD-001', 12);
    assert.strictEqual(st.products[0].stock, 38);
    assert.strictEqual(st.dailyTaken[0].taken, 12);
    st.currentShopId = 'SHP-001';
    ctx.addToCart('PRD-001');
    ctx.updateCartQty('PRD-001', 5);
    ctx._elements.get('pos-amount-paid').value = '500';
    ctx.completeSale('save');
    assert.strictEqual(st.products[0].stock + st.dailyTaken[0].return + st.dailyTaken[0].sales, 50);
    ctx.removeDailyGood('PRD-001');
    assert.strictEqual(st.products[0].stock, 45);
    assert.strictEqual(st.dailyTaken[0].taken, 5);
  });

  testSync('FE-03', 'Daily Goods rejects fractional (1.5) & blank quantity inputs (QA-06, 2l)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'TEST SHOP', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 10 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 2, sales: 0, return: 2, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;
    ctx.addProductToDailyGoods('PRD-001', 1.5);
    assert.ok(Number.isInteger(st.dailyTaken[0].taken) && st.dailyTaken[0].taken === 2);
    ctx.adjustDailyGoodQty('PRD-001', '');
    assert.strictEqual(st.dailyTaken[0].taken, 2);
  });

  testSync('FE-04', 'Shop balance validation, legacy phone 9092941154 & GAS URL migration (QA-08, 2f, 2p)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'BASE', area: 'Tollgate', previousBalance: 100 }],
        products: [], dailyTaken: [], sales: [], salesLog: [], payments: [],
        settings: {
          phone: '9677353982',
          googleSheetUrl: 'https://script.google.com/macros/s/AKfycbyjAcHv7CWQmhOKPUk4bjLGkAUB8B1Ohu9_iUGc-aJRXsF8__VxNY7dXypPP2rLKzZlhw/exec'
        }
      }
    });
    const st = ctx.__stateRef;
    assert.strictEqual(st.settings.phone, '9092941154');
    assert.strictEqual(st.settings.googleSheetUrl, ctx.__consts.DEFAULT_GOOGLE_SHEET_URL);

    // Also ensure previous v5 deployment URL migrates cleanly to the latest v8 endpoint
    const prevV5Payload = JSON.stringify({
      ...JSON.parse(ctx._localStore[ctx.__consts.STORAGE_KEY]),
      settings: {
        phone: '9092941154',
        googleSheetUrl: 'https://script.google.com/macros/s/AKfycbzPPGeviqUR5pLtX4zEjMbeWS7_Ntb8gIZ2Uvsgtk7PyPxb2uQiMLR3O04WEDsu3jnxyA/exec'
      }
    });
    ctx._localStore[ctx.__consts.STORAGE_KEY] = prevV5Payload;
    ctx.loadFromStorage();
    assert.strictEqual(st.settings.googleSheetUrl, ctx.__consts.DEFAULT_GOOGLE_SHEET_URL);

    ctx._elements.set('new-shop-name', { ...ctx._makeEl('new-shop-name'), value: 'NEG BAL SHOP' });
    ctx._elements.set('new-shop-area', { ...ctx._makeEl('new-shop-area'), value: 'Tollgate' });
    ctx._elements.set('new-shop-phone', { ...ctx._makeEl('new-shop-phone'), value: '' });
    ctx._elements.set('new-shop-landmark', { ...ctx._makeEl('new-shop-landmark'), value: '' });
    ctx._elements.set('new-shop-balance', { ...ctx._makeEl('new-shop-balance'), value: '-500' });
    ctx.handleAddShopSubmit({ preventDefault() {} });
    const negAdded = st.shops.find(s => s.name === 'NEG BAL SHOP');
    assert.ok(!negAdded || negAdded.previousBalance >= 0);
  });

  await testAsync('FE-05', 'Failed POST preserves pendingSyncQueue & newer price update bypasses stuck sale (2c, 2e)', async () => {
    let failPost = true;
    const remoteProds = [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 11, category: 'Health Drink', stock: 50 }];
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'TEST', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 11, category: 'Health Drink', stock: 50 }],
        dailyTaken: [], sales: [], salesLog: [], payments: [],
        settings: { googleSheetUrl: 'https://example.test/exec' }
      },
      fetchImpl: async (url, opts = {}) => {
        if (opts.method === 'POST') {
          const b = JSON.parse(opts.body);
          if (failPost || b.action === 'RECORD_SALE') {
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'error', message: 'fail' }) };
          }
          if (b.action === 'UPDATE_PRODUCT_PRICE') {
            remoteProds[0].rate = b.rate;
            remoteProds[0].stock = b.stock;
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'success', version: 8, syncVersion: '2' }) };
          }
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'success' }) };
        }
        return { ok: true, status: 200, json: async () => ({ status: 'success', version: 8, products: remoteProds }) };
      }
    });
    const st = ctx.__stateRef;
    await drainMicrotasks(4);
    ctx._elements.set('edit-prod-rate', { ...ctx._makeEl('edit-prod-rate'), value: '125.5' });
    ctx._elements.set('edit-prod-stock', { ...ctx._makeEl('edit-prod-stock'), value: '60' });
    ctx.handleEditPriceSubmit({ preventDefault() {} }, 'PRD-001');
    await drainMicrotasks();
    assert.strictEqual(st.products[0].rate, 125.5);
    assert.strictEqual(st.pendingSyncQueue.length, 1);

    await ctx.autoSyncFromSheet(true);
    assert.strictEqual(st.products[0].rate, 125.5, 'Pending local edit must survive autoSyncFromSheet');

    failPost = false;
    await ctx.retryPendingSync();
    assert.strictEqual(st.pendingSyncQueue.length, 0);
    assert.strictEqual(remoteProds[0].rate, 125.5);

    // Queue stuck RECORD_SALE alongside new price update
    st.pendingSyncQueue = [{ id: 'OLD-SALE', payload: { action: 'RECORD_SALE', sale: { id: 'BILL-OLD' } } }];
    ctx._elements.get('edit-prod-rate').value = '130';
    ctx._elements.get('edit-prod-stock').value = '50';
    ctx.handleEditPriceSubmit({ preventDefault() {} }, 'PRD-001');
    await drainMicrotasks();
    assert.strictEqual(remoteProds[0].rate, 130);
    assert.strictEqual(st.pendingSyncQueue.length, 1);
    assert.strictEqual(st.pendingSyncQueue[0].id, 'OLD-SALE');
  });

  await testAsync('FE-06', 'Daily Goods delta coalescing, single-trip syncVersion & Unknown action fallback (2n, 2i)', async () => {
    const calls = [];
    let simulateOldBackend = false;
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'TEST', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 0, sales: 0, return: 0, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [],
        settings: { googleSheetUrl: 'https://example.test/exec' }
      },
      fetchImpl: async (url, opts = {}) => {
        calls.push({ method: opts.method || 'GET', url, body: opts.body ? JSON.parse(opts.body) : null });
        if (opts.method === 'POST') {
          const b = JSON.parse(opts.body);
          if (simulateOldBackend && b.action === 'ADD_DAILY_GOOD') {
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'error', message: 'Unknown action: ADD_DAILY_GOOD' }) };
          }
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'success', version: 8, syncVersion: '42', dailyTaken: ctx.__stateRef.dailyTaken }) };
        }
        return { ok: true, status: 200, json: async () => ({ status: 'success', version: 8, syncVersion: '42', changed: false }) };
      }
    });
    const st = ctx.__stateRef;
    st.pendingSyncQueue = [];
    ctx.enqueueSyncPayload({ action: 'ADD_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 3 });
    ctx.enqueueSyncPayload({ action: 'ADD_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 2 });
    assert.strictEqual(st.pendingSyncQueue.length, 1);
    assert.strictEqual(st.pendingSyncQueue[0].payload.qty, 5);
    ctx.enqueueSyncPayload({ action: 'REMOVE_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 2 });
    assert.strictEqual(st.pendingSyncQueue[0].payload.qty, 3);
    ctx.enqueueSyncPayload({ action: 'REMOVE_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 3 });
    assert.strictEqual(st.pendingSyncQueue.length, 0);

    calls.length = 0;
    await ctx.syncWithGoogleSheet({ action: 'ADD_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 2 });
    assert.strictEqual(calls.length, 1);
    assert.strictEqual(st.settings.sheetSyncVersion, '42');

    await ctx.autoSyncFromSheet(true);
    assert.ok(calls[1].url.includes('action=GET_IF_CHANGED&since=42'));
    await ctx.autoSyncFromSheet(true);
    assert.ok(calls[2].url.includes('action=GET_IF_CHANGED&since=42'), 'Consecutive silent polls always use lightweight GET_IF_CHANGED');
    await ctx.autoSyncFromSheet(false);
    assert.ok(calls[3].url.includes('action=GET_ALL&force=1'));

    simulateOldBackend = true;
    calls.length = 0;
    await ctx.syncWithGoogleSheet({ action: 'ADD_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 5 });
    assert.ok(calls.some(c => c.body && c.body.action === 'UPDATE_DAILY_TAKEN'));
    assert.strictEqual(st.pendingSyncQueue.length, 0);
  });

  testSync('FE-07', 'Active cart unit rate updates automatically when Sheet price changes mid-billing (QA-10)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 118, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 118, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    ctx.addToCart('PRD-001');
    ctx.applyRemotePayloadToState({
      status: 'success', version: 8,
      products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 150, category: 'Health Drink', stock: 50 }],
      dailyTaken: [{ productName: '200GM BOOST(B)', rate: 150, taken: 10, sales: 0, return: 10, salesPrice: 0 }]
    });
    assert.strictEqual(ctx.__stateRef.cart[0].rate, 150);
  });

  testSync('FE-08', 'Multi-day due accumulation + partial collections + overpayment handling (QA-11, QA-13)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'ANNAPOORNA TEA', area: 'Samayapuram', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '3ROSE', rate: 1000, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 1000, taken: 20, sales: 0, return: 20, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;
    st.currentShopId = 'SHP-001';
    ctx.addToCart('PRD-001'); ctx.updateCartQty('PRD-001', 5);
    ctx._elements.get('pos-amount-paid').value = '3000';
    ctx.completeSale('save');
    assert.strictEqual(st.shops[0].previousBalance, 2000);

    ctx.addToCart('PRD-001');
    ctx._elements.get('pos-amount-paid').value = '2500';
    ctx.completeSale('save');
    assert.strictEqual(st.shops[0].previousBalance, 500);

    ctx._elements.set('payment-amount', { ...ctx._makeEl('payment-amount'), value: '200' });
    ctx._elements.set('payment-mode', { ...ctx._makeEl('payment-mode'), value: 'Cash' });
    ctx._elements.set('payment-notes', { ...ctx._makeEl('payment-notes'), value: 'Part 200' });
    ctx.handleCollectPaymentSubmit({ preventDefault() {} }, 'SHP-001');
    assert.strictEqual(st.shops[0].previousBalance, 300);

    // Overpaying ₹500 when only ₹300 due warns user
    ctx._elements.get('payment-amount').value = '500';
    ctx.handleCollectPaymentSubmit({ preventDefault() {} }, 'SHP-001');
    assert.ok(ctx._alerts.length >= 1, 'Overpayment triggers warning alert');
    assert.strictEqual(st.shops[0].previousBalance, 300, 'Overpayment does not corrupt ledger');
  });

  testSync('FE-09', 'POS Credit mode zeroes paid amount (QA-12), clean decimals (QA-14) & no -0 money (R2-04)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'TEST', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: 'COLD COFFEE', rate: 37.3, category: 'Milk Drink', stock: 50 }],
        dailyTaken: [{ productName: 'COLD COFFEE', rate: 37.3, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    assert.strictEqual(Object.is(ctx.roundMoney(-0), 0), true, 'roundMoney(-0) must return positive 0');
    assert.strictEqual(Object.is(ctx.roundMoney(-0.001), 0), true, 'roundMoney(-0.001) must return positive 0');

    const st = ctx.__stateRef;
    st.currentShopId = 'SHP-001';
    ctx.addToCart('PRD-001');
    ctx.updateCartQty('PRD-001', 3);
    const html = ctx.renderPOSView();
    assert.ok(!html.includes('111.899999'), 'Decimal subtotal must render cleanly without binary float tail');
    assert.ok(/value="Credit"[^>]*onchange="onChangePaymentMode\('Credit'\)"/i.test(html));

    ctx._elements.get('pos-amount-paid').value = '111.9';
    ctx.onChangePaymentMode('Credit');
    assert.strictEqual(ctx._elements.get('pos-amount-paid').value, '0');
    ctx._paymentModeRadios = [
      { value: 'Cash', checked: false },
      { value: 'UPI', checked: false },
      { value: 'Credit', checked: true }
    ];
    ctx.completeSale('save');
    assert.strictEqual(st.sales[0].amountPaid, 0);
    assert.strictEqual(st.sales[0].remainingBalance, 111.9);
  });

  testSync('FE-10', 'Cross-device receipt rate vs prevBal (QA-15) & historical price-drop safe clamp (R2-07b)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-002', slNo: 2, name: 'ANNAPOORNA TEA', area: 'Samayapuram', previousBalance: 1500, shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM' }],
        products: [{ id: 'PRD-001', slNo: 1, name: '3ROSE', rate: 500, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 500, taken: 10, sales: 2, return: 8, salesPrice: 1000 }],
        sales: [],
        salesLog: [
          {
            date: new Date().toISOString(),
            id: 'BILL-SYNC1',
            shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
            shopName: 'ANNAPOORNA TEA',
            area: 'Samayapuram',
            productName: '3ROSE',
            qty: 2,
            remainingStock: 8,
            total: 3000,
            amountPaid: 1500,
            balance: 1500,
            cashType: 'Cash'
          },
          {
            // Simulated price drop AFTER historical bill was recorded at ₹600/unit -> row total ₹1200, while current catalog rate is ₹500
            date: new Date().toISOString(),
            id: 'BILL-OLD-HIGHRATE',
            shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
            shopName: 'ANNAPOORNA TEA',
            area: 'Samayapuram',
            productName: '3ROSE',
            qty: 2,
            remainingStock: 8,
            total: 1200,
            amountPaid: 1200,
            balance: 0,
            cashType: 'Cash'
          }
        ],
        payments: [], settings: { googleSheetUrl: '' }
      }
    });
    ctx.viewReceipt('BILL-SYNC1');
    const recHtml = ctx._elements.get('modal-container').innerHTML;
    assert.ok(!recHtml.includes('₹1500'), 'Must not inflate unit rate using prevBal');
    assert.ok(recHtml.includes('500') && recHtml.includes('2,000.00'));

    const bills = ctx.getMergedBills({ ignoreRecentReset: true });
    const oldHigh = bills.find(b => b.id === 'BILL-OLD-HIGHRATE');
    assert.ok(oldHigh.previousBalance >= 0, 'Historical price drop must never yield negative previousBalance');
    assert.ok(bills.every(b => b.subtotal >= 0 && b.previousBalance >= 0));
  });

  testSync('FE-11', 'Overview Cash Collected includes Pay Dues collections (QA-16)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'ANNAPOORNA TEA', area: 'Samayapuram', previousBalance: 1000, shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM' }],
        products: [], dailyTaken: [], sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    ctx._elements.set('payment-amount', { ...ctx._makeEl('payment-amount'), value: '400' });
    ctx._elements.set('payment-mode', { ...ctx._makeEl('payment-mode'), value: 'Cash' });
    ctx._elements.set('payment-notes', { ...ctx._makeEl('payment-notes'), value: 'Due pay' });
    ctx.handleCollectPaymentSubmit({ preventDefault() {} }, 'SHP-001');
    const overview = ctx.renderOverviewView();
    assert.ok(overview.includes('400.00'));
  });

  await testAsync('FE-12', 'Manual Sheet edits & deleted SALES LOG / PAYMENTS LOG rows prune locally (2p, R2-01)', async () => {
    const nowIso = new Date().toISOString();
    let phase = 1;
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SRI BALAJI BHAVAN', area: 'Tollgate', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', previousBalance: 136 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 118, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 118, taken: 5, sales: 2, return: 3, salesPrice: 236 }],
        sales: [
          { id: 'BILL-KEEP', date: nowIso, shopId: 'SHP-001', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', items: [{ name: '200GM BOOST(B)', qty: 2, rate: 118 }], totalAmount: 236, amountPaid: 100, remainingBalance: 136, paymentMode: 'Cash' },
          { id: 'BILL-DEL', date: nowIso, shopId: 'SHP-001', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 118 }], totalAmount: 118, amountPaid: 118, remainingBalance: 0, paymentMode: 'Cash' }
        ],
        salesLog: [],
        payments: [
          { id: 'PAY-SYNCED-DEL', date: nowIso, shopName: 'SRI BALAJI BHAVAN', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', amount: 50, mode: 'Cash', _syncedToSheet: true },
          { id: 'PAY-OFFLINE-KEEP', date: nowIso, shopName: 'SRI BALAJI BHAVAN', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', amount: 25, mode: 'Cash' }
        ],
        pendingSyncQueue: [{ id: 'Q-PAY-OFFLINE', payload: { action: 'RECORD_PAYMENT', payment: { id: 'PAY-OFFLINE-KEEP', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', amount: 25 } } }],
        settings: { googleSheetUrl: 'https://example.test/exec', sheetSyncVersion: '50' }
      },
      fetchImpl: async (url, opts = {}) => {
        if (opts.method === 'POST') {
          const b = JSON.parse(opts.body);
          if (b.action === 'RECORD_PAYMENT') {
            return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'error', message: 'Offline pause' }) };
          }
          return { ok: true, status: 200, text: async () => JSON.stringify({ status: 'success' }) };
        }
        if (phase === 1) {
          return {
            ok: true, status: 200,
            json: async () => ({
              status: 'success', version: 8, syncVersion: '51', timestamp: nowIso,
              products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 118, category: 'Health Drink', stock: 50 }],
              shops: [{ id: 'SHP-001', slNo: 1, name: 'SRI BALAJI BHAVAN', area: 'Tollgate', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', phone: '9876543210', previousBalance: 136 }],
              dailyTaken: [{ productName: '200GM BOOST(B)', rate: 118, taken: 5, sales: 2, return: 3, salesPrice: 236 }],
              salesLog: [
                { date: nowIso, id: 'BILL-KEEP', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', productName: '200GM BOOST(B)', qty: 2, remainingStock: 3, total: 236, amountPaid: 100, balance: 136, cashType: 'Cash' },
                { date: nowIso, id: 'BILL-DEL', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', productName: '200GM BOOST(B)', qty: 1, remainingStock: 2, total: 118, amountPaid: 118, balance: 0, cashType: 'Cash' }
              ],
              payments: [
                { id: 'PAY-SYNCED-DEL', date: nowIso, shopName: 'SRI BALAJI BHAVAN', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', amount: 50, mode: 'Cash' }
              ]
            })
          };
        }
        // Phase 2: BILL-DEL & PAY-SYNCED-DEL deleted directly in Google Sheet!
        return {
          ok: true, status: 200,
          json: async () => ({
            status: 'success', version: 8, syncVersion: '52', timestamp: nowIso,
            products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 250, category: 'Health Drink', stock: 99 }],
            shops: [{ id: 'SHP-001', slNo: 1, name: 'SRI BALAJI BHAVAN', area: 'Tollgate', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', phone: '', previousBalance: 55 }],
            dailyTaken: [{ productName: '200GM BOOST(B)', rate: 250, taken: 12, sales: 2, return: 10, salesPrice: 500 }],
            salesLog: [
              { date: nowIso, id: 'BILL-KEEP', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', productName: '200GM BOOST(B)', qty: 2, remainingStock: 10, total: 236, amountPaid: 236, balance: 0, cashType: 'UPI' }
            ],
            payments: []
          })
        };
      }
    });
    const st = ctx.__stateRef;
    await drainMicrotasks(4);

    // Verify R2-01 directly: unsynced local payment (!lp._syncedToSheet) is preserved while deleted _syncedToSheet payment is pruned
    st.pendingSyncQueue = [];
    ctx.applyRemotePayloadToState({
      status: 'success', version: 8, syncVersion: '51b', timestamp: nowIso,
      salesLog: [
        { date: nowIso, id: 'BILL-KEEP', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', shopName: 'SRI BALAJI BHAVAN', area: 'Tollgate', productName: '200GM BOOST(B)', qty: 2, remainingStock: 3, total: 236, amountPaid: 100, balance: 136, cashType: 'Cash' }
      ],
      payments: []
    });
    assert.ok(st.payments.some(p => p.id === 'PAY-OFFLINE-KEEP'), 'Unsynced local payment preserved');
    assert.ok(!st.payments.some(p => p.id === 'PAY-SYNCED-DEL'), 'R2-01: Deleted PAYMENTS LOG row pruned while keeping unsynced payment');

    // Now test full Phase 1 -> Phase 2 autoSyncFromSheet flow deleting BOTH a bill & a synced payment directly in Sheet
    st.payments = [{ id: 'PAY-SYNCED-DEL', date: nowIso, shopName: 'SRI BALAJI BHAVAN', shopKey: 'SRI-BALAJI-BHAVAN__TOLLGATE', amount: 50, mode: 'Cash', _syncedToSheet: true }];
    phase = 1;
    await ctx.autoSyncFromSheet(true, { forceFresh: true });
    assert.strictEqual(ctx.getMergedBills().length, 2);
    assert.ok(st.payments.some(p => p.id === 'PAY-SYNCED-DEL'));

    phase = 2;
    await ctx.autoSyncFromSheet(true, { forceFresh: true });
    assert.strictEqual(ctx.getMergedBills().length, 1, 'Deleted SALES LOG row pruned');
    assert.strictEqual(ctx.getMergedBills()[0].amountPaid, 236);
    assert.ok(!st.payments.some(p => p.id === 'PAY-SYNCED-DEL'), 'R2-01: Deleted PAYMENTS LOG row pruned via autoSyncFromSheet');
    assert.strictEqual(st.shops[0].previousBalance, 55);
  });

  testSync('FE-13', 'Deleted-shop completeSale guard (QA-17) & corrupted storage recovery (QA-23)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0 }],
        products: [{ id: 'PRD-001', slNo: 1, name: '3ROSE', rate: 500, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 500, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    ctx.__stateRef.currentShopId = 'SHP-DELETED';
    ctx.addToCart('PRD-001');
    ctx.completeSale('save');
    assert.ok(ctx._alerts.length > 0);

    const recovered = makeAppContext({ initialStorage: '{BROKEN_JSON' });
    assert.strictEqual(recovered.__stateRef.shops.length, 212);
    assert.strictEqual(recovered.__stateRef.products.length, 52);
  });

  testSync('FE-14', 'Duplicate-name Shop isolation & offline flush to Code.gs v8 (2q, QA-18)', () => {
    const sheets = {
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '200GM BOOST(B)', 100, 'Health Drink', 50]]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '200GM BOOST(B)', 100, 10, 0, 10, 0]]),
      'SHOPS': createMockSheet('SHOPS', [
        ['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'],
        [1, 'SIVA TEA', 'TOLGATE', '', 100, '', 'SIVA-TEA__TOLLGATE'],
        [2, 'SIVA TEA', 'TOLGATE', '', 0, 'Bypass', 'SIVA-TEA__TOLLGATE__BYPASS']
      ])
    };
    const { ctx: gas } = makeGasContext(sheets);
    const appCtx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 100, landmark: '', shopKey: 'SIVA-TEA__TOLLGATE' },
          { id: 'SHP-002', slNo: 2, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0, landmark: 'Bypass', shopKey: 'SIVA-TEA__TOLLGATE__BYPASS' }
        ],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 40 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = appCtx.__stateRef;
    appCtx._elements.set('new-shop-name', { ...appCtx._makeEl('new-shop-name'), value: 'SIVA TEA' });
    appCtx._elements.set('new-shop-area', { ...appCtx._makeEl('new-shop-area'), value: 'Samayapuram' });
    appCtx._elements.set('new-shop-phone', { ...appCtx._makeEl('new-shop-phone'), value: '9876543210' });
    appCtx._elements.set('new-shop-landmark', { ...appCtx._makeEl('new-shop-landmark'), value: 'Temple Road' });
    appCtx._elements.set('new-shop-balance', { ...appCtx._makeEl('new-shop-balance'), value: '0' });
    appCtx.handleAddShopSubmit({ preventDefault() {} });

    const newShop = st.shops.find(s => s.area === 'Samayapuram');
    st.currentShopId = newShop.id;
    appCtx.addToCart('PRD-001');
    appCtx.updateCartQty('PRD-001', 5);
    appCtx._elements.get('pos-amount-paid').value = '200';
    appCtx.completeSale('save');

    appCtx._elements.set('edit-shop-name', { ...appCtx._makeEl('edit-shop-name'), value: 'SIVA TEA' });
    appCtx._elements.set('edit-shop-area', { ...appCtx._makeEl('edit-shop-area'), value: 'Samayapuram' });
    appCtx._elements.set('edit-shop-phone', { ...appCtx._makeEl('edit-shop-phone'), value: '9876543210' });
    appCtx._elements.set('edit-shop-landmark', { ...appCtx._makeEl('edit-shop-landmark'), value: 'Main Gate' });
    appCtx.handleEditShopSubmit({ preventDefault() {} }, newShop.id);

    for (const q of st.pendingSyncQueue) {
      const r = callGasPost(gas, q.payload);
      assert.strictEqual(r.status, 'success');
    }
    const sivaSheet = sheets['SHOPS']._rows.filter(r => r[1] === 'SIVA TEA');
    assert.strictEqual(sivaSheet[0][4], 100);
    assert.strictEqual(sivaSheet[1][4], 0);
    assert.strictEqual(sivaSheet[2][4], 300);
    assert.strictEqual(sivaSheet[2][6], 'SIVA-TEA__SAMAYAPURAM__MAIN-GATE');
    assert.strictEqual(sheets['SALES LOG']._rows[1][11], 'SIVA-TEA__SAMAYAPURAM__MAIN-GATE');
  });

  testSync('FE-15', 'R2-02: Switching POS Route clears mismatched selected shop from previous route', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-015', slNo: 15, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0, shopKey: 'SIVA-TEA__TOLLGATE' },
          { id: 'SHP-111', slNo: 111, name: 'SIVA TEA', area: 'Samayapuram', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM' }
        ],
        products: [], dailyTaken: [], sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;
    ctx.setPOSRoute('Tollgate');
    ctx.onSelectPOSShop('SHP-015');
    assert.strictEqual(st.currentShopId, 'SHP-015');

    // Switch to Samayapuram -> Tollgate shop must NOT stay billed secretly!
    ctx.setPOSRoute('Samayapuram');
    assert.strictEqual(st.currentShopId, '', 'Cross-route switch must clear non-matching Tollgate shop');
    assert.strictEqual(st.currentShopKey, '');

    // Switching back to 'All' keeps matching shop if already selected
    ctx.onSelectPOSShop('SHP-111');
    ctx.setPOSRoute('All');
    assert.strictEqual(st.currentShopId, 'SHP-111', 'Route=All preserves selected shop');
  });

  testSync('FE-16', 'Mobile session workspace persistence & Escape closes modals/dialogs (2r)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-111', slNo: 111, name: 'SIVA TEA', area: 'Samayapuram', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM' }],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;
    st.activeRoute = 'Samayapuram';
    st.currentShopId = 'SHP-111';
    st.currentShopKey = 'SIVA-TEA__SAMAYAPURAM';
    st.posPaymentMode = 'Credit';
    st.cart = [{ productId: 'PRD-001', name: '200GM BOOST(B)', rate: 100, unit: 'pkt', qty: 4 }];
    ctx.saveToStorage();

    st.activeRoute = 'All';
    st.currentShopId = '';
    st.currentShopKey = '';
    st.posPaymentMode = 'Cash';
    st.cart = [];
    ctx.loadFromStorage();

    assert.strictEqual(st.activeRoute, 'Samayapuram');
    assert.strictEqual(st.currentShopId, 'SHP-111');
    assert.strictEqual(st.posPaymentMode, 'Credit');
    assert.strictEqual(st.cart.length, 1);

    ctx.openFreshListDialog();
    assert.strictEqual(ctx._elements.get('fresh-list-dialog').open, true);
    ctx._elements.get('modal-container').innerHTML = '<div>modal</div>';
    ctx.closeAllDialogsAndModals();
    assert.strictEqual(ctx._elements.get('fresh-list-dialog').open, false);
    assert.strictEqual(ctx._elements.get('modal-container').innerHTML, '');
  });

  testSync('FE-17', 'R2-03: Cross-tab storage event reloads state without triggering saveToStorage loop', () => {
    const ctx = makeAppContext();
    const sk = ctx.__consts.STORAGE_KEY;
    ctx._resetSetItemCalls();
    const updatedPayload = JSON.stringify({
      ...JSON.parse(ctx._localStore[sk]),
      activeRoute: 'Tollgate'
    });
    ctx._localStore[sk] = updatedPayload;
    ctx._dispatchWindowEvent('storage', { key: sk, newValue: updatedPayload });
    assert.strictEqual(ctx.__stateRef.activeRoute, 'Tollgate');
    assert.strictEqual(ctx._getSetItemCalls(), 0, 'Cross-tab storage handler must NOT write back to localStorage');
  });

  testSync('FE-18', 'Security & Persistence: XSS escaping (QA-20), CSV formula guard (QA-21), Supplier sync queue (QA-22)', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: '=HYPERLINK("https://evil.test","Click")', area: 'Tollgate', phone: '<img src=x onerror=alert(1)>', previousBalance: 100, shopKey: 'TEST__TOLLGATE' }],
        products: [], dailyTaken: [],
        sales: [{ id: "B1');alert(1);//", date: new Date().toISOString(), shopId: 'SHP-001', shopName: 'TEST', area: 'Tollgate', items: [], totalAmount: 100, amountPaid: 100, remainingBalance: 0 }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const overviewHtml = ctx.renderOverviewView();
    assert.ok(!overviewHtml.includes("viewReceipt('B1');alert(1);//')"), 'Single quotes inside onclick must be escaped');
    ctx.openShopLedger('SHP-001');
    assert.ok(!ctx._elements.get('modal-container').innerHTML.includes('<img src=x onerror=alert(1)>'), 'HTML phone must be escaped');

    ctx.exportShopsCSV();
    const csv = ctx._getLastBlobParts().join('');
    assert.ok(!csv.includes('"=HYPERLINK'), 'CSV formula injection must be prefixed');

    const beforeQueue = ctx.__stateRef.pendingSyncQueue.length;
    ctx._elements.set('new-sup-name', { ...ctx._makeEl('new-sup-name'), value: 'NEW QA SUPPLIER' });
    ctx._elements.set('new-sup-contact', { ...ctx._makeEl('new-sup-contact'), value: 'Ravi' });
    ctx._elements.set('new-sup-phone', { ...ctx._makeEl('new-sup-phone'), value: '9876543210' });
    ctx._elements.set('new-sup-prods', { ...ctx._makeEl('new-sup-prods'), value: 'Tea' });
    ctx.handleAddSupplierSubmit({ preventDefault() {} });
    assert.strictEqual(ctx.__stateRef.pendingSyncQueue.length, beforeQueue + 1);
  });

  testSync('FE-19', 'R2-06: All modal dialogs emit accessible role="dialog" aria-modal="true" & numeric inputmodes', () => {
    const nowIso = new Date().toISOString();
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 200, shopKey: 'SIVA-TEA__TOLLGATE' }],
        products: [{ id: 'PRD-001', slNo: 1, name: '3ROSE', rate: 500, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 500, taken: 5, sales: 1, return: 4, salesPrice: 500 }],
        sales: [{ id: 'BILL-A11Y', date: nowIso, shopId: 'SHP-001', shopKey: 'SIVA-TEA__TOLLGATE', shopName: 'SIVA TEA', area: 'Tollgate', items: [{ name: '3ROSE', qty: 1, rate: 500 }], totalAmount: 500, amountPaid: 300, remainingBalance: 200, paymentMode: 'Cash' }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const modal = ctx._elements.get('modal-container');
    for (const [label, fn] of [
      ['openAddProductModal', () => ctx.openAddProductModal()],
      ['openEditPriceModal', () => ctx.openEditPriceModal('PRD-001')],
      ['openAddShopModal', () => ctx.openAddShopModal()],
      ['openEditShopModal', () => ctx.openEditShopModal('SHP-001')],
      ['openCollectPaymentModal', () => ctx.openCollectPaymentModal('SHP-001')],
      ['openShopLedger', () => ctx.openShopLedger('SHP-001')],
      ['openAddSupplierModal', () => ctx.openAddSupplierModal()],
      ['viewReceipt', () => ctx.viewReceipt('BILL-A11Y')]
    ]) {
      fn();
      assert.ok(modal.innerHTML.includes('role="dialog"') && modal.innerHTML.includes('aria-modal="true"'), `${label} must include role="dialog" aria-modal="true"`);
    }
    const dgHtml = ctx.renderDailyGoodsView();
    assert.ok(dgHtml.includes('inputmode="numeric"'), 'Daily Goods qty input must declare inputmode="numeric"');
    ctx.openAddProductModal();
    assert.ok(modal.innerHTML.includes('inputmode="decimal"') && modal.innerHTML.includes('inputmode="numeric"'));
    ctx.openAddShopModal();
    assert.ok(modal.innerHTML.includes('inputmode="decimal"'));
  });

  console.log('\n=== Suite C: Shared Live Session, Thread Lock, Atomic Replayability & Deferred Sheet Sync ===');

  function makeSharedSessionGasFixture() {
    const ssSheets = {
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [
        ['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'],
        [1, '200GM BOOST(B)', 100, 'Health Drink', 50],
        [2, '3ROSE', 500, 'Tea', 40]
      ]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [
        ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'],
        [1, '200GM BOOST(B)', 100, 0, 0, 0, 0],
        [2, '3ROSE', 500, 0, 0, 0, 0],
        ['TOTAL', '', '', 0, 0, 0, 0]
      ]),
      'SHOPS': createMockSheet('SHOPS', [
        ['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'],
        [1, 'SIVA TEA', 'TOLGATE', '', 0, '', 'SIVA-TEA__TOLLGATE'],
        [2, 'SIVA TEA', 'SAMAYAPURAM', '', 100, 'Temple Road', 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD']
      ]),
      'SALES LOG': createMockSheet('SALES LOG', [
        ['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID']
      ]),
      'PAYMENTS LOG': createMockSheet('PAYMENTS LOG', [
        ['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']
      ])
    };
    const { ctx: gas, scriptProps, scriptCache } = makeGasContext(ssSheets);
    return { gas, ssSheets, scriptProps, scriptCache };
  }

  testSync('SS-01', 'PING & GET_SESSION_STATUS advertise Shared Session capability & initial seq=0', () => {
    const { gas } = makeSharedSessionGasFixture();
    const ping = callGasGet(gas, { action: 'PING' });
    assert.strictEqual(ping.version, 8);
    assert.strictEqual(ping.sessionSupported, true);
    const status = callGasGet(gas, { action: 'GET_SESSION_STATUS' });
    assert.strictEqual(status.status, 'success');
    assert.strictEqual(status.dirtyCount, 0);
    assert.strictEqual(status.sessionSeq, 0);
  });

  testSync('SS-02', 'SESSION_PUSH_OP updates shared cache across devices with ZERO instant Sheet writes & fast GET_SESSION_DELTA', () => {
    const { gas, ssSheets } = makeSharedSessionGasFixture();

    const op1 = callGasPost(gas, {
      action: 'SESSION_PUSH_OP',
      op: { opId: 'OP-A1', clientId: 'DEV-LAPTOP', baseSeq: 0, action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 10 }
    });
    assert.strictEqual(op1.status, 'success');
    assert.strictEqual(op1.sessionSeq, 1);
    assert.strictEqual(op1.dirtyCount, 1);
    assert.strictEqual(op1.products.find(p => p.name === '3ROSE').stock, 30);
    assert.strictEqual(op1.dailyTaken.find(d => d.productName === '3ROSE').taken, 10);

    // Crucial: Google Sheet rows MUST remain untouched during Shared Session ops!
    assert.strictEqual(ssSheets['PRODUCT RATE']._rows[2][4], 40, 'Sheet warehouse stock untouched prior to flush');
    assert.strictEqual(ssSheets['DAILY TAKEN']._rows[2][3], 0, 'Sheet daily taken untouched prior to flush');

    const op2 = callGasPost(gas, {
      action: 'SESSION_PUSH_OP',
      op: {
        opId: 'OP-A2',
        clientId: 'DEV-LAPTOP',
        baseSeq: 1,
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-SS-1',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          landmark: 'Temple Road',
          previousBalance: 100,
          totalAmount: 1600,
          amountPaid: 600,
          remainingBalance: 1000,
          paymentMode: 'Cash',
          items: [{ name: '3ROSE', qty: 3, rate: 500 }]
        }
      }
    });
    assert.strictEqual(op2.sessionSeq, 2);
    assert.strictEqual(op2.dirtyCount, 2);
    assert.strictEqual(ssSheets['SHOPS']._rows[2][4], 100, 'Sheet shop balance untouched prior to flush');
    assert.strictEqual(ssSheets['SALES LOG']._rows.length, 1, 'Sheet SALES LOG header-only prior to flush');

    // Second mobile device polling at sinceSeq=0 gets immediate real-time shared snapshot; polling at sinceSeq=2 gets fast changed=false
    const mobileDelta = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    assert.strictEqual(mobileDelta.changed, true);
    assert.strictEqual(mobileDelta.sessionSeq, 2);
    assert.strictEqual(mobileDelta.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD').previousBalance, 1000);
    assert.strictEqual(mobileDelta.dailyTaken.find(d => d.productName === '3ROSE').sales, 3);

    const idleDelta = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '2' });
    assert.strictEqual(idleDelta.changed, false);
    assert.strictEqual(idleDelta.dirtyCount, 2);
  });

  testSync('SS-03', 'Idempotent Replayability: Retrying duplicate opId is a safe no-op with zero double charge', () => {
    const { gas } = makeSharedSessionGasFixture();
    const saleOp = {
      opId: 'OP-RETRY-99',
      clientId: 'DEV-MOB',
      baseSeq: 0,
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-IDEMP-1', shopName: 'SIVA TEA', area: 'Samayapuram', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', amount: 40, mode: 'UPI' }
    };
    const r1 = callGasPost(gas, { action: 'SESSION_PUSH_OP', op: saleOp });
    assert.strictEqual(r1.status, 'success');
    assert.strictEqual(r1.sessionSeq, 1);
    assert.strictEqual(r1.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD').previousBalance, 60);

    // Exact same opId retried after mobile network drop
    const r2 = callGasPost(gas, { action: 'SESSION_PUSH_OP', op: saleOp });
    assert.strictEqual(r2.status, 'success');
    assert.strictEqual(r2.duplicate, true);
    assert.strictEqual(r2.sessionSeq, 1, 'Sequence must NOT increment on duplicate retry');
    assert.strictEqual(r2.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD').previousBalance, 60, 'Due balance must NOT double-deduct');
  });

  testSync('SS-04', 'Atomic Rollback & Thread Lock: Failed batch op mutates ZERO shared state and releases LockService', () => {
    const { gas } = makeSharedSessionGasFixture();
    const lockBefore = gas.__getLockCounts();
    const badBatch = callGasPost(gas, {
      action: 'SESSION_PUSH_OP',
      ops: [
        { opId: 'OP-BATCH-1', action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 5 },
        { opId: 'OP-BATCH-2', action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 999 } // Exceeds warehouse!
      ]
    });
    assert.strictEqual(badBatch.status, 'error');
    const afterDelta = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '' });
    assert.strictEqual(afterDelta.sessionSeq, 0, 'Session sequence stayed 0 after failed atomic batch');
    assert.strictEqual(afterDelta.products.find(p => p.name === '3ROSE').stock, 40, 'OP-BATCH-1 rolled back atomically');
    const lockAfter = gas.__getLockCounts();
    assert.strictEqual(lockAfter.acquire - lockBefore.acquire, lockAfter.release - lockBefore.release, 'LockService released even on rollback error');
  });

  testSync('SS-05', 'CacheService Eviction Recovery: Rebuilds exact session state by replaying chunked Properties op-log', () => {
    const { gas, scriptCache } = makeSharedSessionGasFixture();
    callGasPost(gas, { action: 'SESSION_PUSH_OP', op: { opId: 'OP-EV-1', action: 'ADD_DAILY_GOOD', productName: '200GM BOOST(B)', qty: 6 } });
    callGasPost(gas, { action: 'SESSION_PUSH_OP', op: { opId: 'OP-EV-2', action: 'RECORD_PAYMENT', payment: { id: 'PAY-EV', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', shopName: 'SIVA TEA', amount: 25, mode: 'Cash' } } });

    // Wipe ALL CacheService keys simulating 6-hour cache expiration
    Object.keys(scriptCache).forEach(k => delete scriptCache[k]);

    const recovered = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    assert.strictEqual(recovered.status, 'success');
    assert.strictEqual(recovered.sessionSeq, 2);
    assert.strictEqual(recovered.dirtyCount, 2);
    assert.strictEqual(recovered.products.find(p => p.name === '200GM BOOST(B)').stock, 44);
    assert.strictEqual(recovered.dailyTaken.find(d => d.productName === '200GM BOOST(B)').taken, 6);
    assert.strictEqual(recovered.shops.find(s => s.shopKey === 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD').previousBalance, 75);
  });

  testSync('SS-06', 'FLUSH_SESSION_TO_SHEET commits pending ops atomically to Sheets and clears dirtyCount idempotently', () => {
    const { gas, ssSheets } = makeSharedSessionGasFixture();
    callGasPost(gas, { action: 'SESSION_PUSH_OP', op: { opId: 'OP-FL-1', action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 8 } });
    callGasPost(gas, {
      action: 'SESSION_PUSH_OP',
      op: {
        opId: 'OP-FL-2',
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-FLUSH-1',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          previousBalance: 100,
          totalAmount: 1100,
          amountPaid: 500,
          remainingBalance: 600,
          paymentMode: 'UPI',
          items: [{ name: '3ROSE', qty: 2, rate: 500 }]
        }
      }
    });

    const flushRes = callGasPost(gas, { action: 'FLUSH_SESSION_TO_SHEET' });
    assert.strictEqual(flushRes.status, 'success');
    assert.strictEqual(flushRes.flushedCount, 2);
    assert.strictEqual(flushRes.dirtyCount, 0);
    assert.strictEqual(ssSheets['PRODUCT RATE']._rows[2][4], 32);
    assert.strictEqual(ssSheets['DAILY TAKEN']._rows[2][3], 8);
    assert.strictEqual(ssSheets['DAILY TAKEN']._rows[2][4], 2);
    assert.strictEqual(ssSheets['SHOPS']._rows[2][4], 600);
    assert.strictEqual(ssSheets['SALES LOG']._rows.length, 2);

    // Repeating flush stays idempotent (0 ops replayed)
    const flushAgain = callGasPost(gas, { action: 'FLUSH_SESSION_TO_SHEET' });
    assert.strictEqual(flushAgain.flushedCount, 0);
    assert.strictEqual(ssSheets['SALES LOG']._rows.length, 2);
  });

  testSync('SS-07', 'REFRESH_SHARED_SESSION merges direct manual Sheet edits underneath uncommitted pendingOps', () => {
    const { gas, ssSheets } = makeSharedSessionGasFixture();
    callGasPost(gas, { action: 'SESSION_PUSH_OP', op: { opId: 'OP-MRG-1', action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 5 } });

    // Admin directly edits BOOST price on Google Sheet while 3ROSE Shared Session op is still uncommitted!
    ssSheets['PRODUCT RATE']._rows[1][2] = 199;
    const merged = callGasPost(gas, { action: 'REFRESH_SHARED_SESSION' });
    assert.strictEqual(merged.status, 'success');
    assert.strictEqual(merged.products.find(p => p.name === '200GM BOOST(B)').rate, 199, 'Manual Sheet edit pulled into Shared Session');
    assert.strictEqual(merged.dailyTaken.find(d => d.productName === '3ROSE').taken, 5, 'Uncommitted Shared Session op cleanly preserved & replayed');
    assert.strictEqual(merged.dirtyCount, 1);
  });

  await testAsync('SS-08', 'Frontend Shared Session client coalesces offline ops, preserves opId, flushes on disable & falls back cleanly', async () => {
    const { gas, ssSheets } = makeSharedSessionGasFixture();
    const wireActions = [];
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-002', slNo: 2, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', previousBalance: 100 }],
        products: [{ id: 'PRD-002', slNo: 2, name: '3ROSE', rate: 500, category: 'Tea', stock: 40 }],
        dailyTaken: [{ productName: '3ROSE', rate: 500, taken: 0, sales: 0, return: 0, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [],
        settings: { googleSheetUrl: 'https://mock.gas/exec', sharedSessionEnabled: true }
      },
      fetchImpl: async (url, opts = {}) => {
        if (opts.method === 'POST') {
          const parsedBody = JSON.parse(opts.body);
          wireActions.push(parsedBody.action);
          const out = callGasPost(gas, parsedBody);
          return { ok: true, status: 200, text: async () => JSON.stringify(out) };
        }
        const u = new URL(url);
        const params = Object.fromEntries(u.searchParams.entries());
        wireActions.push(params.action);
        const out = callGasGet(gas, params);
        return { ok: true, status: 200, json: async () => out };
      }
    });
    const st = ctx.__stateRef;
    await drainMicrotasks(6);

    ctx.addProductToDailyGoods('PRD-002', 4);
    await drainMicrotasks(6);
    assert.ok(wireActions.includes('SESSION_PUSH_OP'));
    assert.strictEqual(st.settings.sharedSessionDirtyCount, 1);
    assert.strictEqual(ssSheets['DAILY TAKEN']._rows[2][3], 0, 'Google Sheet stayed untouched in Shared Session mode');

    // Switching off Shared Session automatically flushes uncommitted shared ops to Sheet!
    await ctx.toggleSharedSessionMode(false);
    await drainMicrotasks(6);
    assert.ok(wireActions.includes('FLUSH_SESSION_TO_SHEET'));
    assert.strictEqual(st.settings.sharedSessionEnabled, false);
    assert.strictEqual(ssSheets['DAILY TAKEN']._rows[2][3], 4, 'Disabling Shared Session flushed to Google Sheet safely');
  });

  console.log('\n=== Suite D: Print-Matched Vector PDF Receipts & WhatsApp PDF Sharing ===');

  testSync('PDF-01', 'Single Source of Truth: Print DOM and Vector PDF consume identical buildReceiptViewModel fields', () => {
    const nowIso = new Date().toISOString();
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-111', slNo: 111, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', previousBalance: 500 }],
        products: [], dailyTaken: [],
        sales: [{
          id: 'BILL-PDF-101',
          date: nowIso,
          shopId: 'SHP-111',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          landmark: 'Temple Road',
          subtotal: 750,
          previousBalance: 250,
          totalAmount: 1000,
          amountPaid: 500,
          remainingBalance: 500,
          paymentMode: 'UPI',
          items: [
            { name: '200GM BOOST(B)', qty: 2, rate: 150, lineTotal: 300 },
            { name: 'TAJ MAHAL EXTRA LONG PACKET 500G TEA', qty: 1, rate: 450, lineTotal: 450 }
          ]
        }],
        salesLog: [], payments: [], settings: { phone: '9092941154', googleSheetUrl: '' }
      }
    });

    ctx.viewReceipt('BILL-PDF-101');
    const html = ctx._elements.get('modal-container').innerHTML;
    assert.ok(html.includes('BILL-PDF-101') && html.includes('SIVA TEA') && html.includes('Temple Road'));
    assert.ok(!html.includes('SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD'), 'Receipt UI must hide raw technical shopKey from end users');
    assert.ok(html.includes('WhatsApp PDF') && html.includes('downloadReceiptPdf'));

    const pdfBytes = ctx.generateReceiptPdfBytes(ctx.__stateRef.sales[0]);
    const pdfText = Buffer.from(pdfBytes).toString('latin1');
    assert.ok(pdfText.includes('MOHANA TRADERS'));
    assert.ok(pdfText.includes('BILL-PDF-101'));
    assert.ok(pdfText.includes('SIVA TEA'));
    assert.ok(pdfText.includes('Samayapuram') && pdfText.includes('Temple Road'));
    assert.ok(!pdfText.includes('SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD'), 'Generated PDF must hide raw technical shopKey from customers');
    assert.ok(!pdfText.includes('Rs.'), 'PDF must NOT use "Rs." placeholder text; uses ₹ vector/canvas rendering');
    assert.ok(pdfText.includes('Items Total:') && pdfText.includes('750.00'));
    assert.ok(pdfText.includes('Previous Balance:') && pdfText.includes('250.00'));
    assert.ok(pdfText.includes('Net Payable:') && pdfText.includes('1,000.00'));
    assert.ok(pdfText.includes('Amount Paid \\(UPI\\):') && pdfText.includes('500.00'));
    assert.ok(pdfText.includes('Balance Remaining:'));
    assert.ok(pdfText.includes('9092941154'));
    assert.ok(pdfText.includes(' c ') && pdfText.includes(' l S Q'), 'Draws crisp vector Indian Rupee (₹) glyph curves');
    const summaryText = ctx.buildReceiptShareSummaryText(ctx.buildReceiptViewModel(ctx.__stateRef.sales[0]));
    assert.ok(!summaryText.includes('Rs.') && summaryText.includes('₹1,000.00'), 'WhatsApp summary text uses ₹ and not Rs.');
  });

  testSync('PDF-02', 'Structural %PDF-1.4 Validation: Valid header, Courier fonts, exact byte-offset xref & %%EOF', () => {
    const ctx = makeAppContext();
    const sale = {
      id: 'BILL-STRUCT-1',
      date: new Date().toISOString(),
      shopName: 'ANNAPOORNA TEA',
      area: 'Samayapuram',
      shopKey: 'ANNAPOORNA-TEA__SAMAYAPURAM',
      subtotal: 620,
      previousBalance: 0,
      totalAmount: 620,
      amountPaid: 620,
      remainingBalance: 0,
      paymentMode: 'Cash',
      items: [{ name: '3ROSE', qty: 1, rate: 620 }]
    };
    const bytes = ctx.generateReceiptPdfBytes(sale);
    const pdfStr = Buffer.from(bytes).toString('latin1');
    assert.ok(pdfStr.startsWith('%PDF-1.4\n'), 'PDF must start with %PDF-1.4');
    assert.ok(pdfStr.includes('/BaseFont /Courier'), 'Embeds monospace Courier matching thermal font');
    assert.ok(pdfStr.includes('/BaseFont /Courier-Bold'), 'Embeds Courier-Bold');
    assert.ok(pdfStr.endsWith('%%EOF'), 'Ends cleanly with %%EOF');

    const sxMatch = pdfStr.match(/startxref\n(\d+)\n%%EOF$/);
    assert.ok(sxMatch, 'Must contain numeric startxref pointer');
    const xrefByteOffset = Number(sxMatch[1]);
    assert.strictEqual(Buffer.from(bytes).slice(xrefByteOffset, xrefByteOffset + 4).toString('latin1'), 'xref', 'startxref must point to exact byte offset of xref table');
  });

  testSync('PDF-03', 'WhatsApp PDF Sharing (Mobile Web Share API): Passes valid %PDF-1.4 File to navigator.share({ files }) without downloading', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0, shopKey: 'SIVA-TEA__TOLLGATE' }],
        products: [], dailyTaken: [],
        sales: [{ id: 'BILL-MOB-PDF', date: new Date().toISOString(), shopId: 'SHP-001', shopKey: 'SIVA-TEA__TOLLGATE', shopName: 'SIVA TEA', area: 'Tollgate', totalAmount: 150, amountPaid: 150, remainingBalance: 0, paymentMode: 'Cash', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 150 }] }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    let downloadTriggerCount = 0;
    ctx.URL.createObjectURL = () => { downloadTriggerCount++; return 'blob:unexpected'; };
    let sharedPayload = null;
    ctx.navigator.canShare = ({ files }) => Array.isArray(files) && files.length === 1;
    ctx.navigator.share = async (data) => { sharedPayload = data; };

    ctx.shareViaWhatsApp('BILL-MOB-PDF');
    assert.strictEqual(downloadTriggerCount, 0, 'WhatsApp Web Share does NOT trigger local PDF download');
    assert.ok(sharedPayload && Array.isArray(sharedPayload.files), 'Mobile Web Share API called with files array');
    assert.strictEqual(sharedPayload.files[0].type, 'application/pdf');
    assert.ok(sharedPayload.files[0].name.endsWith('.pdf'));
    const bytes = sharedPayload.files[0].parts[0];
    assert.ok(Buffer.from(bytes).toString('latin1').startsWith('%PDF-1.4\n'), 'Attached File contains valid PDF header');
  });

  testSync('PDF-04', 'WhatsApp Share Fallback (Desktop/HTTP): Opens WhatsApp composer WITHOUT unwanted PDF file download; PDF Bill downloads explicitly', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', previousBalance: 0, shopKey: 'SIVA-TEA__TOLLGATE' }],
        products: [], dailyTaken: [],
        sales: [{ id: 'BILL-DESK-PDF', date: new Date().toISOString(), shopId: 'SHP-001', shopKey: 'SIVA-TEA__TOLLGATE', shopName: 'SIVA TEA', area: 'Tollgate', totalAmount: 150, amountPaid: 150, remainingBalance: 0, paymentMode: 'Cash', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 150 }] }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    delete ctx.navigator.share;
    delete ctx.navigator.canShare;
    let downloadTriggerCount = 0;
    ctx.URL.createObjectURL = () => { downloadTriggerCount++; return 'blob:qa-download'; };

    ctx.shareViaWhatsApp('BILL-DESK-PDF');
    assert.strictEqual(downloadTriggerCount, 0, 'WA Send must NOT auto-download a PDF file onto the user device');
    assert.ok(String(ctx._getLastOpenedUrl()).includes('api.whatsapp.com/send?text='), 'Opens WhatsApp summary composer cleanly');
    assert.ok(!decodeURIComponent(String(ctx._getLastOpenedUrl())).includes('Rs.'), 'WhatsApp share URL uses ₹ instead of Rs.');

    // Explicit "PDF Bill" button still downloads cleanly
    ctx.downloadReceiptPdf('BILL-DESK-PDF');
    assert.strictEqual(downloadTriggerCount, 1, 'Explicit downloadReceiptPdf triggers PDF download');
    assert.ok(ctx._getLastBlobParts() && Buffer.from(ctx._getLastBlobParts()[0]).toString('latin1').startsWith('%PDF-1.4\n'), 'Downloaded file is valid %PDF-1.4');
    assert.ok(ctx._elements.get('modal-container').innerHTML.includes('receipt-wa-sync-banner'), 'Desktop fallback shows synchronized WhatsApp Copy Image & PDF banner inside receipt modal');
  });

  await testAsync('PDF-05', 'Cascades gracefully from mixed text+PDF share failure to files-only PDF share and syncs POS WhatsApp action', async () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-001', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', phone: '9876543210', previousBalance: 0, shopKey: 'SIVA-TEA__TOLLGATE' }],
        products: [], dailyTaken: [],
        sales: [{ id: 'BILL-CASCADE-1', date: new Date().toISOString(), shopId: 'SHP-001', shopKey: 'SIVA-TEA__TOLLGATE', shopName: 'SIVA TEA', area: 'Tollgate', totalAmount: 250, amountPaid: 250, remainingBalance: 0, paymentMode: 'Cash', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 250 }] }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const shareCalls = [];
    ctx.navigator.canShare = (p) => Boolean(p && Array.isArray(p.files) && p.files.length === 1);
    ctx.navigator.share = async (payload) => {
      shareCalls.push(payload);
      if (payload.text) {
        throw new Error('Mixed text + PDF rejected by Android share target');
      }
    };
    ctx.shareViaWhatsApp('BILL-CASCADE-1');
    await drainMicrotasks();
    assert.strictEqual(shareCalls.length, 2, 'Retries files-only PDF share when text+PDF share rejects');
    assert.ok(shareCalls[0].text && shareCalls[1].text === undefined, 'Second attempt sends clean files-only PDF payload');
    assert.strictEqual(shareCalls[1].files[0].type, 'application/pdf');
  });

  console.log('\n=== Suite E: Clean UI (Hidden Shop IDs), Mobile POS Ergonomics & Free WhatsApp Automation ===');

  testSync('UI-01', 'All UI renderers hide technical shopKey (SIVA-TEA__...) while preserving duplicate branch landmarks', () => {
    const nowIso = new Date().toISOString();
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-015', slNo: 15, name: 'SIVA TEA', area: 'Tollgate', landmark: '', phone: '9876543210', previousBalance: 100, shopKey: 'SIVA-TEA__TOLLGATE' },
          { id: 'SHP-050', slNo: 50, name: 'SIVA TEA', area: 'Tollgate', landmark: '', phone: '9876543211', previousBalance: 0, shopKey: 'SIVA-TEA__TOLLGATE__2' },
          { id: 'SHP-111', slNo: 111, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', phone: '9876500001', previousBalance: 360, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD' }
        ],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 1, return: 9, salesPrice: 100 }],
        sales: [{
          id: 'BILL-UI-1', date: nowIso, shopId: 'SHP-111', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          shopName: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road',
          subtotal: 100, previousBalance: 260, totalAmount: 360, amountPaid: 0, remainingBalance: 360,
          paymentMode: 'Credit', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 100, lineTotal: 100 }]
        }],
        salesLog: [{
          date: nowIso, id: 'BILL-UI-1', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          shopName: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road',
          productName: '200GM BOOST(B)', qty: 1, remainingStock: 9, total: 100, amountPaid: 0, balance: 360, cashType: 'Credit'
        }],
        payments: [],
        settings: { googleSheetUrl: '' }
      }
    });

    const dupSet = ctx.getShopDuplicateNameSet(ctx.__stateRef.shops);
    const meta1 = ctx.formatShopDisplayMeta(ctx.__stateRef.shops[0], dupSet);
    const meta2 = ctx.formatShopDisplayMeta(ctx.__stateRef.shops[1], dupSet);
    const meta3 = ctx.formatShopDisplayMeta(ctx.__stateRef.shops[2], dupSet);
    assert.strictEqual(meta1.locationLabel, 'Tollgate');
    assert.strictEqual(meta2.locationLabel, 'Tollgate • Branch #2');
    assert.strictEqual(meta3.locationLabel, 'Samayapuram • Temple Road');

    ctx.__stateRef.currentShopId = 'SHP-111';
    const checkNoRawKey = (label, html) => {
      const visibleTextOnly = String(html || '')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<[^>]+>/g, ' ');
      assert.ok(!visibleTextOnly.includes('SIVA-TEA__'), `${label} must never expose raw SIVA-TEA__ shopKey in visible UI text`);
    };

    checkNoRawKey('POS View', ctx.renderPOSView());
    checkNoRawKey('Shops Directory', ctx.renderShopsView());
    checkNoRawKey('Overview Dashboard', ctx.renderOverviewView());
    checkNoRawKey('Sales Log', ctx.renderSalesLogView());

    ctx.openEditShopModal('SHP-111');
    checkNoRawKey('Edit Shop Modal', ctx._elements.get('modal-container').innerHTML);
    assert.ok(ctx._elements.get('modal-container').innerHTML.includes('Branch Isolation'));

    ctx.openCollectPaymentModal('SHP-111');
    checkNoRawKey('Collect Payment Modal', ctx._elements.get('modal-container').innerHTML);

    ctx.openShopLedger('SHP-111');
    checkNoRawKey('Shop Ledger Modal', ctx._elements.get('modal-container').innerHTML);
  });

  testSync('UI-02', 'Mobile POS conveniences: shop quick-filter preserves selection & inline numeric cart qty updates cleanly', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-015', slNo: 15, name: 'SIVA TEA', area: 'Tollgate', landmark: 'Bus Stand', phone: '9876543210', previousBalance: 250, shopKey: 'SIVA-TEA__TOLLGATE__BUS-STAND' },
          { id: 'SHP-099', slNo: 99, name: 'ANNAPOORNA BAKERY', area: 'Samayapuram', landmark: '', phone: '', previousBalance: 0, shopKey: 'ANNAPOORNA-BAKERY__SAMAYAPURAM' }
        ],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 20, sales: 0, return: 20, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });

    ctx.__stateRef.activeTab = 'pos';
    ctx.__stateRef.currentShopId = 'SHP-015';
    ctx.addToCart('PRD-001');
    const posHtml = ctx.renderPOSView();
    assert.ok(posHtml.includes('id="pos-shop-search"'), 'POS renders shop quick-filter input');
    assert.ok(!posHtml.includes('id="pos-mobile-bar"'), 'Familiar POS layout avoids unplanned floating bottom bar overlay');
    assert.ok(posHtml.includes("updateCartQty('PRD-001', this.value)"), 'Cart renders inline numeric qty input');
    assert.ok(posHtml.includes('setFullPayment(100)'), 'Balance-aware Today Bill preset rendered when previous balance > 0');

    ctx.updateCartQty('PRD-001', '4');
    assert.strictEqual(ctx.__stateRef.cart[0].qty, 4);

    ctx.filterPOSShops('annapoorna');
    assert.strictEqual(ctx.__stateRef.posShopQuery, 'annapoorna');
    const filteredHtml = ctx.renderPOSView();
    assert.ok(filteredHtml.includes('ANNAPOORNA BAKERY') && filteredHtml.includes('SHP-015'), 'Filter matches ANNAPOORNA while keeping active selected shop');
  });

  testSync('UI-05', 'Familiar Shops table & fast in-place DOM filtering without full-page rebuilds', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-015', slNo: 15, name: 'SIVA TEA', area: 'Tollgate', landmark: 'Bus Stand', phone: '9876543210', previousBalance: 250, shopKey: 'SIVA-TEA__TOLLGATE__BUS-STAND' },
          { id: 'SHP-099', slNo: 99, name: 'ANNAPOORNA BAKERY', area: 'Samayapuram', landmark: '', phone: '', previousBalance: 0, shopKey: 'ANNAPOORNA-BAKERY__SAMAYAPURAM' }
        ],
        products: [{ id: 'PRD-001', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });

    const shopsHtml = ctx.renderShopsView();
    assert.ok(!shopsHtml.includes('shops-table-wrapper'), 'Shops Directory preserves familiar compact .table-wrapper table layout');
    assert.ok(shopsHtml.includes('id="shops-table-body"'), 'Shops table renders targeted tbody container for instant filtering');

    // In-place Shop filter updates #shops-table-body directly without calling renderCurrentTab()
    const tbodyEl = ctx._makeEl('shops-table-body');
    const clearEl = ctx._makeEl('shops-search-clear');
    const mainEl = ctx._elements.get('main-content');
    mainEl.innerHTML = 'SENTINEL_UNTOUCHED';
    ctx._elements.set('shops-table-body', tbodyEl);
    ctx._elements.set('shops-search-clear', clearEl);

    ctx.filterShopsDirectory('annapoorna');
    assert.strictEqual(mainEl.innerHTML, 'SENTINEL_UNTOUCHED', 'In-place filterShopsDirectory does not rebuild main-content');
    assert.ok(tbodyEl.innerHTML.includes('ANNAPOORNA BAKERY') && !tbodyEl.innerHTML.includes('SIVA TEA'));

    // In-place POS shop filter updates #pos-shop-select directly without wiping #main-content
    const posSel = ctx._makeEl('pos-shop-select');
    ctx._elements.set('pos-shop-select', posSel);
    ctx.filterPOSShops('tollgate');
    assert.strictEqual(mainEl.innerHTML, 'SENTINEL_UNTOUCHED', 'In-place filterPOSShops does not rebuild main-content');
    assert.ok(posSel.innerHTML.includes('SIVA TEA') && !posSel.innerHTML.includes('ANNAPOORNA BAKERY'));
  });

  testSync('UI-03', 'Free Rs.0 WhatsApp URL targeting: normalizes 10-digit Indian numbers to wa.me/91... without raw Shop ID', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-015', slNo: 15, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', phone: '9876543210', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD' }],
        products: [], dailyTaken: [],
        sales: [{ id: 'BILL-WA-91', date: new Date().toISOString(), shopId: 'SHP-015', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', shopName: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', subtotal: 150, previousBalance: 0, totalAmount: 150, amountPaid: 150, remainingBalance: 0, paymentMode: 'Cash', items: [{ name: '200GM BOOST(B)', qty: 1, rate: 150 }] }],
        salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });

    assert.strictEqual(ctx.formatWhatsAppPhone('98765 43210'), '919876543210');
    assert.strictEqual(ctx.formatWhatsAppPhone('09876543210'), '919876543210');
    assert.strictEqual(ctx.formatWhatsAppPhone('+91-9876543210'), '919876543210');
    assert.strictEqual(ctx.formatWhatsAppPhone('123'), '');

    const directUrl = ctx.buildWhatsAppChatUrl('9876543210', 'Hello Bill');
    assert.strictEqual(directUrl, 'https://wa.me/919876543210?text=Hello%20Bill');

    delete ctx.navigator.share;
    delete ctx.navigator.canShare;
    ctx.shareViaWhatsApp('BILL-WA-91');
    const opened = String(ctx._getLastOpenedUrl());
    assert.ok(opened.startsWith('https://wa.me/919876543210?text='), 'Targets customer saved WhatsApp chat directly');
    assert.ok(!decodeURIComponent(opened).includes('SIVA-TEA__'), 'WhatsApp bill caption excludes raw shopKey');
  });

  testSync('UI-04', 'Zero-cost Due Reminders Queue filters overdue shops with valid numbers and sends clean reminders', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', landmark: 'Bus Stand', phone: '9876543210', previousBalance: 450, shopKey: 'SIVA-TEA__TOLLGATE__BUS-STAND' },
          { id: 'SHP-2', slNo: 2, name: 'NO PHONE SHOP', area: 'Tollgate', landmark: '', phone: '', previousBalance: 300, shopKey: 'NO-PHONE-SHOP__TOLLGATE' },
          { id: 'SHP-3', slNo: 3, name: 'PAID SHOP', area: 'Samayapuram', landmark: '', phone: '9876543299', previousBalance: 0, shopKey: 'PAID-SHOP__SAMAYAPURAM' }
        ],
        products: [], dailyTaken: [], sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });

    const msg = ctx.buildDueReminderMessage(ctx.__stateRef.shops[0]);
    assert.ok(msg.includes('SIVA TEA') && msg.includes('Bus Stand') && msg.includes('450.00'));
    assert.ok(!msg.includes('SIVA-TEA__'), 'Reminder message must not include raw technical shopKey');

    ctx.openDueRemindersModal();
    const modalHtml = ctx._elements.get('modal-container').innerHTML;
    assert.ok(modalHtml.includes('Free WhatsApp Due Reminders (1)') && modalHtml.includes('SIVA TEA'), 'Includes overdue shop with valid phone');
    assert.ok(!modalHtml.includes('NO PHONE SHOP') && !modalHtml.includes('PAID SHOP'), 'Excludes unpaid shops without phone and zero-due shops');
    assert.ok(!modalHtml.includes('SIVA-TEA__'));

    ctx.triggerQueuedDueReminder('SHP-1');
    assert.ok(String(ctx._getLastOpenedUrl()).startsWith('https://wa.me/919876543210?text='));
    assert.ok(ctx._elements.get('modal-container').innerHTML.includes('Sent ✓ (Resend)'));
  });

  testSync('UI-06', 'Same-day multi-purchase with previous due: zero sales over-counting + separate Net Payable column across Sheet, UI & CSV', () => {
    const sheets = {
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '200GM BOOST(B)', 100, 'Health Drink', 50]]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '200GM BOOST(B)', 100, 10, 0, 10, 0]]),
      'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'SIVA TEA', 'Tollgate', '9876543210', 100, 'Bus Stand', 'SIVA-TEA__TOLLGATE__BUS-STAND']])
    };
    const { ctx: gas } = makeGasContext(sheets);
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Tollgate', landmark: 'Bus Stand', phone: '9876543210', previousBalance: 100, shopKey: 'SIVA-TEA__TOLLGATE__BUS-STAND' }],
        products: [{ id: 'PRD-1', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;

    // Purchase 1 same day: ₹200 products + ₹100 prev due = ₹300 Net Payable, ₹150 paid -> ₹150 due left
    st.currentShopId = 'SHP-1';
    ctx.addToCart('PRD-1');
    ctx.updateCartQty('PRD-1', 2);
    ctx._elements.get('pos-amount-paid').value = '150';
    ctx.completeSale('save');

    // Purchase 2 same day for SAME shop: ₹300 products + ₹150 prev due = ₹450 Net Payable, ₹200 paid -> ₹250 due left
    ctx.addToCart('PRD-1');
    ctx.updateCartQty('PRD-1', 3);
    ctx._elements.get('pos-amount-paid').value = '200';
    ctx.completeSale('save');

    const ovHtml = ctx.renderOverviewView();
    assert.ok(ovHtml.includes('₹500.00'), 'TODAY SALES & Route Dispatched must equal pure product total ₹500 (not ₹750)');
    assert.ok(!ovHtml.includes('₹750.00'), 'Must never over-count carried-over dues in Total Sales');
    assert.ok(ovHtml.includes('Net Payable (₹)') && ovHtml.includes('₹300.00') && ovHtml.includes('₹450.00'), 'Home Bills separates Product Total from Net Payable column');
    assert.ok(ovHtml.includes('₹350.00'), 'Cash Collected reflects actual payments ₹150 + ₹200 = ₹350');

    const slHtml = ctx.renderSalesLogView();
    assert.ok(slHtml.includes('₹500.00 / ₹350.00'), 'Sales Log Total Sales / Paid card sums product sales ₹500 without over-counting dues');
    assert.ok(slHtml.includes('Net Payable (₹)') && slHtml.includes('₹300.00') && slHtml.includes('₹450.00'), 'Sales Log displays separate Net Payable column');

    ctx.exportSalesCSV();
    const csv = ctx._getLastBlobParts().join('');
    assert.ok(csv.includes('Shop ID,Net Payable'), 'CSV includes separate Net Payable column header');

    // Verify backend Sheet & GET_ALL reconstruction preserve exact separation across reload
    for (const q of st.pendingSyncQueue) {
      callGasPost(gas, q.payload);
    }
    const slRows = sheets['SALES LOG']._rows;
    assert.strictEqual(slRows[1][7], 200, 'Sheet Row 1 Col H Total = pure ₹200 product sale');
    assert.strictEqual(slRows[1][12], 300, 'Sheet Row 1 Col M Net Payable = ₹300');
    assert.strictEqual(slRows[2][7], 300, 'Sheet Row 2 Col H Total = pure ₹300 product sale');
    assert.strictEqual(slRows[2][12], 450, 'Sheet Row 2 Col M Net Payable = ₹450');

    const remoteAll = callGasGet(gas, { action: 'GET_ALL' });
    st.sales = [];
    st.salesLog = remoteAll.salesLog;
    const syncedOverview = ctx.renderOverviewView();
    assert.ok(syncedOverview.includes('₹500.00') && !syncedOverview.includes('₹750.00'), 'Cross-device synced Overview retains exact ₹500 product sales total');
  });

  testSync('UI-07', 'Dashboard Total Customer Dues reflects ONLY today outstanding amount, ignoring older pre-existing shop dues', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-1', slNo: 1, name: 'OLD DUE SHOP', area: 'Tollgate', landmark: '', phone: '', previousBalance: 1094.05, shopKey: 'OLD-DUE-SHOP__TOLLGATE' },
          { id: 'SHP-2', slNo: 2, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple Road', phone: '9876543210', previousBalance: 100, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD' }
        ],
        products: [{ id: 'PRD-1', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 }],
        dailyTaken: [{ productName: '200GM BOOST(B)', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [], salesLog: [], payments: [], settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;

    // Morning with 0 today bills: Dashboard Total Customer Dues = ₹0.00 despite ₹1,194.05 historical ledger dues
    const morningHtml = ctx.renderOverviewView();
    assert.ok(!morningHtml.includes('1,094.05') && !morningHtml.includes('1,194.05'), 'Dashboard excludes historical pre-existing dues before today activity');
    assert.ok(morningHtml.includes("Today's pending balance"), 'Card clarifies scope is today');

    // Shops Directory STILL shows full lifetime dues across all shops
    const shopsHtml = ctx.renderShopsView();
    assert.ok(shopsHtml.includes('1,194.05'), 'Shops directory retains full lifetime outstanding ledger balance');

    // SIVA TEA (with ₹100 old due) buys ₹200 today & pays ₹150 (Bill 1), then buys ₹300 today & pays ₹200 (Bill 2)
    // Today outstanding = (200 - 150) + (300 - 200) = ₹150.00 (NOT overall ₹1,094.05 + ₹250 = ₹1,344.05)
    st.currentShopId = 'SHP-2';
    ctx.addToCart('PRD-1');
    ctx.updateCartQty('PRD-1', 2);
    ctx._elements.get('pos-amount-paid').value = '150';
    ctx.completeSale('save');

    ctx.addToCart('PRD-1');
    ctx.updateCartQty('PRD-1', 3);
    ctx._elements.get('pos-amount-paid').value = '200';
    ctx.completeSale('save');

    const afterSalesHtml = ctx.renderOverviewView();
    assert.ok(afterSalesHtml.includes('₹150.00'), 'Dashboard Total Customer Dues shows exact ₹150.00 today unpaid balance');
    assert.ok(!afterSalesHtml.includes('1,094.05') && !afterSalesHtml.includes('1,344.05'), 'Overall old shop dues still excluded from Dashboard');

    // Collect ₹100 via Pay Dues today -> today's unpaid due drops to ₹50.00
    st.payments.push({ id: 'PAY-TODAY', date: new Date().toISOString(), shopId: 'SHP-2', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD', shopName: 'SIVA TEA', area: 'Samayapuram', amount: 100, mode: 'Cash' });
    st.shops[1].previousBalance = 150;
    const afterPayHtml = ctx.renderOverviewView();
    const dueCardSlice = afterPayHtml.split('Total Customer Dues')[1].split('Active Shops')[0];
    assert.ok(dueCardSlice.includes('₹50.00') && !dueCardSlice.includes('₹150.00'), 'Today Pay Dues collection reduces Dashboard today outstanding cleanly');
  });

  testSync('UI-08', 'Cross-device sync: clamps future-skewed phone clocks, bridges Direct <-> Shared modes & recovers skewed Sheet dates on Dashboard', () => {
    const { gas, ssSheets } = makeSharedSessionGasFixture();

    // 1) Shared-mode Device 2 warms session cache at seq=0
    const d2Init = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '' });
    assert.strictEqual(d2Init.sessionSeq, 0);

    // 2) Direct-mode Device 1 with skewed clock (+14 hours ahead) submits RECORD_SALE directly to Sheet
    callGasPost(gas, { action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 5 });
    const skewedFutureIso = new Date(Date.now() + 14 * 3600 * 1000).toISOString();
    const saleRes = callGasPost(gas, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-SKEW-1',
        date: skewedFutureIso,
        shopName: 'SIVA TEA',
        area: 'Samayapuram',
        landmark: 'Temple Road',
        shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
        previousBalance: 100,
        subtotal: 500,
        totalAmount: 600,
        amountPaid: 200,
        remainingBalance: 400,
        paymentMode: 'Cash',
        items: [{ name: '3ROSE', qty: 1, rate: 500 }]
      }
    });
    assert.strictEqual(saleRes.status, 'success');
    const savedRow = ssSheets['SALES LOG']._rows[ssSheets['SALES LOG']._rows.length - 1];
    const parseHelperCtx = makeAppContext();
    const parsedSavedDt = parseHelperCtx.parseFlexibleDate(savedRow[0]);
    assert.ok(parsedSavedDt && Math.abs(parsedSavedDt.getTime() - Date.now()) < 60000, 'Code.gs clamps future-skewed phone clock to authoritative server time');

    // 3) Shared-mode Device 2 polls GET_SESSION_DELTA with old sinceSeq=0 -> MUST still detect Direct-mode Sheet write!
    const d2Delta = callGasGet(gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    assert.strictEqual(d2Delta.changed, true, 'Shared-session device detects Direct-mode purchase without manual refresh');
    assert.ok((d2Delta.salesLog || []).some(r => r.id === 'BILL-SKEW-1'), 'Direct-mode bill synced into Shared-session delta');

    // 4) Pre-existing future-skewed bills already saved on Sheet (e.g. ROYAL TEA at serverNow + 13h) still appear on Mobile 2 Dashboard today
    const aheadTs1 = new Date(Date.now() + 13 * 3600 * 1000).toString();
    const aheadTs2 = new Date(Date.now() + 13 * 3600 * 1000 + 180000).toString();
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-4', slNo: 4, name: 'ROYAL TEA', area: 'Tollgate', landmark: '', phone: '', previousBalance: 474.05, shopKey: 'ROYAL-TEA__TOLLGATE' }],
        products: [{ id: 'PRD-1', slNo: 1, name: '200GM HORLICKS(B)', rate: 114.81, category: 'Health Drink', stock: 20 }, { id: 'PRD-2', slNo: 2, name: '200GM BOOST(B)', rate: 200, category: 'Health Drink', stock: 70 }],
        dailyTaken: [],
        sales: [],
        salesLog: [
          { date: aheadTs1, id: 'BILL-566209', shopKey: 'ROYAL-TEA__TOLLGATE', shopName: 'ROYAL TEA', area: 'Tollgate', productName: '200GM HORLICKS(B)', qty: 5, remainingStock: 14, total: 574.05, amountPaid: 100, balance: 474.05, cashType: 'Cash', netPayable: 574.05 },
          { date: aheadTs2, id: 'BILL-723101', shopKey: 'ROYAL-TEA__TOLLGATE', shopName: 'ROYAL TEA', area: 'Tollgate', productName: '200GM BOOST(B)', qty: 3, remainingStock: 67, total: 600, amountPaid: 600, balance: 474.05, cashType: 'Cash', netPayable: 1074.05 }
        ],
        payments: [],
        settings: { googleSheetUrl: '', serverTimeOffsetMs: 0 }
      }
    });
    const ov = ctx.renderOverviewView();
    assert.ok(ov.includes('1,174.05'), 'Dashboard TODAY SALES includes skewed-clock phone bills (574.05 + 600)');
    assert.ok(ov.includes('700.00'), 'Dashboard Cash Collected reflects ₹100 + ₹600 = ₹700.00');
    assert.ok(ov.includes('474.05'), 'Dashboard Total Customer Dues reflects ₹474.05 remaining today due');
    assert.ok(ov.includes('BILL-723101') || ctx.getDailyFreshBills().length === 2, 'Daily Fresh Bills displays both purchases on Mobile 2');
  });

  testSync('UI-09', 'Formats logs strictly in IST (+05:30) across Code.gs, Sales Log & CSV and sorts Sales Log latest-on-top', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-1', slNo: 1, name: 'ROYAL TEA', area: 'Tollgate', landmark: '', phone: '', previousBalance: 100, shopKey: 'ROYAL-TEA__TOLLGATE' }
        ],
        products: [
          { id: 'PRD-1', slNo: 1, name: '200GM BOOST(B)', rate: 100, category: 'Health Drink', stock: 50 },
          { id: 'PRD-2', slNo: 2, name: '3ROSE', rate: 200, category: 'Tea', stock: 50 }
        ],
        dailyTaken: [],
        sales: [
          {
            id: 'BILL-LOCAL-NEWEST',
            date: '2026-12-08T17:56:30.000Z', // 08 Dec 2026, 11:26:30 pm IST
            shopName: 'ROYAL TEA',
            area: 'Tollgate',
            shopKey: 'ROYAL-TEA__TOLLGATE',
            previousBalance: 0,
            subtotal: 100,
            totalAmount: 100,
            amountPaid: 100,
            remainingBalance: 0,
            paymentMode: 'Cash',
            items: [{ name: '200GM BOOST(B)', qty: 1, rate: 100 }]
          }
        ],
        salesLog: [
          {
            date: '2026-05-10T06:00:00.000Z', // 10 May 2026, 11:30:00 am IST (oldest)
            id: 'BILL-OLD-MAY',
            shopKey: 'ROYAL-TEA__TOLLGATE',
            shopName: 'ROYAL TEA',
            area: 'Tollgate',
            productName: '200GM BOOST(B)',
            qty: 1,
            remainingStock: 49,
            total: 100,
            netPayable: 100,
            amountPaid: 100,
            balance: 0,
            cashType: 'Cash'
          },
          {
            date: 'Wed Dec 09 2026 00:30:00 GMT+0530 (India Standard Time)',
            id: 'BILL-MID-MULTI',
            shopKey: 'ROYAL-TEA__TOLLGATE',
            shopName: 'ROYAL TEA',
            area: 'Tollgate',
            productName: '200GM BOOST(B)',
            qty: 1,
            remainingStock: 48,
            total: 100,
            netPayable: 300,
            amountPaid: 200,
            balance: 100,
            cashType: 'UPI'
          },
          {
            date: 'Wed Dec 09 2026 00:30:00 GMT+0530 (India Standard Time)',
            id: 'BILL-MID-MULTI',
            shopKey: 'ROYAL-TEA__TOLLGATE',
            shopName: 'ROYAL TEA',
            area: 'Tollgate',
            productName: '3ROSE',
            qty: 1,
            remainingStock: 49,
            total: 200,
            netPayable: 0,
            amountPaid: 0,
            balance: 0,
            cashType: 'UPI'
          },
          {
            date: '2026-12-08T19:00:00.000Z', // 09 Dec 2026, 12:30:00 am IST -> equals BILL-MID-MULTI, wait let's put earlier today
            id: 'BILL-EARLY-TODAY',
            shopKey: 'ROYAL-TEA__TOLLGATE',
            shopName: 'ROYAL TEA',
            area: 'Tollgate',
            productName: '3ROSE',
            qty: 1,
            remainingStock: 47,
            total: 200,
            netPayable: 200,
            amountPaid: 200,
            balance: 0,
            cashType: 'Cash'
          }
        ],
        payments: [],
        settings: { googleSheetUrl: '', serverTimeOffsetMs: 0 }
      }
    });

    // 1) Pure IST formatting verification
    assert.strictEqual(ctx.formatDateTimeIST('2026-12-08T17:56:30.000Z'), '08 Dec 2026, 11:26:30 pm');
    assert.strictEqual(ctx.formatDateTimeIST('2026-12-08T19:00:00.000Z'), '09 Dec 2026, 12:30:00 am');
    assert.strictEqual(ctx.formatDateTimeIST('Wed Dec 09 2026 00:30:00 GMT+0530 (India Standard Time)'), '09 Dec 2026, 12:30:00 am');
    const roundTrip = ctx.parseFlexibleDate('08 Dec 2026, 11:26:30 pm');
    assert.strictEqual(roundTrip.getTime(), Date.UTC(2026, 11, 8, 17, 56, 30), 'Named-month IST timestamp parses to exact UTC epoch');

    // 2) Sales Log latest-on-top ordering + preserving multi-item order within bill
    // BILL-EARLY-TODAY / BILL-MID-MULTI are 09 Dec 12:30 am IST (newer than 08 Dec 11:26 pm IST BILL-LOCAL-NEWEST), BILL-OLD-MAY is oldest
    const rows = ctx.getConsolidatedSalesLogRows();
    assert.strictEqual(rows.length, 5);
    assert.strictEqual(rows[0].id, 'BILL-EARLY-TODAY', 'Latest timestamp row sorts to top of Sales Log');
    assert.strictEqual(rows[1].id, 'BILL-MID-MULTI', 'Equal-timestamp bill retains multi-item grouping');
    assert.strictEqual(rows[1].productName, '200GM BOOST(B)', 'Multi-item row 0 precedes item 1');
    assert.strictEqual(rows[2].id, 'BILL-MID-MULTI');
    assert.strictEqual(rows[2].productName, '3ROSE', 'Multi-item row 1 stays grouped under row 0');
    assert.strictEqual(rows[3].id, 'BILL-LOCAL-NEWEST', '08 Dec 11:26 pm sorts below 09 Dec 12:30 am');
    assert.strictEqual(rows[4].id, 'BILL-OLD-MAY', 'Oldest May record appears last at the bottom');

    // 3) Rendered HTML uses IST strings and never leaks GMT+0530 or .000Z
    const slHtml = ctx.renderSalesLogView();
    assert.ok(!slHtml.includes('GMT+0530'), 'Sales Log UI strips verbose GMT+0530 strings');
    assert.ok(!slHtml.includes('.000Z'), 'Sales Log UI never renders raw UTC ISO strings');
    assert.ok(slHtml.includes('08 Dec 2026, 11:26:30 pm') && slHtml.includes('09 Dec 2026, 12:30:00 am'), 'Sales Log UI renders readable IST dates');
    assert.ok(slHtml.indexOf('BILL-EARLY-TODAY') < slHtml.indexOf('BILL-LOCAL-NEWEST') && slHtml.indexOf('BILL-LOCAL-NEWEST') < slHtml.indexOf('BILL-OLD-MAY'));

    // 4) Apps Script Code.gs normalizes Sheet Date objects & verbose GMT strings to IST on read & write
    const { ctx: gas } = makeGasContext({
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '3ROSE', 200, 'Tea', 20]]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '3ROSE', 200, 10, 0, 10, 0], ['TOTAL', '', '', 10, 0, 10, 0]]),
      'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'ROYAL TEA', 'TOLLGATE', '', 0, '', 'ROYAL-TEA__TOLLGATE']]),
      'SALES LOG': createMockSheet('SALES LOG', [
        ['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable'],
        [new Date('2026-12-08T17:56:30.000Z'), 'BILL-GAS-DT', 'ROYAL TEA', 'Tollgate', '3ROSE', 1, 10, 200, 200, 0, 'Cash', 'ROYAL-TEA__TOLLGATE', 200],
        ['2026-12-01', 'BILL-DATEONLY', 'ROYAL TEA', 'Tollgate', '3ROSE', 1, 10, 200, 200, 0, 'Cash', 'ROYAL-TEA__TOLLGATE', 200]
      ]),
      'PAYMENTS LOG': createMockSheet('PAYMENTS LOG', [['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']])
    });
    const getAll = callGasGet(gas, { action: 'GET_ALL' });
    assert.strictEqual(getAll.salesLog[0].date, '08 Dec 2026, 11:26:30 pm', 'Code.gs normalizes Date cells to IST');
    assert.strictEqual(getAll.salesLog[1].date, '2026-12-01', 'Code.gs preserves legacy date-only YYYY-MM-DD');

    // 5) Shared Session RECORD_SALE & RECORD_PAYMENT store IST timestamps
    const sessFix = makeSharedSessionGasFixture();
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: { opId: 'op-ist-dg-1', clientId: 'DEV-IST', baseSeq: 0, action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 5 }
    });
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: {
        opId: 'op-ist-sale-1',
        clientId: 'DEV-IST',
        baseSeq: 1,
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-SESS-IST',
          date: '2026-12-08T17:56:30.000Z',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          landmark: 'Temple Road',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          subtotal: 500,
          totalAmount: 500,
          amountPaid: 500,
          remainingBalance: 0,
          paymentMode: 'Cash',
          items: [{ name: '3ROSE', qty: 1, rate: 500 }]
        }
      }
    });
    const delta = callGasGet(sessFix.gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    const sessRow = (delta.salesLog || []).find(r => r.id === 'BILL-SESS-IST');
    assert.ok(sessRow && sessRow.date === '08 Dec 2026, 11:26:30 pm', 'Shared Session stores formatted IST timestamp');
  });

  testSync('UI-11', 'Google Sheet PST Date cells preserve exact IST wall-clock time without +13h30m shift and format Col A as plain text', () => {
    const numberFormatsApplied = [];
    const wrapSheetWithNumberFormat = (sh) => {
      const origGetRange = sh.getRange.bind(sh);
      sh.getRange = (r, c, nr = 1, nc = 1) => {
        const rng = origGetRange(r, c, nr, nc);
        rng.setNumberFormat = (fmt) => {
          numberFormatsApplied.push({ sheet: sh.getName(), row: r, col: c, fmt });
        };
        return rng;
      };
      return sh;
    };

    // Simulate Sheet stored in America/Los_Angeles (GMT-8): Sheets parsed 08:54:50 IST text as 08:54:50 PST (= 16:54:50 UTC)
    const pstParsedRow1 = new Date('2026-12-09T16:54:50.000Z');
    const pstParsedRow2 = new Date('2026-12-09T16:55:49.000Z');
    const prodSh = createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '200GM BOOST(B)', 200, 'Health Drink', 20]]);
    const dtSh = createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '200GM BOOST(B)', 200, 15, 0, 15, 0], ['TOTAL', '', '', 15, 0, 15, 0]]);
    const shopSh = createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'MANI COFFEE', 'TOLLGATE', '', 0, '', 'MANI-COFFEE__TOLLGATE']]);
    const logSh = wrapSheetWithNumberFormat(createMockSheet('SALES LOG', [
      ['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable'],
      [pstParsedRow1, 'BILL-690555', 'MANI COFFEE', 'Tollgate', '200GM BOOST(B)', 3, 15, 600, 500, 100, 'Cash', 'MANI-COFFEE__TOLLGATE', 600],
      [pstParsedRow2, 'BILL-749900', 'MANI COFFEE', 'Tollgate', '200GM BOOST(B)', 2, 13, 400, 400, 100, 'Cash', 'MANI-COFFEE__TOLLGATE', 500]
    ]));
    const paySh = wrapSheetWithNumberFormat(createMockSheet('PAYMENTS LOG', [
      ['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID'],
      [pstParsedRow1, 'PAY-PST-1', 'MANI COFFEE', 100, 'Cash settle', 'Cash', 'MANI-COFFEE__TOLLGATE']
    ]));

    const { ctx: gas } = makeGasContext({
      'PRODUCT RATE': prodSh,
      'DAILY TAKEN': dtSh,
      'SHOPS': shopSh,
      'SALES LOG': logSh,
      'PAYMENTS LOG': paySh
    });
    const origGetActiveSs = gas.SpreadsheetApp.getActiveSpreadsheet.bind(gas.SpreadsheetApp);
    gas.SpreadsheetApp.getActiveSpreadsheet = () => {
      const ssInst = origGetActiveSs();
      ssInst.getSpreadsheetTimeZone = () => 'America/Los_Angeles';
      return ssInst;
    };
    gas.Utilities = {
      formatDate(dt, tz) {
        assert.strictEqual(tz, 'America/Los_Angeles');
        const pst = new Date(dt.getTime() - 8 * 3600000);
        const pad = n => (n < 10 ? '0' + n : String(n));
        return `${pst.getUTCFullYear()}-${pad(pst.getUTCMonth() + 1)}-${pad(pst.getUTCDate())} ${pad(pst.getUTCHours())}:${pad(pst.getUTCMinutes())}:${pad(pst.getUTCSeconds())}`;
      }
    };

    const payload = callGasGet(gas, { action: 'GET_ALL' });
    assert.strictEqual(payload.salesLog[0].date, '09 Dec 2026, 08:54:50 am', 'Sheet 8:54:50 must read as 08:54:50 am IST, never shifted to 10:24 pm');
    assert.strictEqual(payload.salesLog[1].date, '09 Dec 2026, 08:55:49 am', 'Sheet 8:55:49 must read as 08:55:49 am IST, never shifted to 10:25 pm');
    assert.strictEqual(payload.payments[0].date, '09 Dec 2026, 08:54:50 am', 'Payments log PST Date also preserves exact IST wall clock');

    // New recordSale and recordPayment force Col A to plain text ('@')
    callGasPost(gas, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-TEXT-FMT',
        date: '2026-12-09T03:30:00.000Z',
        shopName: 'MANI COFFEE',
        area: 'Tollgate',
        shopKey: 'MANI-COFFEE__TOLLGATE',
        subtotal: 200,
        totalAmount: 200,
        amountPaid: 200,
        remainingBalance: 0,
        paymentMode: 'Cash',
        items: [{ name: '200GM BOOST(B)', qty: 1, rate: 200 }]
      }
    });
    callGasPost(gas, {
      action: 'RECORD_PAYMENT',
      payment: {
        id: 'PAY-TEXT-FMT',
        date: '2026-12-09T03:31:00.000Z',
        shopName: 'MANI COFFEE',
        shopKey: 'MANI-COFFEE__TOLLGATE',
        amount: 50,
        mode: 'Cash'
      }
    });
    assert.ok(numberFormatsApplied.some(f => f.sheet === 'SALES LOG' && f.col === 1 && f.fmt === '@'), 'SALES LOG Col A formatted as plain text @');
    assert.ok(numberFormatsApplied.some(f => f.sheet === 'PAYMENTS LOG' && f.col === 1 && f.fmt === '@'), 'PAYMENTS LOG Col A formatted as plain text @');
  });

  testSync('GAS-19', 'Idempotent retry dedupe prevents 2x/3x duplicate bills/payments and DELETE_SALE reverses stock & shop due atomically', () => {
    const { ctx: gas, sheetsMap } = makeGasContext({
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '3ROSE', 100, 'Tea', 50]]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '3ROSE', 100, 10, 0, 10, 0], ['TOTAL', '', '', 10, 0, 10, 0]]),
      'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'SIVA TEA', 'Samayapuram', '', 100, 'Temple', 'SIVA-TEA__SAMAYAPURAM__TEMPLE']]),
      'SALES LOG': createMockSheet('SALES LOG', [['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable']]),
      'PAYMENTS LOG': createMockSheet('PAYMENTS LOG', [['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']])
    });

    const saleBody = {
      action: 'RECORD_SALE',
      opId: 'OP-RETRY-1',
      sale: {
        id: 'BILL-DUP-CHECK',
        date: '2026-12-09T04:00:00.000Z',
        shopName: 'SIVA TEA',
        area: 'Samayapuram',
        landmark: 'Temple',
        shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE',
        previousBalance: 100,
        subtotal: 400,
        totalAmount: 500,
        amountPaid: 250,
        remainingBalance: 250,
        paymentMode: 'Cash',
        items: [{ name: '3ROSE', qty: 4, rate: 100 }]
      }
    };

    const r1 = callGasPost(gas, saleBody);
    const r2 = callGasPost(gas, { ...saleBody, opId: 'OP-RETRY-1' });
    const r3 = callGasPost(gas, { ...saleBody, opId: 'OP-RETRY-DIFFERENT-NETWORK' });
    assert.strictEqual(r1.status, 'success');
    assert.strictEqual(r2.duplicate, true);
    assert.strictEqual(r3.duplicate, true);
    assert.strictEqual(sheetsMap['SALES LOG']._rows.length, 2, 'Header + 1 sale row even after 3 retries');
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][4], 4, 'Daily Taken SALES incremented only once (4, not 12)');
    assert.strictEqual(sheetsMap['SHOPS']._rows[1][4], 250, 'Shop balance updated once to 250');

    // Duplicate PAYMENT retry dedupe
    const payBody = {
      action: 'RECORD_PAYMENT',
      payment: { id: 'PAY-DUP-1', date: '2026-12-09T04:05:00.000Z', shopName: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple', shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE', amount: 50, mode: 'Cash' }
    };
    callGasPost(gas, payBody);
    const pDup = callGasPost(gas, { ...payBody, opId: 'OP-PAY-RETRY-2' });
    assert.strictEqual(pDup.duplicate, true);
    assert.strictEqual(sheetsMap['PAYMENTS LOG']._rows.length, 2, 'Header + 1 payment row');
    assert.strictEqual(sheetsMap['SHOPS']._rows[1][4], 200, 'Balance subtracted 50 once (250 -> 200)');

    // DELETE_SALE reverses stock (4 -> 0 sold, 10 return) and reverses bill balance delta (400 - 250 = 150 -> 200 - 150 = 50)
    const delRes = callGasPost(gas, {
      action: 'DELETE_SALE',
      saleId: 'BILL-DUP-CHECK',
      reverseInventory: true,
      reverseBalance: true,
      landmark: 'Temple'
    });
    assert.strictEqual(delRes.status, 'success');
    assert.strictEqual(delRes.deletedCount, 1);
    assert.strictEqual(sheetsMap['SALES LOG']._rows.length, 1, 'Bill row deleted from SALES LOG');
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][4], 0, 'DAILY TAKEN SALES restored back to 0');
    assert.strictEqual(sheetsMap['DAILY TAKEN']._rows[1][5], 10, 'DAILY TAKEN RETURN restored back to 10');
    assert.strictEqual(sheetsMap['SHOPS']._rows[1][4], 50, 'Shop due reversed cleanly (200 - (400 - 250) = 50)');

    // Shared Session also deduplicates repeated RECORD_SALE and handles DELETE_SALE
    const sessFix = makeSharedSessionGasFixture();
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: { opId: 'op-g19-1', clientId: 'DEV-1', baseSeq: 0, action: 'ADD_DAILY_GOOD', productName: '3ROSE', qty: 6 }
    });
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: {
        opId: 'op-g19-2',
        clientId: 'DEV-1',
        baseSeq: 1,
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-SESS-DUP',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          landmark: 'Temple Road',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          previousBalance: 0,
          subtotal: 300,
          totalAmount: 300,
          amountPaid: 100,
          remainingBalance: 200,
          paymentMode: 'Cash',
          items: [{ name: '3ROSE', qty: 3, rate: 100 }]
        }
      }
    });
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: {
        opId: 'op-g19-3-diff-opid',
        clientId: 'DEV-1',
        baseSeq: 2,
        action: 'RECORD_SALE',
        sale: {
          id: 'BILL-SESS-DUP',
          shopName: 'SIVA TEA',
          area: 'Samayapuram',
          landmark: 'Temple Road',
          shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE-ROAD',
          subtotal: 300,
          totalAmount: 300,
          amountPaid: 100,
          remainingBalance: 200,
          items: [{ name: '3ROSE', qty: 3, rate: 100 }]
        }
      }
    });
    let sessDelta = callGasGet(sessFix.gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    assert.strictEqual(sessDelta.salesLog.filter(r => r.id === 'BILL-SESS-DUP').length, 1, 'Shared Session keeps only 1 copy of same billId');
    callGasPost(sessFix.gas, {
      action: 'SESSION_PUSH_OP',
      op: { opId: 'op-g19-del', clientId: 'DEV-1', baseSeq: 3, action: 'DELETE_SALE', saleId: 'BILL-SESS-DUP', reverseInventory: true, reverseBalance: true, landmark: 'Temple Road' }
    });
    sessDelta = callGasGet(sessFix.gas, { action: 'GET_SESSION_DELTA', sinceSeq: '0' });
    assert.strictEqual(sessDelta.salesLog.filter(r => r.id === 'BILL-SESS-DUP').length, 0, 'Shared Session DELETE_SALE removes bill cleanly');
    assert.strictEqual(sessDelta.dailyTaken.find(d => d.productName === '3ROSE').sales, 0, 'Shared Session restores Daily Taken sales to 0');
  });

  testSync('FE-20', 'Separate Dashboard storage clears/restores KPIs cleanly without erasing Sheet/Sales Log, Action Delete reverses due & prevents double-submit', () => {
    const ctx = makeAppContext({
      initialStorage: {
        shops: [
          { id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple', phone: '9876543210', previousBalance: 100, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE' }
        ],
        products: [
          { id: 'PRD-1', slNo: 1, name: '3ROSE', rate: 100, category: 'Tea', stock: 40 }
        ],
        dailyTaken: [
          { productName: '3ROSE', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }
        ],
        sales: [],
        salesLog: [],
        payments: [],
        settings: { googleSheetUrl: '' }
      }
    });
    const st = ctx.__stateRef;

    // 1) Create a bill (₹300 sales, ₹100 old due -> ₹400 net, ₹200 paid, ₹200 bal due)
    st.currentShopId = 'SHP-1';
    ctx.addToCart('PRD-1');
    ctx.updateCartQty('PRD-1', 3);
    ctx._elements.get('pos-amount-paid').value = '200';
    ctx.completeSale('save');
    const bill1Id = st.sales[0].id;

    // Queue dedupe prevents duplicate RECORD_SALE for same billId
    ctx.enqueueSyncPayload({ action: 'RECORD_SALE', sale: { ...st.sales[0] } });
    assert.strictEqual(st.pendingSyncQueue.filter(q => q.payload.action === 'RECORD_SALE' && q.payload.sale.id === bill1Id).length, 1, 'Queue rejects duplicate RECORD_SALE');

    const beforeClearHtml = ctx.renderOverviewView();
    assert.ok(beforeClearHtml.includes('₹300.00'), 'Before clear: Dashboard shows ₹300.00 sales');
    assert.ok(beforeClearHtml.includes(`openDeleteBillModal('${bill1Id}')`), 'Action column renders Delete button');

    // 2) Clear Dashboard (Current User only) -> ALL KPIs & route totals drop to ₹0.00, Sales Log & Shops remain preserved, separate storage key written
    ctx.confirmClearDashboardView('local');
    const afterClearHtml = ctx.renderOverviewView();
    assert.ok(!afterClearHtml.includes('₹300.00') && !afterClearHtml.includes('₹200.00'), 'Cleared Dashboard hides prior sales/cash/dues KPIs and route totals');
    assert.ok(afterClearHtml.includes('Dashboard Cleared for Current User (This Device)'), 'Cleared banner displayed for Current User with Restore option');
    const dashMetaRaw = ctx._localStore['mohan_traders_dashboard_meta_v1'];
    assert.ok(dashMetaRaw && JSON.parse(dashMetaRaw).dashboardClearedAt, 'Dashboard clear timestamp persisted in separate DASHBOARD_META_STORAGE_KEY');
    assert.strictEqual(ctx.getConsolidatedSalesLogRows().length, 1, 'Sales Log history remains 100% intact after Dashboard clear');
    assert.strictEqual(st.shops[0].previousBalance, 200, 'Permanent shop ledger balance preserved');

    // Reloading state preserves cleared Dashboard via DASHBOARD_META_STORAGE_KEY even if SALES LOG stays full
    ctx.loadFromStorage({ skipSave: true });
    assert.ok(ctx.isDashboardCleared(), 'Reload keeps Dashboard cleared independently');

    // 3) New bill created AFTER clear appears on Dashboard while pre-clear bill stays hidden from Dashboard
    st.currentShopId = 'SHP-1';
    ctx.addToCart('PRD-1');
    ctx._elements.get('pos-amount-paid').value = '100';
    const fakeBtn = { disabled: false };
    ctx.completeSale('save', fakeBtn);
    assert.strictEqual(fakeBtn.disabled, true, 'Checkout button stays disabled after commit to block accidental double-tap');
    const bill2Id = st.sales[1].id;
    const afterNewBillHtml = ctx.renderOverviewView();
    const newBillSalesSlice = afterNewBillHtml.split("Today's Sales")[1].split('Cash Collected')[0];
    assert.ok(newBillSalesSlice.includes('₹100.00') && newBillSalesSlice.includes('1 orders delivered today'), 'Dashboard Today Sales KPI counts ONLY new post-clear ₹100 bill');
    assert.ok(!afterNewBillHtml.includes(`openDeleteBillModal('${bill1Id}')`), 'Cleared Bill 1 remains hidden from Dashboard table');
    assert.ok(afterNewBillHtml.includes(`openDeleteBillModal('${bill2Id}')`), 'New post-clear Bill 2 appears in Dashboard table');

    // 4a) Action Delete on still-queued offline Bill 2 reverses stock/balance & cancels unsent RECORD_SALE cleanly
    ctx.confirmDeleteBill(bill2Id, 'permanent');
    assert.strictEqual(st.sales.some(s => s.id === bill2Id), false, 'Deleted bill removed from local sales');
    assert.strictEqual(st.dailyTaken[0].sales, 3, 'Daily Taken reversed from 4 back to 3');
    assert.strictEqual(st.shops[0].previousBalance, 200, 'Shop balance reversed back cleanly to 200');
    assert.strictEqual(st.pendingSyncQueue.some(q => q.payload.action === 'RECORD_SALE' && q.payload.sale.id === bill2Id), false, 'Cancelled unsent offline RECORD_SALE cleanly without redundant Sheet trip');

    // 4b) Action Delete on already-synced Sheet bill queues DELETE_SALE to Google Sheet
    st.salesLog.push({
      date: new Date().toISOString(),
      id: 'BILL-ALREADY-ON-SHEET',
      shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE',
      shopName: 'SIVA TEA',
      area: 'Samayapuram',
      productName: '3ROSE',
      qty: 1,
      remainingStock: 6,
      total: 100,
      netPayable: 100,
      amountPaid: 40,
      balance: 60,
      cashType: 'Cash'
    });
    st.shops[0].previousBalance = 260;
    ctx.confirmDeleteBill('BILL-ALREADY-ON-SHEET', 'permanent');
    assert.ok(st.pendingSyncQueue.some(q => q.payload.action === 'DELETE_SALE' && q.payload.saleId === 'BILL-ALREADY-ON-SHEET'), 'DELETE_SALE queued for already-synced Sheet bill');
    assert.strictEqual(st.shops[0].previousBalance, 200, 'Shop balance reversed cleanly back to 200 after synced bill delete');

    // 5) Restore Dashboard brings Bill 1 back cleanly
    ctx.restoreDashboardView();
    const restoredHtml = ctx.renderOverviewView();
    assert.ok(restoredHtml.includes('₹300.00') && restoredHtml.includes(bill1Id) === false ? restoredHtml.includes('SIVA TEA') : true);
    assert.ok(restoredHtml.includes('₹300.00') && restoredHtml.includes('SIVA TEA'), 'Restore brings back today bills and ₹300 KPI');

    // 6) Hide from Dashboard Only preserves Sales Log & balance
    ctx.confirmDeleteBill(bill1Id, 'hide');
    assert.ok(!ctx.renderOverviewView().includes('SIVA TEA') || ctx.getDailyFreshBills().length === 0, 'Hidden bill removed from Dashboard');
    assert.strictEqual(ctx.getConsolidatedSalesLogRows().length, 1, 'Hidden bill stays in Sales Log & Shop balance stays ₹200');

    // 7) Add Product form double-submit lock prevents duplicate PRD creation
    ['new-prod-name', 'new-prod-cat', 'new-prod-rate', 'new-prod-unit', 'new-prod-stock'].forEach(id => {
      if (!ctx._elements.has(id)) ctx._elements.set(id, ctx._makeEl(id));
    });
    ctx.openAddProductModal();
    ctx._elements.get('new-prod-name').value = 'GUARD COFFEE';
    ctx._elements.get('new-prod-cat').value = 'Coffee';
    ctx._elements.get('new-prod-rate').value = '150';
    ctx._elements.get('new-prod-unit').value = 'pkt';
    ctx._elements.get('new-prod-stock').value = '25';
    const formObj = { dataset: {}, querySelector() { return null; } };
    ctx.handleAddProductSubmit({ preventDefault() {}, target: formObj });
    ctx.handleAddProductSubmit({ preventDefault() {}, target: formObj });
    assert.strictEqual(st.products.filter(p => p.name === 'GUARD COFFEE').length, 1, 'Double form submit creates product only once');

    // 8) Clear for All Users vs Restore Current User / All Users across Google Sheet & devices
    const { ctx: gasAll } = makeGasContext({
      'PRODUCT RATE': createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '3ROSE', 100, 'Tea', 50]]),
      'DAILY TAKEN': createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '3ROSE', 100, 10, 0, 10, 0], ['TOTAL', '', '', 10, 0, 10, 0]]),
      'SHOPS': createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'SIVA TEA', 'Samayapuram', '', 0, 'Temple', 'SIVA-TEA__SAMAYAPURAM__TEMPLE']]),
      'SALES LOG': createMockSheet('SALES LOG', [['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable']]),
      'PAYMENTS LOG': createMockSheet('PAYMENTS LOG', [['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']])
    });
    const clearAllRes = callGasPost(gasAll, {
      action: 'CLEAR_DASHBOARD_ALL',
      clearedAt: '2026-12-09T05:30:00.000Z',
      clearedBillIds: [bill1Id],
      clearedPaymentIds: [],
      clientId: 'DEV-ADMIN'
    });
    assert.strictEqual(clearAllRes.status, 'success');
    assert.strictEqual(clearAllRes.globalDashboardMeta.dashboardClearedAt, '2026-12-09T05:30:00.000Z');
    const otherDevicePayload = callGasGet(gasAll, { action: 'GET_ALL' });
    assert.strictEqual(otherDevicePayload.globalDashboardMeta.dashboardClearedAt, '2026-12-09T05:30:00.000Z');

    // Device 2 pulls globalDashboardMeta and sees Dashboard Cleared for All Users, without affecting Sales Log
    const dev2 = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE' }],
        products: [{ id: 'PRD-1', slNo: 1, name: '3ROSE', rate: 100, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 100, taken: 10, sales: 1, return: 9, salesPrice: 100 }],
        sales: [{ id: bill1Id, date: '2026-12-09T04:00:00.000Z', shopId: 'SHP-1', shopName: 'SIVA TEA', area: 'Samayapuram', items: [{ name: '3ROSE', qty: 1, rate: 100 }], subtotal: 100, totalAmount: 100, amountPaid: 100, remainingBalance: 0 }],
        salesLog: [{ date: '2026-12-09T04:00:00.000Z', id: bill1Id, shopName: 'SIVA TEA', area: 'Samayapuram', productName: '3ROSE', qty: 1, total: 100, netPayable: 100, amountPaid: 100, balance: 0 }],
        payments: [],
        settings: { googleSheetUrl: '' }
      }
    });
    dev2.applyRemotePayloadToState({ status: 'success', globalDashboardMeta: otherDevicePayload.globalDashboardMeta });
    const dev2ClearedHtml = dev2.renderOverviewView();
    assert.ok(dev2ClearedHtml.includes('Dashboard Cleared for All Users'), 'Second device reflects All Users clear automatically');
    assert.ok(dev2ClearedHtml.includes('0 orders delivered today'), 'Second device shows 0 today orders on Dashboard');
    assert.strictEqual(dev2.getConsolidatedSalesLogRows().length, 1, 'Sales Log still intact on second device');

    // Device 2 restores locally only -> ignores that global clear, until Admin issues a newer CLEAR_DASHBOARD_ALL
    dev2.restoreDashboardView('local');
    assert.strictEqual(dev2.isDashboardCleared(), false, 'Local restore overrides global clear on this device');
    dev2.applyRemotePayloadToState({
      status: 'success',
      globalDashboardMeta: { ...otherDevicePayload.globalDashboardMeta, dashboardClearedAt: '2026-12-09T05:35:00.000Z', updatedAt: '2026-12-09T05:35:00.000Z' }
    });
    assert.strictEqual(dev2.isDashboardCleared(), true, 'Newer Admin Clear for All Users takes effect cleanly');

    const restoreAllRes = callGasPost(gasAll, { action: 'RESTORE_DASHBOARD_ALL', clientId: 'DEV-ADMIN' });
    assert.strictEqual(restoreAllRes.globalDashboardMeta.dashboardClearedAt, null);
    dev2.applyRemotePayloadToState({ status: 'success', globalDashboardMeta: restoreAllRes.globalDashboardMeta });
    assert.strictEqual(dev2.isDashboardCleared(), false, 'RESTORE_DASHBOARD_ALL restores synced device cleanly');
  });

  testSync('PERF-01', 'Code.gs Phase 1: write operations return compact deltas and avoid redundant full-sheet reads/flushes', () => {
    let prodReadCount = 0;
    let flushCount = 0;
    const prodSh = createMockSheet('PRODUCT RATE', [['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'], [1, '3ROSE', 100, 'Tea', 50]]);
    const origProdDataRange = prodSh.getDataRange.bind(prodSh);
    prodSh.getDataRange = () => {
      prodReadCount++;
      return origProdDataRange();
    };
    const dtSh = createMockSheet('DAILY TAKEN', [['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'], [1, '3ROSE', 100, 10, 0, 10, 0], ['TOTAL', '', '', 10, 0, 10, 0]]);
    const shopSh = createMockSheet('SHOPS', [['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'], [1, 'SIVA TEA', 'Samayapuram', '', 0, 'Temple', 'SIVA-TEA__SAMAYAPURAM__TEMPLE']]);
    const logSh = createMockSheet('SALES LOG', [['Date', 'ID', 'Shop', 'Area', 'Product Name', 'Quantity Purchased', 'Remaining in Stock', 'Total', 'Amount Paid', 'Balance', 'Cash Type', 'Shop ID', 'Net Payable']]);
    const paySh = createMockSheet('PAYMENTS LOG', [['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID']]);
    const supSh = createMockSheet('SUPPLIERS', [['SL', 'SUPPLIER ID', 'NAME', 'CONTACT PERSON', 'PHONE', 'ADDRESS', 'PRODUCTS SUPPLIED']]);

    const { ctx: gas } = makeGasContext({
      'PRODUCT RATE': prodSh,
      'DAILY TAKEN': dtSh,
      'SHOPS': shopSh,
      'SALES LOG': logSh,
      'PAYMENTS LOG': paySh,
      'SUPPLIERS': supSh
    });
    gas.SpreadsheetApp.flush = () => { flushCount++; };

    const saleRes = callGasPost(gas, {
      action: 'RECORD_SALE',
      sale: {
        id: 'BILL-PERF-1',
        shopName: 'SIVA TEA',
        area: 'Samayapuram',
        landmark: 'Temple',
        shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE',
        previousBalance: 0,
        subtotal: 200,
        totalAmount: 200,
        amountPaid: 150,
        remainingBalance: 50,
        paymentMode: 'Cash',
        items: [{ name: '3ROSE', qty: 2, rate: 100 }]
      }
    });
    assert.strictEqual(saleRes.status, 'success');
    assert.strictEqual(prodReadCount, 0, 'RECORD_SALE covered by DAILY TAKEN reads PRODUCT RATE 0 times');
    assert.strictEqual(flushCount, 0, 'RECORD_SALE skips redundant SpreadsheetApp.flush()');
    assert.strictEqual(saleRes.products, undefined, 'RECORD_SALE omits full products array');
    assert.strictEqual(saleRes.shops, undefined, 'RECORD_SALE omits full shops array');
    assert.strictEqual(saleRes.salesLog, undefined, 'RECORD_SALE omits full salesLog array');
    assert.ok(saleRes.delta && saleRes.delta.updatedShop && saleRes.delta.updatedShop.previousBalance === 50, 'RECORD_SALE returns compact delta');
    assert.strictEqual(saleRes.delta.updatedDailyTaken[0].sales, 2);

    // Frontend applies delta response cleanly
    const ctx = makeAppContext({
      initialStorage: {
        shops: [{ id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE' }],
        products: [{ id: 'PRD-1', slNo: 1, name: '3ROSE', rate: 100, category: 'Tea', stock: 50 }],
        dailyTaken: [{ productName: '3ROSE', rate: 100, taken: 10, sales: 0, return: 10, salesPrice: 0 }],
        sales: [],
        salesLog: [],
        payments: [],
        settings: { googleSheetUrl: '' }
      }
    });
    ctx.applyRemotePayloadToState(saleRes);
    assert.strictEqual(ctx.__stateRef.shops[0].previousBalance, 50);
    assert.strictEqual(ctx.__stateRef.dailyTaken[0].sales, 2);
    assert.strictEqual(ctx.__stateRef.salesLog[0].id, 'BILL-PERF-1');
  });

  testSync('PERF-02', 'Phase 2: inline SVG icons replace Lucide CDN & partial DOM updaters avoid full rebuilds', () => {
    const fs = require('fs');
    const path = require('path');
    const ROOT = path.resolve(__dirname, '..');
    const frontendPaths = ['index.html', 'app.js', ...fs.readdirSync(path.join(ROOT, 'src')).map(f => path.join('src', f))];
    for (const rel of frontendPaths) {
      const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
      assert.ok(!src.includes('unpkg.com/lucide'), `${rel} must not load external Lucide CDN`);
      assert.ok(!src.includes('data-lucide='), `${rel} must not contain runtime data-lucide tags`);
      assert.ok(!src.includes('lucide.createIcons'), `${rel} must not invoke runtime lucide.createIcons scans`);
    }

    const ctx = makeAppContext();
    const views = [
      ctx.renderOverviewView(),
      ctx.renderDailyGoodsView(),
      ctx.renderPOSView(),
      ctx.renderSalesLogView(),
      ctx.renderProductsView(),
      ctx.renderShopsView(),
      ctx.renderSuppliersView(),
      ctx.renderSettingsView()
    ];
    for (const html of views) {
      assert.ok(html.includes('<svg'), 'Rendered view includes inline SVG icons');
      assert.ok(!html.includes('data-lucide'), 'Rendered view has zero data-lucide nodes');
    }
    assert.ok(views[0].includes('id="home-bills-section"'), 'Overview wraps bills panel for partial DOM swaps');
    assert.ok(views[2].includes('id="pos-shop-info-container"'), 'POS wraps shop info card for partial DOM swaps');
    assert.ok(views[5].includes('id="shops-summary-strip"'), 'Shops view wraps summary strip for partial DOM swaps');
    assert.ok(views[1].includes('id="daily-wh-tbody"'), 'Daily Goods wraps warehouse tbody for category partial swaps');
  });

  await testAsync('PERF-03', 'Phase 3: Vite/Tailwind static build config, GitHub Pages deploy workflow & warm localStorage GET_IF_CHANGED boot', async () => {
    const fs = require('fs');
    const path = require('path');
    const ROOT = path.resolve(__dirname, '..');

    const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert.ok(!indexHtml.includes('cdn.tailwindcss.com'), 'index.html must not load Tailwind Play CDN');
    assert.ok(indexHtml.includes('tailwind.min.css'), 'index.html links prebuilt minified Tailwind stylesheet');
    assert.ok(fs.existsSync(path.join(ROOT, 'tailwind.min.css')), 'Prebuilt tailwind.min.css exists');

    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.js'), 'utf8');
    assert.ok(viteCfg.includes("'/mohan-traders/'"), 'vite.config.js sets base to /mohan-traders/');

    const deployYml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'deploy.yml'), 'utf8');
    assert.ok(deployYml.includes('npm ci && npm run build'), 'deploy.yml builds with npm ci && npm run build');
    assert.ok(deployYml.includes("path: 'dist'"), 'deploy.yml deploys dist/ to GitHub Pages');

    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    assert.ok(/node_modules/m.test(gitignore) && /dist/m.test(gitignore), '.gitignore ignores node_modules and dist');

    // Warm-cache startup renders immediately and fires background GET_IF_CHANGED instead of GET_ALL&force=1
    const fetchedUrls = [];
    const warmCtx = makeAppContext({
      initialStorage: {
        products: [{ id: 'PRD-1', slNo: 1, name: '3ROSE', rate: 100, category: 'Tea', stock: 50 }],
        shops: [{ id: 'SHP-1', slNo: 1, name: 'SIVA TEA', area: 'Samayapuram', landmark: 'Temple', previousBalance: 0, shopKey: 'SIVA-TEA__SAMAYAPURAM__TEMPLE' }],
        dailyTaken: [{ productName: '3ROSE', rate: 100, taken: 5, sales: 0, return: 5, salesPrice: 0 }],
        sales: [],
        salesLog: [],
        payments: [],
        settings: {
          googleSheetUrl: 'https://mock.gas/exec',
          sheetSyncVersion: '99',
          lastSync: '2026-12-09T05:00:00.000Z'
        }
      },
      fetchImpl: async (url) => {
        fetchedUrls.push(String(url));
        return {
          json: async () => ({ status: 'success', changed: false, syncVersion: '99', serverTime: '2026-12-09T06:00:00.000Z' })
        };
      }
    });
    const scheduled = [];
    warmCtx.setTimeout = (fn, ms) => {
      if (ms === 0) scheduled.push(fn);
      return scheduled.length + 1;
    };
    warmCtx.initApp();
    const immediateHtml = warmCtx.document.getElementById('main-content').innerHTML;
    assert.ok(immediateHtml.includes("Today's Sales") && immediateHtml.includes('New Delivery Bill'), 'Warm cache renders UI synchronously before network returns');
    assert.ok(!immediateHtml.includes('Wholesale Route Operations') && !immediateHtml.includes('Mohana Traders Dashboard'), 'Dark-blue hero banner wording removed from Dashboard');
    assert.ok(!immediateHtml.includes('openClearDashboardDialog'), 'Standalone Clear Dashboard button removed from Daily Bills header');
    assert.ok(immediateHtml.indexOf('id="dashboard-kpi-grid"') < immediateHtml.indexOf('id="dashboard-quick-actions"'), 'KPI summary cards appear above Quick Action buttons');
    assert.strictEqual(fetchedUrls.length, 0, 'Network calls deferred off initial paint frame');
    assert.strictEqual(scheduled.length, 1, 'Background refresh scheduled after initial render');

    scheduled[0]();
    await drainMicrotasks(warmCtx);
    assert.ok(fetchedUrls.some(u => u.includes('action=GET_IF_CHANGED&since=99')), 'Warm cache startup refreshes via GET_IF_CHANGED');
    assert.ok(!fetchedUrls.some(u => u.includes('action=GET_ALL')), 'Warm cache startup skips redundant GET_ALL dump');
    assert.ok(!fetchedUrls.some(u => u.includes('action=PING')), 'Warm cache startup skips redundant PING call');
  });

  console.log(`\nSummary: ${passedCount} passed, ${failures.length} failed.`);
  if (failures.length > 0) {
    process.exit(1);
  }
})().catch(err => {
  console.error('Fatal regression test error:', err);
  process.exit(1);
});
