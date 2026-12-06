const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

function findChromeExecutable() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }

  const candidates = [];

  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    if (localAppData) {
      const pwDir = path.join(localAppData, 'ms-playwright');
      if (fs.existsSync(pwDir)) {
        for (const entry of fs.readdirSync(pwDir)) {
          if (entry.startsWith('chromium')) {
            candidates.push(path.join(pwDir, entry, 'chrome-win64', 'chrome.exe'));
          }
        }
      }
      candidates.push(path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe'));
    }
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    );
  } else {
    candidates.push(
      '/usr/bin/google-chrome',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/snap/bin/chromium'
    );
  }

  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

class CDPClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.errors = [];
    this.consoleErrors = [];
    this.ready = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', reject);
    });
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        this.errors.push(JSON.stringify(msg.params.exceptionDetails));
      } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
        this.consoleErrors.push(msg.params.args.map(a => a.value || a.description).join(' '));
      }
    });
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true
    });
    if (res.exceptionDetails) {
      throw new Error('Browser eval exception: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result ? res.result.value : undefined;
  }

  async pressKey(key, code, keyCode) {
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode
    });
    await this.send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key,
      code,
      windowsVirtualKeyCode: keyCode,
      nativeVirtualKeyCode: keyCode
    });
  }

  close() {
    try { this.ws.close(); } catch (_) {}
  }
}

async function launchHeadlessChrome(opts = {}) {
  const chromePath = opts.chromePath || findChromeExecutable();
  if (!chromePath) {
    throw new Error('No Chromium/Chrome executable found. Set CHROME_PATH or install Chrome/Chromium.');
  }

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), opts.profilePrefix || 'mohan-e2e-'));
  const chromeProc = spawn(chromePath, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-setuid-sandbox',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank'
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let debugPort = null;
  const stderrChunks = [];
  chromeProc.stderr.on('data', chunk => {
    const str = chunk.toString();
    stderrChunks.push(str);
    const m = str.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) debugPort = Number(m[1]);
  });

  const startedAt = Date.now();
  while (!debugPort && Date.now() - startedAt < 10000) {
    if (chromeProc.exitCode !== null) {
      throw new Error(`Chromium exited early (${chromeProc.exitCode}): ${stderrChunks.join('')}`);
    }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!debugPort) {
    chromeProc.kill();
    throw new Error('Timed out waiting for Chromium DevTools port: ' + stderrChunks.join(''));
  }

  let pageTarget = null;
  for (let i = 0; i < 30; i++) {
    try {
      const targets = await fetch(`http://127.0.0.1:${debugPort}/json/list`).then(r => r.json());
      pageTarget = targets.find(t => t.type === 'page');
      if (pageTarget) break;
    } catch (_) {}
    await new Promise(r => setTimeout(r, 100));
  }
  if (!pageTarget) {
    chromeProc.kill();
    throw new Error('No Chromium page target found on port ' + debugPort);
  }

  const cdp = new CDPClient(pageTarget.webSocketDebuggerUrl);
  await cdp.ready;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('DOM.enable');
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: opts.viewportWidth || 1280,
    height: opts.viewportHeight || 900,
    deviceScaleFactor: 1,
    mobile: Boolean(opts.mobile)
  });

  const cleanup = () => {
    try { cdp.close(); } catch (_) {}
    try { chromeProc.kill(); } catch (_) {}
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch (_) {}
  };

  return { cdp, chromeProc, debugPort, chromePath, cleanup };
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.svg') return 'image/svg+xml';
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.json') return 'application/json; charset=utf-8';
  return 'application/octet-stream';
}

function createWorkspaceAndGasServer(rootDir, gasCtx) {
  const apiCounters = { getCount: 0, postCount: 0, lastAction: '' };
  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (reqUrl.pathname === '/mock-gas') {
      if (req.method === 'GET') {
        apiCounters.getCount++;
        const params = Object.fromEntries(reqUrl.searchParams.entries());
        apiCounters.lastAction = params.action || '';
        const out = gasCtx.doGet({ parameter: params });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(out._str);
        return;
      }
      if (req.method === 'POST') {
        apiCounters.postCount++;
        let body = '';
        req.on('data', chunk => { body += chunk; });
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body);
            apiCounters.lastAction = parsed.action || '';
          } catch (_) {}
          const out = gasCtx.doPost({ postData: { contents: body } });
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(out._str);
        });
        return;
      }
    }

    let relPath = decodeURIComponent(reqUrl.pathname === '/' ? 'index.html' : reqUrl.pathname.slice(1));
    const targetPath = path.resolve(rootDir, relPath);
    if (!targetPath.startsWith(path.resolve(rootDir)) || !fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }

    res.writeHead(200, { 'Content-Type': getMimeType(targetPath) });
    fs.createReadStream(targetPath).pipe(res);
  });

  return { server, apiCounters };
}

module.exports = {
  findChromeExecutable,
  CDPClient,
  launchHeadlessChrome,
  createWorkspaceAndGasServer
};
