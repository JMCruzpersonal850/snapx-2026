const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const assetsDir = path.join(__dirname, '..', 'src', 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

const BLUE = { r: 27, g: 101, b: 255 };
const BLUE_LIGHT = { r: 96, g: 165, b: 255 };
const WHITE = { r: 255, g: 255, b: 255 };
const BG_DARK = { r: 18, g: 24, b: 38 };

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createPng(size, drawFn) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const rowSize = 1 + size * 4;
  const raw = Buffer.alloc(rowSize * size);
  const pixels = Array.from({ length: size }, () => Array(size).fill(null));

  drawFn(pixels, size);

  for (let y = 0; y < size; y += 1) {
    const rowStart = y * rowSize;
    raw[rowStart] = 0;
    for (let x = 0; x < size; x += 1) {
      const idx = rowStart + 1 + x * 4;
      const px = pixels[y][x] || { r: 0, g: 0, b: 0, a: 0 };
      raw[idx] = px.r;
      raw[idx + 1] = px.g;
      raw[idx + 2] = px.b;
      raw[idx + 3] = px.a;
    }
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function setPixel(pixels, size, x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= size || py >= size) return;
  const existing = pixels[py][px];
  if (!existing || color.a > existing.a) pixels[py][px] = color;
}

function blendPixel(pixels, size, x, y, color) {
  const px = Math.round(x);
  const py = Math.round(y);
  if (px < 0 || py < 0 || px >= size || py >= size) return;
  const base = pixels[py][px] || { r: 0, g: 0, b: 0, a: 0 };
  const alpha = color.a / 255;
  const inv = 1 - alpha;
  pixels[py][px] = {
    r: Math.round(color.r * alpha + base.r * inv),
    g: Math.round(color.g * alpha + base.g * inv),
    b: Math.round(color.b * alpha + base.b * inv),
    a: Math.round(color.a + base.a * inv),
  };
}

function fillRect(pixels, size, x, y, w, h, color) {
  for (let py = y; py < y + h; py += 1) {
    for (let px = x; px < x + w; px += 1) {
      setPixel(pixels, size, px, py, color);
    }
  }
}

function strokeRect(pixels, size, x, y, w, h, thickness, color) {
  for (let t = 0; t < thickness; t += 1) {
    fillRect(pixels, size, x + t, y + t, w - t * 2, thickness, color);
    fillRect(pixels, size, x + t, y + h - thickness + t, w - t * 2, thickness, color);
    fillRect(pixels, size, x + t, y + t, thickness, h - t * 2, color);
    fillRect(pixels, size, x + w - thickness + t, y + t, thickness, h - t * 2, color);
  }
}

function fillCircle(pixels, size, cx, cy, radius, color) {
  for (let y = cy - radius; y <= cy + radius; y += 1) {
    for (let x = cx - radius; x <= cx + radius; x += 1) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= radius ** 2) {
        setPixel(pixels, size, x, y, color);
      }
    }
  }
}

function drawCornerBracket(pixels, size, x, y, arm, thickness, horizontal, vertical, color) {
  if (horizontal) fillRect(pixels, size, x, y, arm, thickness, color);
  if (vertical) fillRect(pixels, size, x, y, thickness, arm, color);
}

function drawSnapXGlyph(pixels, size, variant) {
  const pad = Math.max(2, Math.round(size * 0.14));
  const frame = size - pad * 2;
  const thickness = Math.max(1, Math.round(size * 0.07));
  const arm = Math.max(3, Math.round(size * 0.2));
  const accent = variant === 'template' ? WHITE : BLUE_LIGHT;
  const frameColor = variant === 'template'
    ? { ...WHITE, a: 255 }
    : { ...BLUE_LIGHT, a: 255 };
  const fillColor = variant === 'app'
    ? { ...BLUE, a: Math.round(255 * 0.22) }
    : { r: 0, g: 0, b: 0, a: 0 };

  if (variant === 'app') {
    const radius = Math.round(size * 0.18);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const inRect = x >= pad / 2 && y >= pad / 2 && x < size - pad / 2 && y < size - pad / 2;
        const cornerDist = (cx, cy) => Math.hypot(Math.max(Math.abs(x - cx) - (frame / 2 - radius), 0), Math.max(Math.abs(y - cy) - (frame / 2 - radius), 0));
        const cx = size / 2;
        const cy = size / 2;
        if (inRect && cornerDist(cx, cy) <= radius) {
          const t = (x + y) / (size * 2);
          blendPixel(pixels, size, x, y, {
            r: Math.round(BG_DARK.r + (28 - BG_DARK.r) * t),
            g: Math.round(BG_DARK.g + (36 - BG_DARK.g) * t),
            b: Math.round(BG_DARK.b + (56 - BG_DARK.b) * t),
            a: 255,
          });
        }
      }
    }
  }

  strokeRect(pixels, size, pad, pad, frame, frame, thickness, frameColor);
  fillRect(pixels, size, pad + thickness, pad + thickness, frame - thickness * 2, frame - thickness * 2, fillColor);

  drawCornerBracket(pixels, size, pad, pad, arm, thickness, true, true, accent);
  drawCornerBracket(pixels, size, pad + frame - arm, pad, arm, thickness, true, true, accent);
  drawCornerBracket(pixels, size, pad, pad + frame - arm, arm, thickness, true, true, accent);
  drawCornerBracket(pixels, size, pad + frame - arm, pad + frame - arm, arm, thickness, true, true, accent);

  const cx = size / 2;
  const cy = size / 2;
  const cross = Math.max(2, Math.round(size * 0.16));
  const crossThickness = Math.max(1, Math.round(size * 0.055));
  fillRect(pixels, size, cx - cross, cy - crossThickness / 2, cross * 2, crossThickness, frameColor);
  fillRect(pixels, size, cx - crossThickness / 2, cy - cross, crossThickness, cross * 2, frameColor);
  fillCircle(pixels, size, cx, cy, Math.max(1, Math.round(size * 0.045)), { ...BLUE, a: 255 });
}

function createIcoFromPngs(pngBuffers) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(pngBuffers.length, 4);

  const entries = [];
  let offset = 6 + pngBuffers.length * 16;

  pngBuffers.forEach(({ size, png }) => {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[4] = 1;
    entry[5] = 0;
    entry[6] = 32;
    entry[7] = 0;
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  });

  return Buffer.concat([header, ...entries, ...pngBuffers.map((item) => item.png)]);
}

const trayPng = createPng(32, (pixels, size) => drawSnapXGlyph(pixels, size, 'tray'));
const trayTemplatePng = createPng(32, (pixels, size) => drawSnapXGlyph(pixels, size, 'template'));
const appPng = createPng(1024, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app256 = createPng(256, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app128 = createPng(128, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app64 = createPng(64, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app48 = createPng(48, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app32 = createPng(32, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));
const app16 = createPng(16, (pixels, size) => drawSnapXGlyph(pixels, size, 'app'));

const ico = createIcoFromPngs([
  { size: 16, png: createPng(16, (pixels, size) => drawSnapXGlyph(pixels, size, 'app')) },
  { size: 32, png: app32 },
  { size: 48, png: app48 },
  { size: 64, png: app64 },
  { size: 128, png: app128 },
  { size: 256, png: app256 },
]);

fs.writeFileSync(path.join(assetsDir, 'tray-icon.png'), trayPng);
fs.writeFileSync(path.join(assetsDir, 'tray-iconTemplate.png'), trayTemplatePng);
fs.writeFileSync(path.join(assetsDir, 'icon.png'), appPng);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), ico);

console.log('Generated icons in src/assets');
