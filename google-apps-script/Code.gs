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

var API_VERSION = 8;
var CACHE_KEY_ALL = 'GET_ALL_PAYLOAD_V8';
var CACHE_TTL_SEC = 120;
var PROP_SYNC_VER = 'SYNC_VERSION';

var PRODUCT_RATE_HEADERS = ['SL', 'BRAND', 'RATE', 'CATEGORY', 'WAREHOUSE STOCK'];
var DAILY_TAKEN_HEADERS = ['SL', 'BRAND', 'RATE', 'TAKEN', 'SALES', 'RETURN', 'SALES PRICE'];
var SHOPS_HEADERS = ['SL', 'NAME', 'AREA', 'PHONE', 'PREVIOUS BALANCE', 'LANDMARK', 'SHOP ID'];
var PAYMENTS_LOG_HEADERS = ['Date', 'Payment ID', 'Shop Name', 'Amount Paid', 'Notes', 'Mode', 'Shop ID'];
var SUPPLIERS_HEADERS = ['SL', 'SUPPLIER ID', 'NAME', 'CONTACT PERSON', 'PHONE', 'ADDRESS', 'PRODUCTS SUPPLIED'];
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
  'Cash Type',
  'Shop ID'
];

function getSyncVersion_() {
  if (typeof PropertiesService === 'undefined') return '1';
  var v = PropertiesService.getScriptProperties().getProperty(PROP_SYNC_VER);
  return v ? String(v) : '1';
}

function invalidateAllCache_() {
  if (typeof CacheService !== 'undefined') {
    try {
      CacheService.getScriptCache().remove(CACHE_KEY_ALL);
    } catch (e) {}
  }
}

function hashString_(str, seed) {
  var h = (seed === undefined ? 2166136261 : seed) >>> 0;
  for (var i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0;
  }
  return h >>> 0;
}

function hashMatrix_(h, matrix, maxCol) {
  if (!matrix || !matrix.length) return hashString_('|EMPTY', h);
  for (var r = 0; r < matrix.length; r++) {
    var row = matrix[r];
    var limit = maxCol ? Math.min(row.length, maxCol) : row.length;
    var parts = [];
    var hasAny = false;
    for (var c = 0; c < limit; c++) {
      var v = row[c];
      if (v !== '' && v !== null && v !== undefined) hasAny = true;
      parts.push(v instanceof Date ? String(v.getTime()) : String(v === undefined || v === null ? '' : v));
    }
    if (hasAny) {
      h = hashString_(r + ':' + parts.join('\t'), h);
    }
  }
  return h;
}

function readAllSheetMatrices_(ss, ensureHeaders) {
  if (ensureHeaders) {
    ensureAllSheetHeaders_(ss, false);
  }
  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  var shopsSheet = ss.getSheetByName('SHOPS');
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  var logSheet = ss.getSheetByName('SALES LOG');
  var paySheet = ss.getSheetByName('PAYMENTS LOG');
  var supSheet = ss.getSheetByName('SUPPLIERS');
  var tgSheet = ss.getSheetByName('TOLLGATE');

  var prodData = prodSheet ? prodSheet.getDataRange().getValues() : [];
  var shopsData = shopsSheet ? shopsSheet.getDataRange().getValues() : [];
  var dtData = dtSheet ? dtSheet.getDataRange().getValues() : [];
  var logData = (logSheet && logSheet.getLastRow() > 1) ? logSheet.getDataRange().getValues() : [];
  var payData = (paySheet && paySheet.getLastRow() > 1) ? paySheet.getDataRange().getValues() : [];
  var supData = (supSheet && supSheet.getLastRow() > 1) ? supSheet.getDataRange().getValues() : [];
  var tgData = tgSheet ? tgSheet.getDataRange().getValues() : null;

  var h = 2166136261;
  h = hashMatrix_(h, prodData, 5);
  h = hashMatrix_(h, shopsData, 7);
  h = hashMatrix_(h, dtData, 7);
  h = hashMatrix_(h, logData, 12);
  h = hashMatrix_(h, payData, 7);
  h = hashMatrix_(h, supData, 7);
  if (tgData) h = hashMatrix_(h, tgData, 8);

  return {
    prodData: prodData,
    shopsData: shopsData,
    dtData: dtData,
    logData: logData,
    payData: payData,
    supData: supData,
    tgData: tgData,
    hash: h.toString(36),
    token: getSyncVersion_() + '-' + h.toString(36)
  };
}

function bumpSyncVersion_(ss) {
  var next = String((parseInt(getSyncVersion_(), 10) || 0) + 1);
  if (typeof PropertiesService !== 'undefined') {
    PropertiesService.getScriptProperties().setProperty(PROP_SYNC_VER, next);
  }
  invalidateAllCache_();
  if (ss) {
    return next + '-' + readAllSheetMatrices_(ss, false).hash;
  }
  return next;
}

