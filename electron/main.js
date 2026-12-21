const { app, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, Notification, session, shell } = require('electron');
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const path = require('path');
const { createFolioDropController } = require('./folio_drop');

const APP_ROOT = path.join(__dirname, 'app');
const PREFERRED_LOCAL_PORT = 47921;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.gz': 'application/gzip',
  '.txt': 'text/plain; charset=utf-8',
};

let mainWindow = null;
let pendingLaunch = null;
let localAppServer = null;
let localAppOrigin = null;
const activeNotifications = new Set();
const folioDropController = createFolioDropController(() => mainWindow);

function isAuthPopupUrl(url) {
  if (!url || typeof url !== 'string') return false;
  if (url === 'about:blank') return true;
  if (localAppOrigin != null && url.startsWith(localAppOrigin)) return true;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'accounts.google.com' ||
      host.startsWith('accounts.google.') ||
      host === 'consent.google.com' ||
      host === 'myaccount.google.com' ||
      host === 'apis.google.com' ||
      host === 'folio-9cceb.firebaseapp.com' ||
      host === 'folio-9cceb.web.app' ||
      host === 'checkout.razorpay.com' ||
      host === 'api.razorpay.com'
    );
  } catch (_) {
    return false;
  }
}

function startLocalAppServer() {
  if (localAppOrigin) return Promise.resolve(localAppOrigin);

  const handler = (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://localhost');
      const filePath = resolveAppFile(reqUrl.toString());
      const ext = path.extname(filePath).toLowerCase();
      const mime = MIME_TYPES[ext] || 'application/octet-stream';
      res.writeHead(200, {
        'Content-Type': mime,
        'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
        'Cache-Control': 'no-cache',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch (_) {
      res.writeHead(500);
      res.end('Internal error');
    }
  };

  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.once('error', () => {
      const fallback = http.createServer(handler);
      fallback.listen(0, '127.0.0.1', () => {
        localAppServer = fallback;
        const addr = fallback.address();
        localAppOrigin = `http://localhost:${addr.port}`;
        resolve(localAppOrigin);
      });
      fallback.once('error', reject);
    });
    server.listen(PREFERRED_LOCAL_PORT, '127.0.0.1', () => {
      localAppServer = server;
      const addr = server.address();
      localAppOrigin = `http://localhost:${addr.port}`;
      resolve(localAppOrigin);
    });
  });
}

