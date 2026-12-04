/**
 * MOHANA TRADERS - GOOGLE APPS SCRIPT WEB APP API
 * 
 * Attach this script to your Google Spreadsheet:
 * 1. Open your Google Sheet (https://docs.google.com/spreadsheets/d/1u9BbW_vLrfQjLHIAyip1OVaI9PT7qIim5NB2po3pXq0/edit)
 * 2. Click Extensions > Apps Script
 * 3. Delete any default code, paste this entire file, and click Save (Ctrl+S)
 * 4. Click Deploy > Manage deployments > Edit (pencil icon) > Version: "New version" > Deploy
 *    (Or Deploy > New deployment > Web app, Execute as: "Me", Who has access: "Anyone")
 * 5. Copy the "Web app URL" (ends in /exec) if creating a new deployment
 * 6. Paste the Web app URL in the Mohana Traders Dashboard under "Google Sheet" tab
 */

var PRODUCT_RATE_HEADERS = ['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'];
var DAILY_TAKEN_HEADERS = ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'];
var SHOPS_HEADERS = ['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE'];
var PAYMENTS_LOG_HEADERS = ['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode'];
var SALES_LOG_HEADERS = [
  'Date',
  'ID',
  'Shop',
  'Area',
  'Product Name',
  'Quantity Purchased',
  'Remaining in Stock',
  'Total',
  'Amount Paid',
  'Balance',
  'Cash Type'
];

// Standalone helper: can be run directly in Apps Script editor to label all sheet columns
function setupSheetHeaders() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ensureAllSheetHeaders_(ss, true);
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'GET_ALL';
  var output = {};

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'PING') {
      output = {
        status: 'success',
        message: 'Connected to Mohana Traders Google Sheet',
        version: 4,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'SETUP_HEADERS') {
      output = ensureAllSheetHeaders_(ss, true);
    } else if (action === 'GET_HEADERS') {
      output = {
        status: 'success',
        version: 4,
        sheets: getHeadersReport_(ss),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_ALL') {
      ensureAllSheetHeaders_(ss, false);
      output = {
        status: 'success',
        version: 4,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        products: getProducts(ss),
        shops: getShops(ss),
        dailyTaken: getDailyTaken(ss),
        salesLog: getSalesLog(ss),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_PRODUCTS') {
      output = { status: 'success', products: getProducts(ss) };
    } else if (action === 'GET_SHOPS') {
      output = { status: 'success', shops: getShops(ss) };
    } else if (action === 'GET_DAILY_GOODS') {
      var allDaily = getDailyTaken(ss);
      var chosen = [];
      for (var i = 0; i < allDaily.length; i++) {
        if (Number(allDaily[i].taken) > 0) {
          chosen.push(allDaily[i]);
        }
      }
      output = {
        status: 'success',
        dailyGoods: chosen,
        dailyTaken: allDaily,
        products: getProducts(ss),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_SALES_LOG') {
      output = { status: 'success', salesLog: getSalesLog(ss), timestamp: new Date().toISOString() };
    } else {
      output = { status: 'error', message: 'Unknown action: ' + action };
    }
  } catch (err) {
    output = { status: 'error', message: err.toString() };
  }

  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var output = {};

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('No post data received');
    }

    var data = JSON.parse(e.postData.contents);
    var action = data.action;
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'PING') {
      output = {
        status: 'success',
        message: 'POST to Mohana Traders Sheet succeeded!',
        version: 4,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl()
      };
    } else if (action === 'SETUP_HEADERS') {
      output = ensureAllSheetHeaders_(ss, true);
    } else if (action === 'ADD_PRODUCT') {
      output = addProduct(ss, data.product);
    } else if (action === 'UPDATE_PRODUCT_PRICE') {
      output = updateProductPrice(ss, data.productId, data.name, data.rate, data.category, data.stock);
    } else if (action === 'UPDATE_PRODUCT_STOCK') {
      output = updateProductStock(ss, data.productId, data.name, data.stock);
    } else if (action === 'ADD_SHOP') {
      output = addShop(ss, data.shop);
    } else if (action === 'RECORD_SALE') {
      output = recordSale(ss, data.sale);
    } else if (action === 'UPDATE_DAILY_TAKEN') {
      output = updateDailyTaken(ss, data.items, data.reconcileWarehouse);
    } else if (action === 'ADD_DAILY_GOOD') {
      output = addDailyGood(ss, data.productName || (data.item && data.item.productName), data.qty !== undefined ? data.qty : (data.item && data.item.qty));
    } else if (action === 'REMOVE_DAILY_GOOD') {
      output = removeDailyGood(ss, data.productName || (data.item && data.item.productName), data.qty);
    } else if (action === 'SET_DAILY_GOODS') {
      output = updateDailyTaken(ss, data.items, true);
    } else if (action === 'RESET_DAILY_GOODS') {
      output = resetDailyGoods(ss);
    } else if (action === 'RECORD_PAYMENT') {
      output = recordPayment(ss, data.payment);
    } else if (action === 'SYNC_ALL') {
      output = syncAll(ss, data);
    } else {
      output = { status: 'error', message: 'Unknown action: ' + action };
    }
  } catch (err) {
    output = { status: 'error', message: err.toString() };
  }

  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

// ----------------- HELPER FUNCTIONS -----------------