function getCachedAllPayload_() {
  if (typeof CacheService === 'undefined') return null;
  var raw = CacheService.getScriptCache().get(CACHE_KEY_ALL);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

function setCachedAllPayload_(payload) {
  if (typeof CacheService === 'undefined' || !payload) return;
  try {
    var json = JSON.stringify(payload);
    if (json.length < 95000) {
      CacheService.getScriptCache().put(CACHE_KEY_ALL, json, CACHE_TTL_SEC);
    }
  } catch (e) {
    // Ignore cache size/serialization edge errors
  }
}

function buildGetAllPayload_(ss, forceSheetRead, preRead) {
  if (!forceSheetRead) {
    var cached = getCachedAllPayload_();
    if (cached) {
      cached.cached = true;
      cached.timestamp = new Date().toISOString();
      return cached;
    }
  }
  ensureAllSheetHeaders_(ss, false);
  var matrices = preRead || readAllSheetMatrices_(ss, false);
  var payload = {
    status: 'success',
    version: API_VERSION,
    syncVersion: matrices.token,
    sheetId: ss.getId(),
    sheetName: ss.getName(),
    sheetUrl: ss.getUrl(),
    products: getProductsFromData_(matrices.prodData),
    shops: getShopsFromData_(matrices.shopsData, matrices.tgData),
    dailyTaken: getDailyTakenFromData_(matrices.dtData),
    salesLog: getSalesLogFromData_(matrices.logData),
    payments: getPaymentsLogFromData_(matrices.payData),
    suppliers: getSuppliersFromData_(matrices.supData),
    timestamp: new Date().toISOString()
  };
  setCachedAllPayload_(payload);
  return payload;
}

// Safe simple trigger: refreshes cache and derived DAILY TAKEN cells when sheet is edited directly
function onEdit(e) {
  try {
    invalidateAllCache_();
    if (!e || !e.range) return;
    var sheet = e.range.getSheet();
    if (!sheet) return;
    var name = sheet.getName();
    var row = e.range.getRow();
    var col = e.range.getColumn();
    if (row < 2) return;

    var ss = e.source || SpreadsheetApp.getActiveSpreadsheet();
    if (name === 'DAILY TAKEN' && (col === 3 || col === 4 || col === 5)) {
      var brand = sheet.getRange(row, 2).getValue();
      if (!brand || normalizeName_(brand) === 'total') return;
      var rateNum = Number(sheet.getRange(row, 3).getValue()) || 0;
      var takenNum = Number(sheet.getRange(row, 4).getValue()) || 0;
      var salesNum = Number(sheet.getRange(row, 5).getValue()) || 0;
      var retCell = sheet.getRange(row, 6);
      if (!retCell.getFormula()) {
        retCell.setValue(Math.max(0, takenNum - salesNum));
      }
      var spCell = sheet.getRange(row, 7);
      if (!spCell.getFormula()) {
        spCell.setValue(Number((rateNum * salesNum).toFixed(4)));
      }
    } else if (name === 'PRODUCT RATE' && col === 3) {
      var prodBrand = sheet.getRange(row, 2).getValue();
      if (!prodBrand || normalizeName_(prodBrand) === 'total') return;
      var newRate = Number(e.range.getValue());
      if (!isNaN(newRate)) {
        syncProductToDailyTaken_(ss, String(prodBrand).trim(), newRate, true);
      }
    }
  } catch (err) {
    // Ignore restricted trigger permission failures safely
  }
}

// Standalone helper: can be run directly in Apps Script editor to label all sheet columns
function setupSheetHeaders() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var res = ensureAllSheetHeaders_(ss, true);
  res.syncVersion = bumpSyncVersion_(ss);
  return res;
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'GET_ALL';
  var force = !!(e && e.parameter && e.parameter.force === '1');
  var output = {};

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();

    if (action === 'PING') {
      output = {
        status: 'success',
        message: 'Connected to Mohana Traders Google Sheet',
        version: API_VERSION,
        syncVersion: readAllSheetMatrices_(ss, false).token,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'SETUP_HEADERS') {
      output = ensureAllSheetHeaders_(ss, true);
      output.syncVersion = bumpSyncVersion_(ss);
    } else if (action === 'GET_HEADERS') {
      output = {
        status: 'success',
        version: API_VERSION,
        syncVersion: readAllSheetMatrices_(ss, false).token,
        sheets: getHeadersReport_(ss),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_IF_CHANGED') {
      var since = (e && e.parameter && e.parameter.since) ? String(e.parameter.since) : '';
      var matrices = readAllSheetMatrices_(ss, false);
      if (!force && since && since === matrices.token) {
        output = {
          status: 'success',
          version: API_VERSION,
          syncVersion: matrices.token,
          changed: false,
          timestamp: new Date().toISOString()
        };
      } else {
        invalidateAllCache_();
        output = buildGetAllPayload_(ss, true, matrices);
        output.changed = true;
      }
    } else if (action === 'GET_ALL') {
      output = buildGetAllPayload_(ss, force);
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

function withScriptLock_(fn) {
  if (typeof LockService === 'undefined') {
    return fn();
  }
  var lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    return fn();
  } finally {
    try {
      lock.releaseLock();
    } catch (e) {}
  }
}

function sanitizeSheetCell_(val) {
  if (val === null || val === undefined) return '';
  if (typeof val !== 'string') return val;
  if (/^[\t\r ]*[=+\-@]/.test(val)) {
    return "'" + val;
  }
  return val;
}

function doPost(e) {
  var output = {};

  try {
    if (!e || !e.postData || !e.postData.contents) {
      throw new Error('No post data received');
    }

    var data = JSON.parse(e.postData.contents);
    var action = data.action;

    if (action === 'PING') {
      var ssPing = SpreadsheetApp.getActiveSpreadsheet();
      output = {
        status: 'success',
        message: 'POST to Mohana Traders Sheet succeeded!',
        version: API_VERSION,
        syncVersion: getSyncVersion_(),
        sheetId: ssPing.getId(),
        sheetName: ssPing.getName(),
        sheetUrl: ssPing.getUrl()
      };
    } else {
      output = withScriptLock_(function() {
        var ss = SpreadsheetApp.getActiveSpreadsheet();
        if (action === 'SETUP_HEADERS') {
          return ensureAllSheetHeaders_(ss, true);
        } else if (action === 'ADD_PRODUCT') {
          return addProduct(ss, data.product);
        } else if (action === 'UPDATE_PRODUCT_PRICE') {
          return updateProductPrice(ss, data.productId, data.name, data.rate, data.category, data.stock);
        } else if (action === 'UPDATE_PRODUCT_STOCK') {
          return updateProductStock(ss, data.productId, data.name, data.stock);
        } else if (action === 'ADD_SHOP') {
          return addShop(ss, data.shop);
        } else if (action === 'UPDATE_SHOP') {
          return updateShop(ss, data.shop, data.oldShopKey, data.newShopKey);
        } else if (action === 'ADD_SUPPLIER') {
          return addSupplier(ss, data.supplier);
        } else if (action === 'RECORD_SALE') {
          return recordSale(ss, data.sale);
        } else if (action === 'UPDATE_DAILY_TAKEN') {
          return updateDailyTaken(ss, data.items, data.reconcileWarehouse);
        } else if (action === 'ADD_DAILY_GOOD') {
          return addDailyGood(ss, data.productName || (data.item && data.item.productName), data.qty !== undefined ? data.qty : (data.item && data.item.qty));
        } else if (action === 'REMOVE_DAILY_GOOD') {
          return removeDailyGood(ss, data.productName || (data.item && data.item.productName), data.qty);
        } else if (action === 'SET_DAILY_GOODS') {
          return updateDailyTaken(ss, data.items, true);
        } else if (action === 'RESET_DAILY_GOODS') {
          return resetDailyGoods(ss);
        } else if (action === 'RECORD_PAYMENT') {
          return recordPayment(ss, data.payment);
        } else if (action === 'SYNC_ALL') {
          return syncAll(ss, data);
        } else {
          return { status: 'error', message: 'Unknown action: ' + action };
        }
      });
    }

    if (action !== 'PING' && output && output.status === 'success') {
      output.version = API_VERSION;
      output.syncVersion = bumpSyncVersion_(SpreadsheetApp.getActiveSpreadsheet());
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

function ensureSuppliersSheet_(ss, createIfMissing, forceCanonical) {
  var supSheet = ss.getSheetByName('SUPPLIERS');
  if (!supSheet) {
    if (!createIfMissing) return null;
    supSheet = ss.insertSheet('SUPPLIERS');
  }
  ensureRowHeaders_(supSheet, SUPPLIERS_HEADERS, forceCanonical);
  return supSheet;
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
  if (shopsSheet) {
    ensureShopsHeaders_(shopsSheet, forceCanonical);
    if (forceCanonical) {
      ensureShopsShopIds_(shopsSheet);
    }
  }

  var logSheet = ss.getSheetByName('SALES LOG');
  if (logSheet || forceCanonical) {
    ensureSalesLogSheet_(ss);
  }

  ensurePaymentsLogSheet_(ss, !!forceCanonical, forceCanonical);
  ensureSuppliersSheet_(ss, !!forceCanonical, forceCanonical);

  if (forceCanonical) {
    SpreadsheetApp.flush();
  }
  return {
    status: 'success',
    version: API_VERSION,
    message: 'All sheet column headers ensured cleanly',
    sheets: getHeadersReport_(ss)
  };
}

function parseStockCell_(val) {
  if (val === '' || val === null || val === undefined) return 50;
  var num = Number(val);
  return isNaN(num) ? 50 : Math.max(0, num);
}

function getProductsFromData_(data) {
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

function getProducts(ss, skipHeaderCheck) {
  var sheet = ss.getSheetByName('PRODUCT RATE');
  if (!sheet) return [];
  if (!skipHeaderCheck) ensureProductStockHeader_(sheet, false);
  return getProductsFromData_(sheet.getDataRange().getValues());
}

function normalizeArea_(area) {
  var areaStr = area ? String(area).trim().toUpperCase() : 'TOLGATE';
  if (areaStr.indexOf('SAMAYA') !== -1) return 'Samayapuram';
  if (areaStr.indexOf('MANACHA') !== -1) return 'Manachanallur';
  return 'Tollgate';
}

function toAreaCode_(area) {
  var std = normalizeArea_(area);
  if (std === 'Samayapuram') return 'SAMAYAPURAM';
  if (std === 'Manachanallur') return 'MANACHANALLUR';
  return 'TOLGATE';
}

function slugShopPart_(val) {
  var raw = String(val || '').trim();
  if (typeof raw.normalize === 'function') {
    raw = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  var slug = raw.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return slug || 'NA';
}

function normalizeShopKey_(key) {
  return String(key || '').trim().toUpperCase();
}

function buildShopKey_(name, area, landmark, usedKeys) {
  var nameSlug = slugShopPart_(name);
  var areaSlug = slugShopPart_(normalizeArea_(area));
  var lmStr = String(landmark || '').trim();
  var lmSlug = lmStr ? slugShopPart_(lmStr) : '';
  var base = nameSlug + '__' + areaSlug;
  if (lmSlug && lmSlug !== 'NA' && lmSlug !== areaSlug) {
    base += '__' + lmSlug;
  }
  if (!usedKeys) return base;
  var candidate = base;
  var n = 2;
  while (usedKeys[candidate]) {
    candidate = base + '__' + n;
    n++;
  }
  usedKeys[candidate] = true;
  return candidate;
}

function computeShopsMetadata_(data, excludeRowIdx) {
  var entries = [];
  var byKey = {};
  var byName = {};
  var byNameArea = {};
  var usedKeys = {};

  if (!data || !data.length) {
    return { entries: entries, byKey: byKey, byName: byName, byNameArea: byNameArea, usedKeys: usedKeys, missingAnyExplicitBal: false };
  }

  // Reserve explicit unique SHOP IDs first so generated keys never collide with existing ones
  for (var pass = 0; pass < data.length; pass++) {
    if (pass === 0 || pass === excludeRowIdx) continue;
    var pName = data[pass][1];
    var pKey = data[pass].length > 6 ? normalizeShopKey_(data[pass][6]) : '';
    if (pName && String(pName).trim() && normalizeName_(pName) !== 'total' && pKey && !usedKeys[pKey]) {
      usedKeys[pKey] = true;
    }
  }

  var secondPassSeenKeys = {};
  var missingAnyExplicitBal = false;

  for (var r = 1; r < data.length; r++) {
    if (r === excludeRowIdx) continue;
    var sl = data[r][0];
    var name = data[r][1];
    var area = data[r][2];
    var phone = data[r].length > 3 && data[r][3] ? String(data[r][3]).trim() : '';
    var balCell = data[r].length > 4 ? data[r][4] : '';
    var hasBal = balCell !== '' && balCell !== null && balCell !== undefined && !isNaN(Number(balCell));
    var landmark = (data[r].length > 5 && data[r][5] !== null && data[r][5] !== undefined) ? String(data[r][5]).trim() : '';
    var explicitKey = data[r].length > 6 ? normalizeShopKey_(data[r][6]) : '';

    if (name && String(name).trim() && normalizeName_(name) !== 'total') {
      var trimmedName = String(name).trim();
      var normName = normalizeName_(trimmedName);
      var stdArea = normalizeArea_(area);
      var normLandmark = normalizeName_(landmark);
      var shopIdx = entries.length;
      if (!hasBal) missingAnyExplicitBal = true;

      var rowKey = explicitKey;
      var hadExplicitKey = !!explicitKey && !secondPassSeenKeys[explicitKey];
      if (!hadExplicitKey) {
        rowKey = buildShopKey_(trimmedName, stdArea, landmark, usedKeys);
      }
      secondPassSeenKeys[rowKey] = true;
      usedKeys[rowKey] = true;

      var entry = {
        rIdx: r,
        rowNum: r + 1,
        shopIdx: shopIdx,
        sl: sl || (shopIdx + 1),
        name: trimmedName,
        normName: normName,
        area: stdArea,
        landmark: landmark,
        normLandmark: normLandmark,
        phone: phone,
        previousBalance: hasBal ? Math.max(0, Number(balCell)) : 0,
        hasBal: hasBal,
        shopKey: rowKey,
        hadExplicitKey: hadExplicitKey
      };
      entries.push(entry);
      byKey[rowKey] = entry;
      if (!byName[normName]) byName[normName] = [];
      byName[normName].push(entry);
      var naKey = normName + '||' + stdArea;
      if (!byNameArea[naKey]) byNameArea[naKey] = [];
      byNameArea[naKey].push(entry);
    }
  }

  return {
    entries: entries,
    byKey: byKey,
    byName: byName,
    byNameArea: byNameArea,
    usedKeys: usedKeys,
    missingAnyExplicitBal: missingAnyExplicitBal
  };
}

function findShopEntry_(meta, shopKey, shopName, shopArea, shopLandmark) {
  var normKey = normalizeShopKey_(shopKey);
  if (normKey && meta.byKey[normKey]) {
    return meta.byKey[normKey];
  }
  var normName = normalizeName_(shopName);
  if (!normName || !meta.byName[normName]) return null;
  var candidates = meta.byName[normName];
  var normArea = shopArea ? normalizeArea_(shopArea) : '';
  var normLm = shopLandmark ? normalizeName_(shopLandmark) : '';

  if (normArea && normLm) {
    for (var i = 0; i < candidates.length; i++) {
      if (candidates[i].area === normArea && candidates[i].normLandmark === normLm) {
        return candidates[i];
      }
    }
  }
  if (normArea) {
    for (var j = 0; j < candidates.length; j++) {
      if (candidates[j].area === normArea) {
        return candidates[j];
      }
    }
  }
  return candidates.length > 0 ? candidates[0] : null;
}

function ensureShopsShopIds_(shopSheet) {
  if (!shopSheet) return;
  var data = shopSheet.getDataRange().getValues();
  if (data.length <= 1) return;
  var meta = computeShopsMetadata_(data);
  var dirtyRows = [];
  var keyVals = {};
  for (var i = 0; i < meta.entries.length; i++) {
    var ent = meta.entries[i];
    if (!ent.hadExplicitKey) {
      dirtyRows.push(ent.rIdx);
      keyVals[ent.rIdx] = ent.shopKey;
    }
  }
  if (dirtyRows.length > 0) {
    batchWriteColumn_(shopSheet, 7, dirtyRows, keyVals, null, 0);
  }
}

function getShopsFromData_(data, tgData) {
  if (!data || !data.length) return [];
  var meta = computeShopsMetadata_(data);
  var shops = [];
  for (var i = 0; i < meta.entries.length; i++) {
    var e = meta.entries[i];
    shops.push({
      id: 'SHP-' + pad(e.shopIdx + 1, 3),
      shopKey: e.shopKey,
      slNo: e.sl,
      name: e.name,
      area: e.area,
      landmark: e.landmark,
      phone: e.phone,
      previousBalance: e.previousBalance,
      totalPurchased: 0,
      totalPaid: 0
    });
  }

  // Fallback balances from TOLLGATE sheet only for Tollgate branch rows without explicit Col 5 balance
  if (meta.missingAnyExplicitBal && tgData) {
    var consumedByNorm = {};
    for (var t = 5; t < tgData.length; t++) {
      var sName = tgData[t][1];
      var prevBal = tgData[t][7]; // Col H: PREVIOUS BALANCE
      if (sName && prevBal) {
        var normKey = normalizeName_(sName);
        var tollgateMatches = meta.byNameArea[normKey + '||Tollgate'] || [];
        var usedCount = consumedByNorm[normKey] || 0;
        var targetEntry = tollgateMatches[usedCount];
        consumedByNorm[normKey] = usedCount + 1;
        if (targetEntry && !targetEntry.hasBal) {
          shops[targetEntry.shopIdx].previousBalance = Number(prevBal) || 0;
        }
      }
    }
  }

  return shops;
}

function getShops(ss, skipHeaderCheck) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) return [];
  if (!skipHeaderCheck) ensureShopsHeaders_(sheet, false);
  var data = sheet.getDataRange().getValues();
  var tgSheet = ss.getSheetByName('TOLLGATE');
  var tgData = tgSheet ? tgSheet.getDataRange().getValues() : null;
  return getShopsFromData_(data, tgData);
}

function getDailyTakenFromData_(data) {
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

function getDailyTaken(ss, skipHeaderCheck) {
  var sheet = ss.getSheetByName('DAILY TAKEN');
  if (!sheet) return [];
  if (!skipHeaderCheck) ensureDailyTakenHeaders_(sheet, false);
  return getDailyTakenFromData_(sheet.getDataRange().getValues());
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

function readFormulas_(sheet, row1, col1, numRows, numCols) {
  var range = sheet.getRange(row1, col1, numRows, numCols);
  if (typeof range.getFormulas === 'function') {
    return range.getFormulas();
  }
  var out = [];
  for (var r = 0; r < numRows; r++) {
    var rowOut = [];
    for (var c = 0; c < numCols; c++) {
      rowOut.push(sheet.getRange(row1 + r, col1 + c).getFormula() || '');
    }
    out.push(rowOut);
  }
  return out;
}

function batchWriteColumn_(sheet, col1, rowIndicesZeroBased, valuesByRow, formulasGrid, formulaColIdx) {
  if (!sheet || !rowIndicesZeroBased.length) return;
  var runStart = -1;
  var runVals = [];

  for (var i = 0; i < rowIndicesZeroBased.length; i++) {
    var rIdx = rowIndicesZeroBased[i];
    var hasFormula = formulasGrid && formulasGrid[rIdx] && formulasGrid[rIdx][formulaColIdx];
    if (hasFormula) {
      if (runVals.length > 0) {
        sheet.getRange(runStart + 1, col1, runVals.length, 1).setValues(runVals);
        runVals = [];
        runStart = -1;
      }
      continue;
    }
    if (runStart === -1) {
      runStart = rIdx;
      runVals = [[valuesByRow[rIdx]]];
    } else if (rIdx === runStart + runVals.length) {
      runVals.push([valuesByRow[rIdx]]);
    } else {
      sheet.getRange(runStart + 1, col1, runVals.length, 1).setValues(runVals);
      runStart = rIdx;
      runVals = [[valuesByRow[rIdx]]];
    }
  }
  if (runVals.length > 0) {
    sheet.getRange(runStart + 1, col1, runVals.length, 1).setValues(runVals);
  }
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
  if (isNaN(rateNum) || rateNum < 0) throw new Error('Product rate cannot be negative or invalid: ' + (product && product.rate));
  var category = (product && product.category) ? String(product.category).trim() : 'Other';
  var stockNum = 50;
  if (product && product.stock !== undefined && product.stock !== '') {
    var parsedStock = Number(product.stock);
    if (isNaN(parsedStock) || parsedStock < 0) throw new Error('Warehouse stock cannot be negative: ' + product.stock);
    stockNum = Math.round(parsedStock);
  }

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
  sheet.getRange(targetRow, 1, 1, 5).setValues([[newSlNo, sanitizeSheetCell_(name), rateNum, sanitizeSheetCell_(category), stockNum]]);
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
  if (isNaN(rateNum) || rateNum < 0) throw new Error('Invalid negative or non-numeric rate: ' + rate);

  var parsedStock = null;
  if (stock !== undefined && stock !== null && stock !== '') {
    parsedStock = Number(stock);
    if (isNaN(parsedStock) || parsedStock < 0) {
      throw new Error('Warehouse stock cannot be negative: ' + stock);
    }
    parsedStock = Math.round(parsedStock);
  }

  var data = sheet.getDataRange().getValues();
  var targetNorm = normalizeName_(cleanName);
  var found = false;

  for (var r = 1; r < data.length; r++) {
    if (normalizeName_(data[r][1]) === targetNorm) {
      sheet.getRange(r + 1, 3).setValue(rateNum); // Col 3 is RATE
      if (category) {
        sheet.getRange(r + 1, 4).setValue(sanitizeSheetCell_(String(category).trim()));
      }
      if (parsedStock !== null) {
        sheet.getRange(r + 1, 5).setValue(parsedStock);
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
    products: getProducts(ss, true)
  };
}

function addDailyGood(ss, productName, qty) {
  var cleanName = String(productName || '').trim();
  if (!cleanName) throw new Error('Product name is required');
  var addQty = Number(qty);
  if (isNaN(addQty) || addQty <= 0 || Math.floor(addQty) !== addQty) {
    throw new Error('Quantity to add must be a positive whole number');
  }

  var prodInfo = adjustWarehouseStock_(ss, cleanName, -addQty);
  var dtRow = ensureDailyTakenRow_(ss, prodInfo.name, prodInfo.rate);
  var newTaken = dtRow.taken + addQty;
  setDailyTakenCells_(dtRow.sheet, dtRow.row, prodInfo.rate || dtRow.rate, newTaken, dtRow.sales);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Added ' + addQty + ' of ' + prodInfo.name + ' to Daily Goods',
    products: getProducts(ss, true),
    dailyTaken: getDailyTaken(ss, true)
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
      products: getProducts(ss, true),
      dailyTaken: getDailyTaken(ss, true)
    };
  }

  var removeQty = (qty !== undefined && qty !== null && qty !== '') ? Number(qty) : maxRemovable;
  if (isNaN(removeQty) || removeQty <= 0 || Math.floor(removeQty) !== removeQty) {
    throw new Error('Quantity to remove must be a positive whole number');
  }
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
    products: getProducts(ss, true),
    dailyTaken: getDailyTaken(ss, true)
  };
}

function resetDailyGoods(ss) {
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!dtSheet) throw new Error('DAILY TAKEN sheet not found');
  ensureDailyTakenHeaders_(dtSheet, false);
  var prodSheet = ss.getSheetByName('PRODUCT RATE');
  var prodData = [];
  var prodByNorm = {};
  var prodDirtyRows = [];
  var stockColValues = {};

  if (prodSheet) {
    ensureProductStockHeader_(prodSheet, false);
    prodData = prodSheet.getDataRange().getValues();
    for (var p = 1; p < prodData.length; p++) {
      var pBrand = prodData[p][1];
      if (pBrand && String(pBrand).trim() && normalizeName_(pBrand) !== 'total') {
        var curStock = parseStockCell_(prodData[p].length > 4 ? prodData[p][4] : '');
        prodData[p][4] = curStock;
        prodByNorm[normalizeName_(pBrand)] = { rIdx: p, stock: curStock };
      }
    }
  }

  var dtData = dtSheet.getDataRange().getValues();
  var dtFormulas = dtData.length > 1 ? readFormulas_(dtSheet, 1, 1, dtData.length, 7) : [];
  var dtRowIndices = [];
  var takenVals = {};
  var salesVals = {};
  var retVals = {};
  var spVals = {};

  for (var r = 1; r < dtData.length; r++) {
    var brand = dtData[r][1];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      var normBrand = normalizeName_(brand);
      var takenNum = Number(dtData[r][3]) || 0;
      var salesNum = Number(dtData[r][4]) || 0;
      var unsold = Math.max(0, takenNum - salesNum);
      if (unsold > 0 && prodByNorm[normBrand]) {
        var pEntry = prodByNorm[normBrand];
        pEntry.stock += unsold;
        prodData[pEntry.rIdx][4] = pEntry.stock;
        stockColValues[pEntry.rIdx] = pEntry.stock;
        if (prodDirtyRows.indexOf(pEntry.rIdx) === -1) prodDirtyRows.push(pEntry.rIdx);
      }
      dtRowIndices.push(r);
      dtData[r][3] = 0;
      dtData[r][4] = 0;
      dtData[r][5] = 0;
      dtData[r][6] = 0;
      takenVals[r] = 0;
      salesVals[r] = 0;
      retVals[r] = 0;
      spVals[r] = 0;
    }
  }

  if (prodSheet && prodDirtyRows.length > 0) {
    prodDirtyRows.sort(function(a, b) { return a - b; });
    batchWriteColumn_(prodSheet, 5, prodDirtyRows, stockColValues, null, 0);
  }
  if (dtRowIndices.length > 0) {
    batchWriteColumn_(dtSheet, 4, dtRowIndices, takenVals, null, 0);
    batchWriteColumn_(dtSheet, 5, dtRowIndices, salesVals, null, 0);
    batchWriteColumn_(dtSheet, 6, dtRowIndices, retVals, dtFormulas, 5);
    batchWriteColumn_(dtSheet, 7, dtRowIndices, spVals, dtFormulas, 6);
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Unsold daily goods returned to warehouse and reset for new day',
    products: prodSheet ? getProductsFromData_(prodData) : [],
    dailyTaken: getDailyTakenFromData_(dtData)
  };
}

function addShop(ss, shop) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet) throw new Error('Sheet SHOPS not found');
  ensureShopsHeaders_(sheet, false);

  var name = String((shop && shop.name) || '').trim();
  if (!name) throw new Error('Shop name is required');

  var stdArea = normalizeArea_(shop && shop.area);
  var areaCode = toAreaCode_(stdArea);
  var phoneStr = (shop && shop.phone) ? String(shop.phone).trim() : '';
  var balNum = (shop && shop.previousBalance !== undefined && shop.previousBalance !== '') ? Math.max(0, Number(shop.previousBalance) || 0) : 0;
  var landmarkStr = (shop && shop.landmark) ? String(shop.landmark).trim() : '';
  var requestedKey = normalizeShopKey_(shop && shop.shopKey);

  var data = sheet.getDataRange().getValues();
  var meta = computeShopsMetadata_(data);
  var targetNorm = normalizeName_(name);
  var targetLmNorm = normalizeName_(landmarkStr);

  // Match strictly by SHOP ID, or by exact (name + area + landmark) — never overwrite a different branch/landmark
  var existingMatch = null;
  if (requestedKey && meta.byKey[requestedKey]) {
    existingMatch = meta.byKey[requestedKey];
  } else {
    var areaMatches = meta.byNameArea[targetNorm + '||' + stdArea] || [];
    for (var i = 0; i < areaMatches.length; i++) {
      if (areaMatches[i].normLandmark === targetLmNorm) {
        existingMatch = areaMatches[i];
        break;
      }
    }
  }

  if (existingMatch) {
    sheet.getRange(existingMatch.rowNum, 3).setValue(areaCode);
    if (phoneStr) sheet.getRange(existingMatch.rowNum, 4).setValue(sanitizeSheetCell_(phoneStr));
    if (shop.previousBalance !== undefined && shop.previousBalance !== '') {
      sheet.getRange(existingMatch.rowNum, 5).setValue(balNum);
    }
    if (landmarkStr) sheet.getRange(existingMatch.rowNum, 6).setValue(sanitizeSheetCell_(landmarkStr));
    sheet.getRange(existingMatch.rowNum, 7).setValue(existingMatch.shopKey);
    SpreadsheetApp.flush();
    return {
      status: 'success',
      message: 'Shop already existed; updated',
      updated: true,
      shopKey: existingMatch.shopKey,
      shop: {
        name: existingMatch.name,
        area: existingMatch.area,
        phone: phoneStr || existingMatch.phone,
        landmark: landmarkStr || existingMatch.landmark,
        shopKey: existingMatch.shopKey,
        previousBalance: (shop.previousBalance !== undefined && shop.previousBalance !== '') ? balNum : existingMatch.previousBalance
      },
      shops: getShops(ss, true)
    };
  }

  var nextKey = (requestedKey && !meta.usedKeys[requestedKey])
    ? requestedKey
    : buildShopKey_(name, stdArea, landmarkStr, meta.usedKeys);
  var lastShopRow = getLastDataRow_(data, 1);
  var targetRow = lastShopRow + 1;
  if (targetRow > sheet.getMaxRows()) {
    sheet.insertRowAfter(sheet.getMaxRows());
  }

  sheet.getRange(targetRow, 1, 1, 7).setValues([[
    meta.entries.length + 1,
    sanitizeSheetCell_(name),
    areaCode,
    sanitizeSheetCell_(phoneStr),
    balNum,
    sanitizeSheetCell_(landmarkStr),
    nextKey
  ]]);
  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Shop added successfully',
    shopKey: nextKey,
    shop: {
      name: name,
      area: stdArea,
      phone: phoneStr,
      landmark: landmarkStr,
      shopKey: nextKey,
      previousBalance: balNum
    },
    shops: getShops(ss, true)
  };
}

function replaceShopKeyInLog_(sheet, colIdx1Based, oldKey, newKey) {
  if (!sheet || !oldKey || !newKey || oldKey === newKey || sheet.getLastRow() <= 1) return;
  var data = sheet.getDataRange().getValues();
  var dirtyRows = [];
  var vals = {};
  var targetOld = normalizeShopKey_(oldKey);
  for (var r = 1; r < data.length; r++) {
    var cellKey = data[r].length >= colIdx1Based ? normalizeShopKey_(data[r][colIdx1Based - 1]) : '';
    if (cellKey === targetOld) {
      dirtyRows.push(r);
      vals[r] = newKey;
    }
  }
  if (dirtyRows.length > 0) {
    batchWriteColumn_(sheet, colIdx1Based, dirtyRows, vals, null, 0);
  }
}

function updateShop(ss, shop, oldShopKeyParam, newShopKeyParam) {
  var sheet = ss.getSheetByName('SHOPS');
  if (!sheet || !shop) throw new Error('Shop update payload is required');
  ensureShopsHeaders_(sheet, false);

  var data = sheet.getDataRange().getValues();
  var meta = computeShopsMetadata_(data);
  var oldKey = normalizeShopKey_(oldShopKeyParam || shop.oldShopKey || shop.shopKey);
  var target = findShopEntry_(meta, oldKey, shop.oldName || shop.name, shop.oldArea || shop.area, shop.oldLandmark);
  if (!target) throw new Error('Shop not found for update: ' + (shop.name || oldKey));

  var nextName = String(shop.name || target.name).trim();
  var nextArea = normalizeArea_(shop.area || target.area);
  var nextAreaCode = toAreaCode_(nextArea);
  var nextPhone = shop.phone !== undefined ? String(shop.phone || '').trim() : target.phone;
  var nextLandmark = shop.landmark !== undefined ? String(shop.landmark || '').trim() : target.landmark;

  var otherMeta = computeShopsMetadata_(data, target.rIdx);
  var desiredKey = normalizeShopKey_(newShopKeyParam || shop.newShopKey || (oldKey !== normalizeShopKey_(shop.shopKey) ? shop.shopKey : '') || '');
  var newKey;
  if (desiredKey && !otherMeta.usedKeys[desiredKey]) {
    newKey = desiredKey;
  } else {
    newKey = buildShopKey_(nextName, nextArea, nextLandmark, otherMeta.usedKeys);
  }

  sheet.getRange(target.rowNum, 2, 1, 6).setValues([[
    sanitizeSheetCell_(nextName),
    nextAreaCode,
    sanitizeSheetCell_(nextPhone),
    target.previousBalance,
    sanitizeSheetCell_(nextLandmark),
    newKey
  ]]);

  if (target.shopKey && newKey !== target.shopKey) {
    replaceShopKeyInLog_(ss.getSheetByName('SALES LOG'), 12, target.shopKey, newKey);
    replaceShopKeyInLog_(ss.getSheetByName('PAYMENTS LOG'), 7, target.shopKey, newKey);
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Shop updated with distinct ID ' + newKey,
    shopKey: newKey,
    shops: getShops(ss, true),
    salesLog: getSalesLog(ss)
  };
}

function updateShopBalanceInSheet_(ss, shopName, nextBalance, deltaPaid, shopArea, shopKey, shopLandmark) {
  var shopSheet = ss.getSheetByName('SHOPS');
  if (!shopSheet || (!shopName && !shopKey)) return '';
  ensureShopsHeaders_(shopSheet, false);
  var data = shopSheet.getDataRange().getValues();
  var meta = computeShopsMetadata_(data);
  var match = findShopEntry_(meta, shopKey, shopName, shopArea, shopLandmark);
  if (!match) return '';

  var val;
  if (nextBalance !== null && nextBalance !== undefined) {
    val = Math.max(0, Number(nextBalance) || 0);
  } else {
    var cur = match.previousBalance || 0;
    val = Math.max(0, cur - (Number(deltaPaid) || 0));
  }
  shopSheet.getRange(match.rowNum, 5).setValue(Number(val.toFixed(2)));
  if (!match.hadExplicitKey) {
    shopSheet.getRange(match.rowNum, 7).setValue(match.shopKey);
  }
  return match.shopKey;
}

function ensureSalesLogSheet_(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet) {
    logSheet = ss.insertSheet('SALES LOG');
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 12));
    return logSheet;
  }

  var lastRow = logSheet.getLastRow();
  if (lastRow === 0) {
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 12));
    return logSheet;
  }

  var lastCol = logSheet.getLastColumn();
  var headerRow = logSheet.getRange(1, 1, 1, Math.max(lastCol, 12)).getValues()[0];
  var col4 = String(headerRow[4] || '').trim().toLowerCase();
  var col10 = String(headerRow[10] || '').trim().toLowerCase();
  var col11 = String(headerRow[11] || '').trim().toLowerCase();
  var isLegacyHeader = col4 !== 'product name' && (col4 === 'items count' || col4 === 'items summary' || col4 === '' || col10 === '');
  if (isLegacyHeader) {
    // Upgrade legacy 9-column header/rows to 12-column schema in place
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
          row[8] || 'Cash',
          ''
        ]);
      }
      logSheet.clearContents();
      logSheet.getRange(1, 1, 1, 12).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 12));
      logSheet.getRange(2, 1, migrated.length, 12).setValues(migrated);
    } else {
      logSheet.getRange(1, 1, 1, 12).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 12));
    }
  } else if (col11 !== 'shop id') {
    // Non-destructive upgrade from 11 columns to 12 columns: append Shop ID header in Col L
    logSheet.getRange(1, 12).setValue('Shop ID');
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 12));
  }
  return logSheet;
}

