const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapx', {
  getSettings: () => ipcRenderer.invoke('get-settings'),
  getPlatform: () => ipcRenderer.invoke('get-platform'),
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  startCapture: () => ipcRenderer.invoke('start-capture'),
  cancelCapture: () => ipcRenderer.invoke('cancel-capture'),
  captureSelection: (selection) => ipcRenderer.invoke('capture-selection', selection),
  copyImageDataUrl: (dataUrl) => ipcRenderer.invoke('copy-image-data-url', dataUrl),
  saveImageDataUrl: (dataUrl) => ipcRenderer.invoke('save-image-data-url', dataUrl),
  openSettings: () => ipcRenderer.invoke('open-settings'),
  hideTaskbarWindow: () => ipcRenderer.invoke('hide-taskbar-window'),
  quitApp: () => ipcRenderer.invoke('quit-app'),
  onLoadImage: (cb) => {
    const handler = (_event, dataUrl) => cb(dataUrl);
    ipcRenderer.on('load-image', handler);
    return () => ipcRenderer.removeListener('load-image', handler);
  },
  onInitOverlay: (cb) => {
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('init-overlay', handler);
    return () => ipcRenderer.removeListener('init-overlay', handler);
  },
});