function normalizeName_(val) {
  return String(val || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function getLastDataRow_(data, colIdx) {
  var lastRow = 1; // 1-based row index (row 1 is header)
  for (var r = 1; r < data.length; r++) {
    var val = data[r][colIdx];
    if (val !== null && val !== undefined && String(val).trim() !== '') {
      if (normalizeName_(val) !== 'total') {
        lastRow = r + 1;
      }
    }
  }
  return lastRow;
}

function findTotalRow_(data) {
  for (var r = 1; r < data.length; r++) {
    var col0 = normalizeName_(data[r][0]);
    var col1 = normalizeName_(data[r][1]);
    if (col0 === 'total' || col1 === 'total') {
      return r + 1; // 1-based sheet row
    }
  }
  return 0;
}

function styleHeaderRange_(range) {
  if (!range) return;
  if (typeof range.setFontWeight === 'function') {
    range.setFontWeight('bold');
  }
}

function ensureRowHeaders_(sheet, expectedHeaders, forceCanonical) {
  if (!sheet || !expectedHeaders || !expectedHeaders.length) return false;
  var len = expectedHeaders.length;
  var lastRow = sheet.getLastRow();
  var headerRange = sheet.getRange(1, 1, 1, len);

  if (lastRow === 0) {
    headerRange.setValues([expectedHeaders]);
    styleHeaderRange_(headerRange);
    return true;
  }

  var current = headerRange.getValues()[0];
  var nextRow = [];
  var changed = false;
  for (var i = 0; i < len; i++) {
    var existing = current[i];
    var trimmed = (existing === null || existing === undefined) ? '' : String(existing).trim();
    if (trimmed === '' || (forceCanonical && trimmed !== expectedHeaders[i])) {
      nextRow.push(expectedHeaders[i]);
      changed = true;
    } else {
      nextRow.push(existing);
    }
  }
  if (changed) {
    headerRange.setValues([nextRow]);
    styleHeaderRange_(headerRange);
  }
  return changed;
}

function ensureProductStockHeader_(sheet, forceCanonical) {
  return ensureRowHeaders_(sheet, PRODUCT_RATE_HEADERS, forceCanonical);
}

function ensureDailyTakenHeaders_(sheet, forceCanonical) {
  return ensureRowHeaders_(sheet, DAILY_TAKEN_HEADERS, forceCanonical);
}

function ensureShopsHeaders_(sheet, forceCanonical) {
  return ensureRowHeaders_(sheet, SHOPS_HEADERS, forceCanonical);
}

function ensurePaymentsLogSheet_(ss, createIfMissing, forceCanonical) {
  var paySheet = ss.getSheetByName('PAYMENTS LOG');
  if (!paySheet) {
    if (!createIfMissing) return null;
    paySheet = ss.insertSheet('PAYMENTS LOG');
  }
  ensureRowHeaders_(paySheet, PAYMENTS_LOG_HEADERS, forceCanonical);
  return paySheet;
}

function getHeadersReport_(ss) {
  var report = [];
  var sheets = (typeof ss.getSheets === 'function') ? ss.getSheets() : [];
  for (var i = 0; i < sheets.length; i++) {
    var sh = sheets[i];
    var lastRow = sh.getLastRow();
    var lastCol = Math.max(sh.getLastColumn(), 1);
    var row1 = lastRow > 0 ? sh.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    report.push({
      name: typeof sh.getName === 'function' ? sh.getName() : (sh._name || ''),
      gid: typeof sh.getSheetId === 'function' ? sh.getSheetId() : null,
      lastRow: lastRow,
      headers: row1
    });
  }
  return report;
}

function ensureAllSheetHeaders_(ss, forceCanonical) {
  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  if (!prodSheet && forceCanonical) prodSheet = ss.insertSheet('PRODUCT RATE');
  if (prodSheet) ensureProductStockHeader_(prodSheet, forceCanonical);

  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet && forceCanonical) dtSheet = ss.insertSheet('DAILY TAKEN');
  if (dtSheet) ensureDailyTakenHeaders_(dtSheet, forceCanonical);

  var shopsSheet = ss.getSheetByName('SHOPS');
  if (!shopsSheet && forceCanonical) shopsSheet = ss.insertSheet('SHOPS');
  if (shopsSheet) ensureShopsHeaders_(shopsSheet, forceCanonical);

  var logSheet = ss.getSheetByName('SALES LOG');
  if (logSheet || forceCanonical) {
    ensureSalesLogSheet_(ss);
  }

  ensurePaymentsLogSheet_(ss, !!forceCanonical, forceCanonical);

  if (forceCanonical) {
    SpreadsheetApp.flush();
  }
  return {
    status: 'success',
    version: 4,
    message: 'All sheet column headers ensured cleanly',
    sheets: getHeadersReport_(ss)
  };
}

function parseStockCell_(val) {
  if (val === '' || val === null || val === undefined) return 50;
  var num = Number(val);
  return isNaN(num) ? 50 : Math.max(0, num);
}

function getProducts(ss) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) return [];
  ensureProductStockHeader_(sheet, false);
  var data = sheet.getDataRange().getValues();
  var products = [];

  for (var r = 1; r < data.length; r++) {
    var sl = data[r][0];
    var brand = data[r][1];
    var rate = data[r][2];
    var cat = data[r][3];
    var stockVal = data[r].length > 4 ? data[r][4] : '';
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      var nameStr = String(brand).trim();
      products.push({
        id: 'PRD-' + pad(products.length + 1, 3),
        slNo: sl || (products.length + 1),
        name: nameStr,
        rate: Number(rate) || 0,
        category: cat ? String(cat).trim() : 'Other',
        unit: (nameStr.toUpperCase().indexOf('BOTTLE') !== -1 || nameStr.toUpperCase().indexOf('BOOTLE') !== -1) ? 'btl' : 'pkt',
        stock: parseStockCell_(stockVal)
      });
    }
  }
  return products;
}

