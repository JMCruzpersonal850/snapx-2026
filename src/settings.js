const shortcut = document.getElementById('shortcut');
const mode = document.getElementById('defaultMode');
const copy = document.getElementById('copyToClipboard');
const edit = document.getElementById('openEditorAfterCapture');
const launchAtStartup = document.getElementById('launchAtStartup');
const showInTaskbar = document.getElementById('showInTaskbar');
const status = document.getElementById('status');
const shortcutHint = document.getElementById('shortcutHint');
const startupLabel = document.getElementById('startupLabel');
const dockLabel = document.getElementById('dockLabel');
const platformNote = document.getElementById('platformNote');
const macPermissionNote = document.getElementById('macPermissionNote');

const WINDOWS_SHORTCUTS = [
  { value: 'Shift+X', label: 'Shift + X' },
  { value: 'Control+Shift+X', label: 'Ctrl + Shift + X' },
  { value: 'Control+Shift+S', label: 'Ctrl + Shift + S' },
  { value: 'Alt+Shift+S', label: 'Alt + Shift + S' },
  { value: 'PrintScreen', label: 'Print Screen' },
];

const MAC_SHORTCUTS = [
  { value: 'Shift+Command+X', label: 'Shift + Cmd + X' },
  { value: 'Command+Shift+S', label: 'Cmd + Shift + S' },
  { value: 'Shift+X', label: 'Shift + X' },
  { value: 'Command+Shift+4', label: 'Cmd + Shift + 4' },
  { value: 'Alt+Shift+S', label: 'Option + Shift + S' },
];

function formatShortcut(value, isMac) {
  return value
    .replace(/CommandOrControl/g, isMac ? 'Cmd' : 'Ctrl')
    .replace(/Command/g, 'Cmd')
    .replace(/Control/g, 'Ctrl')
    .replace(/\+/g, ' + ');
}

function populateShortcuts(isMac, currentValue) {
  const options = isMac ? MAC_SHORTCUTS : WINDOWS_SHORTCUTS;
  shortcut.innerHTML = '';
  options.forEach((entry) => {
    const option = document.createElement('option');
    option.value = entry.value;
    option.textContent = entry.label;
    shortcut.appendChild(option);
  });

  if (currentValue && !options.some((entry) => entry.value === currentValue)) {
    const custom = document.createElement('option');
    custom.value = currentValue;
    custom.textContent = formatShortcut(currentValue, isMac);
    shortcut.appendChild(custom);
  }

  shortcut.value = currentValue;
}

function showStatus(text) {
  status.textContent = text;
  status.classList.add('visible');
  setTimeout(() => status.classList.remove('visible'), 1800);
}

function applyPlatformUi(platform) {
  if (platform.isMac) {
    startupLabel.textContent = 'Start SnapX when you log in';
    dockLabel.textContent = 'Keep SnapX icon in the Dock';
    platformNote.textContent =
      'On Mac, SnapX lives in the menu bar (top right). Click the icon for Settings, or use the Capture menu.';
    macPermissionNote.hidden = false;
    document.title = 'SnapX 2026 Settings';
  } else {
    startupLabel.textContent = 'Start SnapX when Windows starts';
    dockLabel.textContent = 'Show SnapX icon in the taskbar';
    platformNote.textContent =
      'SnapX runs in the system tray. Enable taskbar or startup above to keep it available after reboot.';
    macPermissionNote.hidden = true;
  }
}

Promise.all([window.snapx.getSettings(), window.snapx.getPlatform()]).then(([settings, platform]) => {
  populateShortcuts(platform.isMac, settings.shortcut);
  applyPlatformUi(platform);
  mode.value = settings.defaultMode;
  copy.checked = settings.copyToClipboard;
  edit.checked = settings.openEditorAfterCapture;
  launchAtStartup.checked = settings.launchAtStartup;
  showInTaskbar.checked = settings.showInTaskbar;
  shortcutHint.textContent = `Global shortcut: ${formatShortcut(settings.shortcut, platform.isMac)}`;
});

async function save() {
  const platform = await window.snapx.getPlatform();
  const updated = await window.snapx.updateSettings({
    shortcut: shortcut.value,
    defaultMode: mode.value,
    copyToClipboard: copy.checked,
    openEditorAfterCapture: edit.checked,
    launchAtStartup: launchAtStartup.checked,
    showInTaskbar: showInTaskbar.checked,
  });

  shortcutHint.textContent = `Global shortcut: ${formatShortcut(updated.shortcut, platform.isMac)}`;
  showStatus('Settings saved');
}

shortcut.addEventListener('change', save);
mode.addEventListener('change', save);
copy.addEventListener('change', save);
edit.addEventListener('change', save);
launchAtStartup.addEventListener('change', save);
showInTaskbar.addEventListener('change', save);

document.getElementById('capture').addEventListener('click', () => window.snapx.startCapture());
