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
var CACHE_TTL_SEC = 15;
var PROP_SYNC_VER = 'SYNC_VERSION';
var PROP_GLOBAL_DASHBOARD_META = 'GLOBAL_DASHBOARD_META_V1';
var SHARED_SESSION_CACHE_PREFIX = 'SHARED_SESSION_V1_';
var SHARED_SESSION_TTL_SEC = 21600;
var SHARED_SESSION_META_PROP = 'SHARED_SESSION_META_V1';
var SHARED_SESSION_OPS_PREFIX = 'SHARED_SESSION_OPS_V1_';
var SHARED_SESSION_PROP_CHUNK_LEN = 7500;
var SHARED_SESSION_CACHE_CHUNK_LEN = 80000;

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
  'Shop ID',
  'Net Payable'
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

function buildMatrixHeadersValid_(prodData, shopsData, dtData, logData, payData, supData) {
  if (!prodData || !prodData.length || prodData[0].length < 5) return false;
  if (String(prodData[0][4] || '').trim().toLowerCase() !== 'warehouse stock') return false;
  if (!dtData || !dtData.length || dtData[0].length < 7) return false;
  if (String(dtData[0][2] || '').trim().toLowerCase() !== 'rate') return false;
  if (!shopsData || !shopsData.length || shopsData[0].length < 7) return false;
  if (String(shopsData[0][6] || '').trim().toLowerCase() !== 'shop id') return false;
  if (logData && logData.length > 0 && (logData[0].length < 13 || String(logData[0][12] || '').trim().toLowerCase() !== 'net payable')) return false;
  if (payData && payData.length > 0 && payData[0].length < 7) return false;
  if (supData && supData.length > 0 && supData[0].length < 7) return false;
  return true;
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
  h = hashMatrix_(h, logData, 13);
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
    headersValid: buildMatrixHeadersValid_(prodData, shopsData, dtData, logData, payData, supData),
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
  if (!preRead || !preRead.headersValid) {
    ensureAllSheetHeaders_(ss, false);
  }
  var matrices = (!preRead || !preRead.headersValid) ? readAllSheetMatrices_(ss, false) : preRead;
  var sheetTz = (ss && typeof ss.getSpreadsheetTimeZone === 'function') ? ss.getSpreadsheetTimeZone() : '';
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
    salesLog: getSalesLogFromData_(matrices.logData, sheetTz),
    payments: getPaymentsLogFromData_(matrices.payData, sheetTz),
    suppliers: getSuppliersFromData_(matrices.supData),
    globalDashboardMeta: getGlobalDashboardMeta_(),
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
        sessionSupported: true,
        syncVersion: readAllSheetMatrices_(ss, false).token,
        sheetId: ss.getId(),
        sheetName: ss.getName(),
        sheetUrl: ss.getUrl(),
        timestamp: new Date().toISOString()
      };
    } else if (action === 'GET_SESSION_STATUS') {
      output = getSharedSessionStatus_(ss);
    } else if (action === 'GET_SESSION_DELTA') {
      var sinceSeqParam = (e && e.parameter && e.parameter.sinceSeq !== undefined) ? String(e.parameter.sinceSeq) : '';
      output = getSharedSessionDelta_(ss, sinceSeqParam, force);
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

function dispatchSheetMutation_(ss, data) {
  var action = data && data.action;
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
  } else if (action === 'DELETE_SALE') {
    return deleteSale(ss, data.saleId || data.id, data);
  } else if (action === 'CLEAR_DASHBOARD_ALL') {
    return clearDashboardAllUsers(ss, data);
  } else if (action === 'RESTORE_DASHBOARD_ALL') {
    return restoreDashboardAllUsers(ss, data);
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
  } else if (action === 'CLEAR_DASHBOARD_ALL') {
    clearDashboardAllUsers(null, data);
  } else if (action === 'RESTORE_DASHBOARD_ALL') {
    restoreDashboardAllUsers(null, data);
  } else if (action === 'RECORD_PAYMENT') {
    return recordPayment(ss, data.payment);
  } else if (action === 'SYNC_ALL') {
    return syncAll(ss, data);
  }
  return { status: 'error', message: 'Unknown action: ' + action };
}

function validatePostMutationInput_(data) {
  var action = data && data.action;
  if (!action) throw new Error('Action is required');
  if (action === 'RECORD_SALE') {
    if (!data.sale) throw new Error('Sale payload is required');
  } else if (action === 'DELETE_SALE') {
    if (!String(data.saleId || data.id || '').trim()) throw new Error('Sale ID is required for deletion');
  } else if (action === 'RECORD_PAYMENT') {
    var pay = data.payment;
    if (!pay) throw new Error('Payment payload is required');
    if (!pay.shopName && !pay.shopKey) throw new Error('Shop name or Shop ID is required');
    var payAmt = Number(pay.amount) || 0;
    if (isNaN(payAmt) || payAmt <= 0) throw new Error('Payment amount must be greater than 0');
  } else if (action === 'ADD_PRODUCT' || action === 'UPDATE_PRODUCT_PRICE') {
    var pName = action === 'ADD_PRODUCT' ? (data.product && data.product.name) : data.name;
    if (!String(pName || '').trim()) throw new Error('Product name is required');
  } else if (action === 'UPDATE_PRODUCT_STOCK') {
    if (!String(data.name || '').trim()) throw new Error('Product name is required');
    var stNum = Number(data.stock);
    if (isNaN(stNum) || stNum < 0) throw new Error('Invalid warehouse stock: ' + data.stock);
  } else if (action === 'ADD_DAILY_GOOD') {
    var dName = String(data.productName || (data.item && data.item.productName) || '').trim();
    if (!dName) throw new Error('Product name is required');
    var dq = Number(data.qty !== undefined ? data.qty : (data.item && data.item.qty));
    if (isNaN(dq) || dq <= 0 || Math.floor(dq) !== dq) throw new Error('Quantity to add must be a positive whole number');
  } else if (action === 'REMOVE_DAILY_GOOD') {
    if (!String(data.productName || (data.item && data.item.productName) || '').trim()) throw new Error('Product name is required');
  } else if (action === 'ADD_SHOP' && !String((data.shop && data.shop.name) || '').trim()) {
    throw new Error('Shop name is required');
  } else if (action === 'UPDATE_SHOP' && !data.shop) {
    throw new Error('Shop update payload is required');
  } else if (action === 'ADD_SUPPLIER' && (!data.supplier || !String(data.supplier.name || '').trim())) {
    throw new Error('Supplier name is required');
  }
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
        sessionSupported: true,
        syncVersion: getSyncVersion_(),
        sheetId: ssPing.getId(),
        sheetName: ssPing.getName(),
        sheetUrl: ssPing.getUrl()
      };
    } else {
      validatePostMutationInput_(data);
      output = withScriptLock_(function() {
        var ss = SpreadsheetApp.getActiveSpreadsheet();
        if (action === 'SESSION_PUSH_OP') {
          return pushSharedSessionOp_(ss, data.ops || data.op);
        } else if (action === 'FLUSH_SESSION_TO_SHEET') {
          return flushSharedSessionToSheet_(ss, data);
        } else if (action === 'REFRESH_SHARED_SESSION') {
          return refreshSharedSessionFromSheet_(ss, data);
        } else if (action === 'RESET_SHARED_SESSION') {
          return resetSharedSession_(ss);
        }
        var mutOpId = data && data.opId ? String(data.opId).trim() : '';
        if (mutOpId && wasMutationOpProcessed_(mutOpId)) {
          return {
            status: 'success',
            duplicate: true,
            opId: mutOpId,
            message: 'Duplicate request ignored (already applied)',
            timestamp: new Date().toISOString()
          };
        }
        var mutRes = dispatchSheetMutation_(ss, data);
        if (mutOpId && mutRes && mutRes.status === 'success') {
          markMutationOpProcessed_(mutOpId);
        }
        return mutRes;
      });
    }

    if (action !== 'PING' && action !== 'SESSION_PUSH_OP' && output && output.status === 'success') {
      output.version = API_VERSION;
      output.syncVersion = (action === 'SETUP_HEADERS')
        ? bumpSyncVersion_(SpreadsheetApp.getActiveSpreadsheet())
        : bumpSyncVersion_();
    }
  } catch (err) {
    output = { status: 'error', message: err.toString() };
  }

  return ContentService.createTextOutput(JSON.stringify(output))
    .setMimeType(ContentService.MimeType.JSON);
}

// ----------------- HELPER FUNCTIONS -----------------

function wasMutationOpProcessed_(opId) {
  if (!opId || typeof CacheService === 'undefined') return false;
  try {
    return Boolean(CacheService.getScriptCache().get('MUT_OP_V1_' + opId));
  } catch (e) {
    return false;
  }
}

function markMutationOpProcessed_(opId) {
  if (!opId || typeof CacheService === 'undefined') return;
  try {
    CacheService.getScriptCache().put('MUT_OP_V1_' + opId, '1', 300);
  } catch (e) {}
}

function getGlobalDashboardMeta_() {
  var defMeta = {
    dashboardClearedAt: null,
    dashboardClearedBillIds: [],
    dashboardClearedPaymentIds: [],
    clearedBy: '',
    updatedAt: null
  };
  if (typeof PropertiesService === 'undefined') return defMeta;
  try {
    var raw = PropertiesService.getScriptProperties().getProperty(PROP_GLOBAL_DASHBOARD_META);
    if (!raw) return defMeta;
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defMeta;
    return {
      dashboardClearedAt: parsed.dashboardClearedAt || null,
      dashboardClearedBillIds: Array.isArray(parsed.dashboardClearedBillIds) ? parsed.dashboardClearedBillIds : [],
      dashboardClearedPaymentIds: Array.isArray(parsed.dashboardClearedPaymentIds) ? parsed.dashboardClearedPaymentIds : [],
      clearedBy: parsed.clearedBy ? String(parsed.clearedBy) : '',
      updatedAt: parsed.updatedAt || null
    };
  } catch (e) {
    return defMeta;
  }
}

function setGlobalDashboardMeta_(meta) {
  var clean = {
    dashboardClearedAt: (meta && meta.dashboardClearedAt) ? String(meta.dashboardClearedAt) : null,
    dashboardClearedBillIds: (meta && Array.isArray(meta.dashboardClearedBillIds)) ? meta.dashboardClearedBillIds.slice(-300) : [],
    dashboardClearedPaymentIds: (meta && Array.isArray(meta.dashboardClearedPaymentIds)) ? meta.dashboardClearedPaymentIds.slice(-300) : [],
    clearedBy: (meta && meta.clearedBy) ? String(meta.clearedBy) : '',
    updatedAt: (meta && meta.updatedAt) ? String(meta.updatedAt) : new Date().toISOString()
  };
  if (typeof PropertiesService !== 'undefined') {
    try {
      PropertiesService.getScriptProperties().setProperty(PROP_GLOBAL_DASHBOARD_META, JSON.stringify(clean));
    } catch (e) {}
  }
  return clean;
}

function clearDashboardAllUsers(ss, data) {
  var opts = data || {};
  var clearMs = resolveAuthoritativeEventMs_(opts.clearedAt);
  var nowIso = new Date().toISOString();
  var meta = setGlobalDashboardMeta_({
    dashboardClearedAt: new Date(clearMs).toISOString(),
    dashboardClearedBillIds: Array.isArray(opts.clearedBillIds) ? opts.clearedBillIds : [],
    dashboardClearedPaymentIds: Array.isArray(opts.clearedPaymentIds) ? opts.clearedPaymentIds : [],
    clearedBy: opts.clientId ? String(opts.clientId) : '',
    updatedAt: nowIso
  });
  invalidateAllCache_();
  return {
    status: 'success',
    message: 'Dashboard cleared for all connected devices (Google Sheet data preserved)',
    globalDashboardMeta: meta,
    timestamp: nowIso
  };
}