function getShops(ss) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) return [];
  ensureShopsHeaders_(sheet, false);
  var data = sheet.getDataRange().getValues();
  var shops = [];
  var hasExplicitBal = {};

  for (var r = 1; r < data.length; r++) {
    var sl = data[r][0];
    var name = data[r][1];
    var area = data[r][2];
    var phone = data[r].length > 3 && data[r][3] ? String(data[r][3]).trim() : '';
    var balCell = data[r].length > 4 ? data[r][4] : '';
    var hasBal = balCell !== '' && balCell !== null && balCell !== undefined && !isNaN(Number(balCell));
    if (name && String(name).trim() && normalizeName_(name) !== 'total') {
      var areaStr = area ? String(area).trim() : 'TOLGATE';
      var stdArea = 'Tollgate';
      if (areaStr.toUpperCase().indexOf('SAMAYA') !== -1) stdArea = 'Samayapuram';
      else if (areaStr.toUpperCase().indexOf('MANACHA') !== -1) stdArea = 'Manachanallur';

      var shopIdx = shops.length;
      if (hasBal) hasExplicitBal[shopIdx] = true;
      shops.push({
        id: 'SHP-' + pad(shopIdx + 1, 3),
        slNo: sl || (shopIdx + 1),
        name: String(name).trim(),
        area: stdArea,
        phone: phone,
        previousBalance: hasBal ? Math.max(0, Number(balCell)) : 0,
        totalPurchased: 0,
        totalPaid: 0
      });
    }
  }

  // Fallback balances from TOLLGATE sheet when SHOPS col 5 is empty
  var tgSheet = ss.getSheetByName('TOLLGATE');
  if (tgSheet) {
    var tgData = tgSheet.getDataRange().getValues();
    for (var r = 5; r < tgData.length; r++) {
      var sName = tgData[r][1];
      var prevBal = tgData[r][7]; // Col H: PREVIOUS BALANCE
      if (sName && prevBal) {
        var cleanSName = normalizeName_(sName);
        for (var i = 0; i < shops.length; i++) {
          if (!hasExplicitBal[i] && normalizeName_(shops[i].name) === cleanSName) {
            shops[i].previousBalance = Number(prevBal) || 0;
            break;
          }
        }
      }
    }
  }

  return shops;
}

function getDailyTaken(ss) {
  var sheet = ss.getSheetByName('DAILY TAKEN');
  if (!sheet) return [];
  ensureDailyTakenHeaders_(sheet, false);
  var data = sheet.getDataRange().getValues();
  var items = [];

  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    var rate = data[r][2];
    var taken = data[r][3];
    var sales = data[r][4];
    var ret = data[r][5];
    var salesPriceCell = data[r].length > 6 ? data[r][6] : '';
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      var rateNum = Number(rate) || 0;
      var takenNum = Number(taken) || 0;
      var salesNum = Number(sales) || 0;
      var returnNum = (ret !== '' && ret !== null && ret !== undefined && !isNaN(Number(ret)))
        ? Math.max(0, Number(ret))
        : Math.max(0, takenNum - salesNum);
      var salesPriceNum = (salesPriceCell !== '' && salesPriceCell !== null && salesPriceCell !== undefined && !isNaN(Number(salesPriceCell)))
        ? Number(salesPriceCell)
        : (rateNum * salesNum);

      items.push({
        productName: String(brand).trim(),
        rate: rateNum,
        taken: takenNum,
        sales: salesNum,
        return: returnNum,
        salesPrice: salesPriceNum
      });
    }
  }
  return items;
}

function findProductRowInSheet_(sheet, brandName) {
  var data = sheet.getDataRange().getValues();
  var norm = normalizeName_(brandName);
  for (var r = 1; r < data.length; r++) {
    var b = data[r][1];
    if (b && String(b).trim() && normalizeName_(b) !== 'total') {
      if (normalizeName_(b) === norm) {
        return {
          row: r + 1,
          name: String(b).trim(),
          rate: Number(data[r][2]) || 0,
          category: data[r][3] ? String(data[r][3]).trim() : 'Other',
          stock: parseStockCell_(data[r].length > 4 ? data[r][4] : '')
        };
      }
    }
  }
  return null;
}

function adjustWarehouseStock_(ss, brandName, delta) {
  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  if (!prodSheet) throw new Error('Sheet PRODUCT RATE not found');
  ensureProductStockHeader_(prodSheet);

  var info = findProductRowInSheet_(prodSheet, brandName);
  if (!info) throw new Error('Product not found in warehouse: ' + brandName);

  var nextStock = info.stock + Number(delta || 0);
  if (nextStock < 0) {
    throw new Error('Insufficient warehouse stock for ' + info.name + ' (Available: ' + info.stock + ')');
  }
  prodSheet.getRange(info.row, 5).setValue(nextStock);
  return { name: info.name, rate: info.rate, stock: nextStock };
}

function setDailyTakenCells_(sheet, rowNum, rateNum, takenNum, salesNum) {
  var returnNum = Math.max(0, takenNum - salesNum);
  var salesPriceNum = Number((rateNum * salesNum).toFixed(4));

  sheet.getRange(rowNum, 4).setValue(takenNum);
  sheet.getRange(rowNum, 5).setValue(salesNum);

  var retCell = sheet.getRange(rowNum, 6);
  if (!retCell.getFormula()) {
    retCell.setValue(returnNum);
  }

  var spCell = sheet.getRange(rowNum, 7);
  if (!spCell.getFormula()) {
    spCell.setValue(salesPriceNum);
  }
}

