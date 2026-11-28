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

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'GET_ALL';
  var output = {};

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'PING') {
      output = {
        status: 'success',
        message: 'Connected to Mohana Traders Google Sheet',
        version: 2,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_ALL') {
      output = {
        status: 'success',
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        products: getProducts(ss),
        shops: getShops(ss),
        dailyTaken: getDailyTaken(ss),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_PRODUCTS') {
      output = { status: 'success', products: getProducts(ss) };
    } else if (action === 'GET_SHOPS') {
      output = { status: 'success', shops: getShops(ss) };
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
      output = { status: 'success', message: 'POST to Mohana Traders Sheet succeeded!', version: 2 };
    } else if (action === 'ADD_PRODUCT') {
      output = addProduct(ss, data.product);
    } else if (action === 'UPDATE_PRODUCT_PRICE') {
      output = updateProductPrice(ss, data.productId, data.name, data.rate, data.category);
    } else if (action === 'ADD_SHOP') {
      output = addShop(ss, data.shop);
    } else if (action === 'RECORD_SALE') {
      output = recordSale(ss, data.sale);
    } else if (action === 'UPDATE_DAILY_TAKEN') {
      output = updateDailyTaken(ss, data.items);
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

function getProducts(ss) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  var products = [];
  
  for (var r = 1; r < data.length; r++) {
    var sl = data[r][0];
    var brand = data[r][1];
    var rate = data[r][2];
    var cat = data[r][3];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      var nameStr = String(brand).trim();
      products.push({
        id: 'PRD-' + pad(products.length + 1, 3),
        slNo: sl || (products.length + 1),
        name: nameStr,
        rate: Number(rate) || 0,
        category: cat ? String(cat).trim() : 'Other',
        unit: (nameStr.toUpperCase().indexOf('BOTTLE') !== -1 || nameStr.toUpperCase().indexOf('BOOTLE') !== -1) ? 'btl' : 'pkt',
        stock: 50
      });
    }
  }
  return products;
}

function getShops(ss) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) return [];
  var data = sheet.getDataRange().getValues();
  var shops = [];
  
  for (var r = 1; r < data.length; r++) {
    var sl = data[r][0];
    var name = data[r][1];
    var area = data[r][2];
    if (name && String(name).trim() && normalizeName_(name) !== 'total') {
      var areaStr = area ? String(area).trim() : 'TOLGATE';
      var stdArea = 'Tollgate';
      if (areaStr.toUpperCase().indexOf('SAMAYA') !== -1) stdArea = 'Samayapuram';
      else if (areaStr.toUpperCase().indexOf('MANACHA') !== -1) stdArea = 'Manachanallur';

      shops.push({
        id: 'SHP-' + pad(shops.length + 1, 3),
        slNo: sl || (shops.length + 1),
        name: String(name).trim(),
        area: stdArea,
        phone: '',
        previousBalance: 0,
        totalPurchased: 0,
        totalPaid: 0
      });
    }
  }

  // Check balances from TOLLGATE sheet
  var tgSheet = ss.getSheetByName('TOLLGATE');
  if (tgSheet) {
    var tgData = tgSheet.getDataRange().getValues();
    for (var r = 5; r < tgData.length; r++) {
      var sName = tgData[r][1];
      var prevBal = tgData[r][7]; // Col H: PREVIOUS BALANCE
      if (sName && prevBal) {
        var cleanSName = normalizeName_(sName);
        for (var i = 0; i < shops.length; i++) {
          if (normalizeName_(shops[i].name) === cleanSName) {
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
  var data = sheet.getDataRange().getValues();
  var items = [];
  
  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    var rate = data[r][2];
    var taken = data[r][3];
    var sales = data[r][4];
    var ret = data[r][5];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      items.push({
        productName: String(brand).trim(),
        rate: Number(rate) || 0,
        taken: Number(taken) || 0,
        sales: Number(sales) || 0,
        return: Number(ret) || 0,
        salesPrice: (Number(rate) || 0) * (Number(sales) || 0)
      });
    }
  }
  return items;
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
  dtSheet.getRange(targetRow, 1, 1, 6).setValues([[itemCount + 1, brandName, rateNum, 0, 0, 0]]);
}

function addProduct(ss, product) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) throw new Error('Sheet PRODUCT RATE not found');

  var name = String((product && product.name) || '').trim();
  if (!name) throw new Error('Product name is required');
  var rateNum = Number(product.rate);
  if (isNaN(rateNum)) rateNum = 0;
  var category = (product && product.category) ? String(product.category).trim() : 'Other';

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
  sheet.getRange(targetRow, 1, 1, 4).setValues([[newSlNo, name, rateNum, category]]);
  syncProductToDailyTaken_(ss, name, rateNum, false);
  SpreadsheetApp.flush();

  return { status: 'success', message: 'Product added successfully' };
}

function updateProductPrice(ss, productId, name, rate, category) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) throw new Error('Sheet PRODUCT RATE not found');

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
      syncProductToDailyTaken_(ss, String(data[r][1]).trim(), rateNum, true);
      found = true;
      break;
    }
  }

  if (!found) {
    return addProduct(ss, { name: cleanName, rate: rateNum, category: category || 'Other' });
  }

  SpreadsheetApp.flush();
  return { status: 'success', message: 'Price updated successfully' };
}

