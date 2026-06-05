const canvas = document.getElementById('canvas');
const ctx = canvas.getContext('2d');
const toast = document.getElementById('toast');
const cropOverlay = document.getElementById('crop-overlay');
const cropBox = document.getElementById('crop-box');
const textInput = document.getElementById('text-input');
const textLayer = document.getElementById('text-layer');
const arrowLayer = document.getElementById('arrow-layer');

const HANDLES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
const CORNER_HANDLES = new Set(['nw', 'ne', 'sw', 'se']);

const baseImage = new Image();
let drawing = false;
let last = null;
let tool = 'pen';
let color = '#ffd60a';
let size = 5;
let history = [];
let cropStart = null;
let cropCurrent = null;
let textSession = null;
let textItems = [];
let arrowItems = [];
let textIdCounter = 0;
let arrowIdCounter = 0;
let selectedAnnotation = null;
let draggingItem = null;
let dragOffset = { x: 0, y: 0 };
let manipulatingItem = null;
let manipulateHandle = null;
let manipulateStart = null;
let manipulateMode = null;
let pendingTextDrag = null;

window.snapx.onLoadImage((dataUrl) => {
  baseImage.onload = () => {
    canvas.width = baseImage.width;
    canvas.height = baseImage.height;
    fitCanvas();
    ctx.drawImage(baseImage, 0, 0);
    saveHistory();
  };
  baseImage.src = dataUrl;
});

window.addEventListener('resize', fitCanvas);

function getDisplayScale() {
  const rect = canvas.getBoundingClientRect();
  return rect.width / canvas.width;
}

function fitCanvas() {
  const maxW = window.innerWidth - 64;
  const maxH = window.innerHeight - 120;
  const scale = Math.min(maxW / canvas.width, maxH / canvas.height, 1);
  const displayW = canvas.width * scale;
  const displayH = canvas.height * scale;
  canvas.style.width = `${displayW}px`;
  canvas.style.height = `${displayH}px`;
  textLayer.style.width = `${displayW}px`;
  textLayer.style.height = `${displayH}px`;
  arrowLayer.style.width = `${displayW}px`;
  arrowLayer.style.height = `${displayH}px`;
  cropOverlay.style.width = `${displayW}px`;
  cropOverlay.style.height = `${displayH}px`;
  repositionAllOverlays();
}

function pos(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) * (canvas.width / rect.width),
    y: (event.clientY - rect.top) * (canvas.height / rect.height),
  };
}

function displayPos(canvasPoint) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (canvasPoint.x / canvas.width) * rect.width,
    y: (canvasPoint.y / canvas.height) * rect.height,
  };
}

function clampFontSize(value) {
  return Math.max(12, Math.min(220, value));
}

function clampLineWidth(value) {
  return Math.max(2, Math.min(40, value));
}