function restoreDashboardAllUsers(ss, data) {
  var opts = data || {};
  var nowIso = new Date().toISOString();
  var meta = setGlobalDashboardMeta_({
    dashboardClearedAt: null,
    dashboardClearedBillIds: [],
    dashboardClearedPaymentIds: [],
    clearedBy: opts.clientId ? String(opts.clientId) : '',
    updatedAt: nowIso
  });
  invalidateAllCache_();
  return {
    status: 'success',
    message: 'Dashboard restored for all connected devices',
    globalDashboardMeta: meta,
    timestamp: nowIso
  };
}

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

  var fRange = sheet.getRange(rowNum, 6, 1, 2);
  var formulas = typeof fRange.getFormulas === 'function'
    ? fRange.getFormulas()[0]
    : [sheet.getRange(rowNum, 6).getFormula(), sheet.getRange(rowNum, 7).getFormula()];

  if (!formulas[0] && !formulas[1]) {
    sheet.getRange(rowNum, 4, 1, 4).setValues([[takenNum, salesNum, returnNum, salesPriceNum]]);
    return;
  }

  sheet.getRange(rowNum, 4, 1, 2).setValues([[takenNum, salesNum]]);
  if (!formulas[0]) {
    sheet.getRange(rowNum, 6).setValue(returnNum);
  }
  if (!formulas[1]) {
    sheet.getRange(rowNum, 7).setValue(salesPriceNum);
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
        sheet.getRange(r + 1, 3, 1, 3).setValues([[
          rateNum,
          (product && product.category) ? category : (data[r][3] || 'Other'),
          (product && product.stock !== undefined && product.stock !== '') ? stockNum : (parseStockCell_(data[r].length > 4 ? data[r][4] : ''))
        ]]);
        syncProductToDailyTaken_(ss, String(existing).trim(), rateNum, false);
        return {
          status: 'success',
          message: 'Product price updated in sheet',
          updated: true,
          delta: {
            updatedProduct: {
              name: String(existing).trim(),
              rate: rateNum,
              category: (product && product.category) ? category : (data[r][3] || 'Other'),
              stock: (product && product.stock !== undefined && product.stock !== '') ? stockNum : parseStockCell_(data[r].length > 4 ? data[r][4] : '')
            }
          }
        };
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

  return {
    status: 'success',
    message: 'Product added successfully',
    delta: { updatedProduct: { slNo: newSlNo, name: name, rate: rateNum, category: category, stock: stockNum } }
  };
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
      var nextCat = category ? String(category).trim() : (data[r][3] || 'Other');
      var nextStk = parsedStock !== null ? parsedStock : parseStockCell_(data[r].length > 4 ? data[r][4] : '');
      sheet.getRange(r + 1, 3, 1, 3).setValues([[rateNum, sanitizeSheetCell_(nextCat), nextStk]]);
      var existingProdName = String(data[r][1]).trim();
      syncProductToDailyTaken_(ss, existingProdName, rateNum, true);
      return {
        status: 'success',
        message: 'Price updated successfully',
        delta: { updatedProduct: { name: existingProdName, rate: rateNum, category: nextCat, stock: nextStk } }
      };
    }
  }

  return addProduct(ss, { name: cleanName, rate: rateNum, category: category || 'Other', stock: stock });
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
  return {
    status: 'success',
    message: 'Warehouse stock updated for ' + info.name,
    delta: { updatedProduct: { name: info.name, stock: stockNum } }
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
  var effRate = prodInfo.rate || dtRow.rate;
  setDailyTakenCells_(dtRow.sheet, dtRow.row, effRate, newTaken, dtRow.sales);

  return {
    status: 'success',
    message: 'Added ' + addQty + ' of ' + prodInfo.name + ' to Daily Goods',
    delta: {
      updatedProduct: { name: prodInfo.name, stock: prodInfo.stock },
      updatedDailyTaken: [{
        productName: prodInfo.name,
        rate: effRate,
        taken: newTaken,
        sales: dtRow.sales,
        return: Math.max(0, newTaken - dtRow.sales),
        salesPrice: Number((effRate * dtRow.sales).toFixed(4))
      }]
    }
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
      delta: {
        updatedDailyTaken: [{
          productName: dtRow.name,
          rate: dtRow.rate,
          taken: dtRow.taken,
          sales: dtRow.sales,
          return: 0,
          salesPrice: Number((dtRow.rate * dtRow.sales).toFixed(4))
        }]
      }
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
  var effRate = prodInfo.rate || dtRow.rate;
  setDailyTakenCells_(dtRow.sheet, dtRow.row, effRate, newTaken, dtRow.sales);

  return {
    status: 'success',
    message: 'Returned ' + removeQty + ' of ' + dtRow.name + ' back to warehouse stock',
    delta: {
      updatedProduct: { name: prodInfo.name, stock: prodInfo.stock },
      updatedDailyTaken: [{
        productName: prodInfo.name,
        rate: effRate,
        taken: newTaken,
        sales: dtRow.sales,
        return: Math.max(0, newTaken - dtRow.sales),
        salesPrice: Number((effRate * dtRow.sales).toFixed(4))
      }]
    }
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
    var nextPhoneStr = phoneStr || existingMatch.phone;
    var nextBalVal = (shop.previousBalance !== undefined && shop.previousBalance !== '') ? balNum : existingMatch.previousBalance;
    var nextLmStr = landmarkStr || existingMatch.landmark;
    sheet.getRange(existingMatch.rowNum, 3, 1, 5).setValues([[
      areaCode,
      sanitizeSheetCell_(nextPhoneStr),
      nextBalVal,
      sanitizeSheetCell_(nextLmStr),
      existingMatch.shopKey
    ]]);
    var updatedShopPayload = {
      name: existingMatch.name,
      area: existingMatch.area,
      phone: nextPhoneStr,
      landmark: nextLmStr,
      shopKey: existingMatch.shopKey,
      previousBalance: nextBalVal
    };
    return {
      status: 'success',
      message: 'Shop already existed; updated',
      updated: true,
      shopKey: existingMatch.shopKey,
      shop: updatedShopPayload,
      delta: { updatedShop: updatedShopPayload }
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
  var addedShopPayload = {
    name: name,
    area: stdArea,
    phone: phoneStr,
    landmark: landmarkStr,
    shopKey: nextKey,
    previousBalance: balNum
  };
  return {
    status: 'success',
    message: 'Shop added successfully',
    shopKey: nextKey,
    shop: addedShopPayload,
    delta: { updatedShop: addedShopPayload }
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

  return {
    status: 'success',
    message: 'Shop updated with distinct ID ' + newKey,
    shopKey: newKey,
    oldShopKey: target.shopKey,
    delta: {
      oldShopKey: target.shopKey,
      newShopKey: newKey,
      updatedShop: {
        name: nextName,
        area: nextArea,
        phone: nextPhone,
        landmark: nextLandmark,
        previousBalance: target.previousBalance,
        shopKey: newKey
      }
    }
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
  var roundedBal = Number(val.toFixed(2));
  shopSheet.getRange(match.rowNum, 5).setValue(roundedBal);
  if (!match.hadExplicitKey) {
    shopSheet.getRange(match.rowNum, 7).setValue(match.shopKey);
  }
  return {
    shopKey: match.shopKey,
    previousBalance: roundedBal,
    name: match.name,
    area: match.area,
    landmark: match.landmark || '',
    phone: match.phone || ''
  };
}

function ensureSalesLogSheet_(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet) {
    logSheet = ss.insertSheet('SALES LOG');
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 13));
    return logSheet;
  }

  var lastRow = logSheet.getLastRow();
  if (lastRow === 0) {
    logSheet.appendRow(SALES_LOG_HEADERS);
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 13));
    return logSheet;
  }

  var lastCol = logSheet.getLastColumn();
  var headerRow = logSheet.getRange(1, 1, 1, Math.max(lastCol, 13)).getValues()[0];
  var col4 = String(headerRow[4] || '').trim().toLowerCase();
  var col10 = String(headerRow[10] || '').trim().toLowerCase();
  var col11 = String(headerRow[11] || '').trim().toLowerCase();
  var col12 = String(headerRow[12] || '').trim().toLowerCase();
  var isLegacyHeader = col4 !== 'product name' && (col4 === 'items count' || col4 === 'items summary' || col4 === '' || col10 === '');
  if (isLegacyHeader) {
    // Upgrade legacy 9-column header/rows to 13-column schema in place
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
          '',
          Number(row[5]) || 0
        ]);
      }
      logSheet.clearContents();
      logSheet.getRange(1, 1, 1, 13).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 13));
      logSheet.getRange(2, 1, migrated.length, 13).setValues(migrated);
    } else {
      logSheet.getRange(1, 1, 1, 13).setValues([SALES_LOG_HEADERS]);
      styleHeaderRange_(logSheet.getRange(1, 1, 1, 13));
    }
  } else if (col11 !== 'shop id' || col12 !== 'net payable') {
    // Non-destructive upgrade from 11/12 columns to 13 columns: append Shop ID (Col L) & Net Payable (Col M)
    if (col11 !== 'shop id') {
      logSheet.getRange(1, 12).setValue('Shop ID');
    }
    if (col12 !== 'net payable') {
      logSheet.getRange(1, 13).setValue('Net Payable');
    }
    styleHeaderRange_(logSheet.getRange(1, 1, 1, 13));
  }
  return logSheet;
}

function getSalesLogFromData_(data, sheetTz) {
  if (!data || data.length <= 1) return [];
  var logs = [];
  var tz = sheetTz || '';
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
        date: normalizeLogDateToIst_(row[0], tz),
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
        cashType: row[8] ? String(row[8]) : 'Cash',
        netPayable: Number(row[5]) || 0
      });
    } else {
      logs.push({
        date: normalizeLogDateToIst_(row[0], tz),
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
        cashType: row[10] ? String(row[10]) : 'Cash',
        netPayable: (row.length > 12 && row[12] !== '' && row[12] !== null && row[12] !== undefined) ? (Number(row[12]) || 0) : ''
      });
    }
  }
  return logs;
}

function getSalesLog(ss) {
  var logSheet = ss.getSheetByName('SALES LOG');
  if (!logSheet || logSheet.getLastRow() <= 1) return [];
  var sheetTz = (ss && typeof ss.getSpreadsheetTimeZone === 'function') ? ss.getSpreadsheetTimeZone() : '';
  return getSalesLogFromData_(logSheet.getDataRange().getValues(), sheetTz);
}

