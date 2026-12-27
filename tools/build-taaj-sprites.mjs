// Generates crisp, seamless, zero-blur 16-bit pixel-art PNG spritesheets and tiles
// for Tamari Game: Taaj ne rakh Ghare using pure integer pixel grids + Node zlib.
// Zero external dependencies; outputs transparent RGBA PNGs under public/games/taaj-ne-rakh-ghare/art/

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.cwd(), 'public/games/taaj-ne-rakh-ghare/art');
const DIRS = ['tiles', 'props', 'chars', 'bg'];
for (const d of DIRS) fs.mkdirSync(path.join(ROOT, d), { recursive: true });

// ---- Deterministic PRNG (Mulberry32) ----
function rng(seed = 1337) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Minimal RGBA Pixel Canvas ----
class Px {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = new Uint8Array(w * h * 4);
  }
  static hex(c, a = 255) {
    if (c == null) return [0, 0, 0, 0];
    if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 255];
    const s = c.replace('#', '');
    return [
      parseInt(s.slice(0, 2), 16),
      parseInt(s.slice(2, 4), 16),
      parseInt(s.slice(4, 6), 16),
      s.length === 8 ? parseInt(s.slice(6, 8), 16) : a
    ];
  }
  set(x, y, c, a = 255) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const [r, g, b, al] = Px.hex(c, a);
    if (al === 0) {
      const i = (y * this.w + x) * 4;
      this.data[i] = this.data[i + 1] = this.data[i + 2] = this.data[i + 3] = 0;
      return;
    }
    const i = (y * this.w + x) * 4;
    if (al >= 255 || this.data[i + 3] === 0) {
      this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = al;
    } else {
      const sa = al / 255;
      const da = this.data[i + 3] / 255;
      const oa = sa + da * (1 - sa);
      this.data[i]     = Math.round((r * sa + this.data[i]     * da * (1 - sa)) / oa);
      this.data[i + 1] = Math.round((g * sa + this.data[i + 1] * da * (1 - sa)) / oa);
      this.data[i + 2] = Math.round((b * sa + this.data[i + 2] * da * (1 - sa)) / oa);
      this.data[i + 3] = Math.round(oa * 255);
    }
  }
  getA(x, y) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0;
    return this.data[(y * this.w + x) * 4 + 3];
  }
  rect(x, y, w, h, c, a = 255) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c, a);
  }
  ellipse(cx, cy, rx, ry, c, a = 255) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const dx = (x + 0.5 - cx) / rx;
        const dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1.0) this.set(x, y, c, a);
      }
    }
  }
  line(x0, y0, x1, y1, c, a = 255) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
    const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      this.set(x0, y0, c, a);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }
  outline(c = '#0b0e18', diag = false) {
    const src = new Uint8Array(this.data);
    const [r, g, b, al] = Px.hex(c);
    const alpha = (x, y) => (x < 0 || y < 0 || x >= this.w || y >= this.h) ? 0 : src[(y * this.w + x) * 4 + 3];
    const dirs = diag
      ? [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]
      : [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (alpha(x, y) > 0) continue;
        if (dirs.some(([dx, dy]) => alpha(x + dx, y + dy) > 128)) {
          const i = (y * this.w + x) * 4;
          this.data[i] = r; this.data[i + 1] = g; this.data[i + 2] = b; this.data[i + 3] = al;
        }
      }
    }
  }
  blit(other, ox, oy) {
    for (let y = 0; y < other.h; y++) {
      for (let x = 0; x < other.w; x++) {
        const i = (y * other.w + x) * 4;
        const a = other.data[i + 3];
        if (a > 0) this.set(ox + x, oy + y, [other.data[i], other.data[i + 1], other.data[i + 2], a]);
      }
    }
  }
  save(rel) {
    const full = path.join(ROOT, rel);
    fs.writeFileSync(full, encodePng(this.w, this.h, this.data));
    return full;
  }
}