function getSalesLogFromData_(data) {
  if (!data || data.length <= 1) return [];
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
        shopKey: '',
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
        shopKey: (row.length > 11 && row[11]) ? String(row[11]).trim() : '',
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

function getSalesLog(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet || logSheet.getLastRow() <= 1) return [];
  return getSalesLogFromData_(logSheet.getDataRange().getValues());
}

function getPaymentsLogFromData_(data) {
  if (!data || data.length <= 1) return [];
  var payments = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!row[0] && !row[1] && !row[2]) continue;
    payments.push({
      date: row[0] ? String(row[0]) : '',
      id: row[1] ? String(row[1]) : '',
      shopName: row[2] ? String(row[2]) : '',
      amount: Number(row[3]) || 0,
      notes: row[4] ? String(row[4]) : '',
      mode: row[5] ? String(row[5]) : 'Cash',
      shopKey: (row.length > 6 && row[6]) ? String(row[6]).trim() : ''
    });
  }
  return payments;
}

function getPaymentsLog(ss) {
  var paySheet = ss.getSheetByName('PAYMENTS LOG');
  if (!paySheet || paySheet.getLastRow() <= 1) return [];
  return getPaymentsLogFromData_(paySheet.getDataRange().getValues());
}

function getSuppliersFromData_(data) {
  if (!data || data.length <= 1) return [];
  var suppliers = [];
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!row[2]) continue;
    suppliers.push({
      id: row[1] ? String(row[1]).trim() : ('SUP-' + pad(suppliers.length + 1, 3)),
      slNo: row[0] || (suppliers.length + 1),
      name: String(row[2]).trim(),
      contactPerson: row[3] ? String(row[3]).trim() : '',
      phone: row[4] ? String(row[4]).trim() : '',
      address: row[5] ? String(row[5]).trim() : '',
      productsSupplied: row[6] ? String(row[6]).trim() : ''
    });
  }
  return suppliers;
}

