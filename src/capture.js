const { screen, desktopCapturer, nativeImage } = require('electron');

function getVirtualBounds(displays) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const display of displays) {
    const { x, y, width, height } = display.bounds;
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x + width);
    maxY = Math.max(maxY, y + height);
  }

  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

function findSourceForDisplay(sources, display, index) {
  const byId = sources.find((source) => source.display_id === String(display.id));
  if (byId) return byId;

  const byName = sources.find((source) => source.name.includes(`#${index + 1}`));
  if (byName) return byName;

  return sources[index] || sources[0];
}

function copyBitmapIntoBuffer(target, targetW, targetH, sourceImage, offsetX, offsetY) {
  const sourceSize = sourceImage.getSize();
  const sourceBmp = sourceImage.toBitmap();
  const sourceBpp = 4;

  for (let y = 0; y < sourceSize.height; y += 1) {
    const destY = offsetY + y;
    if (destY < 0 || destY >= targetH) continue;

    for (let x = 0; x < sourceSize.width; x += 1) {
      const destX = offsetX + x;
      if (destX < 0 || destX >= targetW) continue;

      const srcIdx = (y * sourceSize.width + x) * sourceBpp;
      const destIdx = (destY * targetW + destX) * sourceBpp;
      target[destIdx] = sourceBmp[srcIdx];
      target[destIdx + 1] = sourceBmp[srcIdx + 1];
      target[destIdx + 2] = sourceBmp[srcIdx + 2];
      target[destIdx + 3] = sourceBmp[srcIdx + 3];
    }
  }
}

async function captureVirtualDesktop() {
  const displays = screen.getAllDisplays();
  const virtual = getVirtualBounds(displays);

  let physicalW = 0;
  let physicalH = 0;
  const placements = [];

  for (let i = 0; i < displays.length; i += 1) {
    const display = displays[i];
    const scale = display.scaleFactor || 1;
    const logical = display.bounds;
    const width = Math.round(logical.width * scale);
    const height = Math.round(logical.height * scale);
    const offsetX = Math.round((logical.x - virtual.x) * scale);
    const offsetY = Math.round((logical.y - virtual.y) * scale);

    physicalW = Math.max(physicalW, offsetX + width);
    physicalH = Math.max(physicalH, offsetY + height);
    placements.push({ display, scale, width, height, offsetX, offsetY, index: i });
  }

  const buffer = Buffer.alloc(physicalW * physicalH * 4);
  let capturedAny = false;

  for (const placement of placements) {
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: placement.width, height: placement.height },
    });

    const source = findSourceForDisplay(sources, placement.display, placement.index);
    if (!source) continue;
    capturedAny = true;

    let thumb = source.thumbnail;
    const thumbSize = thumb.getSize();
    if (thumbSize.width !== placement.width || thumbSize.height !== placement.height) {
      thumb = thumb.resize({ width: placement.width, height: placement.height });
    }

    copyBitmapIntoBuffer(buffer, physicalW, physicalH, thumb, placement.offsetX, placement.offsetY);
  }

  if (!capturedAny) {
    throw new Error('No screen sources found.');
  }

  const image = nativeImage.createFromBitmap(buffer, { width: physicalW, height: physicalH });
  const scale = physicalW / virtual.width;

  return { image, virtual, scale };
}

function cropImage(nativeImg, selection, virtual, scale) {
  if (!selection || selection.mode === 'fullscreen') {
    return nativeImg;
  }

  const cropRect = {
    x: Math.max(0, Math.round((selection.x - virtual.x) * scale)),
    y: Math.max(0, Math.round((selection.y - virtual.y) * scale)),
    width: Math.max(1, Math.round(selection.width * scale)),
    height: Math.max(1, Math.round(selection.height * scale)),
  };

  const size = nativeImg.getSize();
  cropRect.width = Math.min(cropRect.width, size.width - cropRect.x);
  cropRect.height = Math.min(cropRect.height, size.height - cropRect.y);

  return nativeImg.crop(cropRect);
}

module.exports = { captureVirtualDesktop, cropImage, getVirtualBounds };
