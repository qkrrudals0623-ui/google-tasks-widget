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

// 학교 위젯 아이콘: 파란 둥근 사각형 위 흰 타일 4개 (✓ 할 일 · 🗓 달력 · 🍱 급식 · 📋 명렬표)
// Shapes in a 256-unit design space. Returns RGBA (0..1).
const ACCENT = [47, 84, 214];
function mark(tile, u, v) {
  // u, v: 타일 중심 기준 좌표 (-38..38). 반환: 표시 덮임 정도 0..1
  const cover = (d) => clamp01(0.5 - d);
  if (tile === 0) {
    // ✓ 체크
    const d = Math.min(sdSegment(u, v, -19, 1, -6, 14), sdSegment(u, v, -6, 14, 19, -13));
    return cover(d - 6.5);
  }
  if (tile === 1) {
    // 🗓 달력: 위쪽 띠 + 점 4개
    let c = cover(sdRoundRect(u, v, 0, -17, 22, 6, 3));
    for (const [px, py] of [[-10, 3], [10, 3], [-10, 18], [10, 18]]) c = Math.max(c, cover(Math.hypot(u - px, v - py) - 5));
    return c;
  }
  if (tile === 2) {
    // 🍱 그릇: 아래 반원 + 테두리
    const bowl = v >= -2 ? cover(Math.hypot(u, v + 2) - 22) : 0;
    const rim = cover(sdRoundRect(u, v, 0, -4, 26, 3.5, 3));
    return Math.max(bowl, rim);
  }
  // 📋 목록: 줄 3개
  let c = 0;
  for (const yy of [-13, 0, 13]) c = Math.max(c, cover(sdSegment(u, v, -17, yy, 17, yy) - 4));
  return c;
}

function shade(x, y, simple) {
  // background squircle
  const dBg = sdRoundRect(x, y, 128, 128, 120, 120, 54);
  const aBg = clamp01(0.5 - dBg);
  if (aBg <= 0) return [0, 0, 0, 0];
  const t = clamp01((x + y) / 512); // diagonal gradient
  let r = lerp(84, 44, t), g = lerp(150, 72, t), b = lerp(255, 214, t);
  const hl = clamp01(1 - y / 140) * 0.1; // soft top highlight
  r = lerp(r, 255, hl); g = lerp(g, 255, hl); b = lerp(b, 255, hl);

  // 2x2 tiles
  const centers = [[84, 84], [172, 84], [84, 172], [172, 172]];
  const half = simple ? 35 : 38;
  for (let i = 0; i < 4; i++) {
    const [cx, cy] = centers[i];
    const a = clamp01(0.5 - sdRoundRect(x, y, cx, cy, half, half, simple ? 10 : 16));
    if (a <= 0) continue;
    let tr = 255, tg = 255, tb = 255;
    if (!simple || i === 0) {
      const m = mark(i, (x - cx) * (simple ? 0.8 : 1), (y - cy) * (simple ? 0.8 : 1));
      tr = lerp(tr, ACCENT[0], m); tg = lerp(tg, ACCENT[1], m); tb = lerp(tb, ACCENT[2], m);
    }
    r = lerp(r, tr, a * 0.97); g = lerp(g, tg, a * 0.97); b = lerp(b, tb, a * 0.97);
  }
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
