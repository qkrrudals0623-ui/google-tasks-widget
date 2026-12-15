// Generates the app icon (rounded square, blue gradient, white check + list lines).
//   build/icon.png      256px  (electron-builder → installer / desktop shortcut)
//   build/icon.ico      16..256px multi-size
//   src/assets/icon.png 256px  (window + tray icon at runtime)
// Usage: node scripts/make-icon.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.max(0, Math.min(1, v));

function sdRoundRect(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function sdSegment(x, y, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = clamp01(((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy));
  return Math.hypot(x - (x1 + t * dx), y - (y1 + t * dy));
}

// Shapes in a 256-unit design space. Returns premultiplied-free RGBA (0..1).
function shade(x, y, simple) {
  // background squircle
  const dBg = sdRoundRect(x, y, 128, 128, 120, 120, 54);
  const aBg = clamp01(0.5 - dBg);
  if (aBg <= 0) return [0, 0, 0, 0];
  const t = clamp01((x + y) / 512); // diagonal gradient
  let r = lerp(86, 26, t), g = lerp(156, 92, t), b = lerp(255, 222, t);

  // soft top highlight
  const hl = clamp01(1 - y / 140) * 0.12;
  r = lerp(r, 255, hl); g = lerp(g, 255, hl); b = lerp(b, 255, hl);

  let white = 0;
  if (simple) {
    // small sizes: one big bold check only
    const d = Math.min(sdSegment(x, y, 66, 134, 108, 176), sdSegment(x, y, 108, 176, 192, 86));
    white = clamp01(0.5 - (d - 19));
  } else {
    // check mark (left) + three list lines (right)
    const dChk = Math.min(sdSegment(x, y, 56, 122, 84, 150), sdSegment(x, y, 84, 150, 128, 96));
    white = clamp01(0.5 - (dChk - 14));
    const lines = [
      [160, 100, 202, 100, 1],
      [160, 142, 202, 142, 0.85],
      [58, 188, 202, 188, 0.7],
    ];
    for (const [x1, y1, x2, y2, op] of lines) {
      const d = sdSegment(x, y, x1, y1, x2, y2);
      white = Math.max(white, clamp01(0.5 - (d - 11)) * op);
    }
  }
  r = lerp(r, 255, white); g = lerp(g, 255, white); b = lerp(b, 255, white);
  return [r / 255, g / 255, b / 255, aBg];
}

function render(size) {
  const simple = size <= 32;
  const SS = 4; // supersampling
  const px = Buffer.alloc(size * size * 4);
  const k = 256 / size;
  for (let py = 0; py < size; py++) {
    for (let pxl = 0; pxl < size; pxl++) {
      let R = 0, G = 0, B = 0, A = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (pxl + (sx + 0.5) / SS) * k;
          const y = (py + (sy + 0.5) / SS) * k;
          const [r, g, b, a] = shade(x, y, simple);
          R += r * a; G += g * a; B += b * a; A += a;
        }
      }
      const i = (py * size + pxl) * 4;
      const n = SS * SS;
      if (A > 0) {
        px[i] = Math.round((R / A) * 255);
        px[i + 1] = Math.round((G / A) * 255);
        px[i + 2] = Math.round((B / A) * 255);
      }
      px[i + 3] = Math.round((A / n) * 255);
    }
  }
  return encodePng(px, size);
}

function encodePng(px, S) {
  const raw = Buffer.alloc(S * (S * 4 + 1));
  for (let y = 0; y < S; y++) px.copy(raw, y * (S * 4 + 1) + 1, y * S * 4, (y + 1) * S * 4);
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(S, 0);
  ihdr.writeUInt32BE(S, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = [];
  let offset = 6 + 16 * entries.length;
  for (const { size, png } of entries) {
    const e = Buffer.alloc(16);
    e[0] = size >= 256 ? 0 : size;
    e[1] = size >= 256 ? 0 : size;
    e.writeUInt16LE(1, 4); // planes
    e.writeUInt16LE(32, 6); // bpp
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    dir.push(e);
  }
  return Buffer.concat([header, ...dir, ...entries.map((e) => e.png)]);
}

const root = path.join(__dirname, '..');
const big = render(256);
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.mkdirSync(path.join(root, 'src', 'assets'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'icon.png'), big);
fs.writeFileSync(path.join(root, 'src', 'assets', 'icon.png'), big);
fs.writeFileSync(path.join(root, 'src', 'assets', 'tray.png'), render(32));
fs.writeFileSync(
  path.join(root, 'build', 'icon.ico'),
  encodeIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: render(size) })))
);
console.log('icons written');