function ensureDailyTakenRow_(ss, brandName, rateNum) {
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet) throw new Error('DAILY TAKEN sheet not found');
  var data = dtSheet.getDataRange().getValues();
  var targetNorm = normalizeName_(brandName);
  var itemCount = 0;

  for (var r = 1; r < data.length; r++) {
    var cellBrand = data[r][1];
    if (cellBrand && String(cellBrand).trim() && normalizeName_(cellBrand) !== 'total') {
      itemCount++;
      if (normalizeName_(cellBrand) === targetNorm) {
        return {
          sheet: dtSheet,
          row: r + 1,
          name: String(cellBrand).trim(),
          rate: Number(data[r][2]) || rateNum || 0,
          taken: Number(data[r][3]) || 0,
          sales: Number(data[r][4]) || 0
        };
      }
    }
  }

  var lastItemRow = getLastDataRow_(data, 1);
  var totalRow = findTotalRow_(data);
  var targetRow = totalRow ? totalRow : (lastItemRow + 1);
  if (totalRow) {
    dtSheet.insertRowBefore(totalRow);
  } else if (targetRow > dtSheet.getMaxRows()) {
    dtSheet.insertRowAfter(dtSheet.getMaxRows());
  }
  dtSheet.getRange(targetRow, 1, 1, 7).setValues([[itemCount + 1, brandName, rateNum || 0, 0, 0, 0, 0]]);
  return {
    sheet: dtSheet,
    row: targetRow,
    name: brandName,
    rate: rateNum || 0,
    taken: 0,
    sales: 0
  };
}

function syncProductToDailyTaken_(ss, brandName, rateNum, updateOnlyIfExists) {
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet) return;
  var data = dtSheet.getDataRange().getValues();
  var targetNorm = normalizeName_(brandName);
  var itemCount = 0;

  for (var r = 1; r < data.length; r++) {
    var cellBrand = data[r][1];
    if (cellBrand && String(cellBrand).trim() && normalizeName_(cellBrand) !== 'total') {
      itemCount++;
      if (normalizeName_(cellBrand) === targetNorm) {
        var rateCell = dtSheet.getRange(r + 1, 3);
        if (!rateCell.getFormula()) {
          rateCell.setValue(rateNum);
        }
        var spCell = dtSheet.getRange(r + 1, 7);
        if (!spCell.getFormula()) {
          var salesQty = Number(data[r][4]) || 0;
          spCell.setValue(Number((rateNum * salesQty).toFixed(4)));
        }
        return;
      }
    }
  }

  if (updateOnlyIfExists) return;

  var lastItemRow = getLastDataRow_(data, 1);
  var totalRow = findTotalRow_(data);
  var targetRow = totalRow ? totalRow : (lastItemRow + 1);
  if (totalRow) {
    dtSheet.insertRowBefore(totalRow);
  } else if (targetRow > dtSheet.getMaxRows()) {
    dtSheet.insertRowAfter(dtSheet.getMaxRows());
  }
  dtSheet.getRange(targetRow, 1, 1, 7).setValues([[itemCount + 1, brandName, rateNum, 0, 0, 0, 0]]);
}

function addProduct(ss, product) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) throw new Error('Sheet PRODUCT RATE not found');
  ensureProductStockHeader_(sheet);

  var name = String((product && product.name) || '').trim();
  if (!name) throw new Error('Product name is required');
  var rateNum = Number(product.rate);
  if (isNaN(rateNum)) rateNum = 0;
  var category = (product && product.category) ? String(product.category).trim() : 'Other';
  var stockNum = (product && product.stock !== undefined && product.stock !== '') ? Math.max(0, Number(product.stock) || 0) : 50;

  var data = sheet.getDataRange().getValues();
  var targetNorm = normalizeName_(name);
  var count = 0;

  for (var r = 1; r < data.length; r++) {
    var existing = data[r][1];
    if (existing && String(existing).trim() && normalizeName_(existing) !== 'total') {
      count++;
      if (normalizeName_(existing) === targetNorm) {
        sheet.getRange(r + 1, 3).setValue(rateNum);
        if (product && product.category) {
          sheet.getRange(r + 1, 4).setValue(category);
        }
        if (product && product.stock !== undefined && product.stock !== '') {
          sheet.getRange(r + 1, 5).setValue(stockNum);
        }
        syncProductToDailyTaken_(ss, String(existing).trim(), rateNum, false);
        SpreadsheetApp.flush();
        return { status: 'success', message: 'Product price updated in sheet', updated: true };
      }
    }
  }

  var lastProdRow = getLastDataRow_(data, 1);
  var totalRow = findTotalRow_(data);
  var targetRow = totalRow ? totalRow : (lastProdRow + 1);
  if (totalRow) {
    sheet.insertRowBefore(totalRow);
  } else if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }

  var newSlNo = count + 1;
  sheet.getRange(targetRow, 1, 1, 5).setValues([[newSlNo, name, rateNum, category, stockNum]]);
  syncProductToDailyTaken_(ss, name, rateNum, false);
  SpreadsheetApp.flush();

  return { status: 'success', message: 'Product added successfully' };
}

function updateProductPrice(ss, productId, name, rate, category, stock) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) throw new Error('Sheet PRODUCT RATE not found');
  ensureProductStockHeader_(sheet);

  var cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Product name is required');
  var rateNum = Number(rate);
  if (isNaN(rateNum)) throw new Error('Invalid rate: ' + rate);

  var data = sheet.getDataRange().getValues();
  var targetNorm = normalizeName_(cleanName);
  var found = false;

  for (var r = 1; r < data.length; r++) {
    if (normalizeName_(data[r][1]) === targetNorm) {
      sheet.getRange(r + 1, 3).setValue(rateNum); // Col 3 is RATE
      if (category) {
        sheet.getRange(r + 1, 4).setValue(String(category).trim());
      }
      if (stock !== undefined && stock !== null && stock !== '' && !isNaN(Number(stock))) {
        sheet.getRange(r + 1, 5).setValue(Math.max(0, Number(stock)));
      }
      syncProductToDailyTaken_(ss, String(data[r][1]).trim(), rateNum, true);
      found = true;
      break;
    }
  }

  if (!found) {
    return addProduct(ss, { name: cleanName, rate: rateNum, category: category || 'Other', stock: stock });
  }

  SpreadsheetApp.flush();
  return { status: 'success', message: 'Price updated successfully' };
}