function distance(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

function clearSelection() {
  selectedAnnotation = null;
  textItems.forEach((item) => item.el?.classList.remove('selected'));
  arrowItems.forEach((item) => item.el?.classList.remove('selected'));
}

function selectAnnotation(type, id) {
  clearSelection();
  if (id == null) return;
  selectedAnnotation = { type, id };
  const item = type === 'text'
    ? textItems.find((entry) => entry.id === id)
    : arrowItems.find((entry) => entry.id === id);
  item?.el?.classList.add('selected');
}

function getSelectedTextItem() {
  if (selectedAnnotation?.type !== 'text') return null;
  return textItems.find((item) => item.id === selectedAnnotation.id) || null;
}

function getSelectedArrowItem() {
  if (selectedAnnotation?.type !== 'arrow') return null;
  return arrowItems.find((item) => item.id === selectedAnnotation.id) || null;
}

function deleteSelectedAnnotation() {
  if (!selectedAnnotation) return false;

  if (selectedAnnotation.type === 'text') {
    const index = textItems.findIndex((item) => item.id === selectedAnnotation.id);
    if (index === -1) return false;
    textItems[index].el?.remove();
    textItems.splice(index, 1);
    clearSelection();
    saveHistory();
    return true;
  }

  if (selectedAnnotation.type === 'arrow') {
    const index = arrowItems.findIndex((item) => item.id === selectedAnnotation.id);
    if (index === -1) return false;
    arrowItems[index].el?.remove();
    arrowItems.splice(index, 1);
    clearSelection();
    saveHistory();
    return true;
  }

  return false;
}

function applyColorToSelection(nextColor) {
  if (!selectedAnnotation) return false;
  if (selectedAnnotation.type === 'text' && tool === 'text') {
    const item = getSelectedTextItem();
    if (!item) return false;
    item.color = nextColor;
    repositionTextElement(item);
    saveHistory();
    return true;
  }
  if (selectedAnnotation.type === 'arrow' && tool === 'arrow') {
    const item = getSelectedArrowItem();
    if (!item) return false;
    item.color = nextColor;
    repositionArrowElement(item);
    saveHistory();
    return true;
  }
  return false;
}

function attachHandles(wrap, onHandleMouseDown) {
  HANDLES.forEach((handleName) => {
    const handle = document.createElement('div');
    handle.className = `resize-handle handle-${handleName}`;
    handle.dataset.handle = handleName;
    handle.addEventListener('mousedown', onHandleMouseDown);
    wrap.appendChild(handle);
  });
}

function getTextContentEl(item) {
  return item.contentEl || item.el?.querySelector('.text-overlay-content');
}

function measureTextBounds(item) {
  ctx.font = `600 ${item.fontSize}px Segoe UI, Inter, sans-serif`;
  const metrics = ctx.measureText(item.text);
  return { width: metrics.width, height: item.fontSize * 1.2 };
}

function getTextBounds(item) {
  const scale = getDisplayScale();
  const content = getTextContentEl(item);
  if (content) {
    return {
      width: content.offsetWidth / scale,
      height: content.offsetHeight / scale,
    };
  }
  return measureTextBounds(item);
}

function getTextCenter(item) {
  const bounds = getTextBounds(item);
  return { x: item.x + bounds.width / 2, y: item.y + bounds.height / 2 };
}

function getArrowBounds(item) {
  const padding = item.lineWidth * 8;
  const minX = Math.min(item.x1, item.x2) - padding;
  const minY = Math.min(item.y1, item.y2) - padding;
  const maxX = Math.max(item.x1, item.x2) + padding;
  const maxY = Math.max(item.y1, item.y2) + padding;
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function getArrowCenter(item) {
  return { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 };
}

function getArrowAngle(item) {
  return Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
}

function serializeTextItems() {
  return textItems.map(({ id, x, y, text, color: itemColor, fontSize, rotation }) => ({
    id, x, y, text, color: itemColor, fontSize, rotation: rotation || 0,
  }));
}

function serializeArrowItems() {
  return arrowItems.map(({ id, x1, y1, x2, y2, color: itemColor, lineWidth }) => ({
    id, x1, y1, x2, y2, color: itemColor, lineWidth,
  }));
}

function clearTextLayer() {
  textLayer.innerHTML = '';
  textItems = [];
}

function clearArrowLayer() {
  arrowLayer.innerHTML = '';
  arrowItems = [];
}

function repositionTextElement(item) {
  if (!item.el) return;
  const content = getTextContentEl(item);
  const display = displayPos({ x: item.x, y: item.y });
  const scale = getDisplayScale();
  item.el.style.left = `${display.x}px`;
  item.el.style.top = `${display.y}px`;
  item.el.style.transform = `rotate(${item.rotation || 0}deg)`;
  item.el.style.transformOrigin = 'center center';
  if (content) {
    content.style.fontSize = `${item.fontSize * scale}px`;
    content.style.color = item.color;
  }
}

function updateArrowSvg(item) {
  if (!item.svg || !item.el) return;
  const bounds = getArrowBounds(item);
  const scale = getDisplayScale();
  const display = displayPos({ x: bounds.x, y: bounds.y });
  const width = bounds.width * scale;
  const height = bounds.height * scale;

  item.el.style.left = `${display.x}px`;
  item.el.style.top = `${display.y}px`;
  item.el.style.width = `${Math.max(width, 24)}px`;
  item.el.style.height = `${Math.max(height, 24)}px`;

  item.svg.setAttribute('viewBox', `0 0 ${bounds.width} ${bounds.height}`);
  const line = item.lineEl;
  const head = item.headEl;
  const headSize = Math.max(16, item.lineWidth * 4);
  const angle = getArrowAngle(item);

  line.setAttribute('x1', item.x1 - bounds.x);
  line.setAttribute('y1', item.y1 - bounds.y);
  line.setAttribute('x2', item.x2 - bounds.x);
  line.setAttribute('y2', item.y2 - bounds.y);
  line.setAttribute('stroke', item.color);
  line.setAttribute('stroke-width', item.lineWidth);

  const tipX = item.x2 - bounds.x;
  const tipY = item.y2 - bounds.y;
  const xA = tipX - headSize * Math.cos(angle - Math.PI / 6);
  const yA = tipY - headSize * Math.sin(angle - Math.PI / 6);
  const xB = tipX - headSize * Math.cos(angle + Math.PI / 6);
  const yB = tipY - headSize * Math.sin(angle + Math.PI / 6);
  head.setAttribute('points', `${tipX},${tipY} ${xA},${yA} ${xB},${yB}`);
  head.setAttribute('fill', item.color);
}

function repositionArrowElement(item) {
  updateArrowSvg(item);
}

function repositionAllOverlays() {
  textItems.forEach(repositionTextElement);
  arrowItems.forEach(repositionArrowElement);
}

function createTextOverlay(item, shouldSelect = true) {
  const wrap = document.createElement('div');
  wrap.className = 'text-overlay-wrap';
  wrap.dataset.id = String(item.id);

  const content = document.createElement('div');
  content.className = 'text-overlay-content';
  content.textContent = item.text;

  attachHandles(wrap, (event) => startTextHandle(item, event.target.dataset.handle, event));
  wrap.appendChild(content);

  wrap.addEventListener('mousedown', (event) => {
    if (tool !== 'text') return;
    if (event.target.classList.contains('resize-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    if (textSession) finishTextSession(true);
    selectAnnotation('text', item.id);
    pendingTextDrag = { item, event, start: pos(event) };
  });

  wrap.addEventListener('mousemove', (event) => {
    if (!pendingTextDrag || pendingTextDrag.item !== item) return;
    const point = pos(event);
    if (Math.hypot(point.x - pendingTextDrag.start.x, point.y - pendingTextDrag.start.y) > 4) {
      const pending = pendingTextDrag;
      pendingTextDrag = null;
      startDrag(pending.item, 'text', pending.event);
    }
  });

  wrap.addEventListener('mouseup', () => {
    if (pendingTextDrag?.item === item) pendingTextDrag = null;
  });

  wrap.addEventListener('dblclick', (event) => {
    if (tool !== 'text') return;
    if (event.target.classList.contains('resize-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    pendingTextDrag = null;
    openTextEdit(item);
  });

  item.el = wrap;
  item.contentEl = content;
  item.rotation = item.rotation || 0;
  repositionTextElement(item);
  textLayer.appendChild(wrap);
  if (shouldSelect) selectAnnotation('text', item.id);
}

function createArrowOverlay(item, shouldSelect = true) {
  const wrap = document.createElement('div');
  wrap.className = 'arrow-overlay-wrap';
  wrap.dataset.id = String(item.id);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  const head = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
  line.setAttribute('stroke-linecap', 'round');
  svg.appendChild(line);
  svg.appendChild(head);

  attachHandles(wrap, (event) => startArrowHandle(item, event.target.dataset.handle, event));
  wrap.appendChild(svg);

  wrap.addEventListener('mousedown', (event) => {
    if (tool !== 'arrow') return;
    if (event.target.classList.contains('resize-handle')) return;
    event.preventDefault();
    event.stopPropagation();
    selectAnnotation('arrow', item.id);
    startDrag(item, 'arrow', event);
  });

  item.el = wrap;
  item.svg = svg;
  item.lineEl = line;
  item.headEl = head;
  repositionArrowElement(item);
  arrowLayer.appendChild(wrap);
  if (shouldSelect) selectAnnotation('arrow', item.id);
}

function restoreTextItems(items) {
  clearTextLayer();
  textIdCounter = 0;
  items.forEach((item) => {
    textIdCounter = Math.max(textIdCounter, item.id);
    const entry = { ...item, rotation: item.rotation || 0, el: null, contentEl: null };
    textItems.push(entry);
    createTextOverlay(entry, false);
  });
}

function restoreArrowItems(items) {
  clearArrowLayer();
  arrowIdCounter = 0;
  items.forEach((item) => {
    arrowIdCounter = Math.max(arrowIdCounter, item.id);
    const entry = { ...item, el: null, svg: null, lineEl: null, headEl: null };
    arrowItems.push(entry);
    createArrowOverlay(entry, false);
  });
}

function drawTextItemToContext(targetCtx, item) {
  const bounds = measureTextBounds(item);
  const cx = item.x + bounds.width / 2;
  const cy = item.y + bounds.height / 2;
  targetCtx.save();
  targetCtx.translate(cx, cy);
  targetCtx.rotate(((item.rotation || 0) * Math.PI) / 180);
  targetCtx.font = `600 ${item.fontSize}px Segoe UI, Inter, sans-serif`;
  targetCtx.textAlign = 'center';
  targetCtx.textBaseline = 'middle';
  targetCtx.fillStyle = item.color;
  targetCtx.fillText(item.text, 0, 0);
  targetCtx.restore();
}

function drawArrowItemToContext(targetCtx, item) {
  const head = Math.max(16, item.lineWidth * 4);
  const angle = getArrowAngle(item);
  targetCtx.strokeStyle = item.color;
  targetCtx.fillStyle = item.color;
  targetCtx.lineWidth = item.lineWidth;
  targetCtx.lineCap = 'round';
  targetCtx.beginPath();
  targetCtx.moveTo(item.x1, item.y1);
  targetCtx.lineTo(item.x2, item.y2);
  targetCtx.stroke();
  targetCtx.beginPath();
  targetCtx.moveTo(item.x2, item.y2);
  targetCtx.lineTo(item.x2 - head * Math.cos(angle - Math.PI / 6), item.y2 - head * Math.sin(angle - Math.PI / 6));
  targetCtx.lineTo(item.x2 - head * Math.cos(angle + Math.PI / 6), item.y2 - head * Math.sin(angle + Math.PI / 6));
  targetCtx.closePath();
  targetCtx.fill();
}

function bakeTextIntoCanvas() {
  if (!textItems.length) return;
  textItems.forEach((item) => drawTextItemToContext(ctx, item));
  clearTextLayer();
}

function bakeArrowsIntoCanvas() {
  if (!arrowItems.length) return;
  arrowItems.forEach((item) => drawArrowItemToContext(ctx, item));
  clearArrowLayer();
}

function bakeOverlaysIntoCanvas() {
  bakeTextIntoCanvas();
  bakeArrowsIntoCanvas();
}

function getExportDataUrl() {
  const temp = document.createElement('canvas');
  temp.width = canvas.width;
  temp.height = canvas.height;
  const tctx = temp.getContext('2d');
  tctx.drawImage(canvas, 0, 0);
  textItems.forEach((item) => drawTextItemToContext(tctx, item));
  arrowItems.forEach((item) => drawArrowItemToContext(tctx, item));
  return temp.toDataURL('image/png');
}

function saveHistory() {
  history.push({
    canvasData: canvas.toDataURL('image/png'),
    textItems: serializeTextItems(),
    arrowItems: serializeArrowItems(),
  });
  if (history.length > 30) history.shift();
}

function restoreHistoryEntry(entry) {
  const img = new Image();
  img.onload = () => {
    canvas.width = img.width;
    canvas.height = img.height;
    ctx.drawImage(img, 0, 0);
    fitCanvas();
    restoreTextItems(entry.textItems || []);
    restoreArrowItems(entry.arrowItems || []);
    clearSelection();
  };
  img.src = entry.canvasData;
}

function finishTextSession(commit) {
  document.removeEventListener('mousedown', handleTextOutsideClick, true);

  if (textSession?.editingId) {
    const item = textItems.find((entry) => entry.id === textSession.editingId);
    if (item?.el) item.el.hidden = false;
  }

  if (commit && textSession) {
    const value = textInput.value.trim();

    if (textSession.editingId) {
      const item = textItems.find((entry) => entry.id === textSession.editingId);
      if (item) {
        if (value) {
          item.text = value;
          if (item.contentEl) item.contentEl.textContent = value;
          repositionTextElement(item);
          saveHistory();
        } else {
          item.el?.remove();
          textItems.splice(textItems.indexOf(item), 1);
          clearSelection();
          saveHistory();
        }
      }
    } else if (value) {
      const item = {
        id: ++textIdCounter,
        x: textSession.point.x,
        y: textSession.point.y,
        text: value,
        color: textSession.color,
        fontSize: textSession.fontSize,
        rotation: 0,
        el: null,
        contentEl: null,
      };
      textItems.push(item);
      createTextOverlay(item);
      saveHistory();
    }
  }

  textInput.setAttribute('hidden', '');
  textInput.value = '';
  textSession = null;
}

function openTextEdit(item) {
  if (textSession) finishTextSession(true);

  if (item.el) item.el.hidden = true;

  const display = displayPos({ x: item.x, y: item.y });
  textInput.style.left = `${display.x}px`;
  textInput.style.top = `${display.y}px`;
  textInput.style.fontSize = `${item.fontSize * getDisplayScale()}px`;
  textInput.style.color = item.color;
  textInput.removeAttribute('hidden');
  textInput.value = item.text;

  textSession = {
    point: { x: item.x, y: item.y },
    fontSize: item.fontSize,
    color: item.color,
    editingId: item.id,
  };
  selectAnnotation('text', item.id);

  requestAnimationFrame(() => {
    textInput.focus();
    textInput.select();
  });
  setTimeout(() => document.addEventListener('mousedown', handleTextOutsideClick, true), 0);
}

function handleTextOutsideClick(event) {
  if (event.target === textInput) return;
  if (event.target.closest('.text-overlay-wrap')) return;
  finishTextSession(true);
}

function openTextInput(event) {
  event.preventDefault();
  event.stopPropagation();
  if (textSession) finishTextSession(true);

  const point = pos(event);
  const display = displayPos(point);
  const fontSize = Math.max(18, size * 4);

  textInput.style.left = `${display.x}px`;
  textInput.style.top = `${display.y}px`;
  textInput.style.fontSize = `${fontSize * getDisplayScale()}px`;
  textInput.style.color = color;
  textInput.removeAttribute('hidden');
  textInput.value = '';

  textSession = { point, fontSize, color };
  clearSelection();

  requestAnimationFrame(() => textInput.focus());
  setTimeout(() => document.addEventListener('mousedown', handleTextOutsideClick, true), 0);
}

function startDrag(item, type, event) {
  draggingItem = { item, type };
  const point = pos(event);
  if (type === 'text') {
    dragOffset = { x: point.x - item.x, y: point.y - item.y };
  } else {
    const center = getArrowCenter(item);
    dragOffset = { x: point.x - center.x, y: point.y - center.y };
  }
  document.addEventListener('mousemove', onDragMove);
  document.addEventListener('mouseup', onDragEnd);
}

function onDragMove(event) {
  if (!draggingItem) return;
  const point = pos(event);
  const { item, type } = draggingItem;

  if (type === 'text') {
    item.x = Math.max(0, Math.min(canvas.width, point.x - dragOffset.x));
    item.y = Math.max(0, Math.min(canvas.height, point.y - dragOffset.y));
    repositionTextElement(item);
    return;
  }

  const center = getArrowCenter(item);
  const dx = point.x - dragOffset.x - center.x;
  const dy = point.y - dragOffset.y - center.y;
  item.x1 += dx;
  item.y1 += dy;
  item.x2 += dx;
  item.y2 += dy;
  repositionArrowElement(item);
}

function onDragEnd() {
  if (draggingItem) {
    saveHistory();
    draggingItem = null;
  }
  document.removeEventListener('mousemove', onDragMove);
  document.removeEventListener('mouseup', onDragEnd);
}

function startTextHandle(item, handleName, event) {
  if (tool !== 'text') return;
  event.preventDefault();
  event.stopPropagation();
  if (textSession) finishTextSession(true);
  selectAnnotation('text', item.id);
  startManipulation(item, 'text', handleName, event);
}

function startArrowHandle(item, handleName, event) {
  if (tool !== 'arrow') return;
  event.preventDefault();
  event.stopPropagation();
  selectAnnotation('arrow', item.id);
  startManipulation(item, 'arrow', handleName, event);
}

function startManipulation(item, type, handleName, event) {
  manipulatingItem = { item, type };
  manipulateHandle = handleName;
  manipulateMode = CORNER_HANDLES.has(handleName) ? 'corner' : 'resize';
  const point = pos(event);

  if (type === 'text') {
    const bounds = getTextBounds(item);
    const center = getTextCenter(item);
    const startVectorX = point.x - center.x;
    const startVectorY = point.y - center.y;
    manipulateStart = {
      fontSize: item.fontSize,
      x: item.x,
      y: item.y,
      bounds,
      right: item.x + bounds.width,
      bottom: item.y + bounds.height,
      center,
      startAngle: Math.atan2(startVectorY, startVectorX),
      startDist: Math.max(12, Math.hypot(startVectorX, startVectorY)),
      startRotation: item.rotation || 0,
    };
  } else {
    const center = getArrowCenter(item);
    const halfLen = distance(item.x1, item.y1, item.x2, item.y2) / 2;
    const startVectorX = point.x - center.x;
    const startVectorY = point.y - center.y;
    manipulateStart = {
      x1: item.x1,
      y1: item.y1,
      x2: item.x2,
      y2: item.y2,
      lineWidth: item.lineWidth,
      center,
      halfLen,
      angle: getArrowAngle(item),
      startAngle: Math.atan2(startVectorY, startVectorX),
      startDist: Math.max(12, Math.hypot(startVectorX, startVectorY)),
    };
  }

  document.addEventListener('mousemove', onManipulateMove);
  document.addEventListener('mouseup', onManipulateEnd);
}

function applyTextManipulation(point) {
  const item = manipulatingItem.item;
  const start = manipulateStart;

  if (manipulateMode === 'corner') {
    const vectorX = point.x - start.center.x;
    const vectorY = point.y - start.center.y;
    const dist = Math.hypot(vectorX, vectorY);
    const angle = Math.atan2(vectorY, vectorX);
    const scaleRatio = Math.max(0.2, dist / start.startDist);
    const deltaDeg = ((angle - start.startAngle) * 180) / Math.PI;

    item.rotation = start.startRotation + deltaDeg;
    item.fontSize = clampFontSize(start.fontSize * scaleRatio);

    const newBounds = getTextBounds(item);
    item.x = start.center.x - newBounds.width / 2;
    item.y = start.center.y - newBounds.height / 2;
    repositionTextElement(item);
    return;
  }

  let ratio = 1;
  switch (manipulateHandle) {
    case 'e': ratio = (point.x - start.x) / start.bounds.width; break;
    case 'w': ratio = (start.right - point.x) / start.bounds.width; break;
    case 's': ratio = (point.y - start.y) / start.bounds.height; break;
    case 'n': ratio = (start.bottom - point.y) / start.bounds.height; break;
    default: break;
  }

  ratio = Math.max(0.2, ratio);
  item.fontSize = clampFontSize(start.fontSize * ratio);
  item.x = start.x;
  item.y = start.y;
  repositionTextElement(item);

  const newBounds = getTextBounds(item);
  if (manipulateHandle.includes('w')) item.x = start.right - newBounds.width;
  if (manipulateHandle.includes('n')) item.y = start.bottom - newBounds.height;
  repositionTextElement(item);
}

function applyArrowManipulation(point) {
  const item = manipulatingItem.item;
  const start = manipulateStart;
  const center = start.center;

  if (manipulateMode === 'corner') {
    const vectorX = point.x - center.x;
    const vectorY = point.y - center.y;
    const dist = Math.hypot(vectorX, vectorY);
    const angle = Math.atan2(vectorY, vectorX);
    const scaleRatio = Math.max(0.2, dist / start.startDist);
    const newAngle = start.angle + (angle - start.startAngle);
    const newHalfLen = Math.max(12, start.halfLen * scaleRatio);

    item.x1 = center.x - newHalfLen * Math.cos(newAngle);
    item.y1 = center.y - newHalfLen * Math.sin(newAngle);
    item.x2 = center.x + newHalfLen * Math.cos(newAngle);
    item.y2 = center.y + newHalfLen * Math.sin(newAngle);
    item.lineWidth = clampLineWidth(start.lineWidth * scaleRatio);
    repositionArrowElement(item);
    return;
  }

  const angle = start.angle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  if (manipulateHandle === 'e' || manipulateHandle === 'w') {
    const along = (point.x - center.x) * cos + (point.y - center.y) * sin;
    const halfLen = Math.max(12, Math.abs(along));
    item.x1 = center.x - halfLen * cos;
    item.y1 = center.y - halfLen * sin;
    item.x2 = center.x + halfLen * cos;
    item.y2 = center.y + halfLen * sin;
  }

  if (manipulateHandle === 'n' || manipulateHandle === 's') {
    const perp = (point.x - center.x) * -sin + (point.y - center.y) * cos;
    item.lineWidth = clampLineWidth(start.lineWidth + perp * 0.08);
  }

  repositionArrowElement(item);
}

function onManipulateMove(event) {
  if (!manipulatingItem) return;
  const point = pos(event);
  if (manipulatingItem.type === 'text') applyTextManipulation(point);
  else applyArrowManipulation(point);
}

function onManipulateEnd() {
  if (manipulatingItem) {
    saveHistory();
    manipulatingItem = null;
    manipulateHandle = null;
    manipulateStart = null;
    manipulateMode = null;
  }
  document.removeEventListener('mousemove', onManipulateMove);
  document.removeEventListener('mouseup', onManipulateEnd);
}

textInput.addEventListener('mousedown', (event) => event.stopPropagation());
textInput.addEventListener('keydown', (event) => {
  event.stopPropagation();
  if (event.key === 'Enter') {
    event.preventDefault();
    finishTextSession(true);
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    finishTextSession(false);
  }
});

canvas.addEventListener('mousedown', (event) => {
  if (tool === 'text') {
    openTextInput(event);
    return;
  }

  drawing = true;
  last = pos(event);

  if (tool === 'crop') {
    cropStart = last;
    cropCurrent = last;
    cropOverlay.hidden = false;
    updateCropBox();
    return;
  }
});

canvas.addEventListener('mousemove', (event) => {
  if (!drawing) return;
  const point = pos(event);

  if (tool === 'crop') {
    cropCurrent = point;
    updateCropBox();
    return;
  }

  if (tool === 'pen') {
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(last.x, last.y);
    ctx.lineTo(point.x, point.y);
    ctx.stroke();
    last = point;
    return;
  }

  if (tool === 'blur') {
    applyBlurBrush(point);
    last = point;
  }
});

canvas.addEventListener('mouseup', (event) => {
  if (!drawing) return;
  const point = pos(event);

  if (tool === 'arrow') {
    const len = distance(last.x, last.y, point.x, point.y);
    if (len >= 12) {
      const item = {
        id: ++arrowIdCounter,
        x1: last.x,
        y1: last.y,
        x2: point.x,
        y2: point.y,
        color,
        lineWidth: size,
        el: null,
        svg: null,
        lineEl: null,
        headEl: null,
      };
      arrowItems.push(item);
      createArrowOverlay(item);
      saveHistory();
    }
  }

  if (tool === 'crop' && cropStart) {
    bakeOverlaysIntoCanvas();
    applyCrop();
  }

  drawing = false;
  cropStart = null;
  cropCurrent = null;
  cropOverlay.hidden = true;
  if (tool !== 'arrow') saveHistory();
});

function applyBlurBrush(point) {
  const radius = Math.max(12, size * 5);
  const sample = ctx.getImageData(
    Math.max(0, point.x - radius),
    Math.max(0, point.y - radius),
    Math.min(radius * 2, canvas.width - Math.max(0, point.x - radius)),
    Math.min(radius * 2, canvas.height - Math.max(0, point.y - radius)),
  );

  const block = Math.max(4, Math.floor(size));
  const { width, height, data } = sample;

  for (let y = 0; y < height; y += block) {
    for (let x = 0; x < width; x += block) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      let count = 0;

      for (let by = 0; by < block && y + by < height; by += 1) {
        for (let bx = 0; bx < block && x + bx < width; bx += 1) {
          const idx = ((y + by) * width + (x + bx)) * 4;
          r += data[idx];
          g += data[idx + 1];
          b += data[idx + 2];
          a += data[idx + 3];
          count += 1;
        }
      }

      r = Math.round(r / count);
      g = Math.round(g / count);
      b = Math.round(b / count);
      a = Math.round(a / count);

      for (let by = 0; by < block && y + by < height; by += 1) {
        for (let bx = 0; bx < block && x + bx < width; bx += 1) {
          const idx = ((y + by) * width + (x + bx)) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = a;
        }
      }
    }
  }

  ctx.putImageData(sample, Math.max(0, point.x - radius), Math.max(0, point.y - radius));
}

function updateCropBox() {
  if (!cropStart || !cropCurrent) return;
  const rect = normalizeRect(cropStart, cropCurrent);
  const topLeft = displayPos({ x: rect.x, y: rect.y });
  cropBox.style.left = `${topLeft.x}px`;
  cropBox.style.top = `${topLeft.y}px`;
  cropBox.style.width = `${(rect.width / canvas.width) * canvas.getBoundingClientRect().width}px`;
  cropBox.style.height = `${(rect.height / canvas.height) * canvas.getBoundingClientRect().height}px`;
}

function normalizeRect(a, b) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

function applyCrop() {
  const rect = normalizeRect(cropStart, cropCurrent);
  if (rect.width < 12 || rect.height < 12) return;

  const cropped = ctx.getImageData(rect.x, rect.y, rect.width, rect.height);
  canvas.width = rect.width;
  canvas.height = rect.height;
  ctx.putImageData(cropped, 0, 0);

  textItems.forEach((item) => {
    item.x -= rect.x;
    item.y -= rect.y;
  });
  arrowItems.forEach((item) => {
    item.x1 -= rect.x;
    item.y1 -= rect.y;
    item.x2 -= rect.x;
    item.y2 -= rect.y;
  });

  textLayer.innerHTML = '';
  arrowLayer.innerHTML = '';
  textItems.forEach((item) => {
    item.el = null;
    item.contentEl = null;
    createTextOverlay(item, false);
  });
  arrowItems.forEach((item) => {
    item.el = null;
    item.svg = null;
    item.lineEl = null;
    item.headEl = null;
    createArrowOverlay(item, false);
  });

  fitCanvas();
  clearSelection();
}

function undo() {
  if (history.length <= 1) return;
  history.pop();
  restoreHistoryEntry(history[history.length - 1]);
}

function showToast(text) {
  toast.textContent = text;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 1600);
}

function setTool(next) {
  if (tool === 'text' && next !== 'text') {
    if (textSession) finishTextSession(true);
    bakeTextIntoCanvas();
  }
  if (tool === 'arrow' && next !== 'arrow') {
    bakeArrowsIntoCanvas();
  }
  tool = next;
  document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tool === next);
  });
  canvas.style.cursor = next === 'text' ? 'text' : 'crosshair';
}

document.querySelectorAll('.tool-btn[data-tool]').forEach((btn) => {
  btn.addEventListener('click', () => setTool(btn.dataset.tool));
});

document.getElementById('undo').addEventListener('click', undo);
document.getElementById('size').addEventListener('input', (event) => {
  size = Number(event.target.value);
  const arrow = getSelectedArrowItem();
  if (arrow && tool === 'arrow') {
    arrow.lineWidth = clampLineWidth(size);
    repositionArrowElement(arrow);
    saveHistory();
  }
});

document.querySelectorAll('.dot').forEach((btn) => {
  btn.addEventListener('click', () => {
    color = btn.dataset.color;
    document.querySelectorAll('.dot').forEach((dot) => dot.classList.remove('active'));
    btn.classList.add('active');
    applyColorToSelection(color);
  });
});

document.getElementById('copy').addEventListener('click', async () => {
  await window.snapx.copyImageDataUrl(getExportDataUrl());
  showToast('Copied to clipboard');
});

document.getElementById('save').addEventListener('click', async () => {
  const result = await window.snapx.saveImageDataUrl(getExportDataUrl());
  if (result.ok) showToast(`Saved to ${result.path}`);
  if (result.canceled) showToast('Save canceled');
});

document.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault();
    undo();
    return;
  }

  if (event.key !== 'Delete' && event.key !== 'Backspace') return;
  if (document.activeElement === textInput && !textInput.hidden) return;

  if (deleteSelectedAnnotation()) {
    event.preventDefault();
  }
});
