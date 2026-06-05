const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  shortcut: process.platform === 'darwin' ? 'Shift+Command+X' : 'Shift+X',
  defaultMode: 'rectangle',
  openEditorAfterCapture: true,
  copyToClipboard: true,
  launchAtStartup: false,
  showInTaskbar: true,
};

function getSettingsPath(userDataPath) {
  return path.join(userDataPath, 'settings.json');
}

function loadSettings(userDataPath) {
  const filePath = getSettingsPath(userDataPath);
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (parsed.defaultMode === 'square') parsed.defaultMode = 'rectangle';
      return { ...DEFAULTS, ...parsed };
    }
  } catch {
    // fall through to defaults
  }
  return { ...DEFAULTS };
}

function saveSettings(userDataPath, settings) {
  const filePath = getSettingsPath(userDataPath);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(settings, null, 2), 'utf8');
}

module.exports = { DEFAULTS, loadSettings, saveSettings };