// ---- CRC32 & PNG Encoder ----
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}
function encodePng(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// =========================================================================
// 1. SEAMLESS SOIL / COBBLESTONE FILL (32x32)
// Matches the rich warm brown rounded cobblestones in all 4 reference images
// =========================================================================
function buildSoilTile() {
  const p = new Px(32, 32);
  const rand = rng(42);
  p.rect(0, 0, 32, 32, '#2d1407'); // deep mortar crevices

  // Draw irregular rounded river-stones wrapping toroidally for zero-seam 3x3 tiling!
  const stones = [
    { x: 4, y: 4, rx: 5.2, ry: 4.0, tone: 0 },
    { x: 16, y: 3, rx: 6.2, ry: 3.9, tone: 1 },
    { x: 27, y: 5, rx: 4.8, ry: 4.3, tone: 2 },
    { x: 9, y: 12, rx: 6.0, ry: 4.2, tone: 2 },
    { x: 21, y: 12, rx: 5.8, ry: 4.3, tone: 0 },
    { x: 31, y: 13, rx: 4.4, ry: 3.7, tone: 1 },
    { x: 4, y: 20, rx: 5.0, ry: 4.2, tone: 1 },
    { x: 15, y: 20, rx: 5.7, ry: 4.1, tone: 0 },
    { x: 27, y: 20, rx: 5.5, ry: 4.1, tone: 2 },
    { x: 10, y: 28, rx: 5.6, ry: 4.0, tone: 0 },
    { x: 22, y: 28, rx: 5.4, ry: 3.9, tone: 1 },
    { x: 31, y: 28, rx: 4.4, ry: 3.9, tone: 2 }
  ];
  const palettes = [
    ['#542810', '#87461d', '#b86a31', '#df9b55'],
    ['#48210d', '#763b17', '#a65d28', '#d48b48'],
    ['#5e2d13', '#965022', '#c27538', '#ebb06b']
  ];

  for (const s of stones) {
    const pal = palettes[s.tone];
    for (const ox of [-32, 0, 32]) {
      for (const oy of [-32, 0, 32]) {
        const cx = s.x + ox, cy = s.y + oy;
        if (cx + s.rx < -1 || cx - s.rx > 33 || cy + s.ry < -1 || cy - s.ry > 33) continue;
        // Bottom shadow rim
        p.ellipse(cx, cy + 0.6, s.rx, s.ry, '#220e05');
        // Stone body dark -> mid -> warm top
        p.ellipse(cx, cy, s.rx - 0.3, s.ry - 0.3, pal[0]);
        p.ellipse(cx - 0.2, cy - 0.4, s.rx - 0.9, s.ry - 0.9, pal[1]);
        p.ellipse(cx - 0.5, cy - 1.0, s.rx - 1.6, s.ry - 1.8, pal[2]);
        // Crisp top-left highlight pixel cluster
        p.ellipse(cx - 1.2, cy - 1.6, Math.max(1.2, s.rx * 0.42), Math.max(0.9, s.ry * 0.32), pal[3]);
      }
    }
  }
  // Tiny organic speckle & cracks
  for (let i = 0; i < 24; i++) {
    const sx = Math.floor(rand() * 32);
    const sy = Math.floor(rand() * 32);
    p.set(sx, sy, rand() > 0.5 ? '#3c1b0b' : '#efb873', 140);
  }
  p.save('tiles/soil_fill.png');
}

// =========================================================================
// 2. GRASS + ROCKY PLATFORM CAPS (16x18 each: L, M, R + border foliage!)
// Crisp individual pixelated leaves draping over rounded brown soil stones
// =========================================================================
function buildGrassCapTile(variant) {
  // 16x18 tile: lush multi-shade overhanging green leaves on top of brown rounded soil
  const p = new Px(16, 18);
  const rand = rng(variant === 'l' ? 101 : variant === 'r' ? 202 : 303);
  const xStart = variant === 'l' ? 1 : 0;
  const xEnd = variant === 'r' ? 15 : 16;

  // Rocky soil underside (y=6..17)
  p.rect(xStart, 6, xEnd - xStart, 12, '#2d1407');
  const rocks = variant === 'l'
    ? [{ x: 5, y: 11, rx: 4.1, ry: 3.2 }, { x: 13, y: 11, rx: 4.0, ry: 3.0 }, { x: 8, y: 15, rx: 4.2, ry: 2.5 }]
    : variant === 'r'
      ? [{ x: 3, y: 11, rx: 4.0, ry: 3.0 }, { x: 11, y: 11, rx: 4.1, ry: 3.2 }, { x: 8, y: 15, rx: 4.2, ry: 2.5 }]
      : [{ x: 3, y: 11, rx: 3.8, ry: 3.1 }, { x: 11, y: 11, rx: 4.4, ry: 3.1 }, { x: 7, y: 15, rx: 4.0, ry: 2.6 }, { x: 15, y: 15, rx: 3.6, ry: 2.5 }];
  for (const r of rocks) {
    p.ellipse(r.x, r.y + 0.5, r.rx, r.ry, '#4b230f');
    p.ellipse(r.x, r.y, r.rx - 0.5, r.ry - 0.5, '#8a471e');
    p.ellipse(r.x - 0.5, r.y - 0.6, r.rx - 1.3, r.ry - 1.2, '#bf7236');
    p.set(r.x - 1, r.y - 1, '#e8ac62');
  }
  // Dark shadow right under overhanging grass
  for (let x = xStart; x < xEnd; x++) {
    p.set(x, 7, '#1a0b04', 200);
    p.set(x, 8, '#1a0b04', 120);
  }

  // Lush overhanging grass tufts (individual blade/leaf silhouette!)
  const hang = variant === 'l'
    ? [6, 7, 9, 8, 6, 8, 10, 7, 6, 8, 9, 7, 6, 8, 7, 6]
    : variant === 'r'
      ? [6, 7, 9, 7, 6, 8, 10, 8, 6, 7, 9, 6, 7, 8, 7, 6]
      : [6, 8, 10, 7, 6, 9, 8, 6, 7, 10, 8, 6, 9, 7, 6, 7];

  for (let x = xStart; x < xEnd; x++) {
    const h = hang[x];
    // Dark outline bottom & top
    p.set(x, 0, '#072410');
    p.set(x, h + 1, '#092412');
    for (let y = 1; y <= h; y++) {
      if (y === 1) p.set(x, y, (x % 3 === 0) ? '#d9ff4d' : '#a3f529');
      else if (y === 2) p.set(x, y, (x % 4 === 1) ? '#9ef01a' : '#4ade1b');
      else if (y < h - 1) p.set(x, y, (x + y) % 3 === 0 ? '#22c52e' : '#16a335');
      else if (y === h - 1) p.set(x, y, '#0e7328');
      else p.set(x, y, '#09451b');
    }
    // Highlight blade tips poking upward along the top edge
    if ((x === 2 || x === 7 || x === 12) && rand() > 0.1) p.set(x, 0, '#c3f73a');
  }
  // Rounded leafy side overhangs for left/right ends
  if (variant === 'l') {
    p.rect(0, 2, 2, 5, '#072410');
    p.set(1, 2, '#9ef01a'); p.set(1, 3, '#22c52e'); p.set(1, 4, '#16a335'); p.set(1, 5, '#0e7328');
    p.rect(0, 7, 1, 10, '#200d05');
  }
  if (variant === 'r') {
    p.rect(14, 2, 2, 5, '#072410');
    p.set(14, 2, '#9ef01a'); p.set(14, 3, '#22c52e'); p.set(14, 4, '#16a335'); p.set(14, 5, '#0e7328');
    p.rect(15, 7, 1, 10, '#200d05');
  }
  // Bottom edge dark rim
  for (let x = xStart; x < xEnd; x++) p.set(x, 17, '#1b0a03');

  p.save(`tiles/grass_cap_${variant}.png`);
}

// Inner wall lush leafy foliage strips (for outer arena left/right/top borders!)
function buildBorderFoliage(side) {
  const isHoriz = side === 't';
  const w = isHoriz ? 32 : 12;
  const h = isHoriz ? 12 : 32;
  const p = new Px(w, h);
  const rand = rng(side === 'l' ? 77 : side === 'r' ? 88 : 99);
  const leaves = isHoriz ? [8, 10, 7, 9, 11, 8, 6, 9, 10, 7, 8, 10, 7, 9, 11, 8] : [7, 9, 10, 8, 6, 9, 11, 8, 7, 9, 10, 7, 6, 9, 10, 8];

  for (let i = 0; i < 32; i++) {
    const depth = Math.min(11, leaves[Math.floor(i / 2)] + (i % 2 === 0 ? 0 : -1));
    for (let d = 0; d <= depth; d++) {
      const col = d === depth ? '#072611'
        : d === 0 ? '#0e5220'
        : d === 1 ? '#16a335'
        : d <= depth - 3 ? '#22c52e'
        : d === depth - 2 ? '#59e824'
        : '#a3f529';
      if (side === 'l') p.set(d, i, col);
      else if (side === 'r') p.set(w - 1 - d, i, col);
      else p.set(i, d, col);
    }
    if (rand() > 0.78) {
      // Bright stray leaf cluster
      if (side === 'l') p.set(2 + Math.floor(rand() * 3), i, '#d9ff4d');
      else if (side === 'r') p.set(w - 3 - Math.floor(rand() * 3), i, '#d9ff4d');
      else p.set(i, 2 + Math.floor(rand() * 3), '#d9ff4d');
    }
  }
  p.save(`tiles/border_foliage_${side}.png`);
}

// Hanging mossy vine (16x28)
function buildVine() {
  const p = new Px(16, 28);
  const pts = [8, 8, 7, 7, 8, 9, 9, 8, 7, 6, 7, 8, 8, 9, 8, 7, 7, 8, 8, 7, 7, 8, 8, 8, 7, 7];
  pts.forEach((vx, y) => {
    p.set(vx, y, '#0b3818');
    p.set(vx + 1, y, '#16a335');
    if (y % 4 === 1) { p.set(vx - 1, y, '#4ade1b'); p.set(vx - 2, y + 1, '#22c52e'); p.set(vx - 3, y + 1, '#0b3818'); }
    if (y % 4 === 3) { p.set(vx + 2, y, '#a3f529'); p.set(vx + 3, y + 1, '#16a335'); p.set(vx + 4, y + 1, '#0b3818'); }
  });
  p.save('tiles/vine_hang.png');
}

// =========================================================================
// 3. CARVED DARK-GREY CASTLE STONE WALL (64x64 seamless masonry)
// Matches the central carved medieval stone structure in ALL 4 references
// =========================================================================
function buildCastleStoneWall() {
  const p = new Px(64, 64);
  const rand = rng(555);
  p.rect(0, 0, 64, 64, '#12151f'); // deep dark mortar

  const rows = [
    { y: 0, h: 10, blocks: [0, 14, 30, 44, 54] },
    { y: 11, h: 9, blocks: [0, 10, 22, 36, 48] },
    { y: 21, h: 10, blocks: [0, 16, 26, 42, 56] },
    { y: 32, h: 9, blocks: [0, 12, 28, 38, 52] },
    { y: 42, h: 10, blocks: [0, 18, 32, 46, 56] },
    { y: 53, h: 10, blocks: [0, 8, 24, 38, 50] }
  ];
  const shades = ['#2a303f', '#323849', '#3b4256', '#444c61'];

  for (const r of rows) {
    for (let i = 0; i < r.blocks.length; i++) {
      const x0 = r.blocks[i];
      const x1 = i + 1 < r.blocks.length ? r.blocks[i + 1] - 1 : 63;
      const bw = x1 - x0;
      const base = shades[Math.floor(rand() * shades.length)];
      // Slight rounded corners via missing mortar pixels
      for (let yy = r.y; yy < r.y + r.h; yy++) {
        for (let xx = x0; xx <= x1; xx++) {
          const isCorner = (yy === r.y || yy === r.y + r.h - 1) && (xx === x0 || xx === x1);
          if (isCorner) continue;
          let col = base;
          if (yy === r.y) col = '#68738c'; // top bevel highlight
          else if (yy === r.y + 1 && xx > x0) col = '#535c73';
          else if (yy === r.y + r.h - 1) col = '#1d212e'; // bottom shadow
          else if (xx === x0) col = '#4f586e';
          else if (xx === x1) col = '#202431';
          p.set(xx, yy, col);
        }
      }
      // Subtle pixel surface pitting & cracks
      if (bw > 8 && rand() > 0.45) {
        const cx = x0 + 3 + Math.floor(rand() * (bw - 5));
        const cy = r.y + 2 + Math.floor(rand() * (r.h - 4));
        p.set(cx, cy, '#1d212e');
        p.set(cx + 1, cy + 1, '#1d212e');
      }
      if (rand() > 0.72) {
        const sx = x0 + 2 + Math.floor(rand() * Math.max(1, bw - 3));
        p.set(sx, r.y + 2, '#7c87a1');
      }
      // Occasional tiny moss fleck inside mortar
      if (rand() > 0.85) p.set(x0, r.y + r.h, '#2e6b37');
    }
  }
  p.save('tiles/castle_stone_wall.png');
}

// Wooden bridge (32x12), Wooden ladder (20x24), Crystal ladder (20x24), Column (24x48), Gothic Window (36x52), Door (32x44), Chain (8x16), Side arrows
function buildPropsAndStructures() {
  // Wooden Bridge (32x12)
  {
    const p = new Px(32, 12);
    p.rect(0, 1, 32, 8, '#2b1306');
    p.rect(0, 2, 32, 2, '#c8772e');
    p.rect(0, 4, 32, 2, '#9a4f1b');
    p.rect(0, 6, 32, 2, '#642d0d');
    for (let x = 0; x < 32; x += 8) {
      p.rect(x, 1, 1, 8, '#2b1306');
      p.set(x + 2, 3, '#e2a45c'); // plank highlight
      p.set(x + 6, 5, '#475569'); // iron bolt
      p.set(x + 2, 7, '#475569');
    }
    // Rope lashings at bottom
    p.rect(0, 9, 32, 2, '#1e0c03');
    for (let x = 4; x < 32; x += 8) p.rect(x, 9, 2, 2, '#92400e');
    p.save('tiles/wood_bridge.png');
  }

  // Wooden Ladder (20x24 tileable)
  {
    const p = new Px(20, 24);
    for (const rx of [2, 14]) {
      p.rect(rx, 0, 4, 24, '#2b1306');
      p.rect(rx + 1, 0, 2, 24, '#9a4f1b');
      p.rect(rx + 1, 0, 1, 24, '#c8772e');
    }
    for (const ry of [4, 12, 20]) {
      p.rect(2, ry, 16, 4, '#2b1306');
      p.rect(3, ry + 1, 14, 1, '#d98636');
      p.rect(3, ry + 2, 14, 1, '#7c3f14');
      p.set(4, ry + 1, '#94a3b8'); p.set(15, ry + 1, '#94a3b8');
    }
    p.save('tiles/wood_ladder.png');
  }

  // Crystal Climb Blocks (20x24 tileable)
  {
    const p = new Px(20, 24);
    for (const y0 of [2, 14]) {
      p.rect(3, y0, 14, 10, '#091b3e');
      p.rect(4, y0 + 1, 12, 8, '#1d4ed8');
      p.rect(5, y0 + 2, 10, 6, '#38bdf8');
      p.rect(5, y0 + 2, 8, 2, '#bae6fd');
      p.rect(6, y0 + 3, 4, 1, '#ffffff');
      p.rect(5, y0 + 7, 10, 1, '#1e3a8a');
    }
    p.save('tiles/crystal_ladder.png');
  }

  // Fluted Stone Column (24x48)
  {
    const p = new Px(24, 48);
    // Shaft
    p.rect(4, 6, 16, 36, '#1a202c');
    p.rect(5, 6, 14, 36, '#475569');
    p.rect(6, 6, 4, 36, '#94a3b8');
    p.rect(7, 6, 2, 36, '#cbd5e1');
    p.rect(13, 6, 2, 36, '#334155');
    p.rect(16, 6, 3, 36, '#1e293b');
    // Capital & plinth
    for (const y0 of [0, 42]) {
      p.rect(1, y0, 22, 6, '#111827');
      p.rect(2, y0 + 1, 20, 4, '#64748b');
      p.rect(2, y0 + 1, 20, 1, '#cbd5e1');
      p.rect(2, y0 + 4, 20, 1, '#334155');
    }
    p.save('tiles/stone_column.png');
  }

  // Arched Gothic Stained-Glass Blue Window (36x52)
  {
    const p = new Px(36, 52);
    // Outer stone arch frame
    for (let y = 0; y < 52; y++) {
      for (let x = 0; x < 36; x++) {
        const inArch = y < 18
          ? ((x - 17.5) ** 2 + (y - 18) ** 2) <= 17.5 ** 2
          : (x >= 0 && x < 36 && y < 52);
        if (!inArch) continue;
        p.set(x, y, (x === 0 || x === 35 || y === 51) ? '#111827' : '#475569');
      }
    }
    // Bevel highlight on left arch stone
    for (let y = 2; y < 50; y++) {
      const wIn = y < 18 ? ((17.5) ** 2 - (y - 18) ** 2) ** 0.5 : 14;
      const lx = Math.round(17.5 - wIn + 2);
      p.set(lx, y, '#94a3b8');
    }
    // Inner glowing royal blue glass
    for (let y = 5; y < 48; y++) {
      for (let x = 5; x < 31; x++) {
        const inGlass = y < 18
          ? ((x - 17.5) ** 2 + (y - 18) ** 2) <= 12.5 ** 2
          : (x >= 5 && x <= 30 && y <= 47);
        if (!inGlass) continue;
        const grad = (48 - y) / 43;
        let col = grad > 0.72 ? '#0c3085' : grad > 0.42 ? '#1d4ed8' : grad > 0.18 ? '#2563eb' : '#38bdf8';
        if (x + y < 38 && x >= 8 && x <= 16 && y >= 14 && y <= 34) col = '#60a5fa';
        if (x >= 10 && x <= 12 && y >= 16 && y <= 28) col = '#bae6fd';
        // Leaded iron crossbars
        if (x === 17 || x === 18 || y === 26 || y === 38) col = '#111827';
        p.set(x, y, col);
      }
    }
    // Bottom sill
    p.rect(1, 47, 34, 4, '#111827');
    p.rect(2, 48, 32, 1, '#94a3b8');
    p.rect(2, 49, 32, 1, '#334155');
    p.save('tiles/gothic_window.png');
  }

  // Arched Castle Door (32x44) — matches 8P bottom doors
  {
    const p = new Px(32, 44);
    for (let y = 0; y < 44; y++) {
      for (let x = 0; x < 32; x++) {
        const inFrame = y < 16 ? ((x - 15.5) ** 2 + (y - 16) ** 2) <= 15.5 ** 2 : true;
        if (!inFrame) continue;
        p.set(x, y, '#1e293b');
      }
    }
    for (let y = 3; y < 43; y++) {
      for (let x = 3; x < 29; x++) {
        const inArch = y < 16 ? ((x - 15.5) ** 2 + (y - 16) ** 2) <= 12.5 ** 2 : true;
        if (!inArch) continue;
        p.set(x, y, '#475569');
      }
    }
    for (let y = 6; y < 43; y++) {
      for (let x = 6; x < 26; x++) {
        const inDoor = y < 16 ? ((x - 15.5) ** 2 + (y - 16) ** 2) <= 9.5 ** 2 : true;
        if (!inDoor) continue;
        const g = (43 - y) / 37;
        p.set(x, y, g > 0.55 ? '#0d3178' : g > 0.25 ? '#1e40af' : '#38bdf8');
      }
    }
    p.save('tiles/castle_door.png');
  }

  // Hanging iron chain (8x16 tileable)
  {
    const p = new Px(8, 16);
    for (const y0 of [0, 8]) {
      p.rect(2, y0, 4, 8, '#0f172a');
      p.rect(3, y0 + 1, 2, 6, '#94a3b8');
      p.rect(3, y0 + 2, 2, 4, '#0f172a');
      p.set(3, y0 + 1, '#e2e8f0');
      p.rect(3, y0 + 6, 2, 3, '#64748b');
    }
    p.save('tiles/hanging_chain.png');
  }

  // Stone stairs block for 8P (64x48)
  {
    const p = new Px(64, 48);
    for (let step = 0; step < 6; step++) {
      const sx = step * 10;
      const sy = 40 - step * 8;
      p.rect(sx, sy, 14, 48 - sy, '#161b26');
      p.rect(sx + 1, sy + 1, 12, 6, '#475569');
      p.rect(sx + 1, sy + 1, 12, 2, '#94a3b8');
      p.rect(sx + 1, sy + 7, 12, 40 - sy, '#283042');
      // Subtle brick seams
      for (let by = sy + 12; by < 48; by += 8) p.rect(sx + 1, by, 12, 1, '#161b26');
    }
    p.save('tiles/stone_stairs.png');
  }

  // Side Golden Arrows (14x22)
  for (const dir of ['l', 'r']) {
    const p = new Px(14, 22);
    for (let y = 0; y < 22; y++) {
      const dy = Math.abs(y - 10.5);
      const len = Math.round(12 - dy * 1.15);
      for (let i = 0; i < len; i++) {
        const x = dir === 'r' ? i + 1 : 13 - i;
        let col = i === 0 || dy > 9.5 - i * 0.85 ? '#451a03' : y < 10 ? '#fde047' : '#f59e0b';
        if (y === 9 && i > 1 && i < len - 1) col = '#fef9c3';
        p.set(x, y, col);
      }
    }
    p.outline('#451a03');
    p.save(`tiles/side_arrow_${dir}.png`);
  }

  // Golden Royal Jeweled Crown (32x24) — Matches all 4 reference images closely!
  {
    const p = new Px(32, 24);
    // Base royal band (y=12..21)
    for (let y = 12; y <= 20; y++) {
      const inset = y === 12 ? 3 : y <= 16 ? 4 : 5;
      for (let x = inset; x < 32 - inset; x++) {
        const col = y === 12 ? '#fef08a'
          : y <= 14 ? '#fde047'
          : y <= 17 ? '#f59e0b'
          : y <= 19 ? '#d97706'
          : '#92400e';
        p.set(x, y, col);
      }
    }
    // 3 flared royal crown spires (left, tall center, right)
    const drawSpire = (cx, topY, halfBase) => {
      for (let y = topY; y <= 13; y++) {
        const t = (y - topY) / (13 - topY);
        const w = Math.max(1, Math.round(halfBase * t + 0.8));
        for (let x = cx - w; x <= cx + w; x++) {
          let col = '#f59e0b';
          if (x <= cx - w + 1) col = '#fef08a';
          else if (x < cx) col = '#fde047';
          else if (x >= cx + w - 1) col = '#b45309';
          p.set(x, y, col);
        }
      }
    // Rounded flared royal pearl tip + crisp outer outline
    p.ellipse(cx, topY - 0.8, 1.8, 1.8, '#fde047');
    p.set(cx - 1, topY - 1, '#ffffff');
  };
  drawSpire(5, 7, 3.6);
  drawSpire(26, 7, 3.6);
  drawSpire(16, 4, 4.6);
    // Golden bottom decorative rim
    for (let x = 5; x < 27; x++) p.set(x, 19, x % 2 === 0 ? '#fef08a' : '#d97706');
    // Jewels: big central crimson ruby + cyan/emerald side gems!
    p.rect(13, 14, 6, 4, '#991b1b');
    p.rect(14, 14, 4, 3, '#ef4444');
    p.set(14, 14, '#fca5a5'); p.set(15, 14, '#ffffff');
    p.rect(7, 15, 3, 3, '#0e7490'); p.set(8, 15, '#67e8f9');
    p.rect(22, 15, 3, 3, '#166534'); p.set(23, 15, '#4ade80');
    // Rich crisp dark brown-black pixel outline
    p.outline('#3b1704');
    p.save('props/crown.png');
  }

  // Medieval Battle Axe (56x36) — Iconic double-winged crescent Viking steel blade + oak handle
  {
    const p = new Px(56, 36);
    // Wooden oak shaft running horizontally (y=16..19, x=2..42)
    for (let x = 2; x <= 43; x++) {
      p.set(x, 16, '#d98636');
      p.set(x, 17, '#9a4f1b');
      p.set(x, 18, '#6b310f');
      p.set(x, 19, '#3f1a06');
      if (x === 8 || x === 9 || x === 22 || x === 23) {
        p.set(x, 16, '#78350f'); p.set(x, 17, '#451a03'); p.set(x, 18, '#78350f');
      }
    }
    // Iron pommel cap
    p.rect(1, 14, 4, 8, '#334155'); p.rect(2, 15, 2, 3, '#cbd5e1');
    // Iron socket collar around shaft
    p.rect(35, 13, 8, 10, '#334155');
    p.rect(36, 14, 6, 3, '#94a3b8');
    p.rect(36, 19, 6, 3, '#1e293b');
    // Sweeping crescent upper & lower axe wings (unmistakable battle-axe silhouette!)
    for (let y = 2; y <= 33; y++) {
      const dy = Math.abs(y - 17.5);
      if (dy < 2.2) continue; // center socket stays solid
      const t = dy / 16.0;
      const inner = Math.round(35 - t * t * 9 + (dy < 7 ? 3 : 0));
      const outer = Math.round(52 - (t - 0.55) * (t - 0.55) * 14);
      for (let x = inner; x <= outer; x++) {
        let col = '#64748b';
        if (x >= outer - 1) col = '#ffffff'; // razor-bright curved cutting edge
        else if (x >= outer - 3) col = '#e2e8f0';
        else if (x <= inner + 2) col = '#334155';
        else if (y < 15) col = '#94a3b8';
        else if (y > 20) col = '#475569';
        p.set(x, y, col);
      }
    }
    // Gleaming spear point along shaft tip
    p.rect(42, 15, 9, 6, '#64748b');
    p.rect(43, 16, 7, 2, '#e2e8f0');
    p.rect(50, 17, 3, 2, '#ffffff');
    // Rivets
    p.set(38, 15, '#e2e8f0'); p.set(38, 20, '#0f172a');
    p.outline('#0f172a');
    p.save('props/axe.png');
  }

  // Metallic Spike Single (20x20) & Triple Cluster (36x20) — razor-sharp 1px silver tips
  const drawSpike = (p, cx, baseY, halfW, h) => {
    for (let y = baseY - h; y <= baseY; y++) {
      const t = (y - (baseY - h)) / h;
      if (t < 0.08) { p.set(cx, y, '#ffffff'); continue; }
      const w = halfW * t;
      for (let x = Math.round(cx - w); x <= Math.round(cx + w); x++) {
        let col = '#94a3b8';
        if (x < cx) col = (x <= cx - w + 0.9) ? '#ffffff' : '#e2e8f0';
        else if (x > cx + 0.5) col = '#475569';
        p.set(x, y, col);
      }
    }
    // Small dark rocky mounting plinth at bottom
    p.rect(Math.round(cx - halfW), baseY, Math.round(halfW * 2) + 1, 2, '#1e293b');
    p.rect(Math.round(cx - halfW) + 1, baseY, Math.round(halfW * 2) - 1, 1, '#64748b');
  };
  {
    const p = new Px(20, 20);
    drawSpike(p, 10, 17, 6.8, 15);
    p.outline('#0f172a');
    p.save('props/spike_single.png');
  }
  {
    const p = new Px(36, 20);
    drawSpike(p, 7, 17, 4.2, 11);
    drawSpike(p, 18, 17, 5.2, 15);
    drawSpike(p, 29, 17, 4.2, 11);
    p.outline('#0f172a');
    p.save('props/spike_cluster.png');
  }

  // Glowing Faceted Blue Crystal Gem (20x20)
  {
    const p = new Px(20, 20);
    p.rect(4, 4, 12, 12, '#0284c7');
    p.rect(5, 5, 10, 10, '#0ea5e9');
    p.rect(6, 6, 8, 8, '#38bdf8');
    p.rect(7, 7, 6, 6, '#bae6fd');
    p.rect(8, 8, 3, 3, '#ffffff');
    // Subtle dark facet bevels
    p.rect(12, 6, 2, 8, '#0284c7');
    p.rect(6, 12, 8, 2, '#0369a1');
    p.outline('#082f49');
    p.save('props/blue_gem.png');
  }
}

// =========================================================================
// 4. 8 DISTINCT 7-FRAME ANIMATED PIXEL CHARACTERS (168x26 spritesheet each!)
// Frames: 0=idle, 1=runA, 2=runB, 3=jump, 4=fall, 5=land, 6=attack
// =========================================================================
const CHAR_SPECS = [
  { id: 0, name: 'blue',   hair: '#fde047', hairSh: '#d97706', hat: null,      hatBr: null,      shirt: '#f8fafc', accent: '#3b82f6', pants: '#1d4ed8', boot: '#78350f' },
  { id: 1, name: 'red',    hair: '#5c2c12', hairSh: '#3b1704', hat: '#ef4444', hatBr: '#991b1b', shirt: '#f8fafc', accent: '#ef4444', pants: '#1d4ed8', boot: '#451a03' },
  { id: 2, name: 'green',  hair: '#7e22ce', hairSh: '#4c1d95', hat: '#22c55e', hatBr: '#15803d', shirt: '#22c55e', accent: '#16a34a', pants: '#14532d', boot: '#3b1704' },
  { id: 3, name: 'yellow', hair: '#92400e', hairSh: '#5c2c12', hat: null,      hatBr: null,      shirt: '#f59e0b', accent: '#facc15', pants: '#78350f', boot: '#2d1407' },
  { id: 4, name: 'purple', hair: '#a855f7', hairSh: '#6b21a8', hat: null,      hatBr: null,      shirt: '#7e22ce', accent: '#c084fc', pants: '#4c1d95', boot: '#1e1b4b' },
  { id: 5, name: 'orange', hair: '#5c2c12', hairSh: '#3b1704', hat: '#f97316', hatBr: '#c2410c', shirt: '#f97316', accent: '#fb923c', pants: '#7c2d12', boot: '#2d1407' },
  { id: 6, name: 'cyan',   hair: '#155e75', hairSh: '#083344', hat: '#06b6d4', hatBr: '#0e7490', shirt: '#0891b2', accent: '#22d3ee', pants: '#164e63', boot: '#0f172a' },
  { id: 7, name: 'pink',   hair: '#831843', hairSh: '#500724', hat: '#ec4899', hatBr: '#be185d', shirt: '#ec4899', accent: '#f472b6', pants: '#9d174d', boot: '#3b0764' }
];

function drawCharFrame(spec, frameIdx) {
  const p = new Px(24, 26);
  // Crisp natural frame-based squash/stretch, head bob, stride & arm swing (no gaps, no merged legs!)
  const squash = frameIdx === 5 ? 1 : 0;
  const bob = frameIdx === 1 ? -1 : frameIdx === 2 ? 0 : frameIdx === 3 ? -1 : frameIdx === 4 ? 0 : squash;
  const strideL = frameIdx === 1 ? -1 : frameIdx === 2 ? 0 : frameIdx === 3 ? -1 : frameIdx === 4 ? -1 : 0;
  const strideR = frameIdx === 1 ? 1 : frameIdx === 2 ? 0 : frameIdx === 3 ? 1 : frameIdx === 4 ? 1 : 0;
  const liftL = frameIdx === 1 ? 0 : frameIdx === 2 ? -1 : frameIdx === 3 ? -1 : frameIdx === 4 ? -1 : 0;
  const liftR = frameIdx === 1 ? -1 : frameIdx === 2 ? 0 : frameIdx === 3 ? 0 : frameIdx === 4 ? -1 : 0;
  const armBackX = frameIdx === 6 ? 5 : 4;
  const armFwdOff = frameIdx === 6 ? 2 : (frameIdx === 1 ? 1 : 0);

  const hy = 3 + bob;
  // Legs & laced boots (clean 2px center gap between pants legs on every frame!)
  const ly = 19 + bob;
  p.rect(7 + strideL, ly + liftL, 4, 4, spec.pants);
  p.rect(6 + strideL, ly + 3 + liftL, 5, 2, spec.boot);
  p.rect(13 + strideR, ly + liftR, 4, 4, spec.pants);
  p.rect(13 + strideR, ly + 3 + liftR, 5, 2, spec.boot);

  // Back arm (always solidly attached to torso at x=7!)
  p.rect(armBackX, 14 + bob, 3, 4, spec.shirt);
  p.rect(armBackX, 17 + bob, 3, 2, '#fed7aa');

  // Torso jacket + player-colored vest/stripe
  p.rect(7, 13 + bob + squash, 10, 6 - squash, spec.shirt);
  p.rect(8, 14 + bob + squash, 8, 3, spec.accent);
  p.rect(7, 17 + bob, 10, 2, spec.pants); // belt/waist

  // Front arm (reaches forward during frame 6 attack!)
  p.rect(16 + (frameIdx === 6 ? 1 : 0), 13 + bob - (frameIdx === 6 ? 1 : 0), 3, 4, spec.shirt);
  p.rect(16 + armFwdOff, 15 + bob - (frameIdx === 6 ? 1 : 0), 3, 2, '#fed7aa');
  if (frameIdx === 6) {
    p.rect(20, 14 + bob, 2, 2, '#fde047'); // spark punch/cast glint
    p.set(22, 13 + bob, '#ffffff');
  }

  // Rounded chibi head & face (facing right; game flips horizontally for left)
  p.rect(6, hy + 4, 12, 6, '#fdba74');
  p.rect(6, hy + 4, 12, 4, '#fed7aa');
  // Rosy cheek + crisp expressive eyes
  p.set(16, hy + 7, '#fca5a5');
  p.rect(12, hy + 5, 2, 3, '#0f172a');
  p.set(12, hy + 5, '#ffffff');
  p.rect(15, hy + 5, 2, 3, '#0f172a');
  p.set(15, hy + 5, '#ffffff');
  p.set(14, hy + 8, '#c2410c'); // subtle grin

  // Hair or Baseball Cap/Beanie
  if (spec.hat) {
    // Side hair tufts peeking under cap
    p.rect(5, hy + 4, 2, 4, spec.hair);
    p.rect(5, hy, 13, 4, spec.hat);
    p.rect(6, hy + 1, 11, 2, spec.hat);
    p.rect(6, hy, 8, 1, '#ffffff', 90); // top cap sheen
    p.rect(12, hy + 3, 8, 2, spec.hatBr); // forward cap brim
    p.rect(5, hy + 3, 12, 1, spec.hatBr);
  } else {
    // Natural jagged spiky hero hair (matches reference hero silhouette!)
    p.rect(5, hy + 1, 14, 4, spec.hair);
    p.rect(5, hy + 3, 2, 5, spec.hairSh);
    p.rect(6, hy, 3, 2, spec.hair);
    p.set(7, hy - 1, spec.hair);
    p.rect(10, hy - 1, 4, 2, spec.hair);
    p.set(11, hy - 2, spec.hair); p.set(12, hy - 2, spec.hair);
    p.rect(15, hy, 3, 2, spec.hair);
    p.set(16, hy - 1, spec.hair);
    p.set(7, hy + 1, '#ffffff', 110);
    p.set(12, hy, '#ffffff', 110);
    // Shaded side locks
    p.set(18, hy + 3, spec.hairSh);
  }

  p.outline('#0a0d1a');
  return p;
}

function buildCharacters() {
  for (const spec of CHAR_SPECS) {
    const sheet = new Px(24 * 7, 26);
    for (let f = 0; f < 7; f++) sheet.blit(drawCharFrame(spec, f), f * 24, 0);
    sheet.save(`chars/hero_${spec.name}.png`);
  }
}

// =========================================================================
// 5. LAYERED NIGHTTIME BACKGROUND & PARALLAX ASSETS
// =========================================================================
function buildBackgrounds() {
  // Full cratered pixel Moon (64x64)
  {
    const p = new Px(64, 64);
    p.ellipse(31.5, 31.5, 25, 25, '#dbeafe');
    p.ellipse(30.5, 30.5, 24, 24, '#f1f5f9');
    p.ellipse(29, 28, 20, 20, '#ffffff');
    // Subtle craters
    for (const [cx, cy, rx, ry] of [[22, 24, 4.5, 3.8], [39, 34, 5.2, 4.4], [28, 42, 3.4, 2.8], [41, 20, 3.0, 2.5], [17, 36, 2.6, 2.2]]) {
      p.ellipse(cx, cy, rx, ry, '#cbd5e1');
      p.ellipse(cx - 0.5, cy - 0.5, rx - 1.0, ry - 0.8, '#e2e8f0');
    }
    p.save('bg/moon.png');
  }

  // Layered Night Clouds (192x48 seamless)
  {
    const p = new Px(192, 48);
    const puffs = [
      [20, 32, 16, 9], [36, 26, 18, 12], [56, 31, 17, 10], [74, 34, 14, 8],
      [112, 30, 18, 10], [134, 22, 22, 14], [156, 28, 18, 11], [176, 33, 15, 8]
    ];
    for (const [cx, cy, rx, ry] of puffs) p.ellipse(cx, cy, rx, ry, '#17376e');
    for (const [cx, cy, rx, ry] of puffs) p.ellipse(cx, cy - 2, rx - 1, ry - 1, '#245299');
    for (const [cx, cy, rx, ry] of puffs) p.ellipse(cx - 1, cy - 4, rx - 4, ry - 4, '#3d72bd');
    p.save('bg/clouds.png');
  }

  // Fantasy Castle Silhouette (144x200) — full headroom so grand spire flag never clips!
  {
    const p = new Px(144, 200);
    const body = '#0c2142', dark = '#07152e', rim = '#1d457a';
    const yo = 18;
    // Base keep
    p.rect(24, 96 + yo, 96, 86, body);
    p.rect(24, 96 + yo, 4, 86, rim);
    p.rect(112, 96 + yo, 8, 86, dark);
    // Battlements
    for (let x = 24; x < 120; x += 12) p.rect(x, 88 + yo, 7, 10, body);
    // Side towers
    const drawTower = (tx, topY, w, h, spireH) => {
      topY += yo;
      p.rect(tx, topY, w, h, body);
      p.rect(tx, topY, 3, h, rim);
      p.rect(tx + w - 4, topY, 4, h, dark);
      for (let y = 0; y < spireH; y++) {
        const half = Math.round(((y / spireH) * (w / 2 + 4)));
        const cx = tx + Math.floor(w / 2);
        p.rect(cx - half, topY - spireH + y, half * 2, 1, y % 4 === 0 ? '#163869' : '#0b1e3b');
      }
      // Flagpole + waving banner
      p.rect(tx + Math.floor(w / 2), topY - spireH - 12, 2, 12, rim);
      p.rect(tx + Math.floor(w / 2) + 2, topY - spireH - 11, 8, 5, '#3b82f6');
      p.rect(tx + Math.floor(w / 2) + 2, topY - spireH - 11, 8, 1, '#93c5fd');
    };
    drawTower(18, 62, 22, 120, 28);
    drawTower(104, 66, 22, 116, 24);
    drawTower(42, 48, 20, 62, 22);
    drawTower(84, 52, 20, 58, 20);
    drawTower(60, 34, 26, 74, 30); // grand central spire
    // Glowing golden castle windows
    const wins = [[27, 74], [27, 94], [49, 64], [70, 54], [70, 74], [91, 66], [112, 78], [46, 116], [70, 114], [92, 118], [58, 138], [82, 138]];
    for (const [wx, wy] of wins) {
      p.rect(wx - 1, wy + yo - 1, 6, 9, '#f59e0b', 90);
      p.rect(wx, wy + yo, 4, 7, '#fde047');
      p.rect(wx, wy + yo, 2, 3, '#fef9c3');
    }
    p.save('bg/castle_bg.png');
  }

  // Far Mountain Range (320x96 seamless)
  {
    const p = new Px(320, 96);
    const peaks = [
      [0, 58], [28, 34], [52, 48], [86, 18], [124, 52],
      [158, 28], [192, 54], [226, 14], [268, 46], [296, 30], [320, 58]
    ];
    for (let x = 0; x < 320; x++) {
      let yTop = 60;
      for (let i = 0; i < peaks.length - 1; i++) {
        const [x0, y0] = peaks[i], [x1, y1] = peaks[i + 1];
        if (x >= x0 && x <= x1) {
          const t = (x - x0) / (x1 - x0);
          yTop = Math.round(y0 + (y1 - y0) * t + Math.sin(x * 0.18) * 1.5);
          break;
        }
      }
      for (let y = yTop; y < 96; y++) {
        p.set(x, y, y < yTop + 4 ? '#1c4d8a' : y < 56 ? '#103466' : '#0b254c');
      }
    }
    p.save('bg/mountains_far.png');
  }

  // Mid Pine Forest Silhouettes (320x112 seamless)
  {
    const p = new Px(320, 112);
    const rand = rng(900);
    for (let x = 8; x < 320; x += 18) {
      const th = 42 + Math.floor(rand() * 44);
      const base = 112;
      const top = base - th;
      const tiers = 4 + Math.floor(rand() * 2);
      const col = rand() > 0.4 ? '#082440' : '#0c304f';
      const rim = '#1b5578';
      for (let t = 0; t < tiers; t++) {
        const ty0 = top + Math.floor((th * 0.72 * t) / tiers);
        const ty1 = top + Math.floor((th * 0.85 * (t + 1)) / tiers) + 10;
        const maxW = 5 + Math.floor((t + 1) * 3.2);
        for (let y = ty0; y < Math.min(base, ty1); y++) {
          const hw = Math.round(((y - ty0) / Math.max(1, ty1 - ty0)) * maxW);
          p.rect(x - hw, y, hw * 2 + 1, 1, col);
          p.set(x - hw, y, rim); // subtle moonlit pine edge
        }
      }
      p.rect(x - 1, base - 16, 3, 16, '#051526');
    }
    p.save('bg/pines_mid.png');
  }
}

buildSoilTile();
buildGrassCapTile('l');
buildGrassCapTile('m');
buildGrassCapTile('r');
buildBorderFoliage('l');
buildBorderFoliage('r');
buildBorderFoliage('t');
buildVine();
buildCastleStoneWall();
buildPropsAndStructures();
buildCharacters();
buildBackgrounds();

console.log('Generated all Taaj ne rakh Ghare pixel-art PNG assets into:', ROOT);
