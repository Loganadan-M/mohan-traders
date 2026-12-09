const assert = require('assert');

const LIVE_PAGES_URL = 'https://loganadan-m.github.io/mohan-traders/';
const LIVE_GAS_URL = 'https://script.google.com/macros/s/AKfycbzXUyBlBHNgQMGPe1zllcBG0WidCkFr9Eoe3Jl7mKUfx1U6rc7a2Wc-gqjFuXahl4175g/exec';
const STRICT_BACKEND_V8 = process.argv.includes('--strict');

(async () => {
  console.log('=== Read-Only Live Production Health Check ===');

  const html = await fetch(LIVE_PAGES_URL, { cache: 'no-store' }).then(r => {
    assert.strictEqual(r.status, 200, `Expected HTTP 200 from ${LIVE_PAGES_URL}, got ${r.status}`);
    return r.text();
  });
  assert.ok(
    (html.includes('src/core.js') && html.includes('src/sync.js')) ||
    (/assets\/.+\.js/i.test(html) && /assets\/.+\.css/i.test(html)),
    'GitHub Pages serves either modular layout or Vite production bundle'
  );
  console.log('[PASS] LIVE-PAGES: GitHub Pages returns 200 OK with valid application scripts.');

  const ping = await fetch(`${LIVE_GAS_URL}?action=PING&_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json());
  assert.strictEqual(ping.status, 'success', `Apps Script PING failed: ${JSON.stringify(ping)}`);
  console.log(`[INFO] LIVE-GAS PING: version=${ping.version}, syncVersion=${ping.syncVersion}`);

  const all = await fetch(`${LIVE_GAS_URL}?action=GET_ALL&_t=${Date.now()}`, { cache: 'no-store' }).then(r => r.json());
  assert.strictEqual(all.status, 'success', 'Apps Script GET_ALL succeeded');
  assert.ok(Array.isArray(all.products) && all.products.length > 0, 'Live products array populated');
  assert.ok(Array.isArray(all.shops) && all.shops.length > 0, 'Live shops array populated');
  console.log(`[PASS] LIVE-GAS DATA: ${all.products.length} products, ${all.shops.length} shops, ${(all.salesLog || []).length} sales log rows.`);

  if (Number(ping.version) < 8) {
    const msg = `[WARN] Live Apps Script deployment is still API version v${ping.version}. Re-deploy google-apps-script/Code.gs (v8) in Google Apps Script to activate payments sync, LockService, formula escaping, and duplicate-shop Shop ID routing.`;
    if (STRICT_BACKEND_V8) {
      throw new Error(msg);
    }
    console.warn(msg);
  } else {
    console.log('[PASS] LIVE-GAS VERSION: Live Apps Script is up-to-date on v8!');
  }
})().catch(err => {
  console.error('Live smoke check failed:', err);
  process.exit(1);
});
