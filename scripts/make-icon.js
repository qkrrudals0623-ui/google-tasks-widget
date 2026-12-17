// Generates the app icon (black rounded square, white cursive "U" + signature underline).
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

// 우라늄 아이콘: 검정 둥근 사각형 위 흰색 필기체 "U" + 얇은 밑줄 서명 획 (무채색, 다크 테마와 어울림)
// 획은 3차 곡선을 잘게 나눈 선분으로 그리고, 굵기(반지름)를 곡선을 따라 바꿔 펜글씨처럼 보이게 한다.
function cubic(p0, p1, p2, p3, r0, r1, n = 48) {
  const out = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
      lerp(r0, r1, t * t * (3 - 2 * t)),
    ]);
  }
  return out;
}
const STROKES = [
  cubic([80, 64], [88, 100], [90, 150], [108, 184], 11.5, 12),   // 굵은 내려긋기 (왼쪽 획)
  cubic([108, 184], [122, 208], [152, 204], [168, 168], 12, 5.5), // 둥근 바닥 → 가늘어짐
  cubic([168, 168], [174, 140], [178, 100], [178, 66], 5.5, 4),   // 가는 올려긋기 (오른쪽 획)
  cubic([178, 66], [182, 56], [192, 54], [200, 46], 4, 2.5, 24),  // 끝 꼬리
  cubic([62, 218], [104, 206], [160, 206], [204, 214], 1.5, 3.2, 40), // 밑줄 서명
  cubic([64, 62], [70, 52], [80, 48], [92, 52], 1.5, 6.5, 24),    // 시작 획(머리 장식)
];
const SEGS = STROKES.flatMap((pts) => pts.slice(1).map((p, k) => [pts[k], p]));
function ink(x, y, grow) {
  // 가장 가까운 획까지의 거리 - 그 위치의 굵기 → 안쪽이면 음수
  let best = 1e9;
  for (const [a, b] of SEGS) {
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L2 = dx * dx + dy * dy || 1;
    const t = clamp01(((x - a[0]) * dx + (y - a[1]) * dy) / L2);
    const d = Math.hypot(x - (a[0] + t * dx), y - (a[1] + t * dy)) - (lerp(a[2], b[2], t) + grow);
    if (d < best) best = d;
  }
  return best;
}

function shade(x, y, simple) {
  const dBg = sdRoundRect(x, y, 128, 128, 120, 120, 54);
  const aBg = clamp01(0.5 - dBg);
  if (aBg <= 0) return [0, 0, 0, 0];
  const t = clamp01((x + y) / 512);
  let v = lerp(14, 44, t); // 거의 검정 → 진회색 대각선
  v = lerp(v, 90, clamp01(1 - y / 110) * 0.12); // 위쪽 옅은 빛
  const m = clamp01(0.5 - ink(x, y, simple ? 4 : 0)); // 작은 크기에서는 획을 굵게
  v = lerp(v, 246, m);
  return [v / 255, v / 255, v / 255, aBg];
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