function updateProductStock(ss, productId, name, stock) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) throw new Error('Sheet PRODUCT RATE not found');
  ensureProductStockHeader_(sheet);

  var cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Product name is required');
  var stockNum = Number(stock);
  if (isNaN(stockNum) || stockNum < 0) throw new Error('Invalid warehouse stock: ' + stock);

  var info = findProductRowInSheet_(sheet, cleanName);
  if (!info) throw new Error('Product not found: ' + cleanName);

  sheet.getRange(info.row, 5).setValue(stockNum);
  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Warehouse stock updated for ' + info.name,
    products: getProducts(ss)
  };
}

function addDailyGood(ss, productName, qty) {
  var cleanName = String(productName || '').trim();
  if (!cleanName) throw new Error('Product name is required');
  var addQty = Number(qty);
  if (isNaN(addQty) || addQty <= 0) throw new Error('Quantity to add must be greater than 0');

  var prodInfo = adjustWarehouseStock_(ss, cleanName, -addQty);
  var dtRow = ensureDailyTakenRow_(ss, prodInfo.name, prodInfo.rate);
  var newTaken = dtRow.taken + addQty;
  setDailyTakenCells_(dtRow.sheet, dtRow.row, prodInfo.rate || dtRow.rate, newTaken, dtRow.sales);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Added ' + addQty + ' of ' + prodInfo.name + ' to Daily Goods',
    products: getProducts(ss),
    dailyTaken: getDailyTaken(ss)
  };
}

function removeDailyGood(ss, productName, qty) {
  var cleanName = String(productName || '').trim();
  if (!cleanName) throw new Error('Product name is required');

  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet) throw new Error('DAILY TAKEN sheet not found');
  var dtRow = ensureDailyTakenRow_(ss, cleanName, 0);

  var maxRemovable = Math.max(0, dtRow.taken - dtRow.sales);
  if (maxRemovable === 0) {
    if (dtRow.taken > 0 && dtRow.sales > 0) {
      throw new Error('Cannot remove ' + dtRow.name + ': all ' + dtRow.taken + ' taken units are already sold');
    }
    return {
      status: 'success',
      message: dtRow.name + ' is already removed from Daily Goods',
      products: getProducts(ss),
      dailyTaken: getDailyTaken(ss)
    };
  }

  var removeQty = (qty !== undefined && qty !== null && qty !== '') ? Number(qty) : maxRemovable;
  if (isNaN(removeQty) || removeQty <= 0) throw new Error('Invalid quantity to remove');
  if (removeQty > maxRemovable) {
    throw new Error('Cannot remove ' + removeQty + ' of ' + dtRow.name + ' (' + dtRow.sales + ' already sold; max removable: ' + maxRemovable + ')');
  }

  var prodInfo = adjustWarehouseStock_(ss, dtRow.name, removeQty);
  var newTaken = dtRow.taken - removeQty;
  setDailyTakenCells_(dtRow.sheet, dtRow.row, prodInfo.rate || dtRow.rate, newTaken, dtRow.sales);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Returned ' + removeQty + ' of ' + dtRow.name + ' back to warehouse stock',
    products: getProducts(ss),
    dailyTaken: getDailyTaken(ss)
  };
}

function resetDailyGoods(ss) {
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet) throw new Error('DAILY TAKEN sheet not found');
  ensureDailyTakenHeaders_(dtSheet, false);
  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  if (prodSheet) ensureProductStockHeader_(prodSheet);

  var data = dtSheet.getDataRange().getValues();
  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      var takenNum = Number(data[r][3]) || 0;
      var salesNum = Number(data[r][4]) || 0;
      var unsold = Math.max(0, takenNum - salesNum);
      if (unsold > 0 && prodSheet) {
        var prodInfo = findProductRowInSheet_(prodSheet, String(brand).trim());
        if (prodInfo) {
          prodSheet.getRange(prodInfo.row, 5).setValue(prodInfo.stock + unsold);
        }
      }
      var rateNum = Number(data[r][2]) || 0;
      setDailyTakenCells_(dtSheet, r + 1, rateNum, 0, 0);
    }
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Unsold daily goods returned to warehouse and reset for new day',
    products: getProducts(ss),
    dailyTaken: getDailyTaken(ss)
  };
}

function addShop(ss, shop) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) throw new Error('Sheet SHOPS not found');
  ensureShopsHeaders_(sheet, false);

  var name = String((shop && shop.name) || '').trim();
  if (!name) throw new Error('Shop name is required');

  var areaCode = 'TOLGATE';
  if (shop.area === 'Samayapuram') areaCode = 'SAMAYAPURAM';
  else if (shop.area === 'Manachanallur') areaCode = 'MANACHANALLUR';

  var phoneStr = (shop && shop.phone) ? String(shop.phone).trim() : '';
  var balNum = (shop && shop.previousBalance !== undefined && shop.previousBalance !== '') ? Math.max(0, Number(shop.previousBalance) || 0) : 0;

  var data = sheet.getDataRange().getValues();
  var targetNorm = normalizeName_(name);
  var count = 0;

  for (var r = 1; r < data.length; r++) {
    var existing = data[r][1];
    if (existing && String(existing).trim() && normalizeName_(existing) !== 'total') {
      count++;
      if (normalizeName_(existing) === targetNorm) {
        sheet.getRange(r + 1, 3).setValue(areaCode);
        if (phoneStr) sheet.getRange(r + 1, 4).setValue(phoneStr);
        if (shop.previousBalance !== undefined && shop.previousBalance !== '') {
          sheet.getRange(r + 1, 5).setValue(balNum);
        }
        SpreadsheetApp.flush();
        return { status: 'success', message: 'Shop already existed; updated', updated: true };
      }
    }
  }

  var lastShopRow = getLastDataRow_(data, 1);
  var targetRow = lastShopRow + 1;
  if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }

  sheet.getRange(targetRow, 1, 1, 5).setValues([[count + 1, name, areaCode, phoneStr, balNum]]);
  SpreadsheetApp.flush();
  return { status: 'success', message: 'Shop added successfully' };
}

