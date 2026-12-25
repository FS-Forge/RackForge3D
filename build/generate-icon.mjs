import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;

// Raw RGBA pixel buffer
const rgba = Buffer.alloc(SIZE * SIZE * 4, 0);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const idx = (y * SIZE + x) * 4;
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
  const x1 = x0 + w - 1;
  const y1 = y0 + h - 1;
  for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) {
      let dx = 0;
      let dy = 0;
      if (x < x0 + radius) dx = x0 + radius - x;
      else if (x > x1 - radius) dx = x - (x1 - radius);
      if (y < y0 + radius) dy = y0 + radius - y;
      else if (y > y1 - radius) dy = y - (y1 - radius);
      const dist = Math.hypot(dx, dy);
      if (dist <= radius) {
        setPixel(x, y, r, g, b, a);
      } else if (dist <= radius + 1) {
        setPixel(x, y, r, g, b, Math.round(a * (radius + 1 - dist)));
      }
    }
  }
}

function fillRect(x0, y0, w, h, r, g, b, a = 255) {
  for (let y = Math.floor(y0); y < Math.floor(y0 + h); y++) {
    for (let x = Math.floor(x0); x < Math.floor(x0 + w); x++) {
      setPixel(x, y, r, g, b, a);
    }
  }
}

// 1. Rounded dark slate badge background with subtle border
fillRoundedRect(8, 8, 240, 240, 44, 20, 28, 42, 255);
fillRoundedRect(14, 14, 228, 228, 38, 15, 23, 36, 255);

// 2. Server cabinet outer silver-gray frame (RAL 7035 accent)
fillRoundedRect(54, 34, 148, 188, 14, 203, 213, 225, 255);
fillRoundedRect(66, 46, 124, 164, 6, 17, 24, 39, 255);

// 3. 19" mounting rails left & right
fillRect(72, 52, 8, 152, 71, 85, 105, 255);
fillRect(176, 52, 8, 152, 71, 85, 105, 255);

// 4. Four rack units inside the cabinet
const units = [
  { y: 58, h: 28, accent: [59, 130, 246], leds: [56, 189, 248] },   // Switch blue
  { y: 92, h: 28, accent: [14, 165, 233], leds: [34, 197, 94] },    // Router cyan
  { y: 126, h: 36, accent: [16, 185, 129], leds: [52, 211, 153] },  // Server 2U emerald
  { y: 168, h: 32, accent: [245, 158, 11], leds: [251, 191, 36] },  // UPS amber
];

for (const u of units) {
  fillRoundedRect(82, u.y, 92, u.h, 4, 38, 48, 64, 255);
  // Left brand stripe
  fillRect(84, u.y + 4, 5, u.h - 8, u.accent[0], u.accent[1], u.accent[2], 255);
  // Port/bay array
  for (let i = 0; i < 5; i++) {
    fillRect(96 + i * 13, u.y + Math.floor(u.h / 2) - 5, 9, 10, 15, 23, 42, 255);
    fillRect(97 + i * 13, u.y + Math.floor(u.h / 2) - 4, 7, 2, u.leds[0], u.leds[1], u.leds[2], 255);
  }
  // Status LED dot on right
  fillRect(164, u.y + 7, 5, 5, 34, 197, 94, 255);
}

// 5. Cabinet leveling feet
fillRoundedRect(64, 222, 20, 10, 4, 148, 163, 184, 255);
fillRoundedRect(172, 222, 20, 10, 4, 148, 163, 184, 255);

// --- Encode PNG ---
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

const rawRows = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (1 + SIZE * 4);
  rawRows[rowStart] = 0; // filter None
  rgba.copy(rawRows, rowStart + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(rawRows, { level: 9 });
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngBuf = Buffer.concat([
  pngSignature,
  pngChunk('IHDR', ihdr),
  pngChunk('IDAT', idat),
  pngChunk('IEND', Buffer.alloc(0)),
]);

// --- Wrap PNG directly inside Windows ICO container (Vista+ standard 256x256 PNG-ICO) ---
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type 1 = ICO
icoHeader.writeUInt16LE(1, 4); // count = 1 image

const icoEntry = Buffer.alloc(16);
icoEntry[0] = 0; // 0 means 256px width
icoEntry[1] = 0; // 0 means 256px height
icoEntry[2] = 0; // palette colors
icoEntry[3] = 0; // reserved
icoEntry.writeUInt16LE(1, 4); // color planes
icoEntry.writeUInt16LE(32, 6); // bpp
icoEntry.writeUInt32LE(pngBuf.length, 8); // size of image data
icoEntry.writeUInt32LE(6 + 16, 12); // offset of image data

const icoBuf = Buffer.concat([icoHeader, icoEntry, pngBuf]);

const outDir = path.resolve(process.cwd(), 'build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), pngBuf);
fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuf);
console.log(`Generated build/icon.png (${pngBuf.length} B) and build/icon.ico (${icoBuf.length} B)`);
