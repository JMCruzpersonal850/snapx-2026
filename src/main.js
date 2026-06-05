const {
  app,
  BrowserWindow,
  globalShortcut,
  ipcMain,
  screen,
  clipboard,
  nativeImage,
  dialog,
  Tray,
  Menu,
  nativeTheme,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { loadSettings, saveSettings } = require('./store');
const { captureVirtualDesktop, cropImage, getVirtualBounds } = require('./capture');

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

let overlayWindow = null;
let editorWindow = null;
let settingsWindow = null;
let taskbarWindow = null;
let tray = null;
let settings = null;
let isCapturing = false;
let isQuitting = false;

const assetPath = (...parts) => path.join(__dirname, 'assets', ...parts);
const isMac = process.platform === 'darwin';
const isWindows = process.platform === 'win32';

function formatShortcutLabel(shortcut) {
  if (!shortcut) return '';
  return shortcut
    .replace(/CommandOrControl/g, isMac ? 'Cmd' : 'Ctrl')
    .replace(/Command/g, 'Cmd')
    .replace(/Control/g, isMac ? 'Ctrl' : 'Ctrl')
    .replace(/\+/g, ' + ');
}

function hasVisibleWindow() {
  return Boolean(
    (settingsWindow && settingsWindow.isVisible()) ||
    (editorWindow && editorWindow.isVisible()) ||
    (taskbarWindow && taskbarWindow.isVisible()) ||
    overlayWindow,
  );
}

function syncDockVisibility() {
  if (!isMac || !app.dock) return;
  if (settings.showInTaskbar || hasVisibleWindow()) {
    app.dock.show();
  } else {
    app.dock.hide();
  }
}

function bindWindowDockEvents(win) {
  if (!win || !isMac) return;
  win.on('show', syncDockVisibility);
  win.on('hide', syncDockVisibility);
  win.on('closed', syncDockVisibility);
}

function getTrayIcon() {
  const isMac = process.platform === 'darwin';
  const iconName = isMac ? 'tray-iconTemplate.png' : 'tray-icon.png';
  const iconFile = assetPath(iconName);
  const fallback = assetPath('tray-icon.png');

  if (fs.existsSync(iconFile)) {
    const image = nativeImage.createFromPath(iconFile);
    if (isMac) image.setTemplateImage(true);
    return image;
  }
  if (fs.existsSync(fallback)) {
    return nativeImage.createFromPath(fallback);
  }
  return nativeImage.createEmpty();
}

function registerShortcut() {
  globalShortcut.unregisterAll();
  if (!settings.shortcut) return false;

  const registered = globalShortcut.register(settings.shortcut, () => {
    startCapture();
  });

  return registered;
}

function createOverlayWindow() {
  if (overlayWindow) {
    overlayWindow.focus();
    return;
  }

  const displays = screen.getAllDisplays();
  const virtual = getVirtualBounds(displays);

  overlayWindow = new BrowserWindow({
    x: virtual.x,
    y: virtual.y,
    width: virtual.width,
    height: virtual.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    movable: false,
    focusable: true,
    roundedCorners: false,
    thickFrame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.loadFile(path.join(__dirname, 'overlay.html'));

  overlayWindow.webContents.once('did-finish-load', () => {
    overlayWindow.webContents.send('init-overlay', {
      defaultMode: settings.defaultMode,
      virtual,
      displays: displays.map((display) => ({
        id: display.id,
        bounds: display.bounds,
        scaleFactor: display.scaleFactor,
      })),
    });
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    syncDockVisibility();
  });
  bindWindowDockEvents(overlayWindow);
  syncDockVisibility();
}

function createSettingsWindow() {
  if (settingsWindow) {
    if (settingsWindow.isMinimized()) settingsWindow.restore();
    settingsWindow.focus();
    return;
  }

  settingsWindow = new BrowserWindow({
    width: 480,
    height: 620,
    minWidth: 420,
    minHeight: 520,
    title: 'SnapX 2026 Settings',
    backgroundColor: '#202020',
    autoHideMenuBar: true,
    roundedCorners: true,
    icon: assetPath('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  settingsWindow.loadFile(path.join(__dirname, 'settings.html'));
  settingsWindow.on('closed', () => {
    settingsWindow = null;
    syncDockVisibility();
  });
  bindWindowDockEvents(settingsWindow);
  syncDockVisibility();
}

function createEditorWindow(dataUrl) {
  if (editorWindow) editorWindow.close();

  editorWindow = new BrowserWindow({
    width: 1180,
    height: 780,
    minWidth: 720,
    minHeight: 480,
    title: 'SnapX 2026 — Annotate',
    backgroundColor: '#202020',
    autoHideMenuBar: true,
    roundedCorners: true,
    icon: assetPath('icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  editorWindow.loadFile(path.join(__dirname, 'editor.html'));
  editorWindow.webContents.once('did-finish-load', () => {
    editorWindow.webContents.send('load-image', dataUrl);
  });

  editorWindow.on('closed', () => {
    editorWindow = null;
    syncDockVisibility();
  });
  bindWindowDockEvents(editorWindow);
  syncDockVisibility();
}

function createTaskbarWindow() {
  if (taskbarWindow) return;

  taskbarWindow = new BrowserWindow({
    width: 360,
    height: 280,
    minWidth: 320,
    minHeight: 260,
    title: 'SnapX 2026',
    backgroundColor: '#202020',
    autoHideMenuBar: true,
    roundedCorners: true,
    icon: assetPath('icon.png'),
    skipTaskbar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  taskbarWindow.loadFile(path.join(__dirname, 'taskbar.html'));

  taskbarWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      taskbarWindow.hide();
    }
  });

  taskbarWindow.on('closed', () => {
    taskbarWindow = null;
  });
}

function syncTaskbarWindow() {
  if (process.platform !== 'win32') return;

  if (!settings.showInTaskbar) {
    if (taskbarWindow) {
      taskbarWindow.destroy();
      taskbarWindow = null;
    }
    return;
  }

  createTaskbarWindow();
  if (taskbarWindow) {
    taskbarWindow.show();
    taskbarWindow.focus();
  }
}

function showTaskbarWindow() {
  if (process.platform !== 'win32') {
    createSettingsWindow();
    return;
  }

  if (!settings.showInTaskbar) {
    createSettingsWindow();
    return;
  }

  createTaskbarWindow();
  if (taskbarWindow) {
    taskbarWindow.show();
    taskbarWindow.focus();
  }
}

function applyLaunchAtStartup() {
  app.setLoginItemSettings({
    openAtLogin: Boolean(settings.launchAtStartup),
    openAsHidden: true,
    path: process.execPath,
    args: ['--background'],
  });
}

function setupMacMenus() {
  if (!isMac) return;

  const template = [
    {
      label: app.name,
      submenu: [
        {
          label: 'Capture Screenshot',
          accelerator: settings.shortcut,
          click: () => startCapture(),
        },
        {
          label: 'Settings…',
          accelerator: 'Command+,',
          click: () => createSettingsWindow(),
        },
        { type: 'separator' },
        { role: 'hide', label: 'Hide SnapX' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit', label: 'Quit SnapX' },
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
      label: 'Capture',
      submenu: [
        {
          label: 'Take Screenshot',
          accelerator: settings.shortcut,
          click: () => startCapture(),
        },
      ],
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { type: 'separator' }, { role: 'front' }],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createTray() {
  tray = new Tray(getTrayIcon());
  tray.setToolTip(`SnapX 2026 — ${formatShortcutLabel(settings.shortcut)} to capture`);
  if (isMac) {
    tray.on('click', () => createSettingsWindow());
  } else {
    tray.on('click', () => showTaskbarWindow());
  }
  tray.on('double-click', () => startCapture());
  updateTrayMenu();
}

function updateTrayMenu() {
  const menu = Menu.buildFromTemplate([
    {
      label: 'Capture Screenshot',
      accelerator: settings.shortcut,
      click: () => startCapture(),
    },
    { type: 'separator' },
    {
      label: isMac ? 'Settings…' : 'Open SnapX',
      click: () => (isMac ? createSettingsWindow() : showTaskbarWindow()),
    },
    ...(isMac
      ? []
      : [{
          label: 'Settings',
          click: () => createSettingsWindow(),
        }]),
    { type: 'separator' },
    {
      label: 'Quit SnapX',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function startCapture() {
  if (isCapturing) return;
  createOverlayWindow();
}

async function captureAndProcess(selection) {
  if (isCapturing) return { ok: false, reason: 'busy' };
  isCapturing = true;

  try {
    if (overlayWindow) overlayWindow.hide();
    await new Promise((resolve) => setTimeout(resolve, 150));

    const { image, virtual, scale } = await captureVirtualDesktop();
    const cropped = cropImage(image, selection, virtual, scale);

    const quickCopy = Boolean(selection.quickCopy);
    const shouldCopy = quickCopy || settings.copyToClipboard;
    const openEditor = !quickCopy && settings.openEditorAfterCapture;

    if (shouldCopy) {
      clipboard.writeImage(cropped);
    }

    const dataUrl = cropped.toDataURL();

    if (overlayWindow) {
      overlayWindow.close();
      overlayWindow = null;
    }

    if (openEditor) {
      createEditorWindow(dataUrl);
    } else if (shouldCopy && isWindows && tray?.displayBalloon) {
      tray.displayBalloon({
        title: 'SnapX 2026',
        content: 'Screenshot copied to clipboard.',
        iconType: 'info',
      });
    }

    return { ok: true, dataUrl };
  } catch (error) {
    if (overlayWindow) overlayWindow.show();
    dialog.showErrorBox('Capture failed', error.message || 'Unable to capture the screen.');
    return { ok: false, reason: error.message };
  } finally {
    isCapturing = false;
  }
}

function applySettings(patch) {
  const shortcutChanged = patch.shortcut && patch.shortcut !== settings.shortcut;
  Object.assign(settings, patch || {});
  saveSettings(app.getPath('userData'), settings);

  if (shortcutChanged) {
    const registered = registerShortcut();
    if (!registered) {
      dialog.showErrorBox(
        'Shortcut unavailable',
        `Could not register "${settings.shortcut}". Another app may be using it.`,
      );
    }
  }

  applyLaunchAtStartup();
  syncTaskbarWindow();
  syncDockVisibility();
  setupMacMenus();
  updateTrayMenu();
  if (tray) {
    tray.setToolTip(`SnapX 2026 — ${formatShortcutLabel(settings.shortcut)} to capture`);
  }

  return settings;
}

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark';
  settings = loadSettings(app.getPath('userData'));

  if (!registerShortcut()) {
    dialog.showErrorBox(
      'SnapX shortcut issue',
      `Could not register ${settings.shortcut}. Open Settings to choose another shortcut.`,
    );
  }

  applyLaunchAtStartup();
  setupMacMenus();
  createTray();
  syncTaskbarWindow();
  syncDockVisibility();

  if (isMac) {
    app.dock.setIcon(assetPath('icon.png'));
  }
});

app.on('second-instance', () => {
  createSettingsWindow();
});

app.on('window-all-closed', (event) => {
  event.preventDefault();
});

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

ipcMain.handle('get-settings', () => settings);
ipcMain.handle('get-platform', () => ({
  isMac,
  isWindows,
  platform: process.platform,
}));
ipcMain.handle('get-overlay-init', () => ({
  defaultMode: settings.defaultMode,
  virtual: getVirtualBounds(screen.getAllDisplays()),
}));
ipcMain.handle('open-settings', () => createSettingsWindow());
ipcMain.handle('start-capture', () => {
  startCapture();
});
ipcMain.handle('cancel-capture', () => {
  if (overlayWindow) overlayWindow.close();
});
ipcMain.handle('capture-selection', async (_event, selection) => captureAndProcess(selection));
ipcMain.handle('copy-image-data-url', async (_event, dataUrl) => {
  clipboard.writeImage(nativeImage.createFromDataURL(dataUrl));
  return { ok: true };
});
ipcMain.handle('save-image-data-url', async (_event, dataUrl) => {
  const result = await dialog.showSaveDialog({
    title: 'Save screenshot',
    defaultPath: `SnapX-${Date.now()}.png`,
    filters: [{ name: 'PNG Image', extensions: ['png'] }],
  });

  if (result.canceled || !result.filePath) return { ok: false, canceled: true };

  const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
  fs.writeFileSync(result.filePath, Buffer.from(base64, 'base64'));
  return { ok: true, path: result.filePath };
});
ipcMain.handle('update-settings', (_event, patch) => applySettings(patch));
ipcMain.handle('hide-taskbar-window', () => {
  if (taskbarWindow) taskbarWindow.hide();
});
ipcMain.handle('quit-app', () => {
  isQuitting = true;
  app.quit();
});
