const shadeEl = document.getElementById('shade');
const shadeTop = document.getElementById('shade-top');
const shadeLeft = document.getElementById('shade-left');
const shadeRight = document.getElementById('shade-right');
const shadeBottom = document.getElementById('shade-bottom');
const selectionEl = document.getElementById('selection');
const sizeLabel = document.getElementById('size-label');
const modeButtons = [...document.querySelectorAll('.mode')];

let mode = 'rectangle';
let isDragging = false;
let dragButton = 0;
let start = { x: 0, y: 0 };
let current = { x: 0, y: 0 };
let virtual = { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight };

function hideShade() {
  shadeEl.hidden = true;
}

function drawShadeWithCutout(rect) {
  if (!rect || rect.width < 1 || rect.height < 1) {
    hideShade();
    return;
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;

  shadeEl.hidden = false;
  shadeTop.style.cssText = `top:0;left:0;width:${vw}px;height:${rect.y}px;`;
  shadeLeft.style.cssText = `top:${rect.y}px;left:0;width:${rect.x}px;height:${rect.height}px;`;
  shadeRight.style.cssText = `top:${rect.y}px;left:${rect.x + rect.width}px;width:${vw - rect.x - rect.width}px;height:${rect.height}px;`;
  shadeBottom.style.cssText = `top:${rect.y + rect.height}px;left:0;width:${vw}px;height:${vh - rect.y - rect.height}px;`;
}

function setMode(nextMode) {
  mode = nextMode;
  modeButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.mode === mode);
  });
}

document.querySelector('.mode-bar').addEventListener('mousedown', (event) => {
  event.stopPropagation();
});

modeButtons.forEach((btn) => {
  btn.addEventListener('click', async (event) => {
    event.stopPropagation();
    setMode(btn.dataset.mode);
    if (mode === 'fullscreen') {
      await captureFullscreen();
    } else {
      hideSelection();
    }
  });
});

document.addEventListener('keydown', async (event) => {
  if (event.key === 'Escape') {
    await window.snapx.cancelCapture();
    return;
  }

  const key = event.key.toLowerCase();
  if (key === 'r') setMode('rectangle');
  if (key === 'f') {
    setMode('fullscreen');
    await captureFullscreen();
  }
});

document.addEventListener('contextmenu', (event) => {
  event.preventDefault();
});

document.addEventListener('mousedown', (event) => {
  if (mode === 'fullscreen') return;
  if (event.button !== 0 && event.button !== 2) return;
  isDragging = true;
  dragButton = event.button;
  start = { x: event.clientX, y: event.clientY };
  current = start;
  updateSelection();
});

document.addEventListener('mousemove', (event) => {
  if (!isDragging) return;
  current = { x: event.clientX, y: event.clientY };
  updateSelection();
});

document.addEventListener('mouseup', async () => {
  if (!isDragging) return;
  isDragging = false;
  const rect = getSelectionRect();
  const quickCopy = dragButton === 2;
  dragButton = 0;

  if (rect.width < 8 || rect.height < 8) {
    hideSelection();
    return;
  }

  await window.snapx.captureSelection({
    mode,
    quickCopy,
    x: rect.x + virtual.x,
    y: rect.y + virtual.y,
    width: rect.width,
    height: rect.height,
  });
});

async function captureFullscreen() {
  await window.snapx.captureSelection({
    mode: 'fullscreen',
    x: virtual.x,
    y: virtual.y,
    width: virtual.width,
    height: virtual.height,
  });
}

function getSelectionRect() {
  const width = Math.abs(current.x - start.x);
  const height = Math.abs(current.y - start.y);
  const x = Math.min(start.x, current.x);
  const y = Math.min(start.y, current.y);

  return {
    x: Math.round(x),
    y: Math.round(y),
    width: Math.round(width),
    height: Math.round(height),
  };
}

function hideSelection() {
  selectionEl.style.display = 'none';
  hideShade();
}

function updateSelection() {
  const rect = getSelectionRect();
  selectionEl.style.display = 'block';
  selectionEl.style.left = `${rect.x}px`;
  selectionEl.style.top = `${rect.y}px`;
  selectionEl.style.width = `${rect.width}px`;
  selectionEl.style.height = `${rect.height}px`;
  sizeLabel.textContent = `${rect.width} × ${rect.height}`;
  drawShadeWithCutout(rect);
}

window.snapx.onInitOverlay((payload) => {
  virtual = payload.virtual;
  const initialMode = payload.defaultMode === 'square' ? 'rectangle' : (payload.defaultMode || 'rectangle');
  setMode(initialMode);
  hideShade();
  if (payload.defaultMode === 'fullscreen') {
    captureFullscreen();
  }
});