function getPaymentsLogFromData_(data, sheetTz) {
  if (!data || data.length <= 1) return [];
  var payments = [];
  var tz = sheetTz || '';
  for (var r = 1; r < data.length; r++) {
    var row = data[r];
    if (!row[0] && !row[1] && !row[2]) continue;
    payments.push({
      date: normalizeLogDateToIst_(row[0], tz),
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
  var sheetTz = (ss && typeof ss.getSpreadsheetTimeZone === 'function') ? ss.getSpreadsheetTimeZone() : '';
  return getPaymentsLogFromData_(paySheet.getDataRange().getValues(), sheetTz);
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
      data[r][3] = contact;
      data[r][4] = phone;
      data[r][5] = addr;
      data[r][6] = prods;
      return { status: 'success', message: 'Supplier updated', suppliers: getSuppliersFromData_(data) };
    }
  }

  var lastSupRow = getLastDataRow_(data, 2);
  var targetRow = lastSupRow + 1;
  var supRowArr = [
    Math.max(1, targetRow - 1),
    sanitizeSheetCell_(supId),
    sanitizeSheetCell_(name),
    sanitizeSheetCell_(contact),
    sanitizeSheetCell_(phone),
    sanitizeSheetCell_(addr),
    sanitizeSheetCell_(prods)
  ];
  supSheet.getRange(targetRow, 1, 1, 7).setValues([supRowArr]);
  data.push(supRowArr);
  return { status: 'success', message: 'Supplier saved to sheet', suppliers: getSuppliersFromData_(data) };
}

var IST_OFFSET_MS_ = 19800000;
var IST_MONTH_NAMES_ = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
var IST_MONTH_INDEX_ = {
  jan: 0, january: 0, feb: 1, february: 1, mar: 2, march: 2,
  apr: 3, april: 3, may: 4, jun: 5, june: 5, jul: 6, july: 6,
  aug: 7, august: 7, sep: 8, sept: 8, september: 8,
  oct: 9, october: 9, nov: 10, november: 10, dec: 11, december: 11
};

function parseFlexibleIstDateMs_(rawDate) {
  if (!rawDate) return NaN;
  if (rawDate instanceof Date) return rawDate.getTime();
  if (typeof rawDate === 'number') return isFinite(rawDate) ? rawDate : NaN;
  var str = String(rawDate).trim();
  if (!str) return NaN;

  var namedMatch = str.match(
    /^(\d{1,2})[\s-]+([A-Za-z]{3,9})[\s-]+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(am|pm))?)?$/i
  );
  if (namedMatch) {
    var mIdx = IST_MONTH_INDEX_[namedMatch[2].toLowerCase()];
    if (mIdx !== undefined) {
      var dNum = Number(namedMatch[1]);
      var yNum = Number(namedMatch[3]);
      var hh = Number(namedMatch[4] || 0);
      var mm = Number(namedMatch[5] || 0);
      var ss = Number(namedMatch[6] || 0);
      var mer = namedMatch[7] ? namedMatch[7].toLowerCase() : '';
      if (mer === 'pm' && hh < 12) hh += 12;
      else if (mer === 'am' && hh === 12) hh = 0;
      return Date.UTC(yNum, mIdx, dNum, hh, mm, ss) - IST_OFFSET_MS_;
    }
  }

  var slashMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(.+))?$/);
  if (slashMatch) {
    var p1 = Number(slashMatch[1]);
    var p2 = Number(slashMatch[2]);
    var yS = Number(slashMatch[3]);
    var tS = (slashMatch[4] || '').trim();
    var hasIst = /\bIST$/i.test(tS);
    if (hasIst) tS = tS.replace(/\s*IST$/i, '').trim();
    var dayFirst = false;
    if (p1 > 12) dayFirst = true;
    else if (p2 > 12) dayFirst = false;
    else if (hasIst || (/\b(?:am|pm)$/i.test(tS) && tS === tS.toLowerCase())) dayFirst = true;
    var dS = dayFirst ? p1 : p2;
    var mS = dayFirst ? p2 : p1;
    var hhS = 0;
    var mmS = 0;
    var ssS = 0;
    if (tS) {
      var tm = tS.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
      if (tm) {
        hhS = Number(tm[1]);
        mmS = Number(tm[2]);
        ssS = Number(tm[3] || 0);
        var merS = tm[4] ? tm[4].toLowerCase() : '';
        if (merS === 'pm' && hhS < 12) hhS += 12;
        else if (merS === 'am' && hhS === 12) hhS = 0;
      }
    }
    return Date.UTC(yS, mS - 1, dS, hhS, mmS, ssS) - IST_OFFSET_MS_;
  }

  return Date.parse(str);
}

function formatIstDateTime_(dateOrMs) {
  var ms = (typeof dateOrMs === 'number') ? dateOrMs : parseFlexibleIstDateMs_(dateOrMs);
  if (isNaN(ms)) return '';
  var ist = new Date(ms + IST_OFFSET_MS_);
  var pad2 = function(n) { return n < 10 ? '0' + n : String(n); };
  var h24 = ist.getUTCHours();
  var ampm = h24 >= 12 ? 'pm' : 'am';
  var h12 = (h24 % 12) || 12;
  return (
    pad2(ist.getUTCDate()) + ' ' +
    IST_MONTH_NAMES_[ist.getUTCMonth()] + ' ' +
    ist.getUTCFullYear() + ', ' +
    pad2(h12) + ':' +
    pad2(ist.getUTCMinutes()) + ':' +
    pad2(ist.getUTCSeconds()) + ' ' +
    ampm
  );
}

function normalizeLogDateToIst_(val, sheetTz) {
  if (!val) return '';
  if (val instanceof Date) {
    var ms = val.getTime();
    if (isNaN(ms)) return '';
    if (typeof Utilities !== 'undefined' && typeof Utilities.formatDate === 'function' && sheetTz) {
      try {
        var wall = Utilities.formatDate(val, sheetTz, 'yyyy-MM-dd HH:mm:ss');
        var wm = wall.match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/);
        if (wm) {
          var istMs = Date.UTC(
            Number(wm[1]),
            Number(wm[2]) - 1,
            Number(wm[3]),
            Number(wm[4]),
            Number(wm[5]),
            Number(wm[6])
          ) - IST_OFFSET_MS_;
          return formatIstDateTime_(istMs);
        }
      } catch (e) {}
    }
    return formatIstDateTime_(ms);
  }
  var s = String(val).trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  var pMs = parseFlexibleIstDateMs_(s);
  return isNaN(pMs) ? s : formatIstDateTime_(pMs);
}

function resolveAuthoritativeEventMs_(rawDate) {
  var nowMs = Date.now();
  if (!rawDate) return nowMs;
  var parsedMs = parseFlexibleIstDateMs_(rawDate);
  if (isNaN(parsedMs)) return nowMs;
  // Clamp skewed future phone clocks to server time so cross-device Dashboards match today
  if (parsedMs > nowMs + 300000) return nowMs;
  return parsedMs;
}

function recordSale(ss, sale) {
  if (!sale) throw new Error('Sale payload is required');
  var billId = String(sale.id || ('BILL-' + Date.now())).trim();
  var logSheet = ensureSalesLogSheet_(ss);
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  var prodSheet = ss.getSheetByName('PRODUCT RATE');

  var existingLogRows = logSheet.getLastRow();
  if (existingLogRows > 1) {
    var idValues = logSheet.getRange(2, 2, existingLogRows - 1, 1).getValues();
    for (var ei = 0; ei < idValues.length; ei++) {
      if (String(idValues[ei][0] || '').trim() === billId) {
        return {
          status: 'success',
          duplicate: true,
          message: 'Sale ' + billId + ' already recorded (duplicate retry skipped)',
          saleId: billId,
          shopKey: normalizeShopKey_(sale.shopKey),
          timestamp: new Date().toISOString()
        };
      }
    }
  }

  var items = (sale.items && sale.items.length) ? sale.items : [];
  var dateStr = formatIstDateTime_(resolveAuthoritativeEventMs_(sale.date));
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
        name: String(b).trim(),
        rate: Number(dtData[r][2]) || 0,
        taken: Number(dtData[r][3]) || 0,
        sales: Number(dtData[r][4]) || 0
      };
    }
  }

  // Validate physical stock & compute any daily taken deficit to reconcile from warehouse atomically in one read+write pass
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

  var needProdSheetRead = Boolean(prodSheet && !dtSheet);
  if (!needProdSheetRead && dtSheet && prodSheet) {
    for (var chkKey in reqByNorm) {
      if (!Object.prototype.hasOwnProperty.call(reqByNorm, chkKey)) continue;
      var chkDt = dtRowMap[chkKey];
      var chkAvail = chkDt ? Math.max(0, chkDt.taken - chkDt.sales) : 0;
      if (reqByNorm[chkKey] > chkAvail) {
        needProdSheetRead = true;
        break;
      }
    }
  }

  var prodMapByNorm = {};
  if (needProdSheetRead && prodSheet) {
    ensureProductStockHeader_(prodSheet, false);
    var pMatrix = prodSheet.getDataRange().getValues();
    for (var pr = 1; pr < pMatrix.length; pr++) {
      var pBrand = pMatrix[pr][1];
      if (pBrand && String(pBrand).trim() && normalizeName_(pBrand) !== 'total') {
        prodMapByNorm[normalizeName_(pBrand)] = {
          rIdx: pr,
          row: pr + 1,
          name: String(pBrand).trim(),
          rate: Number(pMatrix[pr][2]) || 0,
          stock: parseStockCell_(pMatrix[pr].length > 4 ? pMatrix[pr][4] : '')
        };
      }
    }
  }

  var deficitByNorm = {};
  var whDirtyRows = [];
  var whStockVals = {};
  var whUpdatedProducts = [];
  if (dtSheet && prodSheet && needProdSheetRead) {
    for (var nKey in reqByNorm) {
      if (!Object.prototype.hasOwnProperty.call(reqByNorm, nKey)) continue;
      var curInfo = dtRowMap[nKey];
      var dailyAvail = curInfo ? Math.max(0, curInfo.taken - curInfo.sales) : 0;
      if (reqByNorm[nKey] > dailyAvail) {
        var needed = reqByNorm[nKey] - dailyAvail;
        var pFound = prodMapByNorm[nKey];
        if (pFound) {
          if (pFound.stock < needed) {
            throw new Error('Insufficient stock for ' + pFound.name + ' (Daily left: ' + dailyAvail + ', Warehouse: ' + pFound.stock + ', Requested: ' + reqByNorm[nKey] + ')');
          }
          pFound.stock -= needed;
          deficitByNorm[nKey] = needed;
          whDirtyRows.push(pFound.rIdx);
          whStockVals[pFound.rIdx] = pFound.stock;
          whUpdatedProducts.push({ name: pFound.name, stock: pFound.stock });
        }
      }
    }
  }

  if (whDirtyRows.length > 0 && prodSheet) {
    whDirtyRows.sort(function(a, b) { return a - b; });
    batchWriteColumn_(prodSheet, 5, whDirtyRows, whStockVals, null, 0);
  }

  var shopBalResult = updateShopBalanceInSheet_(
    ss,
    sale.shopName,
    remainingBalance,
    null,
    sale.area,
    sale.shopKey,
    sale.landmark
  );
  var resolvedShopKey = (shopBalResult && shopBalResult.shopKey) || normalizeShopKey_(sale.shopKey);

  var billItemsSubtotal = 0;
  for (var isb = 0; isb < items.length; isb++) {
    billItemsSubtotal += (Math.max(0, Number(items[isb].qty) || 0) * Math.max(0, Number(items[isb].rate) || 0));
  }
  billItemsSubtotal = Number(billItemsSubtotal.toFixed(2));
  var billNetPayable = (sale.totalAmount !== undefined && sale.totalAmount !== '' && !isNaN(Number(sale.totalAmount)))
    ? Number(Number(sale.totalAmount).toFixed(2))
    : Number((billItemsSubtotal + prevBal).toFixed(2));

  var logRowsToAppend = [];
  var appendedSalesLogDelta = [];
  var updatedDailyTakenDelta = [];
  var updatedDtByNorm = {};

  if (items.length === 0) {
    var emptySub = Number((Number(sale.subtotal) || 0).toFixed(2));
    logRowsToAppend.push([
      dateStr,
      sanitizeSheetCell_(billId),
      sanitizeSheetCell_(sale.shopName),
      sanitizeSheetCell_(sale.area),
      '',
      0,
      0,
      emptySub,
      amountPaid,
      remainingBalance,
      sanitizeSheetCell_(cashType),
      sanitizeSheetCell_(resolvedShopKey),
      billNetPayable
    ]);
    appendedSalesLogDelta.push({
      date: dateStr,
      id: billId,
      shopKey: resolvedShopKey,
      shopName: sale.shopName || '',
      area: sale.area || '',
      productName: '',
      qty: 0,
      remainingStock: 0,
      total: emptySub,
      amountPaid: amountPaid,
      balance: remainingBalance,
      cashType: cashType,
      netPayable: billNetPayable
    });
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
          dtInfo = { rIdx: created.row - 1, row: created.row, name: created.name, rate: created.rate || itemRate, taken: created.taken, sales: created.sales };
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
        updatedDtByNorm[normName] = {
          productName: dtInfo.name || it.name,
          rate: effectiveRate,
          taken: newTaken,
          sales: newSales,
          return: newReturn,
          salesPrice: newSalesPrice
        };
      } else if (prodSheet) {
        var pInfo = prodMapByNorm[normName];
        remainingInStock = pInfo ? pInfo.stock : 0;
      }

      var lineTotal = Number((qty * itemRate).toFixed(2));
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
        sanitizeSheetCell_(resolvedShopKey),
        i === 0 ? billNetPayable : 0
      ]);
      appendedSalesLogDelta.push({
        date: dateStr,
        id: billId,
        shopKey: resolvedShopKey,
        shopName: sale.shopName || '',
        area: sale.area || '',
        productName: it.name || '',
        qty: qty,
        remainingStock: remainingInStock,
        total: lineTotal,
        amountPaid: i === 0 ? amountPaid : 0,
        balance: i === 0 ? remainingBalance : 0,
        cashType: cashType,
        netPayable: i === 0 ? billNetPayable : 0
      });
    }

    for (var udk in updatedDtByNorm) {
      if (Object.prototype.hasOwnProperty.call(updatedDtByNorm, udk)) {
        updatedDailyTakenDelta.push(updatedDtByNorm[udk]);
      }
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
    var logDateRange = logSheet.getRange(logNextRow, 1, logRowsToAppend.length, 1);
    if (typeof logDateRange.setNumberFormat === 'function') {
      logDateRange.setNumberFormat('@');
    }
    logSheet.getRange(logNextRow, 1, logRowsToAppend.length, 13).setValues(logRowsToAppend);
  }

  if (dtSheet) {
    ensureDailyTakenHeaders_(dtSheet, false);
  }

  return {
    status: 'success',
    message: 'Sale recorded and Daily Taken updated successfully',
    saleId: billId,
    shopKey: resolvedShopKey,
    previousBalance: shopBalResult ? shopBalResult.previousBalance : remainingBalance,
    delta: {
      updatedShop: shopBalResult && shopBalResult.shopKey
        ? { shopKey: shopBalResult.shopKey, previousBalance: shopBalResult.previousBalance }
        : null,
      updatedProducts: whUpdatedProducts,
      updatedDailyTaken: updatedDailyTakenDelta,
      appendedSalesLog: appendedSalesLogDelta
    },
    timestamp: new Date().toISOString()
  };
}

