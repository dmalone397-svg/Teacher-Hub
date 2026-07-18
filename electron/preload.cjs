// electron/preload.cjs — IPC bridge between renderer and main process.
// Preload runs in a CommonJS sandbox, so this uses require(), not import.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getVersion: () => ipcRenderer.invoke('app-version'),
  quit: () => ipcRenderer.invoke('app-quit'),
});
