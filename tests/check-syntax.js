const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

const EXPECTED_SCRIPT_ORDER = [
  'seedData.js',
  'src/core.js',
  'src/pdf.js',
  'src/sync.js',
  'src/session.js',
  'src/overview.js',
  'src/inventory.js',
  'src/pos.js',
  'src/customers.js',
  'src/settings.js',
  'app.js'
];

const JS_FILES = [
  ...EXPECTED_SCRIPT_ORDER,
  'google-apps-script/Code.gs'
];

for (const relPath of JS_FILES) {
  const fullPath = path.join(ROOT, relPath);
  assert.ok(fs.existsSync(fullPath), `Missing expected source file: ${relPath}`);
  const code = fs.readFileSync(fullPath, 'utf8');
  try {
    new vm.Script(code, { filename: relPath });
  } catch (err) {
    console.error(`Syntax error in ${relPath}: ${err.message}`);
    process.exit(1);
  }
}

const indexHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const scriptMatches = Array.from(indexHtml.matchAll(/<script\s+src="([^"]+)"/g))
  .map(m => m[1])
  .filter(src => !/^https?:\/\//i.test(src));
assert.deepStrictEqual(
  scriptMatches,
  EXPECTED_SCRIPT_ORDER,
  `index.html script order mismatch!\nExpected: ${EXPECTED_SCRIPT_ORDER.join(', ')}\nActual:   ${scriptMatches.join(', ')}`
);

const appJs = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const styleCss = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
assert.ok(appJs.length > 0 && styleCss.length > 0, 'Core UI entry files must be non-empty');

console.log(`Syntax & module order verified (${JS_FILES.length} JS/GAS files + index.html).`);