function getSuppliers(ss) {
  var supSheet = ss.getSheetByName('SUPPLIERS');
  if (!supSheet || supSheet.getLastRow() <= 1) return [];
  return getSuppliersFromData_(supSheet.getDataRange().getValues());
}

function addSupplier(ss, supplier) {
  if (!supplier) throw new Error('Supplier payload is required');
  var name = String(supplier.name || '').trim();
  if (!name) throw new Error('Supplier name is required');
  var supSheet = ensureSuppliersSheet_(ss, true, false);
  var data = supSheet.getDataRange().getValues();
  var targetNorm = normalizeName_(name);
  var supId = supplier.id ? String(supplier.id).trim() : ('SUP-' + pad(Math.max(data.length, 1), 3));
  var contact = String(supplier.contactPerson || '').trim();
  var phone = String(supplier.phone || '').trim();
  var addr = String(supplier.address || '').trim();
  var prods = String(supplier.productsSupplied || '').trim();

  for (var r = 1; r < data.length; r++) {
    var rowName = data[r][2];
    if (rowName && normalizeName_(rowName) === targetNorm) {
      supSheet.getRange(r + 1, 4, 1, 4).setValues([[
        sanitizeSheetCell_(contact),
        sanitizeSheetCell_(phone),
        sanitizeSheetCell_(addr),
        sanitizeSheetCell_(prods)
      ]]);
      SpreadsheetApp.flush();
      return { status: 'success', message: 'Supplier updated', suppliers: getSuppliers(ss) };
    }
  }

  var lastSupRow = getLastDataRow_(data, 2);
  var targetRow = lastSupRow + 1;
  supSheet.getRange(targetRow, 1, 1, 7).setValues([[
    Math.max(1, targetRow - 1),
    sanitizeSheetCell_(supId),
    sanitizeSheetCell_(name),
    sanitizeSheetCell_(contact),
    sanitizeSheetCell_(phone),
    sanitizeSheetCell_(addr),
    sanitizeSheetCell_(prods)
  ]]);
  SpreadsheetApp.flush();
  return { status: 'success', message: 'Supplier saved to sheet', suppliers: getSuppliers(ss) };
}