function updateShopBalanceInSheet_(ss, shopName, nextBalance, deltaPaid) {
  var shopSheet = ss.getSheetByName('SHOPS');
  if (!shopSheet || !shopName) return;
  ensureShopsHeaders_(shopSheet, false);
  var data = shopSheet.getDataRange().getValues();
  var targetNorm = normalizeName_(shopName);
  for (var r = 1; r < data.length; r++) {
    var existing = data[r][1];
    if (existing && normalizeName_(existing) === targetNorm) {
      var val;
      if (nextBalance !== null && nextBalance !== undefined) {
        val = Math.max(0, Number(nextBalance) || 0);
      } else {
        var cur = Number(data[r].length > 4 ? data[r][4] : 0) || 0;
        val = Math.max(0, cur - (Number(deltaPaid) || 0));
      }
      shopSheet.getRange(r + 1, 5).setValue(Number(val.toFixed(2)));
      return;
    }
  }
}

function ensureSalesLogSheet_(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet) {
    logSheet = ss.insertSheet('SALES LOG');
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 11));
    return logSheet;
  }

  var lastRow = logSheet.getLastRow();
  if (lastRow === 0) {
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 11));
    return logSheet;
  }

  var lastCol = logSheet.getLastColumn();
  var headerRow = logSheet.getRange(1, 1, 1, Math.max(lastCol, 11)).getValues()[0];
  var col4 = String(headerRow[4] || '').trim().toLowerCase();
  var col10 = String(headerRow[10] || '').trim().toLowerCase();
  var isLegacyHeader = col4 !== 'product name' && (col4 === 'items count' || col4 === 'items summary' || col4 === '' || col10 === '');
  if (isLegacyHeader) {
    // Upgrade legacy 9-column header/rows to 11-column schema in place
    if (lastRow > 1) {
      var existingRows = logSheet.getRange(2, 1, lastRow - 1, Math.max(lastCol, 9)).getValues();
      var migrated = [];
      for (var r = 0; r < existingRows.length; r++) {
        var row = existingRows[r];
        var legacyItemsVal = row[4];
        var isNumItems = legacyItemsVal !== '' && legacyItemsVal !== null && !isNaN(Number(legacyItemsVal));
        var legacyProdLabel = isNumItems ? (legacyItemsVal + ' item(s)') : (legacyItemsVal ? String(legacyItemsVal) : '');
        migrated.push([
          row[0] || '',
          row[1] || '',
          row[2] || '',
          row[3] || '',
          legacyProdLabel,
          isNumItems ? Number(legacyItemsVal) : 0,
          '',
          Number(row[5]) || 0,
          Number(row[6]) || 0,
          Number(row[7]) || 0,
          row[8] || 'Cash'
        ]);
      }
      logSheet.clearContents();
      logSheet.getRange(1, 1, 1, 11).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 11));
      logSheet.getRange(2, 1, migrated.length, 11).setValues(migrated);
    } else {
      logSheet.getRange(1, 1, 1, 11).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 11));
    }
  }
  return logSheet;
}

function getSalesLog(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet || logSheet.getLastRow() <= 1) return [];
  var data = logSheet.getDataRange().getValues();
  var logs = [];
  var hdr4 = String(data[0][4] || '').trim().toLowerCase();
  var hdr10 = String(data[0][10] || '').trim().toLowerCase();
  var isLegacy = hdr4 !== 'product name' && (hdr4 === 'items count' || hdr4 === 'items summary' || hdr10 === '');

  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!row[0] && !row[1] && !row[2]) continue;
    if (isLegacy) {
      var legacyVal = row[4];
      var isNum = legacyVal !== '' && legacyVal !== null && !isNaN(Number(legacyVal));
      logs.push({
        date: row[0] ? String(row[0]) : '',
        id: row[1] ? String(row[1]) : '',
        shopName: row[2] ? String(row[2]) : '',
        area: row[3] ? String(row[3]) : '',
        productName: isNum ? (String(legacyVal) + ' item(s)') : (legacyVal ? String(legacyVal) : ''),
        qty: isNum ? Number(legacyVal) : 0,
        remainingStock: '',
        total: Number(row[5]) || 0,
        amountPaid: Number(row[6]) || 0,
        balance: Number(row[7]) || 0,
        cashType: row[8] ? String(row[8]) : 'Cash'
      });
    } else {
      logs.push({
        date: row[0] ? String(row[0]) : '',
        id: row[1] ? String(row[1]) : '',
        shopName: row[2] ? String(row[2]) : '',
        area: row[3] ? String(row[3]) : '',
        productName: row[4] ? String(row[4]) : '',
        qty: Number(row[5]) || 0,
        remainingStock: (row[6] === '' || row[6] === null || row[6] === undefined) ? '' : Number(row[6]),
        total: Number(row[7]) || 0,
        amountPaid: Number(row[8]) || 0,
        balance: Number(row[9]) || 0,
        cashType: row[10] ? String(row[10]) : 'Cash'
      });
    }
  }
  return logs;
}

