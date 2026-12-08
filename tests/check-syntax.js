const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');

const EXPECTED_SCRIPT_ORDER = [
  'seedData.js',
  'src/logic/core.js',
  'src/logic/pdf.js',
  'src/logic/session.js',
  'src/logic/sync.js',
  'src/logic/ledger.js',
  'src/logic/inventory.js',
  'src/logic/pos.js',
  'src/logic/customers.js',
  'src/ui/components.js',
  'src/ui/receiptCanvas.js',
  'src/ui/navigation.ui.js',
  'src/ui/overview.ui.js',
  'src/ui/saleslog.ui.js',
  'src/ui/inventory.ui.js',
  'src/ui/pos.ui.js',
  'src/ui/customers.ui.js',
  'src/ui/settings.ui.js',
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

// Strict Logic/UI architectural boundary enforcement
const LOGIC_FORBIDDEN_RE = /\bdocument\.|\.innerHTML\b|\.insertAdjacentHTML\b|\bwindow\.(?:alert|confirm|open)\b|\brender[A-Z]\w*\s*\(/g;
for (const relPath of EXPECTED_SCRIPT_ORDER.filter(p => p.startsWith('src/logic/'))) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const matches = code.match(LOGIC_FORBIDDEN_RE);
  assert.strictEqual(
    matches,
    null,
    `Architectural boundary violation in ${relPath}: forbidden DOM/UI references found: ${(matches || []).join(', ')}`
  );
}

// Strict CSS Token enforcement in src/ui/* (zero hardcoded hex color literals)
const UI_HEX_RE = /#[0-9a-fA-F]{3,8}\b/g;
for (const relPath of EXPECTED_SCRIPT_ORDER.filter(p => p.startsWith('src/ui/'))) {
  const code = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
  const matches = code.match(UI_HEX_RE);
  assert.strictEqual(
    matches,
    null,
    `Token system violation in ${relPath}: hardcoded hex literal(s) found: ${(matches || []).join(', ')}`
  );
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