function recordSale(ss, sale) {
  if (!sale) throw new Error('Sale payload is required');
  var billId = String(sale.id || ('BILL-' + Date.now())).trim();
  var logSheet = ensureSalesLogSheet_(ss);
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  var prodSheet = ss.getSheetByName('PRODUCT RATE');

  var items = (sale.items && sale.items.length) ? sale.items : [];
  var dateStr = new Date(sale.date || Date.now()).toLocaleString();
  var prevBal = Math.max(0, Number(sale.previousBalance) || 0);
  var amountPaid = Math.max(0, Number(sale.amountPaid) || 0);
  var remainingBalance = Math.max(0, Number(sale.remainingBalance) || 0);
  var cashType = sale.paymentMode || 'Cash';

  var dtData = dtSheet ? dtSheet.getDataRange().getValues() : [];
  var dtRowMap = {};
  for (var r = 1; r < dtData.length; r++) {
    var b = dtData[r][1];
    if (b && String(b).trim() && normalizeName_(b) !== 'total') {
      dtRowMap[normalizeName_(b)] = {
        rIdx: r,
        row: r + 1,
        rate: Number(dtData[r][2]) || 0,
        taken: Number(dtData[r][3]) || 0,
        sales: Number(dtData[r][4]) || 0
      };
    }
  }

  // Validate physical stock & compute any daily taken deficit to reconcile from warehouse atomically
  var reqByNorm = {};
  var nameByNorm = {};
  var rateByNorm = {};
  for (var v = 0; v < items.length; v++) {
    var vIt = items[v];
    var vQty = Math.max(0, Number(vIt.qty) || 0);
    if (vQty <= 0) continue;
    var vNorm = normalizeName_(vIt.name);
    reqByNorm[vNorm] = (reqByNorm[vNorm] || 0) + vQty;
    nameByNorm[vNorm] = vIt.name;
    rateByNorm[vNorm] = Number(vIt.rate) || 0;
  }

  var deficitByNorm = {};
  var whAdjustList = [];
  if (dtSheet && prodSheet) {
    for (var nKey in reqByNorm) {
      if (!Object.prototype.hasOwnProperty.call(reqByNorm, nKey)) continue;
      var curInfo = dtRowMap[nKey];
      var dailyAvail = curInfo ? Math.max(0, curInfo.taken - curInfo.sales) : 0;
      if (reqByNorm[nKey] > dailyAvail) {
        var needed = reqByNorm[nKey] - dailyAvail;
        var pFound = findProductRowInSheet_(prodSheet, nameByNorm[nKey]);
        if (pFound) {
          if (pFound.stock < needed) {
            throw new Error('Insufficient stock for ' + pFound.name + ' (Daily left: ' + dailyAvail + ', Warehouse: ' + pFound.stock + ', Requested: ' + reqByNorm[nKey] + ')');
          }
          deficitByNorm[nKey] = needed;
          whAdjustList.push({ name: pFound.name, delta: -needed });
        }
      }
    }
  }

  for (var w = 0; w < whAdjustList.length; w++) {
    adjustWarehouseStock_(ss, whAdjustList[w].name, whAdjustList[w].delta);
  }

  var resolvedShopKey = updateShopBalanceInSheet_(
    ss,
    sale.shopName,
    remainingBalance,
    null,
    sale.area,
    sale.shopKey,
    sale.landmark
  ) || normalizeShopKey_(sale.shopKey);

  var logRowsToAppend = [];
  if (items.length === 0) {
    logRowsToAppend.push([
      dateStr,
      sanitizeSheetCell_(billId),
      sanitizeSheetCell_(sale.shopName),
      sanitizeSheetCell_(sale.area),
      '',
      0,
      0,
      Number(sale.totalAmount) || 0,
      amountPaid,
      remainingBalance,
      sanitizeSheetCell_(cashType),
      sanitizeSheetCell_(resolvedShopKey)
    ]);
  } else {
    var dtDirtyRows = [];
    var dtTakenVals = {};
    var dtSalesVals = {};
    var dtRetVals = {};
    var dtSpVals = {};

    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      var qty = Math.max(0, Number(it.qty) || 0);
      var itemRate = Math.max(0, Number(it.rate) || 0);
      var normName = normalizeName_(it.name);
      var remainingInStock = 0;

      if (dtSheet) {
        var dtInfo = dtRowMap[normName];
        if (!dtInfo) {
          var created = ensureDailyTakenRow_(ss, it.name, itemRate);
          dtInfo = { rIdx: created.row - 1, row: created.row, rate: created.rate || itemRate, taken: created.taken, sales: created.sales };
          dtRowMap[normName] = dtInfo;
          dtData = dtSheet.getDataRange().getValues();
        }
        var extraTaken = deficitByNorm[normName] || 0;
        if (extraTaken > 0) {
          dtInfo.taken += extraTaken;
          deficitByNorm[normName] = 0;
          dtData[dtInfo.rIdx][3] = dtInfo.taken;
          dtTakenVals[dtInfo.rIdx] = dtInfo.taken;
        } else if (dtTakenVals[dtInfo.rIdx] === undefined) {
          dtTakenVals[dtInfo.rIdx] = dtInfo.taken;
        }
        var effectiveRate = itemRate || dtInfo.rate;
        var newSales = dtInfo.sales + qty;
        var newTaken = Math.max(dtInfo.taken, newSales);
        var newReturn = Math.max(0, newTaken - newSales);
        var newSalesPrice = Number((effectiveRate * newSales).toFixed(4));
        dtInfo.taken = newTaken;
        dtInfo.sales = newSales;
        dtData[dtInfo.rIdx][3] = newTaken;
        dtData[dtInfo.rIdx][4] = newSales;
        dtData[dtInfo.rIdx][5] = newReturn;
        dtData[dtInfo.rIdx][6] = newSalesPrice;
        dtTakenVals[dtInfo.rIdx] = newTaken;
        dtSalesVals[dtInfo.rIdx] = newSales;
        dtRetVals[dtInfo.rIdx] = newReturn;
        dtSpVals[dtInfo.rIdx] = newSalesPrice;
        if (dtDirtyRows.indexOf(dtInfo.rIdx) === -1) dtDirtyRows.push(dtInfo.rIdx);
        remainingInStock = newReturn;
      } else if (prodSheet) {
        var pInfo = findProductRowInSheet_(prodSheet, it.name);
        remainingInStock = pInfo ? pInfo.stock : 0;
      }

      var lineTotal = Number((qty * itemRate).toFixed(2)) + (i === 0 ? prevBal : 0);
      logRowsToAppend.push([
        dateStr,
        sanitizeSheetCell_(billId),
        sanitizeSheetCell_(sale.shopName),
        sanitizeSheetCell_(sale.area),
        sanitizeSheetCell_(it.name),
        qty,
        remainingInStock,
        lineTotal,
        i === 0 ? amountPaid : 0,
        i === 0 ? remainingBalance : 0,
        sanitizeSheetCell_(cashType),
        sanitizeSheetCell_(resolvedShopKey)
      ]);
    }

    if (dtSheet && dtDirtyRows.length > 0) {
      dtDirtyRows.sort(function(a, b) { return a - b; });
      var dtFormulas = readFormulas_(dtSheet, 1, 1, dtData.length, 7);
      batchWriteColumn_(dtSheet, 4, dtDirtyRows, dtTakenVals, null, 0);
      batchWriteColumn_(dtSheet, 5, dtDirtyRows, dtSalesVals, null, 0);
      batchWriteColumn_(dtSheet, 6, dtDirtyRows, dtRetVals, dtFormulas, 5);
      batchWriteColumn_(dtSheet, 7, dtDirtyRows, dtSpVals, dtFormulas, 6);
    }
  }

  if (logRowsToAppend.length > 0) {
    var logNextRow = logSheet.getLastRow() + 1;
    logSheet.getRange(logNextRow, 1, logRowsToAppend.length, 12).setValues(logRowsToAppend);
  }

  if (dtSheet) {
    ensureDailyTakenHeaders_(dtSheet, false);
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Sale recorded and Daily Taken updated successfully',
    saleId: billId,
    shopKey: resolvedShopKey,
    products: prodSheet ? getProducts(ss, true) : [],
    dailyTaken: getDailyTakenFromData_(dtData),
    salesLog: getSalesLog(ss)
  };
}