function addShop(ss, shop) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) throw new Error('Sheet SHOPS not found');

  var name = String((shop && shop.name) || '').trim();
  if (!name) throw new Error('Shop name is required');

  var areaCode = 'TOLGATE';
  if (shop.area === 'Samayapuram') areaCode = 'SAMAYAPURAM';
  else if (shop.area === 'Manachanallur') areaCode = 'MANACHANALLUR';

  var data = sheet.getDataRange().getValues();
  var targetNorm = normalizeName_(name);
  var count = 0;

  for (var r = 1; r < data.length; r++) {
    var existing = data[r][1];
    if (existing && String(existing).trim() && normalizeName_(existing) !== 'total') {
      count++;
      if (normalizeName_(existing) === targetNorm) {
        sheet.getRange(r + 1, 3).setValue(areaCode);
        SpreadsheetApp.flush();
        return { status: 'success', message: 'Shop already existed; area updated', updated: true };
      }
    }
  }

  var lastShopRow = getLastDataRow_(data, 1);
  var targetRow = lastShopRow + 1;
  if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }

  sheet.getRange(targetRow, 1, 1, 3).setValues([[count + 1, name, areaCode]]);
  SpreadsheetApp.flush();
  return { status: 'success', message: 'Shop added successfully' };
}

function recordSale(ss, sale) {
  // Ensure Sales Log sheet exists
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet) {
    logSheet = ss.insertSheet('SALES LOG');
    logSheet.appendRow(['Date', 'Sale ID', 'Shop Name', 'Area', 'Items Count', 'Total Amount', 'Amount Paid', 'Balance Left', 'Payment Mode']);
  }

  logSheet.appendRow([
    new Date(sale.date || Date.now()).toLocaleString(),
    sale.id,
    sale.shopName,
    sale.area,
    sale.items ? sale.items.length : 0,
    Number(sale.totalAmount) || 0,
    Number(sale.amountPaid) || 0,
    Number(sale.remainingBalance) || 0,
    sale.paymentMode || 'Cash'
  ]);

  SpreadsheetApp.flush();
  return { status: 'success', message: 'Sale recorded successfully', saleId: sale.id };
}

function recordPayment(ss, payment) {
  var paySheet = ss.getSheetByName('PAYMENTS LOG');
  if (!paySheet) {
    paySheet = ss.insertSheet('PAYMENTS LOG');
    paySheet.appendRow(['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode']);
  }

  paySheet.appendRow([
    new Date().toLocaleString(),
    payment.id || ('PAY-' + Date.now()),
    payment.shopName,
    Number(payment.amount) || 0,
    payment.notes || '',
    payment.mode || 'Cash'
  ]);

  SpreadsheetApp.flush();
  return { status: 'success', message: 'Payment recorded successfully' };
}

function updateDailyTaken(ss, items) {
  var sheet = ss.getSheetByName('DAILY TAKEN');
  if (!sheet) throw new Error('DAILY TAKEN sheet not found');
  if (!items || !items.length) {
    return { status: 'success', message: 'No daily taken items to update' };
  }

  var data = sheet.getDataRange().getValues();
  var rowByNormName = {};
  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    if (brand && String(brand).trim()) {
      rowByNormName[normalizeName_(brand)] = r + 1;
    }
  }

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var rowNum = rowByNormName[normalizeName_(item.productName)];
    if (rowNum) {
      if (item.taken !== undefined) sheet.getRange(rowNum, 4).setValue(Number(item.taken) || 0);
      if (item.sales !== undefined) sheet.getRange(rowNum, 5).setValue(Number(item.sales) || 0);
      if (item.return !== undefined) sheet.getRange(rowNum, 6).setValue(Number(item.return) || 0);
    }
  }

  SpreadsheetApp.flush();
  return { status: 'success', message: 'Daily taken updated successfully' };
}

function syncAll(ss, data) {
  var productsUpdated = 0;
  var productsAdded = 0;
  var shopsAdded = 0;

  if (data.products && data.products.length) {
    var prodSheet = ss.getSheetByName('PRODUCT RATE');
    if (prodSheet) {
      var prodData = prodSheet.getDataRange().getValues();
      var existingProdRows = {};
      var prodCount = 0;

      for (var r = 1; r < prodData.length; r++) {
        var b = prodData[r][1];
        if (b && String(b).trim() && normalizeName_(b) !== 'total') {
          prodCount++;
          existingProdRows[normalizeName_(b)] = {
            row: r + 1,
            name: String(b).trim(),
            rate: Number(prodData[r][2]) || 0,
            category: prodData[r][3] ? String(prodData[r][3]).trim() : 'Other'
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
        } else {
          addProduct(ss, { name: cleanName, rate: rateNum, category: cat });
          existingProdRows[norm] = { row: 0, name: cleanName, rate: rateNum, category: cat };
          productsAdded++;
        }
      }
    }
  }

  if (data.shops && data.shops.length) {
    var shopSheet = ss.getSheetByName('SHOPS');
    if (shopSheet) {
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
      updateDailyTaken(ss, data.dailyTaken);
    }
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Full sync complete (' + productsUpdated + ' rates updated, ' + productsAdded + ' products added, ' + shopsAdded + ' shops added)',
    productsUpdated: productsUpdated,
    productsAdded: productsAdded,
    shopsAdded: shopsAdded
  };
}

function pad(num, size) {
  var s = '000' + num;
  return s.substr(s.length - size);
}
