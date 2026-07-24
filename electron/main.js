// electron/main.js — Electron entry point for TeacherHub desktop app.
import { app, BrowserWindow, Menu, Tray, ipcMain, shell, nativeImage } from 'electron';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import net from 'node:net';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isWindows = process.platform === 'win32';
const isDev = process.argv.includes('--dev');

let mainWindow;
let serverProcess;
let tray;
let SERVER_PORT = 3000;
let SERVER_URL = `http://localhost:${SERVER_PORT}`;

// Keep the app's data in the OS's per-user app-data folder so it survives
// reinstalls and isn't buried inside the (read-only) installed program files.
const DATA_DIR = path.join(app.getPath('userData'), 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// Find a free port so a second copy (or a stray process) doesn't collide.
function findFreePort(start) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(findFreePort(start + 1)));
    srv.once('listening', () => { const { port } = srv.address(); srv.close(() => resolve(port)); });
    srv.listen(start, '127.0.0.1');
  });
}

// ---- Windows autostart (uses Electron's built-in API — no winreg) -----------
function setupAutostart() {
  try {
    app.setLoginItemSettings({ openAtLogin: true, path: process.execPath });
  } catch (e) {
    console.log('Autostart not set:', e.message);
  }
}

// ---- Start the Node server, running Electron's own binary as Node -----------
// ELECTRON_RUN_AS_NODE makes process.execPath behave like plain `node`, so end
// users don't need Node installed and it can read files unpacked from the asar.
function startServer() {
  return new Promise(async (resolve, reject) => {
    SERVER_PORT = await findFreePort(3000);
    SERVER_URL = `http://localhost:${SERVER_PORT}`;

    const appRoot = path.join(__dirname, '..');
    // When packaged, unpacked files live in app.asar.unpacked.
    let serverScript = path.join(appRoot, 'server.js');
    if (serverScript.includes('app.asar') && !fs.existsSync(serverScript)) {
      serverScript = serverScript.replace('app.asar', 'app.asar.unpacked');
    }

    serverProcess = spawn(process.execPath, ['--no-warnings', serverScript], {
      cwd: appRoot,
      stdio: isDev ? 'inherit' : 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        PORT: String(SERVER_PORT),
        DATA_DIR,
      },
    });

    serverProcess.on('error', reject);
    serverProcess.on('exit', (code) => { if (code && !app.quitting) console.error('Server exited with code', code); });

    // Poll until the server answers.
    let attempts = 0;
    const timer = setInterval(() => {
      fetch(SERVER_URL)
        .then(() => { clearInterval(timer); console.log(`✓ Server running at ${SERVER_URL}`); resolve(); })
        .catch(() => { if (++attempts > 50) { clearInterval(timer); reject(new Error('Server failed to start')); } });
    }, 200);
  });
}

// ---- Main window ------------------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400, height: 900, minWidth: 800, minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
    icon: iconPath('icon.png'),
  });

  mainWindow.loadURL(SERVER_URL);
  if (isDev) mainWindow.webContents.openDevTools();

  mainWindow.on('closed', () => { mainWindow = null; });
  // Closing hides to tray instead of quitting (unless we're really quitting).
  mainWindow.on('close', (event) => {
    if (app.quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
}

function iconPath(name) {
  const candidates = [
    path.join(__dirname, 'assets', name),
    path.join(__dirname, '..', 'assets', name),
    path.join(__dirname, '..', 'public', 'favicon.ico'),
  ];
  return candidates.find(p => fs.existsSync(p)) || undefined;
}

// ---- Tray -------------------------------------------------------------------
function createTray() {
  const p = iconPath('tray-icon.png') || iconPath('icon.png');
  try {
    tray = new Tray(p ? nativeImage.createFromPath(p) : nativeImage.createEmpty());
  } catch {
    return; // no icon available — skip the tray rather than crash
  }
  const menu = Menu.buildFromTemplate([
    { label: 'Show TeacherHub', click: () => { mainWindow ? mainWindow.show() : createWindow(); } },
    { label: 'Open in Browser', click: () => shell.openExternal(SERVER_URL) },
    { type: 'separator' },
    { label: 'Quit TeacherHub', click: () => { app.quitting = true; app.quit(); } },
  ]);
  tray.setToolTip('TeacherHub');
  tray.setContextMenu(menu);
  tray.on('double-click', () => { mainWindow ? mainWindow.show() : createWindow(); });
}

// ---- Single instance --------------------------------------------------------
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (mainWindow) { mainWindow.show(); mainWindow.focus(); } });

  app.on('ready', async () => {
    try {
      await startServer();
      createWindow();
      createTray();
      if (!isDev) setupAutostart();
    } catch (err) {
      console.error('Failed to start TeacherHub:', err.message);
      app.quit();
    }
  });
}

app.on('activate', () => { mainWindow ? mainWindow.show() : createWindow(); });

app.on('before-quit', () => {
  app.quitting = true;
  if (serverProcess && !serverProcess.killed) {
    try {
      if (isWindows) spawn('taskkill', ['/pid', String(serverProcess.pid), '/f', '/t']);
      else serverProcess.kill();
    } catch { /* already gone */ }
  }
});

app.on('window-all-closed', () => {
  // With the tray we keep running; only quit on non-macOS if tray failed.
  if (process.platform !== 'darwin' && !tray) app.quit();
});

ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('app-quit', () => { app.quitting = true; app.quit(); });
