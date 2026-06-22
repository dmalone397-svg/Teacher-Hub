// electron/main.js — Electron entry point for TeacherHub desktop app
import { app, BrowserWindow, Menu, Tray, ipcMain } from 'electron';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isWindows = process.platform === 'win32';
const isDev = process.argv.includes('--dev');

let mainWindow;
let serverProcess;
let tray;
const SERVER_PORT = 3000;
const SERVER_URL = `http://localhost:${SERVER_PORT}`;

// ---- Windows autostart setup ------------------------------------------------
function setupAutostart() {
  if (!isWindows) return;
  try {
    const Registry = require('winreg');
    const regKey = new Registry({
      hive: Registry.HKCU,
      key: '\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'
    });
    const exePath = process.execPath;
    regKey.set('TeacherHub', Registry.REG_SZ, exePath, (err) => {
      if (err) console.log('Autostart registration skipped (dev mode)');
      else console.log('✓ TeacherHub set to autostart on Windows login');
    });
  } catch (e) {
    // winreg module not available (normal) — skip autostart
  }
}

// ---- Start the Node.js Express server ----------------------------------------
function startServer() {
  return new Promise((resolve, reject) => {
    const appRoot = path.join(__dirname, '..');
    const serverScript = path.join(appRoot, 'server.js');
    
    // Spawn the server process (hidden on Windows)
    serverProcess = spawn('node', ['--no-warnings', serverScript], {
      cwd: appRoot,
      stdio: isDev ? 'inherit' : 'ignore', // show logs in dev, hide in production
      detached: isWindows, // Allow process to exist independently on Windows
      windowsHide: true, // Hide console window on Windows
    });

    serverProcess.on('error', (err) => {
      console.error('Failed to start server:', err);
      reject(err);
    });

    // Give server time to start, then check if it's responding
    let attempts = 0;
    const checkServer = setInterval(() => {
      fetch(SERVER_URL)
        .then(() => {
          clearInterval(checkServer);
          console.log(`✓ Server running at ${SERVER_URL}`);
          resolve();
        })
        .catch(() => {
          attempts++;
          if (attempts > 30) { // 30 * 200ms = 6 seconds timeout
            clearInterval(checkServer);
            reject(new Error('Server failed to start'));
          }
        });
    }, 200);
  });
}

// ---- Create the main window --------------------------------------------------
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 800,
    minHeight: 600,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      enableRemoteModule: false,
    },
    icon: path.join(__dirname, 'assets', 'icon.png'), // falls back to default if not found
  });

  mainWindow.loadURL(SERVER_URL);

  if (isDev) mainWindow.webDevTools.openDevTools();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Prevent window from closing the app, just hide it
  mainWindow.on('close', (event) => {
    if (app.quitting) return;
    event.preventDefault();
    mainWindow.hide();
  });
}

// ---- System tray icon -------------------------------------------------------
function createTray() {
  const iconPath = path.join(__dirname, 'assets', 'tray-icon.png');
  const trayIconExists = fs.existsSync(iconPath);
  
  tray = new Tray(trayIconExists ? iconPath : path.join(__dirname, '..', 'public', 'favicon.ico'));
  
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show',
      click: () => {
        if (mainWindow) { mainWindow.show(); } else { createWindow(); }
      },
    },
    {
      label: 'Open in Browser',
      click: () => {
        require('electron').shell.openExternal(SERVER_URL);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit TeacherHub',
      click: () => {
        app.quitting = true;
        app.quit();
      },
    },
  ]);

  tray.setToolTip('TeacherHub');
  tray.setContextMenu(contextMenu);
  
  tray.on('double-click', () => {
    if (mainWindow) { mainWindow.show(); } else { createWindow(); }
  });
}

// ---- App lifecycle ----------------------------------------------------------
app.on('ready', async () => {
  try {
    await startServer();
    createWindow();
    createTray();
    if (!isDev) setupAutostart(); // Only on production builds
  } catch (err) {
    console.error('Failed to start TeacherHub:', err.message);
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) { createWindow(); } else { mainWindow.show(); }
});

app.on('before-quit', () => {
  app.quitting = true;
  if (serverProcess) {
    process.kill(-serverProcess.pid); // Kill process group on Unix, just the process on Windows
  }
});

app.on('window-all-closed', () => {
  // On macOS, apps stay active until the user quits explicitly
  if (process.platform !== 'darwin') { app.quit(); }
});

// ---- IPC handlers (optional) ------------------------------------------------
ipcMain.handle('app-version', () => app.getVersion());
ipcMain.handle('app-quit', () => { app.quit(); });