function recordSale(ss, sale) {
  if (!sale) throw new Error('Sale payload is required');
  var logSheet = ensureSalesLogSheet_(ss);
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  var prodSheet = ss.getSheetByName('PRODUCT RATE');

  var items = (sale.items && sale.items.length) ? sale.items : [];
  var dateStr = new Date(sale.date || Date.now()).toLocaleString();
  var prevBal = Number(sale.previousBalance) || 0;
  var amountPaid = Number(sale.amountPaid) || 0;
  var remainingBalance = Number(sale.remainingBalance) || 0;
  var cashType = sale.paymentMode || 'Cash';

  var dtData = dtSheet ? dtSheet.getDataRange().getValues() : [];
  var dtRowMap = {};
  for (var r = 1; r < dtData.length; r++) {
    var b = dtData[r][1];
    if (b && String(b).trim() && normalizeName_(b) !== 'total') {
      dtRowMap[normalizeName_(b)] = {
        row: r + 1,
        rate: Number(dtData[r][2]) || 0,
        taken: Number(dtData[r][3]) || 0,
        sales: Number(dtData[r][4]) || 0
      };
    }
  }

  if (items.length === 0) {
    logSheet.appendRow([
      dateStr,
      sale.id,
      sale.shopName,
      sale.area,
      '',
      0,
      0,
      Number(sale.totalAmount) || 0,
      amountPaid,
      remainingBalance,
      cashType
    ]);
  } else {
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var qty = Math.max(0, Number(it.qty) || 0);
      var itemRate = Number(it.rate) || 0;
      var normName = normalizeName_(it.name);
      var remainingInStock = 0;

      if (dtSheet) {
        var dtInfo = dtRowMap[normName];
        if (!dtInfo) {
          var created = ensureDailyTakenRow_(ss, it.name, itemRate);
          dtInfo = { row: created.row, rate: created.rate || itemRate, taken: created.taken, sales: created.sales };
          dtRowMap[normName] = dtInfo;
        }
        var effectiveRate = itemRate || dtInfo.rate;
        var newSales = dtInfo.sales + qty;
        var newReturn = Math.max(0, dtInfo.taken - newSales);
        dtInfo.sales = newSales;
        setDailyTakenCells_(dtSheet, dtInfo.row, effectiveRate, dtInfo.taken, newSales);
        remainingInStock = newReturn;
      } else if (prodSheet) {
        var pInfo = findProductRowInSheet_(prodSheet, it.name);
        remainingInStock = pInfo ? pInfo.stock : 0;
      }

      var lineTotal = Number((qty * itemRate).toFixed(2)) + (i === 0 ? prevBal : 0);
      logSheet.appendRow([
        dateStr,
        sale.id,
        sale.shopName,
        sale.area,
        it.name,
        qty,
        remainingInStock,
        lineTotal,
        i === 0 ? amountPaid : 0,
        i === 0 ? remainingBalance : 0,
        cashType
      ]);
    }
  }

  if (dtSheet) {
    ensureDailyTakenHeaders_(dtSheet, false);
  }
  updateShopBalanceInSheet_(ss, sale.shopName, remainingBalance, null);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Sale recorded and Daily Taken updated successfully',
    saleId: sale.id,
    products: getProducts(ss),
    shops: getShops(ss),
    dailyTaken: getDailyTaken(ss),
    salesLog: getSalesLog(ss)
  };
}

function recordPayment(ss, payment) {
  var paySheet = ensurePaymentsLogSheet_(ss, true, false);
  var amt = Number(payment.amount) || 0;

  paySheet.appendRow([
    new Date().toLocaleString(),
    payment.id || ('PAY-' + Date.now()),
    payment.shopName,
    amt,
    payment.notes || '',
    payment.mode || 'Cash'
  ]);

  var nextBal = (payment && payment.remainingBalance !== undefined && payment.remainingBalance !== '' && !isNaN(Number(payment.remainingBalance)))
    ? Math.max(0, Number(Number(payment.remainingBalance).toFixed(2)))
    : null;
  updateShopBalanceInSheet_(ss, payment.shopName, nextBal, amt);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Payment recorded successfully',
    shops: getShops(ss)
  };
}

