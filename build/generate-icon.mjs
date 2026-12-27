import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function renderIconPng(size) {
  const s = size / 256;
  const rgba = Buffer.alloc(size * size * 4, 0);

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = (y * size + x) * 4;
    if (a === 255) {
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
      return;
    }
    const alpha = a / 255;
    const inv = 1 - alpha;
    rgba[idx] = Math.round(r * alpha + rgba[idx] * inv);
    rgba[idx + 1] = Math.round(g * alpha + rgba[idx + 1] * inv);
    rgba[idx + 2] = Math.round(b * alpha + rgba[idx + 2] * inv);
    rgba[idx + 3] = Math.min(255, Math.round(a + rgba[idx + 3] * inv));
  }

  function fillRoundedRect(x0, y0, w, h, radius, r, g, b, a = 255) {
    const sx0 = x0 * s;
    const sy0 = y0 * s;
    const sw = w * s;
    const sh = h * s;
    const sr = radius * s;
    const x1 = sx0 + sw - 1;
    const y1 = sy0 + sh - 1;
    for (let y = Math.floor(sy0); y <= Math.ceil(y1); y++) {
      for (let x = Math.floor(sx0); x <= Math.ceil(x1); x++) {
        let dx = 0;
        let dy = 0;
        if (x < sx0 + sr) dx = sx0 + sr - x;
        else if (x > x1 - sr) dx = x - (x1 - sr);
        if (y < sy0 + sr) dy = sy0 + sr - y;
        else if (y > y1 - sr) dy = y - (y1 - sr);
        const dist = Math.hypot(dx, dy);
        if (dist <= sr) {
          setPixel(x, y, r, g, b, a);
        } else if (dist <= sr + 1) {
          setPixel(x, y, r, g, b, Math.round(a * (sr + 1 - dist)));
        }
      }
    }
  }

  function fillRect(x0, y0, w, h, r, g, b, a = 255) {
    const sx0 = Math.floor(x0 * s);
    const sy0 = Math.floor(y0 * s);
    const sx1 = Math.floor((x0 + w) * s);
    const sy1 = Math.floor((y0 + h) * s);
    for (let y = sy0; y < sy1; y++) {
      for (let x = sx0; x < sx1; x++) {
        setPixel(x, y, r, g, b, a);
      }
    }
  }

  // 1. Rounded dark slate badge background
  fillRoundedRect(8, 8, 240, 240, 44, 20, 28, 42, 255);
  fillRoundedRect(14, 14, 228, 228, 38, 15, 23, 36, 255);

  // 2. Server cabinet outer silver-gray frame
  fillRoundedRect(54, 34, 148, 188, 14, 203, 213, 225, 255);
  fillRoundedRect(66, 46, 124, 164, 6, 17, 24, 39, 255);

  // 3. 19" mounting rails
  fillRect(72, 52, 8, 152, 71, 85, 105, 255);
  fillRect(176, 52, 8, 152, 71, 85, 105, 255);

  // 4. Four rack units
  const units = [
    { y: 58, h: 28, accent: [59, 130, 246], leds: [56, 189, 248] },
    { y: 92, h: 28, accent: [14, 165, 233], leds: [34, 197, 94] },
    { y: 126, h: 36, accent: [16, 185, 129], leds: [52, 211, 153] },
    { y: 168, h: 32, accent: [245, 158, 11], leds: [251, 191, 36] },
  ];

  for (const u of units) {
    fillRoundedRect(82, u.y, 92, u.h, 4, 38, 48, 64, 255);
    fillRect(84, u.y + 4, 5, u.h - 8, u.accent[0], u.accent[1], u.accent[2], 255);
    for (let i = 0; i < 5; i++) {
      fillRect(96 + i * 13, u.y + Math.floor(u.h / 2) - 5, 9, 10, 15, 23, 42, 255);
      fillRect(97 + i * 13, u.y + Math.floor(u.h / 2) - 4, 7, 2, u.leds[0], u.leds[1], u.leds[2], 255);
    }
    fillRect(164, u.y + 7, 5, 5, 34, 197, 94, 255);
  }

  // 5. Cabinet leveling feet
  fillRoundedRect(64, 222, 20, 10, 4, 148, 163, 184, 255);
  fillRoundedRect(172, 222, 20, 10, 4, 148, 163, 184, 255);

  const rawRows = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    rawRows[rowStart] = 0;
    rgba.copy(rawRows, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawRows, { level: 9 });
  const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    pngSignature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// 512x512 PNG for Linux & macOS (.icns auto-conversion in electron-builder)
const png512Buf = renderIconPng(512);
// 256x256 PNG wrapped inside Windows ICO container (Vista+ standard)
const png256Buf = renderIconPng(256);

const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0);
icoHeader.writeUInt16LE(1, 2);
icoHeader.writeUInt16LE(1, 4);

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 256px
icoEntry[1] = 0; // 256px
icoEntry[2] = 0;
icoEntry[3] = 0;
icoEntry.writeUInt16LE(1, 4);
icoEntry.writeUInt16LE(32, 6);
icoEntry.writeUInt32LE(png256Buf.length, 8);
icoEntry.writeUInt32LE(6 + 16, 12);

const icoBuf = Buffer.concat([icoHeader, icoEntry, png256Buf]);

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), png512Buf);
fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuf);
console.log(`Generated build/icon.png 512x512 (${png512Buf.length} B) and build/icon.ico 256x256 (${icoBuf.length} B)`);