function deleteSale(ss, saleId, opts) {
  var billId = String(saleId || '').trim();
  if (!billId) throw new Error('Sale ID is required for deletion');
  var options = opts || {};
  var logSheet = ss.getSheetByName('SALES LOG');
  var dtSheet = ss.getSheetByName('DAILY TAKEN');
  if (!logSheet || logSheet.getLastRow() <= 1) {
    return {
      status: 'success',
      deletedCount: 0,
      saleId: billId,
      message: 'Sale ' + billId + ' was not found in Sales Log',
      delta: { deletedSaleId: billId },
      timestamp: new Date().toISOString()
    };
  }

  var logData = logSheet.getDataRange().getValues();
  var hdr4 = String(logData[0][4] || '').trim().toLowerCase();
  var hdr10 = String(logData[0][10] || '').trim().toLowerCase();
  var isLegacy = hdr4 !== 'product name' && (hdr4 === 'items count' || hdr4 === 'items summary' || hdr10 === '');

  var rowNumsToDelete = [];
  var shopName = '';
  var shopArea = '';
  var shopKey = '';
  var sumProductTotal = 0;
  var sumPaid = 0;
  var qtyByNorm = {};

  for (var r = 1; r < logData.length; r++) {
    var row = logData[r];
    if (String(row[1] || '').trim() !== billId) continue;
    rowNumsToDelete.push(r + 1);
    if (!shopName && row[2]) shopName = String(row[2]).trim();
    if (!shopArea && row[3]) shopArea = String(row[3]).trim();
    if (!shopKey && !isLegacy && row.length > 11 && row[11]) shopKey = normalizeShopKey_(row[11]);

    if (isLegacy) {
      sumProductTotal += Number(row[5]) || 0;
      sumPaid += Number(row[6]) || 0;
    } else {
      var prodName = row[4] ? String(row[4]).trim() : '';
      var qty = Math.max(0, Number(row[5]) || 0);
      sumProductTotal += Number(row[7]) || 0;
      sumPaid += Number(row[8]) || 0;
      if (prodName && qty > 0) {
        var normP = normalizeName_(prodName);
        qtyByNorm[normP] = (qtyByNorm[normP] || 0) + qty;
      }
    }
  }

  if (rowNumsToDelete.length === 0) {
    return {
      status: 'success',
      deletedCount: 0,
      saleId: billId,
      message: 'Sale ' + billId + ' already removed from Sales Log',
      delta: { deletedSaleId: billId },
      timestamp: new Date().toISOString()
    };
  }

  var updatedDailyTakenDelta = [];
  if (options.reverseInventory !== false && dtSheet && dtSheet.getLastRow() > 1) {
    ensureDailyTakenHeaders_(dtSheet, false);
    var dtData = dtSheet.getDataRange().getValues();
    var dtDirtyRows = [];
    var dtSalesVals = {};
    var dtRetVals = {};
    var dtSpVals = {};

    for (var dr = 1; dr < dtData.length; dr++) {
      var dtBrand = dtData[dr][1];
      if (!dtBrand || normalizeName_(dtBrand) === 'total') continue;
      var nKey = normalizeName_(dtBrand);
      var restoreQty = qtyByNorm[nKey] || 0;
      if (restoreQty <= 0) continue;

      var curRate = Number(dtData[dr][2]) || 0;
      var curTaken = Number(dtData[dr][3]) || 0;
      var curSales = Number(dtData[dr][4]) || 0;
      var nextSales = Math.max(0, curSales - restoreQty);
      var nextReturn = Math.max(0, curTaken - nextSales);
      var nextSalesPrice = Number((curRate * nextSales).toFixed(4));

      dtData[dr][4] = nextSales;
      dtData[dr][5] = nextReturn;
      dtData[dr][6] = nextSalesPrice;
      dtSalesVals[dr] = nextSales;
      dtRetVals[dr] = nextReturn;
      dtSpVals[dr] = nextSalesPrice;
      dtDirtyRows.push(dr);
      updatedDailyTakenDelta.push({
        productName: String(dtBrand).trim(),
        rate: curRate,
        taken: curTaken,
        sales: nextSales,
        return: nextReturn,
        salesPrice: nextSalesPrice
      });
    }

    if (dtDirtyRows.length > 0) {
      var dtFormulas = readFormulas_(dtSheet, 1, 1, dtData.length, 7);
      batchWriteColumn_(dtSheet, 5, dtDirtyRows, dtSalesVals, null, 0);
      batchWriteColumn_(dtSheet, 6, dtDirtyRows, dtRetVals, dtFormulas, 5);
      batchWriteColumn_(dtSheet, 7, dtDirtyRows, dtSpVals, dtFormulas, 6);
    }
  }

  var updatedShopDelta = null;
  if (options.reverseBalance !== false && (shopName || shopKey)) {
    var shopSheet = ss.getSheetByName('SHOPS');
    if (shopSheet) {
      ensureShopsHeaders_(shopSheet, false);
      var shopData = shopSheet.getDataRange().getValues();
      var shopMeta = computeShopsMetadata_(shopData);
      var shopMatch = findShopEntry_(shopMeta, shopKey, shopName, shopArea, options.landmark);
      if (shopMatch) {
        var nextBal;
        if (options.nextShopBalance !== undefined && options.nextShopBalance !== null && !isNaN(Number(options.nextShopBalance))) {
          nextBal = Math.max(0, Number(Number(options.nextShopBalance).toFixed(2)));
        } else {
          var deltaAdded = Number((sumProductTotal - sumPaid).toFixed(2));
          nextBal = Math.max(0, Number(((shopMatch.previousBalance || 0) - deltaAdded).toFixed(2)));
        }
        shopSheet.getRange(shopMatch.rowNum, 5).setValue(nextBal);
        updatedShopDelta = { shopKey: shopMatch.shopKey, previousBalance: nextBal };
      }
    }
  }

  for (var di = rowNumsToDelete.length - 1; di >= 0; di--) {
    logSheet.deleteRow(rowNumsToDelete[di]);
  }

  return {
    status: 'success',
    message: 'Deleted bill ' + billId + ' (' + rowNumsToDelete.length + ' row(s))',
    deletedCount: rowNumsToDelete.length,
    saleId: billId,
    delta: {
      deletedSaleId: billId,
      updatedShop: updatedShopDelta,
      updatedDailyTaken: updatedDailyTakenDelta
    },
    timestamp: new Date().toISOString()
  };
}