function updateDailyTaken(ss, items, reconcileWarehouse) {
  var sheet = ss.getSheetByName('DAILY TAKEN');
  if (!sheet) throw new Error('DAILY TAKEN sheet not found');
  ensureDailyTakenHeaders_(sheet, false);
  if (!items || !items.length) {
    return { status: 'success', message: 'No daily taken items to update' };
  }

  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  if (reconcileWarehouse && prodSheet) {
    ensureProductStockHeader_(prodSheet);
  }

  var data = sheet.getDataRange().getValues();
  var rowByNormName = {};
  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      rowByNormName[normalizeName_(brand)] = {
        row: r + 1,
        rate: Number(data[r][2]) || 0,
        taken: Number(data[r][3]) || 0,
        sales: Number(data[r][4]) || 0
      };
    }
  }

  // Pre-validate sales lower-bound and warehouse stock constraints atomically before writing any rows
  for (var v = 0; v < items.length; v++) {
    var chk = items[v];
    var chkNorm = normalizeName_(chk.productName);
    var chkInfo = rowByNormName[chkNorm];
    var curTaken = chkInfo ? chkInfo.taken : 0;
    var curSales = chkInfo ? chkInfo.sales : 0;
    var nxtTaken = chk.taken !== undefined ? Math.max(0, Number(chk.taken) || 0) : curTaken;
    var nxtSales = chk.sales !== undefined ? Math.max(0, Number(chk.sales) || 0) : curSales;
    var unchanged = (nxtTaken === curTaken && nxtSales === curSales);
    if (!unchanged && nxtTaken < nxtSales) {
      throw new Error('Taken quantity for ' + chk.productName + ' cannot be less than sold (' + nxtSales + ')');
    }
    if (reconcileWarehouse && prodSheet) {
      var deltaNeeded = nxtTaken - curTaken;
      if (deltaNeeded > 0) {
        var pChk = findProductRowInSheet_(prodSheet, chk.productName);
        if (!pChk || pChk.stock < deltaNeeded) {
          throw new Error('Insufficient warehouse stock for ' + chk.productName + ' (Available: ' + (pChk ? pChk.stock : 0) + ')');
        }
      }
    }
  }

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var norm = normalizeName_(item.productName);
    var info = rowByNormName[norm];
    if (!info && item.productName) {
      var created = ensureDailyTakenRow_(ss, String(item.productName).trim(), Number(item.rate) || 0);
      info = { row: created.row, rate: created.rate, taken: created.taken, sales: created.sales };
      rowByNormName[norm] = info;
    }
    if (info) {
      var nextTaken = item.taken !== undefined ? Math.max(0, Number(item.taken) || 0) : info.taken;
      var nextSales = item.sales !== undefined ? Math.max(0, Number(item.sales) || 0) : info.sales;
      var effectiveRate = (item.rate !== undefined && Number(item.rate) > 0) ? Number(item.rate) : info.rate;

      if (reconcileWarehouse && prodSheet) {
        var takenDelta = nextTaken - info.taken;
        if (takenDelta !== 0) {
          adjustWarehouseStock_(ss, item.productName, -takenDelta);
        }
      }

      setDailyTakenCells_(sheet, info.row, effectiveRate, nextTaken, nextSales);
      info.taken = nextTaken;
      info.sales = nextSales;
    }
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Daily taken updated successfully',
    products: getProducts(ss),
    dailyTaken: getDailyTaken(ss)
  };
}

function syncAll(ss, data) {
  var productsUpdated = 0;
  var productsAdded = 0;
  var shopsAdded = 0;

  if (data.products && data.products.length) {
    var prodSheet = ss.getSheetByName('PRODUCT RATE');
    if (prodSheet) {
      ensureProductStockHeader_(prodSheet);
      var prodData = prodSheet.getDataRange().getValues();
      var existingProdRows = {};

      for (var r = 1; r < prodData.length; r++) {
        var b = prodData[r][1];
        if (b && String(b).trim() && normalizeName_(b) !== 'total') {
          existingProdRows[normalizeName_(b)] = {
            row: r + 1,
            name: String(b).trim(),
            rate: Number(prodData[r][2]) || 0,
            category: prodData[r][3] ? String(prodData[r][3]).trim() : 'Other',
            stock: parseStockCell_(prodData[r].length > 4 ? prodData[r][4] : '')
          };
        }
      }

      for (var i = 0; i < data.products.length; i++) {
        var p = data.products[i];
        var cleanName = String((p && p.name) || '').trim();
        if (!cleanName) continue;
        var norm = normalizeName_(cleanName);
        var rateNum = Number(p.rate);
        if (isNaN(rateNum)) rateNum = 0;
        var cat = p.category ? String(p.category).trim() : 'Other';
        var stockNum = (p.stock !== undefined && p.stock !== '') ? Math.max(0, Number(p.stock) || 0) : 50;

        if (existingProdRows[norm]) {
          var existing = existingProdRows[norm];
          if (existing.rate !== rateNum) {
            prodSheet.getRange(existing.row, 3).setValue(rateNum);
            syncProductToDailyTaken_(ss, existing.name, rateNum, true);
            productsUpdated++;
          }
          if (cat && existing.category !== cat) {
            prodSheet.getRange(existing.row, 4).setValue(cat);
          }
          if (existing.stock !== stockNum) {
            prodSheet.getRange(existing.row, 5).setValue(stockNum);
          }
        } else {
          addProduct(ss, { name: cleanName, rate: rateNum, category: cat, stock: stockNum });
          existingProdRows[norm] = { row: 0, name: cleanName, rate: rateNum, category: cat, stock: stockNum };
          productsAdded++;
        }
      }
    }
  }

  if (data.shops && data.shops.length) {
    var shopSheet = ss.getSheetByName('SHOPS');
    if (shopSheet) {
      ensureShopsHeaders_(shopSheet, false);
      var shopData = shopSheet.getDataRange().getValues();
      var existingShops = {};
      for (var r = 1; r < shopData.length; r++) {
        var sName = shopData[r][1];
        if (sName && String(sName).trim()) {
          existingShops[normalizeName_(sName)] = true;
        }
      }

      for (var j = 0; j < data.shops.length; j++) {
        var s = data.shops[j];
        var cleanShopName = String((s && s.name) || '').trim();
        if (!cleanShopName) continue;
        if (!existingShops[normalizeName_(cleanShopName)]) {
          addShop(ss, s);
          existingShops[normalizeName_(cleanShopName)] = true;
          shopsAdded++;
        }
      }
    }
  }

  if (data.dailyTaken && data.dailyTaken.length) {
    var dtSheet = ss.getSheetByName('DAILY TAKEN');
    if (dtSheet) {
      updateDailyTaken(ss, data.dailyTaken, false);
    }
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Full sync complete (' + productsUpdated + ' rates updated, ' + productsAdded + ' products added, ' + shopsAdded + ' shops added)',
    productsUpdated: productsUpdated,
    productsAdded: productsAdded,
    shopsAdded: shopsAdded,
    products: getProducts(ss),
    dailyTaken: getDailyTaken(ss)
  };
}

function pad(num, size) {
  var s = '000' + num;
  return s.substr(s.length - size);
}