function recordPayment(ss, payment) {
  if (!payment) throw new Error('Payment payload is required');
  if (!payment.shopName && !payment.shopKey) throw new Error('Shop name or Shop ID is required');
  var amt = Number(payment.amount) || 0;
  if (isNaN(amt) || amt <= 0) throw new Error('Payment amount must be greater than 0');
  var paySheet = ensurePaymentsLogSheet_(ss, true, false);
  var nextBal = (payment && payment.remainingBalance !== undefined && payment.remainingBalance !== '' && !isNaN(Number(payment.remainingBalance)))
    ? Math.max(0, Number(Number(payment.remainingBalance).toFixed(2)))
    : null;
  var resolvedShopKey = updateShopBalanceInSheet_(
    ss,
    payment.shopName,
    nextBal,
    amt,
    payment.area,
    payment.shopKey,
    payment.landmark
  ) || normalizeShopKey_(payment.shopKey);

  paySheet.appendRow([
    new Date().toLocaleString(),
    sanitizeSheetCell_(payment.id || ('PAY-' + Date.now())),
    sanitizeSheetCell_(payment.shopName),
    amt,
    sanitizeSheetCell_(payment.notes || ''),
    sanitizeSheetCell_(payment.mode || 'Cash'),
    sanitizeSheetCell_(resolvedShopKey)
  ]);

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Payment recorded successfully',
    shopKey: resolvedShopKey,
    shops: getShops(ss),
    payments: getPaymentsLog(ss)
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
  var prodData = [];
  var prodByNorm = {};
  if (reconcileWarehouse && prodSheet) {
    ensureProductStockHeader_(prodSheet, false);
    prodData = prodSheet.getDataRange().getValues();
    for (var pr = 1; pr < prodData.length; pr++) {
      var pb = prodData[pr][1];
      if (pb && String(pb).trim() && normalizeName_(pb) !== 'total') {
        var pStock = parseStockCell_(prodData[pr].length > 4 ? prodData[pr][4] : '');
        prodData[pr][4] = pStock;
        prodByNorm[normalizeName_(pb)] = { rIdx: pr, row: pr + 1, name: String(pb).trim(), stock: pStock };
      }
    }
  }

  var data = sheet.getDataRange().getValues();
  var rowByNormName = {};
  for (var r = 1; r < data.length; r++) {
    var brand = data[r][1];
    if (brand && String(brand).trim() && normalizeName_(brand) !== 'total') {
      rowByNormName[normalizeName_(brand)] = {
        rIdx: r,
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
        var pChk = prodByNorm[chkNorm];
        if (!pChk || pChk.stock < deltaNeeded) {
          throw new Error('Insufficient warehouse stock for ' + chk.productName + ' (Available: ' + (pChk ? pChk.stock : 0) + ')');
        }
      }
    }
  }

  var prodDirtyRows = [];
  var prodStockVals = {};
  var dtDirtyRows = [];
  var dtTakenVals = {};
  var dtSalesVals = {};
  var dtRetVals = {};
  var dtSpVals = {};

  for (var i = 0; i < items.length; i++) {
    var item = items[i];
    var norm = normalizeName_(item.productName);
    var info = rowByNormName[norm];
    if (!info && item.productName) {
      var created = ensureDailyTakenRow_(ss, String(item.productName).trim(), Number(item.rate) || 0);
      info = { rIdx: created.row - 1, row: created.row, rate: created.rate, taken: created.taken, sales: created.sales };
      rowByNormName[norm] = info;
      data = sheet.getDataRange().getValues();
    }
    if (info) {
      var nextTaken = item.taken !== undefined ? Math.max(0, Number(item.taken) || 0) : info.taken;
      var nextSales = item.sales !== undefined ? Math.max(0, Number(item.sales) || 0) : info.sales;
      var effectiveRate = (item.rate !== undefined && Number(item.rate) > 0) ? Number(item.rate) : info.rate;

      if (reconcileWarehouse && prodSheet) {
        var takenDelta = nextTaken - info.taken;
        if (takenDelta !== 0 && prodByNorm[norm]) {
          var pEntry = prodByNorm[norm];
          pEntry.stock = pEntry.stock - takenDelta;
          prodData[pEntry.rIdx][4] = pEntry.stock;
          prodStockVals[pEntry.rIdx] = pEntry.stock;
          if (prodDirtyRows.indexOf(pEntry.rIdx) === -1) prodDirtyRows.push(pEntry.rIdx);
        }
      }

      var nextRet = Math.max(0, nextTaken - nextSales);
      var nextSp = Number((effectiveRate * nextSales).toFixed(4));
      data[info.rIdx][3] = nextTaken;
      data[info.rIdx][4] = nextSales;
      data[info.rIdx][5] = nextRet;
      data[info.rIdx][6] = nextSp;
      dtTakenVals[info.rIdx] = nextTaken;
      dtSalesVals[info.rIdx] = nextSales;
      dtRetVals[info.rIdx] = nextRet;
      dtSpVals[info.rIdx] = nextSp;
      if (dtDirtyRows.indexOf(info.rIdx) === -1) dtDirtyRows.push(info.rIdx);
      info.taken = nextTaken;
      info.sales = nextSales;
    }
  }

  if (reconcileWarehouse && prodSheet && prodDirtyRows.length > 0) {
    prodDirtyRows.sort(function(a, b) { return a - b; });
    batchWriteColumn_(prodSheet, 5, prodDirtyRows, prodStockVals, null, 0);
  }
  if (dtDirtyRows.length > 0) {
    dtDirtyRows.sort(function(a, b) { return a - b; });
    var formulasGrid = readFormulas_(sheet, 1, 1, data.length, 7);
    batchWriteColumn_(sheet, 4, dtDirtyRows, dtTakenVals, null, 0);
    batchWriteColumn_(sheet, 5, dtDirtyRows, dtSalesVals, null, 0);
    batchWriteColumn_(sheet, 6, dtDirtyRows, dtRetVals, formulasGrid, 5);
    batchWriteColumn_(sheet, 7, dtDirtyRows, dtSpVals, formulasGrid, 6);
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Daily taken updated successfully',
    products: (reconcileWarehouse && prodSheet) ? getProductsFromData_(prodData) : getProducts(ss, true),
    dailyTaken: getDailyTakenFromData_(data)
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
        if (isNaN(rateNum) || rateNum < 0) rateNum = 0;
        var cat = p.category ? String(p.category).trim() : 'Other';
        var stockNum = (p.stock !== undefined && p.stock !== '') ? Math.max(0, Math.round(Number(p.stock) || 0)) : 50;

        if (existingProdRows[norm]) {
          var existing = existingProdRows[norm];
          if (existing.rate !== rateNum) {
            prodSheet.getRange(existing.row, 3).setValue(rateNum);
            syncProductToDailyTaken_(ss, existing.name, rateNum, true);
            productsUpdated++;
          }
          if (cat && existing.category !== cat) {
            prodSheet.getRange(existing.row, 4).setValue(sanitizeSheetCell_(cat));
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
      var shopMeta = computeShopsMetadata_(shopData);

      for (var j = 0; j < data.shops.length; j++) {
        var s = data.shops[j];
        var cleanShopName = String((s && s.name) || '').trim();
        if (!cleanShopName) continue;
        var stdArea = normalizeArea_(s.area);
        var lmNorm = normalizeName_(s.landmark || '');
        var sKey = normalizeShopKey_(s.shopKey);
        var matchedExisting = (sKey && shopMeta.byKey[sKey]) || null;
        if (!matchedExisting) {
          var sameAreaRows = shopMeta.byNameArea[normalizeName_(cleanShopName) + '||' + stdArea] || [];
          for (var k = 0; k < sameAreaRows.length; k++) {
            if (sameAreaRows[k].normLandmark === lmNorm) {
              matchedExisting = sameAreaRows[k];
              break;
            }
          }
        }
        if (!matchedExisting) {
          var addRes = addShop(ss, s);
          var addedKey = addRes.shopKey || buildShopKey_(cleanShopName, stdArea, s.landmark || '', shopMeta.usedKeys);
          shopMeta.usedKeys[addedKey] = true;
          shopMeta.byKey[addedKey] = { shopKey: addedKey, normLandmark: lmNorm };
          var na = normalizeName_(cleanShopName) + '||' + stdArea;
          if (!shopMeta.byNameArea[na]) shopMeta.byNameArea[na] = [];
          shopMeta.byNameArea[na].push(shopMeta.byKey[addedKey]);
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

  if (data.suppliers && data.suppliers.length) {
    for (var sp = 0; sp < data.suppliers.length; sp++) {
      if (data.suppliers[sp] && data.suppliers[sp].name) {
        addSupplier(ss, data.suppliers[sp]);
      }
    }
  }

  SpreadsheetApp.flush();
  return {
    status: 'success',
    message: 'Full sync complete (' + productsUpdated + ' rates updated, ' + productsAdded + ' products added, ' + shopsAdded + ' shops added)',
    productsUpdated: productsUpdated,
    productsAdded: productsAdded,
    shopsAdded: shopsAdded,
    products: getProducts(ss, true),
    dailyTaken: getDailyTaken(ss, true),
    suppliers: getSuppliers(ss)
  };
}

function pad(num, size) {
  var s = '000' + num;
  return s.substr(s.length - size);
}