function recordPayment(ss, payment) {
  if (!payment) throw new Error('Payment payload is required');
  if (!payment.shopName && !payment.shopKey) throw new Error('Shop name or Shop ID is required');
  var amt = Number(payment.amount) || 0;
  if (isNaN(amt) || amt <= 0) throw new Error('Payment amount must be greater than 0');
  var payId = String(payment.id || ('PAY-' + Date.now())).trim();
  var paySheet = ensurePaymentsLogSheet_(ss, true, false);
  var existingPayRows = paySheet.getLastRow();
  if (existingPayRows > 1) {
    var existingPayIds = paySheet.getRange(2, 2, existingPayRows - 1, 1).getValues();
    for (var pi = 0; pi < existingPayIds.length; pi++) {
      if (String(existingPayIds[pi][0] || '').trim() === payId) {
        return {
          status: 'success',
          duplicate: true,
          paymentId: payId,
          message: 'Payment ' + payId + ' already recorded (duplicate retry skipped)',
          shopKey: normalizeShopKey_(payment.shopKey),
          timestamp: new Date().toISOString()
        };
      }
    }
  }
  var nextBal = (payment && payment.remainingBalance !== undefined && payment.remainingBalance !== '' && !isNaN(Number(payment.remainingBalance)))
    ? Math.max(0, Number(Number(payment.remainingBalance).toFixed(2)))
    : null;
  var shopBalRes = updateShopBalanceInSheet_(
    ss,
    payment.shopName,
    nextBal,
    amt,
    payment.area,
    payment.shopKey,
    payment.landmark
  );
  var resolvedShopKey = (shopBalRes && shopBalRes.shopKey) || normalizeShopKey_(payment.shopKey);

  var payDateStr = formatIstDateTime_(resolveAuthoritativeEventMs_(payment.date));
  var payNextRow = paySheet.getLastRow() + 1;
  var payDateRange = paySheet.getRange(payNextRow, 1, 1, 1);
  if (typeof payDateRange.setNumberFormat === 'function') {
    payDateRange.setNumberFormat('@');
  }
  paySheet.getRange(payNextRow, 1, 1, 7).setValues([[
    payDateStr,
    sanitizeSheetCell_(payId),
    sanitizeSheetCell_(payment.shopName),
    amt,
    sanitizeSheetCell_(payment.notes || ''),
    sanitizeSheetCell_(payment.mode || 'Cash'),
    sanitizeSheetCell_(resolvedShopKey)
  ]]);

  return {
    status: 'success',
    message: 'Payment recorded successfully',
    paymentId: payId,
    shopKey: resolvedShopKey,
    delta: {
      updatedShop: shopBalRes && shopBalRes.shopKey
        ? { shopKey: shopBalRes.shopKey, previousBalance: shopBalRes.previousBalance }
        : null,
      appendedPayment: {
        date: payDateStr,
        id: payId,
        shopName: payment.shopName || '',
        amount: amt,
        notes: payment.notes || '',
        mode: payment.mode || 'Cash',
        shopKey: resolvedShopKey
      }
    },
    timestamp: new Date().toISOString()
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

  return {
    status: 'success',
    message: 'Daily taken updated successfully',
    products: (reconcileWarehouse && prodSheet) ? getProductsFromData_(prodData) : [],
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

// ----------------- SHARED REAL-TIME SESSION ENGINE (CACHE + THREAD LOCK + ATOMIC REPLAY) -----------------

function roundSession2_(n) {
  var num = Number(n);
  if (isNaN(num) || !isFinite(num)) return 0;
  var r = Number(num.toFixed(2));
  return r === 0 ? 0 : r;
}

function roundSession4_(n) {
  var num = Number(n);
  if (isNaN(num) || !isFinite(num)) return 0;
  var r = Number(num.toFixed(4));
  return r === 0 ? 0 : r;
}

function writeChunkedStorage_(getter, setter, deleter, keyPrefix, jsonStr, chunkLen, ttlSec) {
  var prevCountStr = getter(keyPrefix + 'CNT');
  var prevCount = prevCountStr ? (parseInt(prevCountStr, 10) || 0) : 0;
  var totalLen = jsonStr.length;
  var count = Math.max(1, Math.ceil(totalLen / chunkLen));
  var payloadMap = {};
  payloadMap[keyPrefix + 'CNT'] = String(count);
  for (var i = 0; i < count; i++) {
    payloadMap[keyPrefix + i] = jsonStr.slice(i * chunkLen, (i + 1) * chunkLen);
  }
  setter(payloadMap, ttlSec);
  for (var j = count; j < prevCount; j++) {
    try { deleter(keyPrefix + j); } catch (e) {}
  }
}

function readChunkedStorage_(getter, getAllFn, keyPrefix) {
  var countStr = getter(keyPrefix + 'CNT');
  if (!countStr) return null;
  var count = parseInt(countStr, 10) || 0;
  if (count <= 0) return null;
  var keys = [];
  for (var i = 0; i < count; i++) keys.push(keyPrefix + i);
  var chunks = getAllFn(keys);
  var combined = '';
  for (var k = 0; k < count; k++) {
    var part = chunks[keyPrefix + k];
    if (part === undefined || part === null) return null;
    combined += part;
  }
  return combined;
}

function writeSharedSessionCache_(sessionObj) {
  if (typeof CacheService === 'undefined' || !sessionObj) return;
  try {
    var cache = CacheService.getScriptCache();
    var jsonStr = JSON.stringify(sessionObj);
    writeChunkedStorage_(
      function(k) { return cache.get(k); },
      function(map, ttl) {
        if (typeof cache.putAll === 'function') cache.putAll(map, ttl);
        else {
          for (var p in map) {
            if (Object.prototype.hasOwnProperty.call(map, p)) cache.put(p, map[p], ttl);
          }
        }
      },
      function(k) { cache.remove(k); },
      SHARED_SESSION_CACHE_PREFIX,
      jsonStr,
      SHARED_SESSION_CACHE_CHUNK_LEN,
      SHARED_SESSION_TTL_SEC
    );
  } catch (e) {}
}

function readSharedSessionCache_() {
  if (typeof CacheService === 'undefined') return null;
  try {
    var cache = CacheService.getScriptCache();
    var combined = readChunkedStorage_(
      function(k) { return cache.get(k); },
      function(keys) {
        if (typeof cache.getAll === 'function') return cache.getAll(keys);
        var out = {};
        for (var i = 0; i < keys.length; i++) out[keys[i]] = cache.get(keys[i]);
        return out;
      },
      SHARED_SESSION_CACHE_PREFIX
    );
    if (!combined) return null;
    return JSON.parse(combined);
  } catch (e) {
    return null;
  }
}

function saveSharedSessionProps_(meta, pendingOps) {
  if (typeof PropertiesService === 'undefined') return;
  try {
    var props = PropertiesService.getScriptProperties();
    var trimmedMeta = {
      sessionSeq: meta.sessionSeq || 0,
      baseSyncVersion: meta.baseSyncVersion || '1',
      lastSheetFlushAt: meta.lastSheetFlushAt || null,
      lastOpAt: meta.lastOpAt || null,
      appliedOpIds: (meta.appliedOpIds || []).slice(-250),
      flushedOpIds: (meta.flushedOpIds || []).slice(-250)
    };
    props.setProperty(SHARED_SESSION_META_PROP, JSON.stringify(trimmedMeta));
    writeChunkedStorage_(
      function(k) { return props.getProperty(k); },
      function(map) {
        for (var k in map) {
          if (Object.prototype.hasOwnProperty.call(map, k)) props.setProperty(k, map[k]);
        }
      },
      function(k) {
        if (typeof props.deleteProperty === 'function') props.deleteProperty(k);
        else props.setProperty(k, '');
      },
      SHARED_SESSION_OPS_PREFIX,
      JSON.stringify(pendingOps || []),
      SHARED_SESSION_PROP_CHUNK_LEN,
      0
    );
  } catch (e) {}
}

function loadSharedSessionProps_() {
  var defMeta = {
    sessionSeq: 0,
    baseSyncVersion: getSyncVersion_(),
    lastSheetFlushAt: null,
    lastOpAt: null,
    appliedOpIds: [],
    flushedOpIds: []
  };
  if (typeof PropertiesService === 'undefined') {
    return { meta: defMeta, pendingOps: [] };
  }
  try {
    var props = PropertiesService.getScriptProperties();
    var rawMeta = props.getProperty(SHARED_SESSION_META_PROP);
    var meta = rawMeta ? JSON.parse(rawMeta) : defMeta;
    var rawOps = readChunkedStorage_(
      function(k) { return props.getProperty(k); },
      function(keys) {
        var out = {};
        for (var i = 0; i < keys.length; i++) out[keys[i]] = props.getProperty(keys[i]);
        return out;
      },
      SHARED_SESSION_OPS_PREFIX
    );
    var pendingOps = rawOps ? JSON.parse(rawOps) : [];
    if (!Array.isArray(pendingOps)) pendingOps = [];
    if (!Array.isArray(meta.appliedOpIds)) meta.appliedOpIds = [];
    if (!Array.isArray(meta.flushedOpIds)) meta.flushedOpIds = [];
    return { meta: meta, pendingOps: pendingOps };
  } catch (e) {
    return { meta: defMeta, pendingOps: [] };
  }
}

function buildBaselineSessionData_(ss) {
  ensureAllSheetHeaders_(ss, false);
  var matrices = readAllSheetMatrices_(ss, false);
  var sheetTz = (ss && typeof ss.getSpreadsheetTimeZone === 'function') ? ss.getSpreadsheetTimeZone() : '';
  return {
    baseSyncVersion: matrices.token,
    data: {
      products: getProductsFromData_(matrices.prodData),
      shops: getShopsFromData_(matrices.shopsData, matrices.tgData),
      dailyTaken: getDailyTakenFromData_(matrices.dtData),
      salesLog: getSalesLogFromData_(matrices.logData, sheetTz),
      payments: getPaymentsLogFromData_(matrices.payData, sheetTz),
      suppliers: getSuppliersFromData_(matrices.supData)
    }
  };
}

function loadOrBootstrapSharedSession_(ss, forceRebuildFromSheet) {
  if (!forceRebuildFromSheet) {
    var cached = readSharedSessionCache_();
    if (cached && cached.data && cached.meta) {
      return cached;
    }
  }
  var stored = loadSharedSessionProps_();
  var baseline = buildBaselineSessionData_(ss);
  var snap = baseline.data;
  var replayList = stored.pendingOps || [];
  for (var i = 0; i < replayList.length; i++) {
    try {
      applyOpToSessionData_(snap, replayList[i].payload);
    } catch (replayErr) {
      // Skip corrupted historical entry without blocking session recovery
    }
  }
  stored.meta.baseSyncVersion = baseline.baseSyncVersion;
  var rebuilt = {
    meta: stored.meta,
    pendingOps: replayList,
    sessionSeq: Number(stored.meta.sessionSeq) || replayList.length,
    data: snap
  };
  writeSharedSessionCache_(rebuilt);
  return rebuilt;
}

function findShopIndexInSession_(shops, shopKey, shopName, area, landmark) {
  var reqKey = normalizeShopKey_(shopKey);
  if (reqKey) {
    for (var k = 0; k < shops.length; k++) {
      if (normalizeShopKey_(shops[k].shopKey) === reqKey) return k;
    }
  }
  var normName = normalizeName_(shopName);
  if (!normName) return -1;
  var hasArea = !!(area && String(area).trim());
  var stdArea = hasArea ? normalizeArea_(area) : '';
  var normLm = normalizeName_(landmark || '');
  if (hasArea && normLm) {
    for (var i = 0; i < shops.length; i++) {
      if (normalizeName_(shops[i].name) === normName && normalizeArea_(shops[i].area) === stdArea && normalizeName_(shops[i].landmark) === normLm) {
        return i;
      }
    }
  }
  if (hasArea) {
    var areaMatches = [];
    for (var j = 0; j < shops.length; j++) {
      if (normalizeName_(shops[j].name) === normName && normalizeArea_(shops[j].area) === stdArea) {
        areaMatches.push(j);
      }
    }
    if (areaMatches.length >= 1) return areaMatches[0];
  }
  for (var m = 0; m < shops.length; m++) {
    if (normalizeName_(shops[m].name) === normName) return m;
  }
  return -1;
}

function ensureSessionDailyRow_(snap, name, fallbackRate) {
  var norm = normalizeName_(name);
  for (var i = 0; i < snap.dailyTaken.length; i++) {
    if (normalizeName_(snap.dailyTaken[i].productName) === norm) {
      return snap.dailyTaken[i];
    }
  }
  var row = {
    productName: name,
    rate: Number(fallbackRate) || 0,
    taken: 0,
    sales: 0,
    return: 0,
    salesPrice: 0
  };
  snap.dailyTaken.push(row);
  return row;
}

function applyOpToSessionData_(snap, data) {
  if (!data || !data.action) throw new Error('Operation action is required');
  var action = data.action;

  if (action === 'SETUP_HEADERS') {
    return;
  } else if (action === 'ADD_PRODUCT') {
    var prod = data.product || {};
    var pName = String(prod.name || '').trim();
    if (!pName) throw new Error('Product name is required');
    var rateNum = Number(prod.rate);
    if (isNaN(rateNum) || rateNum < 0) throw new Error('Product rate cannot be negative');
    var stockNum = (prod.stock !== undefined && prod.stock !== '') ? Number(prod.stock) : 50;
    if (isNaN(stockNum) || stockNum < 0) throw new Error('Warehouse stock cannot be negative');
    stockNum = Math.round(stockNum);
    var cat = String(prod.category || 'Other').trim() || 'Other';
    var normP = normalizeName_(pName);
    var existingP = null;
    for (var i = 0; i < snap.products.length; i++) {
      if (normalizeName_(snap.products[i].name) === normP) { existingP = snap.products[i]; break; }
    }
    if (existingP) {
      existingP.rate = rateNum;
      if (prod.category) existingP.category = cat;
      if (prod.stock !== undefined && prod.stock !== '') existingP.stock = stockNum;
    } else {
      snap.products.push({
        id: prod.id || ('PRD-' + pad(snap.products.length + 1, 3)),
        slNo: snap.products.length + 1,
        name: pName,
        rate: rateNum,
        category: cat,
        unit: (pName.toUpperCase().indexOf('BOTTLE') !== -1 || pName.toUpperCase().indexOf('BOOTLE') !== -1) ? 'btl' : 'pkt',
        stock: stockNum
      });
    }
    var dtAdded = ensureSessionDailyRow_(snap, pName, rateNum);
    dtAdded.rate = rateNum;
    dtAdded.salesPrice = roundSession4_(dtAdded.rate * dtAdded.sales);
  } else if (action === 'UPDATE_PRODUCT_PRICE') {
    var uName = String(data.name || '').trim();
    if (!uName) throw new Error('Product name is required');
    var uRate = Number(data.rate);
    if (isNaN(uRate) || uRate < 0) throw new Error('Invalid negative or non-numeric rate: ' + data.rate);
    var uStock = null;
    if (data.stock !== undefined && data.stock !== null && data.stock !== '') {
      uStock = Number(data.stock);
      if (isNaN(uStock) || uStock < 0) throw new Error('Warehouse stock cannot be negative: ' + data.stock);
      uStock = Math.round(uStock);
    }
    var uNorm = normalizeName_(uName);
    var uProd = null;
    for (var up = 0; up < snap.products.length; up++) {
      if (normalizeName_(snap.products[up].name) === uNorm) { uProd = snap.products[up]; break; }
    }
    if (!uProd) {
      applyOpToSessionData_(snap, { action: 'ADD_PRODUCT', product: { name: uName, rate: uRate, category: data.category || 'Other', stock: data.stock } });
      return;
    }
    uProd.rate = uRate;
    if (data.category) uProd.category = String(data.category).trim();
    if (uStock !== null) uProd.stock = uStock;
    var uDt = ensureSessionDailyRow_(snap, uProd.name, uRate);
    uDt.rate = uRate;
    uDt.salesPrice = roundSession4_(uDt.rate * uDt.sales);
  } else if (action === 'UPDATE_PRODUCT_STOCK') {
    var sName = String(data.name || '').trim();
    if (!sName) throw new Error('Product name is required');
    var sStock = Number(data.stock);
    if (isNaN(sStock) || sStock < 0) throw new Error('Invalid warehouse stock: ' + data.stock);
    var sNorm = normalizeName_(sName);
    var sProd = null;
    for (var sp = 0; sp < snap.products.length; sp++) {
      if (normalizeName_(snap.products[sp].name) === sNorm) { sProd = snap.products[sp]; break; }
    }
    if (!sProd) throw new Error('Product not found: ' + sName);
    sProd.stock = Math.round(sStock);
  } else if (action === 'ADD_SHOP') {
    var sh = data.shop || {};
    var shName = String(sh.name || '').trim();
    if (!shName) throw new Error('Shop name is required');
    var shArea = normalizeArea_(sh.area);
    var shPhone = sh.phone ? String(sh.phone).trim() : '';
    var shLm = sh.landmark ? String(sh.landmark).trim() : '';
    var shBal = Math.max(0, Number(sh.previousBalance) || 0);
    var usedKeys = {};
    for (var uk = 0; uk < snap.shops.length; uk++) {
      if (snap.shops[uk].shopKey) usedKeys[normalizeShopKey_(snap.shops[uk].shopKey)] = true;
    }
    var reqKey = normalizeShopKey_(sh.shopKey);
    var existIdx = findShopIndexInSession_(snap.shops, reqKey, shName, shArea, shLm);
    if (existIdx !== -1 && (reqKey || normalizeName_(snap.shops[existIdx].landmark) === normalizeName_(shLm))) {
      if (shPhone) snap.shops[existIdx].phone = shPhone;
      if (shLm) snap.shops[existIdx].landmark = shLm;
      if (sh.previousBalance !== undefined) snap.shops[existIdx].previousBalance = roundSession2_(shBal);
      if (reqKey) snap.shops[existIdx].shopKey = reqKey;
      return;
    }
    var newKey = (reqKey && !usedKeys[reqKey]) ? reqKey : buildShopKey_(shName, shArea, shLm, usedKeys);
    snap.shops.push({
      id: sh.id || ('SHP-' + pad(snap.shops.length + 1, 3)),
      shopKey: newKey,
      slNo: snap.shops.length + 1,
      name: shName,
      area: shArea,
      landmark: shLm,
      phone: shPhone,
      previousBalance: roundSession2_(shBal),
      totalPurchased: 0,
      totalPaid: 0
    });
  } else if (action === 'UPDATE_SHOP') {
    var ush = data.shop || {};
    var oldKey = normalizeShopKey_(data.oldShopKey || ush.oldShopKey || ush.shopKey);
    var idx = findShopIndexInSession_(snap.shops, oldKey, ush.oldName || ush.name, ush.oldArea || ush.area, ush.oldLandmark);
    if (idx === -1) throw new Error('Shop not found for update: ' + (ush.name || oldKey));
    var targetSh = snap.shops[idx];
    var otherUsed = {};
    for (var ou = 0; ou < snap.shops.length; ou++) {
      if (ou !== idx && snap.shops[ou].shopKey) otherUsed[normalizeShopKey_(snap.shops[ou].shopKey)] = true;
    }
    var nxtName = String(ush.name || targetSh.name).trim();
    var nxtArea = normalizeArea_(ush.area || targetSh.area);
    var nxtPhone = ush.phone !== undefined ? String(ush.phone || '').trim() : targetSh.phone;
    var nxtLm = ush.landmark !== undefined ? String(ush.landmark || '').trim() : targetSh.landmark;
    var desiredKey = normalizeShopKey_(data.newShopKey || ush.newShopKey || (oldKey !== normalizeShopKey_(ush.shopKey) ? ush.shopKey : '') || '');
    var nxtKey = (desiredKey && !otherUsed[desiredKey]) ? desiredKey : buildShopKey_(nxtName, nxtArea, nxtLm, otherUsed);
    var prevKey = normalizeShopKey_(targetSh.shopKey);
    targetSh.name = nxtName;
    targetSh.area = nxtArea;
    targetSh.phone = nxtPhone;
    targetSh.landmark = nxtLm;
    targetSh.shopKey = nxtKey;
    if (prevKey && nxtKey !== prevKey) {
      for (var sl = 0; sl < snap.salesLog.length; sl++) {
        if (normalizeShopKey_(snap.salesLog[sl].shopKey) === prevKey) snap.salesLog[sl].shopKey = nxtKey;
      }
      for (var pl = 0; pl < snap.payments.length; pl++) {
        if (normalizeShopKey_(snap.payments[pl].shopKey) === prevKey) snap.payments[pl].shopKey = nxtKey;
      }
    }
  } else if (action === 'ADD_SUPPLIER') {
    var sup = data.supplier || {};
    var supName = String(sup.name || '').trim();
    if (!supName) throw new Error('Supplier name is required');
    var supNorm = normalizeName_(supName);
    var foundSup = null;
    for (var isup = 0; isup < snap.suppliers.length; isup++) {
      if (normalizeName_(snap.suppliers[isup].name) === supNorm) { foundSup = snap.suppliers[isup]; break; }
    }
    if (foundSup) {
      foundSup.contact = sup.contact || '';
      foundSup.phone = sup.phone || '';
      foundSup.address = sup.address || '';
      foundSup.products = sup.products || '';
    } else {
      snap.suppliers.push({
        id: sup.id || ('SUP-' + pad(snap.suppliers.length + 1, 2)),
        name: supName,
        contact: sup.contact || '',
        phone: sup.phone || '',
        address: sup.address || '',
        products: sup.products || ''
      });
    }
  } else if (action === 'ADD_DAILY_GOOD') {
    var dgName = String(data.productName || (data.item && data.item.productName) || '').trim();
    if (!dgName) throw new Error('Product name is required');
    var dgQty = Number(data.qty !== undefined ? data.qty : (data.item && data.item.qty));
    if (isNaN(dgQty) || dgQty <= 0 || Math.floor(dgQty) !== dgQty) throw new Error('Quantity to add must be a positive whole number');
    var dgNorm = normalizeName_(dgName);
    var dgProd = null;
    for (var idg = 0; idg < snap.products.length; idg++) {
      if (normalizeName_(snap.products[idg].name) === dgNorm) { dgProd = snap.products[idg]; break; }
    }
    if (!dgProd) throw new Error('Product not found in warehouse: ' + dgName);
    if (dgProd.stock < dgQty) throw new Error('Insufficient warehouse stock for ' + dgProd.name + ' (Available: ' + dgProd.stock + ')');
    dgProd.stock -= dgQty;
    var dgRow = ensureSessionDailyRow_(snap, dgProd.name, dgProd.rate);
    dgRow.rate = dgProd.rate || dgRow.rate;
    dgRow.taken += dgQty;
    dgRow.return = Math.max(0, dgRow.taken - dgRow.sales);
    dgRow.salesPrice = roundSession4_(dgRow.rate * dgRow.sales);
  } else if (action === 'REMOVE_DAILY_GOOD') {
    var rmName = String(data.productName || (data.item && data.item.productName) || '').trim();
    if (!rmName) throw new Error('Product name is required');
    var rmRow = ensureSessionDailyRow_(snap, rmName, 0);
    var maxRem = Math.max(0, rmRow.taken - rmRow.sales);
    if (maxRem === 0) {
      if (rmRow.taken > 0 && rmRow.sales > 0) throw new Error('Cannot remove ' + rmRow.productName + ': all ' + rmRow.taken + ' taken units are already sold');
      return;
    }
    var remQty = (data.qty !== undefined && data.qty !== null && data.qty !== '') ? Number(data.qty) : maxRem;
    if (isNaN(remQty) || remQty <= 0 || Math.floor(remQty) !== remQty) throw new Error('Quantity to remove must be a positive whole number');
    if (remQty > maxRem) throw new Error('Cannot remove ' + remQty + ' of ' + rmRow.productName + ' (' + rmRow.sales + ' already sold; max removable: ' + maxRem + ')');
    var rmNorm = normalizeName_(rmRow.productName);
    for (var irm = 0; irm < snap.products.length; irm++) {
      if (normalizeName_(snap.products[irm].name) === rmNorm) { snap.products[irm].stock += remQty; break; }
    }
    rmRow.taken -= remQty;
    rmRow.return = Math.max(0, rmRow.taken - rmRow.sales);
    rmRow.salesPrice = roundSession4_(rmRow.rate * rmRow.sales);
  } else if (action === 'UPDATE_DAILY_TAKEN' || action === 'SET_DAILY_GOODS') {
    var recWh = (action === 'SET_DAILY_GOODS') ? true : !!data.reconcileWarehouse;
    var dtItems = data.items || [];
    for (var v = 0; v < dtItems.length; v++) {
      var chk = dtItems[v];
      var chkRow = null;
      for (var cdt = 0; cdt < snap.dailyTaken.length; cdt++) {
        if (normalizeName_(snap.dailyTaken[cdt].productName) === normalizeName_(chk.productName)) { chkRow = snap.dailyTaken[cdt]; break; }
      }
      var curT = chkRow ? chkRow.taken : 0;
      var curS = chkRow ? chkRow.sales : 0;
      var nxtT = chk.taken !== undefined ? Math.max(0, Number(chk.taken) || 0) : curT;
      var nxtS = chk.sales !== undefined ? Math.max(0, Number(chk.sales) || 0) : curS;
      if ((nxtT !== curT || nxtS !== curS) && nxtT < nxtS) {
        throw new Error('Taken quantity for ' + chk.productName + ' cannot be less than sold (' + nxtS + ')');
      }
      if (recWh) {
        var neededWh = nxtT - curT;
        if (neededWh > 0) {
          var whP = null;
          for (var pw = 0; pw < snap.products.length; pw++) {
            if (normalizeName_(snap.products[pw].name) === normalizeName_(chk.productName)) { whP = snap.products[pw]; break; }
          }
          if (!whP || whP.stock < neededWh) {
            throw new Error('Insufficient warehouse stock for ' + chk.productName + ' (Available: ' + (whP ? whP.stock : 0) + ')');
          }
        }
      }
    }
    for (var u = 0; u < dtItems.length; u++) {
      var itU = dtItems[u];
      if (!itU || !itU.productName) continue;
      var targetDt = ensureSessionDailyRow_(snap, String(itU.productName).trim(), Number(itU.rate) || 0);
      var tN = itU.taken !== undefined ? Math.max(0, Number(itU.taken) || 0) : targetDt.taken;
      var sN = itU.sales !== undefined ? Math.max(0, Number(itU.sales) || 0) : targetDt.sales;
      if (recWh) {
        var dT = tN - targetDt.taken;
        if (dT !== 0) {
          for (var pIdx = 0; pIdx < snap.products.length; pIdx++) {
            if (normalizeName_(snap.products[pIdx].name) === normalizeName_(itU.productName)) {
              snap.products[pIdx].stock -= dT;
              break;
            }
          }
        }
      }
      if (itU.rate !== undefined && Number(itU.rate) > 0) targetDt.rate = Number(itU.rate);
      targetDt.taken = tN;
      targetDt.sales = sN;
      targetDt.return = Math.max(0, tN - sN);
      targetDt.salesPrice = roundSession4_(targetDt.rate * sN);
    }
  } else if (action === 'RESET_DAILY_GOODS') {
    for (var rdt = 0; rdt < snap.dailyTaken.length; rdt++) {
      var entry = snap.dailyTaken[rdt];
      var unsold = Math.max(0, (Number(entry.taken) || 0) - (Number(entry.sales) || 0));
      if (unsold > 0) {
        for (var rp = 0; rp < snap.products.length; rp++) {
          if (normalizeName_(snap.products[rp].name) === normalizeName_(entry.productName)) {
            snap.products[rp].stock += unsold;
            break;
          }
        }
      }
      entry.taken = 0;
      entry.sales = 0;
      entry.return = 0;
      entry.salesPrice = 0;
    }
  } else if (action === 'RECORD_SALE') {
    var sale = data.sale;
    if (!sale) throw new Error('Sale payload is required');
    var billId = String(sale.id || ('BILL-' + Date.now())).trim();
    for (var dupS = 0; dupS < snap.salesLog.length; dupS++) {
      if (String((snap.salesLog[dupS] && snap.salesLog[dupS].id) || '').trim() === billId) {
        return;
      }
    }
    var items = (sale.items && sale.items.length) ? sale.items : [];
    var dateIso = formatIstDateTime_(resolveAuthoritativeEventMs_(sale.date));
    var prevBal = Math.max(0, Number(sale.previousBalance) || 0);
    var amountPaid = Math.max(0, Number(sale.amountPaid) || 0);
    var remainingBalance = Math.max(0, Number(sale.remainingBalance) || 0);
    var cashType = sale.paymentMode || 'Cash';

    var reqByNorm = {};
    var nameByNorm = {};
    for (var iv = 0; iv < items.length; iv++) {
      var qv = Math.max(0, Number(items[iv].qty) || 0);
      if (qv <= 0) continue;
      var nv = normalizeName_(items[iv].name);
      reqByNorm[nv] = (reqByNorm[nv] || 0) + qv;
      nameByNorm[nv] = items[iv].name;
    }
    var deficitByNorm = {};
    for (var nk in reqByNorm) {
      if (!Object.prototype.hasOwnProperty.call(reqByNorm, nk)) continue;
      var dtChk = null;
      for (var idtc = 0; idtc < snap.dailyTaken.length; idtc++) {
        if (normalizeName_(snap.dailyTaken[idtc].productName) === nk) { dtChk = snap.dailyTaken[idtc]; break; }
      }
      var availDaily = dtChk ? Math.max(0, dtChk.taken - dtChk.sales) : 0;
      if (reqByNorm[nk] > availDaily) {
        var needed = reqByNorm[nk] - availDaily;
        var prodFound = null;
        for (var ipf = 0; ipf < snap.products.length; ipf++) {
          if (normalizeName_(snap.products[ipf].name) === nk) { prodFound = snap.products[ipf]; break; }
        }
        if (prodFound) {
          if (prodFound.stock < needed) {
            throw new Error('Insufficient stock for ' + prodFound.name + ' (Daily left: ' + availDaily + ', Warehouse: ' + prodFound.stock + ', Requested: ' + reqByNorm[nk] + ')');
          }
          deficitByNorm[nk] = needed;
        }
      }
    }
    for (var dk in deficitByNorm) {
      if (!Object.prototype.hasOwnProperty.call(deficitByNorm, dk)) continue;
      for (var dwp = 0; dwp < snap.products.length; dwp++) {
        if (normalizeName_(snap.products[dwp].name) === dk) {
          snap.products[dwp].stock -= deficitByNorm[dk];
          break;
        }
      }
    }
    var shopIdx = findShopIndexInSession_(snap.shops, sale.shopKey, sale.shopName, sale.area, sale.landmark);
    var resolvedKey = normalizeShopKey_(sale.shopKey);
    if (shopIdx !== -1) {
      snap.shops[shopIdx].previousBalance = roundSession2_(remainingBalance);
      resolvedKey = normalizeShopKey_(snap.shops[shopIdx].shopKey) || resolvedKey;
    }
    var sessItemsSub = 0;
    for (var ssub = 0; ssub < items.length; ssub++) {
      sessItemsSub += (Math.max(0, Number(items[ssub].qty) || 0) * Math.max(0, Number(items[ssub].rate) || 0));
    }
    sessItemsSub = roundSession2_(sessItemsSub);
    var sessNetPayable = (sale.totalAmount !== undefined && sale.totalAmount !== '' && !isNaN(Number(sale.totalAmount)))
      ? roundSession2_(sale.totalAmount)
      : roundSession2_(sessItemsSub + prevBal);

    if (items.length === 0) {
      snap.salesLog.push({
        date: dateIso,
        id: billId,
        shopName: sale.shopName || '',
        area: sale.area || '',
        productName: '',
        qty: 0,
        remainingStock: 0,
        total: roundSession2_(sale.subtotal || 0),
        amountPaid: amountPaid,
        balance: remainingBalance,
        cashType: cashType,
        shopKey: resolvedKey,
        netPayable: sessNetPayable
      });
    } else {
      for (var si = 0; si < items.length; si++) {
        var sIt = items[si];
        var sQty = Math.max(0, Number(sIt.qty) || 0);
        var sRate = Number(sIt.rate) || 0;
        var sNorm = normalizeName_(sIt.name);
        var sDt = ensureSessionDailyRow_(snap, sIt.name, sRate);
        var addDef = deficitByNorm[sNorm] || 0;
        if (addDef > 0) deficitByNorm[sNorm] = 0;
        var effRate = sDt.rate > 0 ? sDt.rate : sRate;
        sDt.taken += addDef;
        sDt.sales += sQty;
        if (sDt.sales > sDt.taken) sDt.taken = sDt.sales;
        sDt.return = Math.max(0, sDt.taken - sDt.sales);
        sDt.salesPrice = roundSession4_(effRate * sDt.sales);
        var lineTot = roundSession2_(sQty * sRate);
        snap.salesLog.push({
          date: dateIso,
          id: billId,
          shopName: sale.shopName || '',
          area: sale.area || '',
          productName: sIt.name || '',
          qty: sQty,
          remainingStock: sDt.return,
          total: lineTot,
          amountPaid: si === 0 ? amountPaid : 0,
          balance: si === 0 ? remainingBalance : 0,
          cashType: cashType,
          shopKey: resolvedKey,
          netPayable: si === 0 ? sessNetPayable : 0
        });
      }
    }
  } else if (action === 'DELETE_SALE') {
    var delBillId = String(data.saleId || data.id || '').trim();
    if (!delBillId) throw new Error('Sale ID is required for deletion');
    var remSalesLog = [];
    var dShopName = '';
    var dShopArea = '';
    var dShopKey = '';
    var dSubTotal = 0;
    var dPaid = 0;
    var dQtyByNorm = {};
    var dFound = 0;
    for (var dli = 0; dli < snap.salesLog.length; dli++) {
      var lr = snap.salesLog[dli];
      if (lr && String(lr.id || '').trim() === delBillId) {
        dFound++;
        if (!dShopName && lr.shopName) dShopName = lr.shopName;
        if (!dShopArea && lr.area) dShopArea = lr.area;
        if (!dShopKey && lr.shopKey) dShopKey = normalizeShopKey_(lr.shopKey);
        dSubTotal += Number(lr.total) || 0;
        dPaid += Number(lr.amountPaid) || 0;
        if (lr.productName && (Number(lr.qty) || 0) > 0) {
          var dnKey = normalizeName_(lr.productName);
          dQtyByNorm[dnKey] = (dQtyByNorm[dnKey] || 0) + (Number(lr.qty) || 0);
        }
      } else {
        remSalesLog.push(lr);
      }
    }
    snap.salesLog = remSalesLog;
    if (dFound > 0) {
      if (data.reverseInventory !== false) {
        for (var ddt = 0; ddt < snap.dailyTaken.length; ddt++) {
          var sdt = snap.dailyTaken[ddt];
          var rq = dQtyByNorm[normalizeName_(sdt.productName)] || 0;
          if (rq > 0) {
            sdt.sales = Math.max(0, (Number(sdt.sales) || 0) - rq);
            sdt.return = Math.max(0, (Number(sdt.taken) || 0) - sdt.sales);
            sdt.salesPrice = roundSession4_((Number(sdt.rate) || 0) * sdt.sales);
          }
        }
      }
      if (data.reverseBalance !== false && (dShopName || dShopKey)) {
        var dsIdx = findShopIndexInSession_(snap.shops, dShopKey, dShopName, dShopArea, data.landmark);
        if (dsIdx !== -1) {
          if (data.nextShopBalance !== undefined && data.nextShopBalance !== null && !isNaN(Number(data.nextShopBalance))) {
            snap.shops[dsIdx].previousBalance = Math.max(0, roundSession2_(data.nextShopBalance));
          } else {
            var dsDelta = roundSession2_(dSubTotal - dPaid);
            snap.shops[dsIdx].previousBalance = Math.max(0, roundSession2_((Number(snap.shops[dsIdx].previousBalance) || 0) - dsDelta));
          }
        }
      }
    }
  } else if (action === 'CLEAR_DASHBOARD_ALL') {
    clearDashboardAllUsers(null, data);
  } else if (action === 'RESTORE_DASHBOARD_ALL') {
    restoreDashboardAllUsers(null, data);
  } else if (action === 'RECORD_PAYMENT') {
    var pay = data.payment;
    if (!pay) throw new Error('Payment payload is required');
    if (!pay.shopName && !pay.shopKey) throw new Error('Shop name or Shop ID is required');
    var payId = String(pay.id || ('PAY-' + Date.now())).trim();
    for (var dupP = 0; dupP < snap.payments.length; dupP++) {
      if (String((snap.payments[dupP] && snap.payments[dupP].id) || '').trim() === payId) {
        return;
      }
    }
    var payAmt = Number(pay.amount) || 0;
    if (isNaN(payAmt) || payAmt <= 0) throw new Error('Payment amount must be greater than 0');
    var nextPayBal = (pay.remainingBalance !== undefined && pay.remainingBalance !== '' && !isNaN(Number(pay.remainingBalance)))
      ? Math.max(0, roundSession2_(pay.remainingBalance))
      : null;
    var pShopIdx = findShopIndexInSession_(snap.shops, pay.shopKey, pay.shopName, pay.area, pay.landmark);
    var pResolvedKey = normalizeShopKey_(pay.shopKey);
    if (pShopIdx !== -1) {
      var curBal = Number(snap.shops[pShopIdx].previousBalance) || 0;
      snap.shops[pShopIdx].previousBalance = nextPayBal !== null ? nextPayBal : Math.max(0, roundSession2_(curBal - payAmt));
      pResolvedKey = normalizeShopKey_(snap.shops[pShopIdx].shopKey) || pResolvedKey;
    }
    snap.payments.push({
      date: formatIstDateTime_(resolveAuthoritativeEventMs_(pay.date)),
      id: payId,
      shopName: pay.shopName || '',
      amount: payAmt,
      notes: pay.notes || '',
      mode: pay.mode || 'Cash',
      shopKey: pResolvedKey
    });
  } else if (action === 'SYNC_ALL') {
    if (Array.isArray(data.products)) {
      for (var spIdx = 0; spIdx < data.products.length; spIdx++) {
        applyOpToSessionData_(snap, { action: 'ADD_PRODUCT', product: data.products[spIdx] });
      }
    }
    if (Array.isArray(data.shops)) {
      for (var ssIdx = 0; ssIdx < data.shops.length; ssIdx++) {
        applyOpToSessionData_(snap, { action: 'ADD_SHOP', shop: data.shops[ssIdx] });
      }
    }
    if (Array.isArray(data.dailyTaken)) {
      applyOpToSessionData_(snap, { action: 'UPDATE_DAILY_TAKEN', items: data.dailyTaken, reconcileWarehouse: false });
    }
    if (Array.isArray(data.suppliers)) {
      for (var suIdx = 0; suIdx < data.suppliers.length; suIdx++) {
        applyOpToSessionData_(snap, { action: 'ADD_SUPPLIER', supplier: data.suppliers[suIdx] });
      }
    }
  } else {
    throw new Error('Unknown session action: ' + action);
  }
}

function buildSharedSessionResponse_(session, extras) {
  var res = {
    status: 'success',
    version: API_VERSION,
    sessionSupported: true,
    mode: 'shared-session',
    sessionSeq: session.sessionSeq || 0,
    dirtyCount: (session.pendingOps || []).length,
    lastSheetFlushAt: (session.meta && session.meta.lastSheetFlushAt) || null,
    lastOpAt: (session.meta && session.meta.lastOpAt) || null,
    baseSyncVersion: (session.meta && session.meta.baseSyncVersion) || getSyncVersion_(),
    products: session.data.products,
    shops: session.data.shops,
    dailyTaken: session.data.dailyTaken,
    salesLog: session.data.salesLog,
    payments: session.data.payments,
    suppliers: session.data.suppliers,
    globalDashboardMeta: getGlobalDashboardMeta_(),
    timestamp: new Date().toISOString()
  };
  if (extras) {
    for (var k in extras) {
      if (Object.prototype.hasOwnProperty.call(extras, k)) res[k] = extras[k];
    }
  }
  return res;
}

function getSharedSessionStatus_(ss) {
  var cached = readSharedSessionCache_();
  if (cached && cached.meta) {
    return {
      status: 'success',
      version: API_VERSION,
      sessionSupported: true,
      cacheWarm: true,
      sessionSeq: cached.sessionSeq || 0,
      dirtyCount: (cached.pendingOps || []).length,
      lastSheetFlushAt: cached.meta.lastSheetFlushAt || null,
      lastOpAt: cached.meta.lastOpAt || null,
      baseSyncVersion: cached.meta.baseSyncVersion || getSyncVersion_(),
      timestamp: new Date().toISOString()
    };
  }
  var stored = loadSharedSessionProps_();
  return {
    status: 'success',
    version: API_VERSION,
    sessionSupported: true,
    cacheWarm: false,
    sessionSeq: Number(stored.meta.sessionSeq) || 0,
    dirtyCount: (stored.pendingOps || []).length,
    lastSheetFlushAt: stored.meta.lastSheetFlushAt || null,
    lastOpAt: stored.meta.lastOpAt || null,
    baseSyncVersion: stored.meta.baseSyncVersion || getSyncVersion_(),
    timestamp: new Date().toISOString()
  };
}

function getSharedSessionDelta_(ss, sinceSeqParam, force) {
  var currentSyncCounter = String(getSyncVersion_());
  if (!force) {
    var cached = readSharedSessionCache_();
    var cachedSyncCounter = cached && cached.meta && cached.meta.baseSyncVersion
      ? String(cached.meta.baseSyncVersion).split('-')[0]
      : '';
    if (cached && cached.data && cached.meta && cachedSyncCounter === currentSyncCounter) {
      if (sinceSeqParam !== '' && Number(sinceSeqParam) === Number(cached.sessionSeq || 0)) {
        return {
          status: 'success',
          version: API_VERSION,
          sessionSupported: true,
          mode: 'shared-session',
          changed: false,
          sessionSeq: cached.sessionSeq || 0,
          dirtyCount: (cached.pendingOps || []).length,
          lastSheetFlushAt: cached.meta.lastSheetFlushAt || null,
          lastOpAt: cached.meta.lastOpAt || null,
          baseSyncVersion: cached.meta.baseSyncVersion || currentSyncCounter,
          timestamp: new Date().toISOString()
        };
      }
      return buildSharedSessionResponse_(cached, { changed: true });
    }
  }
  return withScriptLock_(function() {
    var curCounter = String(getSyncVersion_());
    var session = loadOrBootstrapSharedSession_(ss, !!force);
    var sessSyncCounter = session && session.meta && session.meta.baseSyncVersion
      ? String(session.meta.baseSyncVersion).split('-')[0]
      : '';
    if (!force && sessSyncCounter !== curCounter) {
      return refreshSharedSessionFromSheet_(ss, {});
    }
    if (!force && sinceSeqParam !== '' && Number(sinceSeqParam) === Number(session.sessionSeq || 0)) {
      return {
        status: 'success',
        version: API_VERSION,
        sessionSupported: true,
        mode: 'shared-session',
        changed: false,
        sessionSeq: session.sessionSeq || 0,
        dirtyCount: (session.pendingOps || []).length,
        lastSheetFlushAt: session.meta.lastSheetFlushAt || null,
        lastOpAt: session.meta.lastOpAt || null,
        baseSyncVersion: session.meta.baseSyncVersion || curCounter,
        timestamp: new Date().toISOString()
      };
    }
    return buildSharedSessionResponse_(session, { changed: true });
  });
}

function pushSharedSessionOp_(ss, opOrOps) {
  var ops = Array.isArray(opOrOps) ? opOrOps : (opOrOps ? [opOrOps] : []);
  if (ops.length === 0) throw new Error('Missing shared session operation');

  var session = loadOrBootstrapSharedSession_(ss, false);
  var candidateData = JSON.parse(JSON.stringify(session.data));
  var appliedMap = {};
  var prevApplied = (session.meta && Array.isArray(session.meta.appliedOpIds)) ? session.meta.appliedOpIds : [];
  for (var a = 0; a < prevApplied.length; a++) appliedMap[prevApplied[a]] = true;

  var nowIso = new Date().toISOString();
  var nextSeq = Number(session.sessionSeq) || 0;
  var newPending = (session.pendingOps || []).slice();
  var newAppliedIds = prevApplied.slice();
  var appliedCount = 0;
  var duplicateCount = 0;
  var baseSeqMismatch = false;

  for (var i = 0; i < ops.length; i++) {
    var rawOp = ops[i];
    if (!rawOp || !rawOp.action) throw new Error('Invalid shared session op at index ' + i);
    var opId = String(rawOp.opId || ('OP-' + Date.now() + '-' + i)).trim();
    if (appliedMap[opId]) {
      duplicateCount++;
      continue;
    }
    if (rawOp.baseSeq !== undefined && Number(rawOp.baseSeq) < nextSeq) {
      baseSeqMismatch = true;
    }
    // Deep clone op so client retries never mutate journaled entry
    var cleanPayload = JSON.parse(JSON.stringify(rawOp));
    applyOpToSessionData_(candidateData, cleanPayload);
    nextSeq++;
    newPending.push({
      seq: nextSeq,
      opId: opId,
      clientId: rawOp.clientId ? String(rawOp.clientId) : '',
      timestamp: nowIso,
      payload: cleanPayload
    });
    appliedMap[opId] = true;
    newAppliedIds.push(opId);
    appliedCount++;
  }

  if (appliedCount > 0) {
    session.data = candidateData;
    session.sessionSeq = nextSeq;
    session.pendingOps = newPending;
    session.meta.sessionSeq = nextSeq;
    session.meta.lastOpAt = nowIso;
    session.meta.appliedOpIds = newAppliedIds.slice(-250);
    saveSharedSessionProps_(session.meta, session.pendingOps);
    writeSharedSessionCache_(session);
  }

  return buildSharedSessionResponse_(session, {
    appliedCount: appliedCount,
    duplicateCount: duplicateCount,
    baseSeqMismatch: baseSeqMismatch,
    duplicate: appliedCount === 0 && duplicateCount > 0
  });
}

function flushSharedSessionToSheet_(ss, options) {
  var session = loadOrBootstrapSharedSession_(ss, false);
  var pending = (session.pendingOps || []).slice();
  var flushedMap = {};
  var prevFlushed = (session.meta && Array.isArray(session.meta.flushedOpIds)) ? session.meta.flushedOpIds : [];
  for (var f = 0; f < prevFlushed.length; f++) flushedMap[prevFlushed[f]] = true;

  var flushedThisRun = [];
  var remainingOps = [];
  var firstError = null;

  for (var i = 0; i < pending.length; i++) {
    var entry = pending[i];
    if (!entry || !entry.payload) continue;
    if (entry.opId && flushedMap[entry.opId]) continue;

    if (firstError) {
      remainingOps.push(entry);
      continue;
    }
    try {
      var res = dispatchSheetMutation_(ss, entry.payload);
      if (!res || res.status !== 'success') {
        throw new Error((res && res.message) || ('Failed flushing ' + entry.payload.action));
      }
      if (entry.opId) {
        flushedMap[entry.opId] = true;
        flushedThisRun.push(entry.opId);
      }
    } catch (err) {
      firstError = err;
      remainingOps.push(entry);
    }
  }

  if (flushedThisRun.length > 0) {
    session.meta.flushedOpIds = prevFlushed.concat(flushedThisRun).slice(-250);
  }

  if (firstError) {
    session.pendingOps = remainingOps;
    saveSharedSessionProps_(session.meta, session.pendingOps);
    writeSharedSessionCache_(session);
    throw firstError;
  }

  var nowIso = new Date().toISOString();
  session.pendingOps = [];
  session.meta.lastSheetFlushAt = nowIso;
  invalidateAllCache_();
  var baseline = buildBaselineSessionData_(ss);
  session.meta.baseSyncVersion = baseline.baseSyncVersion;
  session.data = baseline.data;
  session.sessionSeq = (Number(session.sessionSeq) || 0) + 1;
  session.meta.sessionSeq = session.sessionSeq;
  saveSharedSessionProps_(session.meta, []);
  writeSharedSessionCache_(session);

  return buildSharedSessionResponse_(session, {
    flushedCount: flushedThisRun.length,
    message: 'Committed ' + flushedThisRun.length + ' shared session update(s) to Google Sheet'
  });
}

function refreshSharedSessionFromSheet_(ss, options) {
  var opts = options || {};
  if (opts.flushFirst) {
    return flushSharedSessionToSheet_(ss, opts);
  }
  if (opts.discardPending) {
    var stored = loadSharedSessionProps_();
    stored.meta.lastSheetFlushAt = stored.meta.lastSheetFlushAt || new Date().toISOString();
    saveSharedSessionProps_(stored.meta, []);
  }
  var refreshed = loadOrBootstrapSharedSession_(ss, true);
  refreshed.sessionSeq = (Number(refreshed.sessionSeq) || 0) + 1;
  refreshed.meta.sessionSeq = refreshed.sessionSeq;
  saveSharedSessionProps_(refreshed.meta, refreshed.pendingOps);
  writeSharedSessionCache_(refreshed);
  return buildSharedSessionResponse_(refreshed, { refreshedFromSheet: true, changed: true });
}

function resetSharedSession_(ss) {
  var nextMeta = {
    sessionSeq: 1,
    baseSyncVersion: getSyncVersion_(),
    lastSheetFlushAt: new Date().toISOString(),
    lastOpAt: null,
    appliedOpIds: [],
    flushedOpIds: []
  };
  saveSharedSessionProps_(nextMeta, []);
  var refreshed = loadOrBootstrapSharedSession_(ss, true);
  return buildSharedSessionResponse_(refreshed, { reset: true });
}
