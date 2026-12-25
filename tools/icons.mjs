// Original MeterPair icon: two stacked meter reading strips with a subtle red 0.1 block.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}
function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}
function roundedRectSDF(x, y, cx, cy, hw, hh, r) {
  const qx = Math.abs(x - cx) - hw + r;
  const qy = Math.abs(y - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function mix(a, b, t) {
  const clamped = Math.max(0, Math.min(1, t));
  return [
    Math.round(a[0] + (b[0] - a[0]) * clamped),
    Math.round(a[1] + (b[1] - a[1]) * clamped),
    Math.round(a[2] + (b[2] - a[2]) * clamped)
  ];
}
function cov(dist) {
  return Math.max(0, Math.min(1, 0.5 - dist));
}

const BG = [0x2a, 0x5a, 0x68];       // Deep slate-teal
const BG_LIGHT = [0x35, 0x6d, 0x7d]; // Subtle top highlight
const PAPER = [0xf5, 0xf3, 0xec];    // Muji warm paper
const INK = [0x2c, 0x38, 0x2f];      // Charcoal green-ink
const RED = [0xc8, 0x4b, 0x31];      // Muted vermilion 0.1 mask
const DIVIDER = [0x7e, 0xa8, 0xb3];  // Soft strip separator

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  const stripW = n * 0.34;
  const stripH = n * 0.125;
  const stripR = n * 0.04;
  const topY = n * 0.34;
  const botY = n * 0.66;
  const cellW = n * 0.044;
  const cellH = n * 0.056;
  const cellR = n * 0.012;
  const gap = n * 0.108;

  for (let y = 0; y < n; y++) {
    const rowOff = y * (n * 3 + 1);
    data[rowOff] = 0;
    const bg = mix(BG_LIGHT, BG, y / n);
    for (let x = 0; x < n; x++) {
      let col = bg;
      const px = x + 0.5;
      const py = y + 0.5;

      // Two stacked rounded warm-paper meter strips
      const dTop = roundedRectSDF(px, py, n / 2, topY, stripW, stripH, stripR);
      const dBot = roundedRectSDF(px, py, n / 2, botY, stripW, stripH, stripR);
      col = mix(col, PAPER, Math.max(cov(dTop), cov(dBot)));

      // Soft horizontal comparison dash line between the two strips
      const dMid = roundedRectSDF(px, py, n / 2, n * 0.5, n * 0.22, n * 0.011, n * 0.008);
      col = mix(col, DIVIDER, cov(dMid) * 0.8);

      // 5 digit drums on each strip (4 dark integer + 1 vermilion 0.1 decimal)
      for (const cy of [topY, botY]) {
        for (let i = 0; i < 5; i++) {
          const cx = n / 2 + (i - 2) * gap;
          const isRed = i === 4;
          const dCell = roundedRectSDF(px, py, cx, cy, cellW, cellH, cellR);
          const c = isRed ? RED : INK;
          col = mix(col, c, cov(dCell));
          // Tiny inner highlight notch simulating a roller digit
          const barShift = cy === topY ? (i % 2 === 0 ? -0.014 : 0.012) : (i % 2 === 0 ? 0.012 : -0.014);
          const dBar = roundedRectSDF(px, py, cx, cy + n * barShift, cellW * 0.58, n * 0.009, n * 0.004);
          col = mix(col, PAPER, cov(dBar) * 0.88);
        }
      }

      const off = rowOff + 1 + x * 3;
      data[off] = col[0];
      data[off + 1] = col[1];
      data[off + 2] = col[2];
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated MeterPair icons (180, 192, 512)');