function resolveFolioIconPath() {
  const unpackedDir = __dirname.replace(/app\.asar$/i, 'app.asar.unpacked');
  const candidates = [
    path.join(unpackedDir, 'app', 'icons', 'Icon-192.png'),
    path.join(unpackedDir, 'icon.ico'),
    path.join(__dirname, 'app', 'icons', 'Icon-192.png'),
    path.join(__dirname, 'icon.ico'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function parseLaunchArgs(argv) {
  if (!Array.isArray(argv)) return null;
  let action = 'read';
  let pdfPath = null;
  for (const rawArg of argv) {
    if (typeof rawArg !== 'string') continue;
    const arg = rawArg.trim();
    if (arg.startsWith('--action=')) {
      const val = arg.slice('--action='.length).trim();
      if (val) action = val;
    } else if (
      !arg.startsWith('-') &&
      arg.toLowerCase().endsWith('.pdf') &&
      fs.existsSync(arg)
    ) {
      pdfPath = arg;
    }
  }
  if (!pdfPath) return null;
  try {
    const bytes = fs.readFileSync(pdfPath);
    return {
      name: path.basename(pdfPath),
      base64: bytes.toString('base64'),
      action,
    };
  } catch (_) {
    return null;
  }
}

function resolveAppFile(requestUrl) {
  const parsed = new URL(requestUrl);
  let relPath = decodeURIComponent(parsed.pathname || '/');
  if (relPath === '/' || relPath === '') {
    relPath = '/index.html';
  }
  const normalized = path.normalize(relPath).replace(/^([/\\])+/, '');
  let candidate = path.join(APP_ROOT, normalized);

  if (!candidate.startsWith(APP_ROOT)) {
    candidate = path.join(APP_ROOT, 'index.html');
  }

  if (!fs.existsSync(candidate) || fs.statSync(candidate).isDirectory()) {
    const fallback = path.join(APP_ROOT, 'index.html');
    return fallback;
  }
  return candidate;
}

function uniqueDownloadPath(dir, filename) {
  const safeName = filename.replace(/[<>:"/\\|?*]/g, '_');
  const ext = path.extname(safeName);
  const base = ext ? safeName.slice(0, -ext.length) : safeName;
  let target = path.join(dir, safeName);
  let idx = 2;
  while (fs.existsSync(target)) {
    target = path.join(dir, `${base} (${idx})${ext}`);
    idx++;
  }
  return target;
}

function createWindow() {
  const unpackedIcoPath = path.join(
    __dirname.replace(/app\.asar$/i, 'app.asar.unpacked'),
    'icon.ico',
  );
  const icoPath = path.join(__dirname, 'icon.ico');
  const pngPath = path.join(__dirname, 'app', 'icons', 'Icon-512.png');
  const iconCandidates =
    process.platform === 'win32'
      ? [unpackedIcoPath, icoPath, pngPath]
      : [pngPath, unpackedIcoPath, icoPath];
  const iconPath = iconCandidates.find((p) => fs.existsSync(p));
  const winIcon = iconPath
    ? (iconPath.toLowerCase().endsWith('.ico') ? iconPath : nativeImage.createFromPath(iconPath))
    : undefined;
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    title: 'Folio — Offline PDF Workbench',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#18191D' : '#F6F5F3',
    icon: winIcon,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  if (app.isPackaged) {
    mainWindow.webContents.on('before-input-event', (event, input) => {
      const key = String(input.key || '').toLowerCase();
      const devCombo =
        key === 'f12' ||
        ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j' || key === 'c'));
      if (devCombo) {
        event.preventDefault();
      }
    });
  }

  if (winIcon) {
    mainWindow.setIcon(winIcon);
  }
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
        {
          label: 'Edit',
          submenu: [
            { role: 'undo' },
            { role: 'redo' },
            { type: 'separator' },
            { role: 'cut' },
            { role: 'copy' },
            { role: 'paste' },
            { role: 'selectAll' },
          ],
        },
        {
          label: 'Window',
          submenu: [
            { role: 'minimize' },
            { role: 'zoom' },
            { role: 'close' },
          ],
        },
      ]),
    );
  } else {
    Menu.setApplicationMenu(null);
  }

  mainWindow.once('ready-to-show', () => {
    if (winIcon && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setIcon(winIcon);
    }
    mainWindow?.show();
  });

  // Handle mouse hardware Back button on Windows laptops/mice
  mainWindow.on('app-command', (_event, cmd) => {
    if (cmd === 'browser-backward' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.sendInputEvent({
        type: 'keyDown',
        keyCode: 'Left',
        modifiers: ['alt'],
      });
      mainWindow.webContents.sendInputEvent({
        type: 'keyUp',
        keyCode: 'Left',
        modifiers: ['alt'],
      });
    }
  });

  // Allow Firebase/Google Sign-In popups in-app; open external legal/support links in system browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (isAuthPopupUrl(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 520,
          height: 680,
          autoHideMenuBar: true,
          title: 'Sign in to Folio',
          icon: winIcon,
          parent: mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: false,
            devTools: !app.isPackaged,
          },
        },
      };
    }
    if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('mailto:')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', (childWin) => {
    try {
      childWin.setMenuBarVisibility(false);
      childWin.webContents.setWindowOpenHandler(({ url }) => {
        if (isAuthPopupUrl(url)) {
          return { action: 'allow' };
        }
        if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('mailto:')) {
          shell.openExternal(url);
        }
        return { action: 'deny' };
      });
    } catch (_) {}
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!localAppOrigin || !url.startsWith(localAppOrigin)) {
      event.preventDefault();
      if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('mailto:')) {
        shell.openExternal(url);
      }
    }
  });

  mainWindow.loadURL(`${localAppOrigin}/index.html`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.setAppUserModelId('com.foliopdf.app.folio_pdf');
  pendingLaunch = parseLaunchArgs(process.argv.slice(1));

  // macOS opens double-clicked / "Open With" PDFs via the `open-file` event.
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (!filePath || typeof filePath !== 'string') return;
    const req = parseLaunchArgs([filePath]);
    if (!req) return;
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (mainWindow.webContents.isLoading()) {
        pendingLaunch = req;
      } else {
        mainWindow.webContents.send('folio:launchRequest', req);
      }
    } else {
      pendingLaunch = req;
    }
  });

  app.on('second-instance', (_event, commandLine) => {
    const req = parseLaunchArgs(commandLine.slice(1));
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (req) {
        if (mainWindow.webContents.isLoading()) {
          pendingLaunch = req;
        } else {
          mainWindow.webContents.send('folio:launchRequest', req);
        }
      }
    } else if (req) {
      pendingLaunch = req;
    }
  });

  app.whenReady().then(async () => {
    await startLocalAppServer();
    folioDropController.registerIpc(ipcMain);

    ipcMain.handle('folio:consumePendingLaunch', () => {
      const req = pendingLaunch;
      pendingLaunch = null;
      return req;
    });

    let cachedMachineGuid = null;
    function readPlatformMachineIdSync() {
      if (cachedMachineGuid !== null) return cachedMachineGuid;
      try {
        const { execFileSync } = require('child_process');
        if (process.platform === 'win32') {
          const out = String(
            execFileSync(
              'reg.exe',
              [
                'query',
                'HKLM\\SOFTWARE\\Microsoft\\Cryptography',
                '/v',
                'MachineGuid',
              ],
              { windowsHide: true, encoding: 'utf8' },
            ) || '',
          );
          const match = out.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
          cachedMachineGuid = match ? match[1].trim() : '';
        } else if (process.platform === 'darwin') {
          const out = String(
            execFileSync(
              'ioreg',
              ['-rd1', '-c', 'IOPlatformExpertDevice'],
              { encoding: 'utf8' },
            ) || '',
          );
          const match = out.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/i);
          cachedMachineGuid = match ? match[1].trim() : '';
        } else if (process.platform === 'linux') {
          for (const p of ['/etc/machine-id', '/var/lib/dbus/machine-id']) {
            if (fs.existsSync(p)) {
              cachedMachineGuid = fs.readFileSync(p, 'utf8').trim();
              if (cachedMachineGuid) break;
            }
          }
        }
      } catch (_) {
        cachedMachineGuid = '';
      }
      if (cachedMachineGuid === null) cachedMachineGuid = '';
      return cachedMachineGuid;
    }

    function computeHardwareFingerprint() {
      const machineRaw = [
        process.platform,
        os.arch(),
        os.hostname(),
        os.userInfo().username,
        readPlatformMachineIdSync(),
      ].join('|');
      return crypto
        .createHash('sha256')
        .update(machineRaw)
        .digest('hex')
        .slice(0, 28);
    }

    function getQuotaSecretKey() {
      return crypto
        .createHash('sha256')
        .update(`${computeHardwareFingerprint()}|FolioQuotaHmacSecret_v2_9cceb`)
        .digest();
    }

    function signQuotaPayload(dataObj) {
      const payloadStr = JSON.stringify(dataObj || {});
      const sig = crypto
        .createHmac('sha256', getQuotaSecretKey())
        .update(payloadStr)
        .digest('hex');
      return JSON.stringify({ p: payloadStr, s: sig });
    }

    function verifyQuotaPayload(rawStr) {
      if (!rawStr || typeof rawStr !== 'string') return null;
      try {
        const parsed = JSON.parse(rawStr);
        if (!parsed || typeof parsed.p !== 'string' || typeof parsed.s !== 'string') {
          return null;
        }
        const expected = crypto
          .createHmac('sha256', getQuotaSecretKey())
          .update(parsed.p)
          .digest('hex');
        const a = Buffer.from(parsed.s, 'utf8');
        const b = Buffer.from(expected, 'utf8');
        if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
          return null;
        }
        const inner = JSON.parse(parsed.p);
        return inner && typeof inner === 'object' ? inner : null;
      } catch (_) {
        return null;
      }
    }

    function mergeQuotaLedgers(a, b) {
      const out = { day_usage: {}, paid_usage: {}, last_utc: '' };
      for (const src of [a, b]) {
        if (!src || typeof src !== 'object') continue;
        if (typeof src.last_utc === 'string' && src.last_utc > out.last_utc) {
          out.last_utc = src.last_utc;
        }
        if (src.day_usage && typeof src.day_usage === 'object') {
          for (const [day, cats] of Object.entries(src.day_usage)) {
            if (!cats || typeof cats !== 'object') continue;
            out.day_usage[day] = out.day_usage[day] || {};
            for (const [k, v] of Object.entries(cats)) {
              const n = Math.max(0, Math.floor(Number(v) || 0));
              out.day_usage[day][k] = Math.max(out.day_usage[day][k] || 0, n);
            }
          }
        }
        if (src.paid_usage && typeof src.paid_usage === 'object') {
          for (const [k, v] of Object.entries(src.paid_usage)) {
            const n = Math.max(0, Math.floor(Number(v) || 0));
            out.paid_usage[k] = Math.max(out.paid_usage[k] || 0, n);
          }
        }
      }
      return out;
    }

    ipcMain.handle('folio:getDeviceId', () => {
      try {
        // Hardware-anchored deterministic ID so deleting appData files cannot mint a fresh device ID.
        const prefix =
          process.platform === 'win32'
            ? 'win'
            : process.platform === 'darwin'
              ? 'mac'
              : 'linux';
        const deterministic = `${prefix}_${computeHardwareFingerprint()}`;
        const idPath = path.join(app.getPath('userData'), 'folio_device_id.txt');
        try {
          fs.writeFileSync(idPath, deterministic, 'utf8');
        } catch (_) {}
        return deterministic;
      } catch (_) {
        return null;
      }
    });

    ipcMain.handle('folio:readQuotaLedger', async () => {
      try {
        const filePath = path.join(app.getPath('userData'), 'folio_quota_ledger.dat');
        let fileData = null;
        if (fs.existsSync(filePath)) {
          fileData = verifyQuotaPayload(fs.readFileSync(filePath, 'utf8'));
        }
        let regData = null;
        if (process.platform === 'win32') {
          const res = await runRegAsync([
            'query',
            'HKCU\\Software\\Folio',
            '/v',
            'QuotaLedger',
          ]);
          if (res.ok) {
            const m = res.stdout.match(/QuotaLedger\s+REG_SZ\s+([^\r\n]+)/i);
            if (m) {
              const decoded = Buffer.from(m[1].trim(), 'base64').toString('utf8');
              regData = verifyQuotaPayload(decoded);
            }
          }
        }
        const merged = mergeQuotaLedgers(fileData, regData);
        return JSON.stringify(merged);
      } catch (_) {
        return null;
      }
    });

    ipcMain.handle('folio:writeQuotaLedger', async (_event, rawJson) => {
      try {
        const incoming = JSON.parse(String(rawJson || '{}'));
        const filePath = path.join(app.getPath('userData'), 'folio_quota_ledger.dat');
        let existing = null;
        if (fs.existsSync(filePath)) {
          existing = verifyQuotaPayload(fs.readFileSync(filePath, 'utf8'));
        }
        let regExisting = null;
        if (process.platform === 'win32') {
          const res = await runRegAsync([
            'query',
            'HKCU\\Software\\Folio',
            '/v',
            'QuotaLedger',
          ]);
          if (res.ok) {
            const m = res.stdout.match(/QuotaLedger\s+REG_SZ\s+([^\r\n]+)/i);
            if (m) {
              const decoded = Buffer.from(m[1].trim(), 'base64').toString('utf8');
              regExisting = verifyQuotaPayload(decoded);
            }
          }
        }
        const merged = mergeQuotaLedgers(mergeQuotaLedgers(existing, regExisting), incoming);
        const signed = signQuotaPayload(merged);
        fs.writeFileSync(filePath, signed, 'utf8');
        if (process.platform === 'win32') {
          const b64 = Buffer.from(signed, 'utf8').toString('base64');
          await runRegAsync([
            'add',
            'HKCU\\Software\\Folio',
            '/v',
            'QuotaLedger',
            '/t',
            'REG_SZ',
            '/d',
            b64,
            '/f',
          ]);
        }
        return JSON.stringify(merged);
      } catch (_) {
        return null;
      }
    });

    ipcMain.handle('folio:quitApp', () => {
      app.quit();
      return true;
    });

    ipcMain.handle('folio:toggleFullscreen', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      const next = !mainWindow.isFullScreen();
      mainWindow.setFullScreen(next);
      return next;
    });

    ipcMain.handle('folio:isFullscreen', () => {
      if (!mainWindow || mainWindow.isDestroyed()) return false;
      return mainWindow.isFullScreen();
    });

    ipcMain.handle('folio:setWindowTheme', (_event, mode) => {
      try {
        const m = String(mode || 'system').toLowerCase();
        if (m === 'dark' || m === 'light' || m === 'system') {
          nativeTheme.themeSource = m;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          const isDark = m === 'dark' || (m === 'system' && nativeTheme.shouldUseDarkColors);
          mainWindow.setBackgroundColor(isDark ? '#18191D' : '#F6F5F3');
        }
        return true;
      } catch (_) {
        return false;
      }
    });

    ipcMain.handle('folio:openExternal', (_event, rawUrl) => {
      try {
        const url = String(rawUrl || '').trim();
        if (
          url.startsWith('https://') ||
          url.startsWith('http://') ||
          url.startsWith('mailto:') ||
          url.startsWith('ms-settings:')
        ) {
          shell.openExternal(url);
          return true;
        }
      } catch (_) {}
      return false;
    });

    function runRegAsync(args) {
      return new Promise((resolve) => {
        execFile('reg.exe', args, { windowsHide: true }, (err, stdout, stderr) => {
          resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') });
        });
      });
    }

    async function queryDefaultPdfProgId() {
      const res = await runRegAsync([
        'query',
        'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.pdf\\UserChoice',
        '/v',
        'ProgId',
      ]);
      if (!res.ok) return '';
      const m = res.stdout.match(/ProgId\s+REG_SZ\s+([^\r\n]+)/i);
      return m ? m[1].trim() : '';
    }

    ipcMain.handle('folio:checkDefaultPdfApp', async () => {
      if (process.platform !== 'win32') {
        return JSON.stringify({ isDefault: false, currentProgId: '' });
      }
      const progId = await queryDefaultPdfProgId();
      const isDefault = progId.toLowerCase().includes('folio');
      return JSON.stringify({ isDefault, currentProgId: progId });
    });

    ipcMain.handle('folio:setDefaultPdfApp', async () => {
      if (process.platform !== 'win32') {
        return JSON.stringify({ ok: false, isDefault: false, openedSettings: false });
      }
      try {
        const unpackedIco = path.join(
          __dirname.replace(/app\.asar$/i, 'app.asar.unpacked'),
          'icon.ico',
        );
        const ico = fs.existsSync(unpackedIco)
          ? unpackedIco
          : (fs.existsSync(path.join(__dirname, 'icon.ico'))
              ? path.join(__dirname, 'icon.ico')
              : `${process.execPath},0`);
        const openCmd = `"${process.execPath}" "%1"`;
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\Folio.PDF', '/ve', '/d', 'Folio PDF Document', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\Folio.PDF', '/v', 'FriendlyTypeName', '/d', 'Folio PDF Document', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\Folio.PDF\\DefaultIcon', '/ve', '/d', ico, '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\Folio.PDF\\shell\\open', '/v', 'FriendlyAppName', '/d', 'Folio', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\Folio.PDF\\shell\\open\\command', '/ve', '/d', openCmd, '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Classes\\.pdf\\OpenWithProgids', '/v', 'Folio.PDF', '/t', 'REG_SZ', '/d', '', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Folio\\Capabilities', '/v', 'ApplicationName', '/d', 'Folio', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Folio\\Capabilities', '/v', 'ApplicationDescription', '/d', 'Folio Offline PDF Reader, Editor & Workbench', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\Folio\\Capabilities\\FileAssociations', '/v', '.pdf', '/d', 'Folio.PDF', '/f']);
        await runRegAsync(['add', 'HKCU\\Software\\RegisteredApplications', '/v', 'Folio', '/d', 'Software\\Folio\\Capabilities', '/f']);
        execFile('ie4uinit.exe', ['-show'], { windowsHide: true }, () => {});

        const current = await queryDefaultPdfProgId();
        const alreadyDefault = current.toLowerCase().includes('folio');
        if (!alreadyDefault) {
          await shell.openExternal('ms-settings:defaultapps');
        }
        return JSON.stringify({
          ok: true,
          isDefault: alreadyDefault,
          openedSettings: !alreadyDefault,
          currentProgId: current,
        });
      } catch (_) {
        return JSON.stringify({ ok: false, isDefault: false, openedSettings: false });
      }
    });

    ipcMain.handle('folio:sendResendEmail', (_event, apiKey, payloadJson) => {
      return new Promise((resolve) => {
        try {
          const cleanKey = String(apiKey || '').trim();
          const body = String(payloadJson || '{}');
          if (!cleanKey) {
            resolve(false);
            return;
          }
          const req = https.request(
            {
              hostname: 'api.resend.com',
              port: 443,
              path: '/emails',
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${cleanKey}`,
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(body, 'utf8'),
                'User-Agent': 'Folio/2.1.0',
              },
              timeout: 12000,
            },
            (res) => {
              res.resume();
              resolve(res.statusCode >= 200 && res.statusCode < 400);
            },
          );
          req.on('timeout', () => {
            req.destroy();
            resolve(false);
          });
          req.on('error', () => resolve(false));
          req.write(body, 'utf8');
          req.end();
        } catch (_) {
          resolve(false);
        }
      });
    });

    ipcMain.on('folio:showReadyNotification', (_event, payload) => {
      if (!Notification.isSupported()) return;
      const safe = payload && typeof payload === 'object' ? payload : {};
      const filename = String(safe.filename || 'document.pdf');
      const id = String(safe.id || '');
      const title = String(safe.title || 'Folio');
      const body = String(safe.body || `File has been downloaded · ${filename}`);
      const filePath = safe.filePath ? String(safe.filePath) : '';
      const iconPath = resolveFolioIconPath();
      const notif = new Notification({
        title,
        body,
        icon: iconPath ? nativeImage.createFromPath(iconPath) : undefined,
        silent: false,
      });
      activeNotifications.add(notif);
      notif.on('click', () => {
        if (filePath && fs.existsSync(filePath)) {
          shell.openPath(filePath);
          return;
        }
        if (mainWindow && !mainWindow.isDestroyed()) {
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
          mainWindow.webContents.send('folio:notificationClicked', id);
        }
      });
      notif.on('close', () => {
        activeNotifications.delete(notif);
      });
      notif.show();
    });

    session.defaultSession.on('will-download', (_event, item) => {
      const downloadsDir = app.getPath('downloads');
      const targetPath = uniqueDownloadPath(
        downloadsDir,
        item.getFilename() || 'folio_output.pdf',
      );
      item.setSavePath(targetPath);
    });

    createWindow();
  });

  app.on('before-quit', () => {
    folioDropController.stop();
    if (localAppServer) {
      try {
        localAppServer.close();
      } catch (_) {}
      localAppServer = null;
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}
