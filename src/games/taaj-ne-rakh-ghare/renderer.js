// Modular crisp 16-bit pixel-art Canvas 2D renderer for Taaj ne rakh Ghare.
// Strictly separated by layer: background, parallax scenery, outer border,
// castle stone structures, grass platforms, bridges/ladders, hazards, gems,
// royal crown, 7-frame animated characters, player HUD panels, and FX.

export const ARENA_W = 1280;
export const ARENA_H = 720;

const ART_BASE = 'public/games/taaj-ne-rakh-ghare/art';

const ASSET_MANIFEST = {
  // Background & parallax
  moon: 'bg/moon.png',
  clouds: 'bg/clouds.png',
  castleBg: 'bg/castle_bg.png',
  mountainsFar: 'bg/mountains_far.png',
  pinesMid: 'bg/pines_mid.png',
  // Tiles & structures
  soilFill: 'tiles/soil_fill.png',
  grassCapL: 'tiles/grass_cap_l.png',
  grassCapM: 'tiles/grass_cap_m.png',
  grassCapR: 'tiles/grass_cap_r.png',
  borderL: 'tiles/border_foliage_l.png',
  borderR: 'tiles/border_foliage_r.png',
  borderT: 'tiles/border_foliage_t.png',
  vineHang: 'tiles/vine_hang.png',
  castleStone: 'tiles/castle_stone_wall.png',
  woodBridge: 'tiles/wood_bridge.png',
  woodLadder: 'tiles/wood_ladder.png',
  crystalLadder: 'tiles/crystal_ladder.png',
  stoneColumn: 'tiles/stone_column.png',
  gothicWindow: 'tiles/gothic_window.png',
  castleDoor: 'tiles/castle_door.png',
  hangingChain: 'tiles/hanging_chain.png',
  stoneStairs: 'tiles/stone_stairs.png',
  sideArrowL: 'tiles/side_arrow_l.png',
  sideArrowR: 'tiles/side_arrow_r.png',
  // Props, collectibles & hazards
  crown: 'props/crown.png',
  axe: 'props/axe.png',
  spikeSingle: 'props/spike_single.png',
  spikeCluster: 'props/spike_cluster.png',
  blueGem: 'props/blue_gem.png',
  // 8 animated 7-frame character spritesheets (24x26 per frame)
  hero_blue: 'chars/hero_blue.png',
  hero_red: 'chars/hero_red.png',
  hero_green: 'chars/hero_green.png',
  hero_yellow: 'chars/hero_yellow.png',
  hero_purple: 'chars/hero_purple.png',
  hero_orange: 'chars/hero_orange.png',
  hero_cyan: 'chars/hero_cyan.png',
  hero_pink: 'chars/hero_pink.png'
};

const CHAR_SPRITE_KEYS = [
  'hero_blue', 'hero_red', 'hero_green', 'hero_yellow',
  'hero_purple', 'hero_orange', 'hero_cyan', 'hero_pink'
];

export async function loadTaajSprites(target = {}) {
  if (typeof Image === 'undefined') return target;
  const entries = Object.entries(ASSET_MANIFEST);
  await Promise.all(entries.map(([key, rel]) => new Promise(resolve => {
    const img = new Image();
    img.onload = () => { target[key] = img; resolve(); };
    img.onerror = () => resolve();
    img.src = `${ART_BASE}/${rel}`;
  })));
  return target;
}

// Tile helper — draws an image repeated cleanly inside a rect with zero stretch
function drawTiled(g, img, x, y, w, h, tileW, tileH) {
  if (!img) return false;
  for (let ty = y; ty < y + h; ty += tileH) {
    const ch = Math.min(tileH, y + h - ty);
    const sh = img.height * (ch / tileH);
    for (let tx = x; tx < x + w; tx += tileW) {
      const cw = Math.min(tileW, x + w - tx);
      const sw = img.width * (cw / tileW);
      g.drawImage(img, 0, 0, sw, sh, Math.round(tx), Math.round(ty), Math.ceil(cw), Math.ceil(ch));
    }
  }
  return true;
}

// ---- 1. Night Sky, Stars & Full Moon ----
export function drawNightBackground(g, sprites, tSec) {
  const sky = g.createLinearGradient(0, 0, 0, ARENA_H);
  sky.addColorStop(0, '#07163a');
  sky.addColorStop(0.38, '#0c2c6b');
  sky.addColorStop(0.75, '#164d94');
  sky.addColorStop(1, '#1f5ea1');
  g.fillStyle = sky;
  g.fillRect(0, 0, ARENA_W, ARENA_H);

  // Crisp twinkling stars with subtle blue-white sparkle cross on bright ones
  for (let i = 0; i < 64; i++) {
    const sx = (i * 197 + 41) % (ARENA_W - 60) + 30;
    const sy = (i * 79 + 38) % 360;
    const tw = 0.45 + 0.55 * Math.sin(tSec * 2.1 + i * 1.7);
    g.globalAlpha = tw;
    g.fillStyle = i % 5 === 0 ? '#fef9c3' : i % 3 === 0 ? '#e0f2fe' : '#93c5fd';
    const sz = i % 7 === 0 ? 4 : i % 3 === 0 ? 3 : 2;
    g.fillRect(sx, sy, sz, sz);
    if (i % 9 === 0 && tw > 0.72) {
      g.fillRect(sx - 2, sy + 1, sz + 4, 1);
      g.fillRect(sx + 1, sy - 2, 1, sz + 4);
    }
  }
  g.globalAlpha = 1;

  // Full cratered pixel Moon (shifted cleanly left of TR player score panel)
  const moonX = 1044;
  const moonY = 132;
  if (typeof g.createRadialGradient === 'function') {
    const mg = g.createRadialGradient(moonX, moonY, 22, moonX, moonY, 118);
    mg.addColorStop(0, 'rgba(230,244,255,0.52)');
    mg.addColorStop(0.42, 'rgba(120,180,255,0.22)');
    mg.addColorStop(1, 'rgba(40,100,200,0)');
    g.fillStyle = mg;
    g.beginPath(); g.arc(moonX, moonY, 118, 0, Math.PI * 2); g.fill();
  }
  if (sprites.moon) {
    g.drawImage(sprites.moon, moonX - 60, moonY - 60, 120, 120);
  } else {
    g.fillStyle = '#f1f5f9';
    g.beginPath(); g.arc(moonX, moonY, 46, 0, Math.PI * 2); g.fill();
  }
}

// ---- 2. Parallax Scenery: Clouds, Far Mountains, Distant Castle, Pine Forest ----
export function drawParallaxScenery(g, sprites, tSec) {
  // Slowly drifting moonlit pixel clouds
  if (sprites.clouds) {
    const drift = (tSec * 8) % 384;
    g.globalAlpha = 0.72;
    for (let x = -384; x < ARENA_W + 384; x += 384) {
      g.drawImage(sprites.clouds, Math.round(x + drift), 146, 384, 96);
    }
    g.globalAlpha = 0.45;
    const drift2 = (tSec * 4 + 160) % 384;
    for (let x = -384; x < ARENA_W + 384; x += 384) {
      g.drawImage(sprites.clouds, Math.round(x + drift2), 238, 384, 96);
    }
    g.globalAlpha = 1;
  }

  // Far layered mountain range
  if (sprites.mountainsFar) {
    for (let x = 0; x < ARENA_W; x += 640) {
      g.drawImage(sprites.mountainsFar, x, 372, 640, 192);
    }
  }

  // Distant fantasy castle silhouette beneath the moon (matches all 4 reference images!)
  if (sprites.castleBg) {
    g.drawImage(sprites.castleBg, 996, 206, 232, 322);
    // Gentle warm shimmer in castle windows
    g.globalAlpha = 0.14 + 0.08 * Math.sin(tSec * 3.1);
    g.fillStyle = '#fde047';
    g.fillRect(1038, 320, 16, 16);
    g.fillRect(1108, 294, 18, 26);
    g.globalAlpha = 1;
  }

  // Mid pine forest silhouettes along horizon
  if (sprites.pinesMid) {
    for (let x = 0; x < ARENA_W; x += 640) {
      g.drawImage(sprites.pinesMid, x, 434, 640, 224);
    }
  }

  // Subtle cool mist band along lower valley for strong figure-ground separation
  const mist = g.createLinearGradient(0, 480, 0, ARENA_H - 60);
  mist.addColorStop(0, 'rgba(30,90,165,0)');
  mist.addColorStop(1, 'rgba(20,62,120,0.34)');
  g.fillStyle = mist;
  g.fillRect(0, 480, ARENA_W, 180);
}

// ---- 3. Carved Dark-Grey Castle Structures, Windows, Doors, Columns, Chains, Stairs ----
export function drawCastleStructures(g, L, sprites) {
  // Subtle ambient shadow behind central stone keep (single unified silhouette)
  for (const bw of L.bgWall || []) {
    g.fillStyle = 'rgba(2, 6, 18, 0.50)';
    g.fillRect(bw.x - 5, bw.y - 3, bw.w + 10, bw.h + 6);
  }
  for (const bw of L.bgWall || []) {
    if (!drawTiled(g, sprites.castleStone, bw.x, bw.y, bw.w, bw.h, 128, 128)) {
      g.fillStyle = '#2a303f';
      g.fillRect(bw.x, bw.y, bw.w, bw.h);
    }
    g.strokeStyle = '#0f131e';
    g.lineWidth = 3;
    g.strokeRect(bw.x + 1, bw.y + 1, bw.w - 2, bw.h - 2);
  }

  // Optional 8P diagonal carved stone staircase
  for (const st of L.stairs || []) {
    if (sprites.stoneStairs) {
      g.drawImage(sprites.stoneStairs, st.x, st.y, st.w, st.h);
    }
  }

  // Arched castle doors (8P bottom bases & center alcoves)
  for (const dr of L.doors || []) {
    if (sprites.castleDoor) {
      g.drawImage(sprites.castleDoor, Math.round(dr.x - dr.w / 2), Math.round(dr.y - dr.h), dr.w, dr.h);
    }
  }

  // Arched gothic glowing blue windows (6P & 8P!)
  for (const win of L.windows || []) {
    const wx = Math.round(win.x - win.w / 2);
    const wy = Math.round(win.y - win.h / 2);
    // Subtle controlled blue window aura on surrounding stone
    if (typeof g.createRadialGradient === 'function') {
      const wg = g.createRadialGradient(win.x, win.y, 4, win.x, win.y, win.w * 1.15);
      wg.addColorStop(0, 'rgba(56,189,248,0.28)');
      wg.addColorStop(1, 'rgba(29,78,216,0)');
      g.fillStyle = wg;
      g.beginPath(); g.arc(win.x, win.y, win.w * 1.15, 0, Math.PI * 2); g.fill();
    }
    if (sprites.gothicWindow) {
      g.drawImage(sprites.gothicWindow, wx, wy, win.w, win.h);
    } else {
      g.fillStyle = '#1d4ed8';
      g.fillRect(wx, wy, win.w, win.h);
    }
  }

  // Fluted stone columns (6P & 8P!)
  for (const col of L.columns || []) {
    const h = col.y2 - col.y1;
    if (sprites.stoneColumn) {
      g.drawImage(sprites.stoneColumn, Math.round(col.x - 18), Math.round(col.y1), 36, h);
    } else {
      g.fillStyle = '#64748b';
      g.fillRect(col.x - 10, col.y1, 20, h);
    }
  }

  // Hanging iron chains with riveted wall-ring anchor caps at both ends
  for (const ch of L.chains || []) {
    if (sprites.hangingChain) {
      const dx = ch.x2 - ch.x1;
      const dy = ch.y2 - ch.y1;
      const len = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx) - Math.PI / 2;
      g.save();
      g.translate(ch.x1, ch.y1);
      g.rotate(ang);
      drawTiled(g, sprites.hangingChain, -6, 0, 12, len, 12, 24);
      g.restore();
    }
    for (const [rx, ry] of [[ch.x1, ch.y1], [ch.x2, ch.y2]]) {
      g.fillStyle = '#0f172a';
      g.beginPath(); g.arc(rx, ry, 5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#94a3b8';
      g.beginPath(); g.arc(rx, ry, 3, 0, Math.PI * 2); g.fill();
    }
  }
}

// ---- 4. Soil & Lush Leafy Grass Platforms + Outer Arena Border ----
function drawGrassPlatformBlock(g, p, sprites) {
  // Subtle contact shadow beneath floating ledges & overhangs
  if (p.kind !== 'floor' && p.kind !== 'wall') {
    g.fillStyle = 'rgba(4, 9, 22, 0.42)';
    g.fillRect(p.x + 4, p.y + p.h, p.w - 4, 9);
  }

  // Seamless rocky brown cobblestone body
  if (!drawTiled(g, sprites.soilFill, p.x, p.y, p.w, p.h, 64, 64)) {
    g.fillStyle = '#6b3617';
    g.fillRect(p.x, p.y, p.w, p.h);
  }

  // Crisp outer pixel dark outline on sides & bottom of ledges
  if (p.kind !== 'floor' && p.kind !== 'wall') {
    g.strokeStyle = '#240f05';
    g.lineWidth = 3;
    g.strokeRect(p.x + 1, p.y + 2, p.w - 2, p.h - 2);
  }

  // Lush overhanging pixelated grass cap on top (left cap, middle repeat, right cap!)
  const hasGrassTop = p.kind !== 'wall';
  if (hasGrassTop && sprites.grassCapL && sprites.grassCapM && sprites.grassCapR) {
    const capW = 32;
    const capH = Math.min(36, p.h + 8);
    const cols = Math.max(2, Math.round(p.w / capW));
    const stepW = p.w / cols;
    for (let i = 0; i < cols; i++) {
      const tx = Math.round(p.x + i * stepW);
      const tw = Math.ceil(stepW) + 1;
      const img = i === 0 && p.x > 30 ? sprites.grassCapL
        : i === cols - 1 && p.x + p.w < ARENA_W - 30 ? sprites.grassCapR
        : sprites.grassCapM;
      g.drawImage(img, tx, p.y - 4, tw, capH);
    }
  }
}

export function drawGrassPlatforms(g, L, sprites) {
  // Draw decorative hanging mossy vines underneath ledges first
  for (const v of L.vines || []) {
    if (sprites.vineHang) {
      g.drawImage(sprites.vineHang, Math.round(v.x - 16), Math.round(v.y), 32, v.h || 56);
    }
  }

  // Draw all inner ledges, overhangs, floor, and plinths
  for (const p of L.platforms) {
    if (p.kind === 'wall') continue;
    drawGrassPlatformBlock(g, p, sprites);
  }
}

export function drawOuterBorder(g, L, sprites) {
  for (const p of L.platforms) {
    if (p.kind !== 'wall') continue;
    if (!drawTiled(g, sprites.soilFill, p.x, p.y, p.w, p.h, 64, 64)) {
      g.fillStyle = '#5c2c12';
      g.fillRect(p.x, p.y, p.w, p.h);
    }
    // Inner lush top foliage only over solid ceiling sections (leaving the 2 wrap-tunnel openings open!)
    if (p.y === 0 && sprites.borderT) {
      const fx = Math.max(24, p.x);
      const fw = Math.min(ARENA_W - 24, p.x + p.w) - fx;
      if (fw > 0) drawTiled(g, sprites.borderT, fx, 24, fw, 22, 64, 22);
    }
  }
  // Dense inner leafy pixel foliage along left and right outer walls
  if (sprites.borderL) drawTiled(g, sprites.borderL, 26, 28, 22, 622, 22, 64);
  if (sprites.borderR) drawTiled(g, sprites.borderR, ARENA_W - 48, 28, 22, 622, 22, 64);

  // Subtle dark shaft framing on the 2 deep bottom-to-top tunnel holes so players spot them clearly
  for (const t of L.tunnels || []) {
    const bot = g.createLinearGradient(0, 648, 0, ARENA_H);
    bot.addColorStop(0, 'rgba(2, 6, 18, 0.25)');
    bot.addColorStop(1, 'rgba(2, 6, 18, 0.88)');
    g.fillStyle = bot;
    g.fillRect(t.x, 648, t.w, 72);
    g.fillStyle = '#091124';
    g.fillRect(t.x, 648, 3, 72);
    g.fillRect(t.x + t.w - 3, 648, 3, 72);

    const top = g.createLinearGradient(0, 0, 0, 36);
    top.addColorStop(0, 'rgba(2, 6, 18, 0.88)');
    top.addColorStop(1, 'rgba(2, 6, 18, 0.15)');
    g.fillStyle = top;
    g.fillRect(t.x, 0, t.w, 36);
    g.fillStyle = '#091124';
    g.fillRect(t.x, 0, 3, 32);
    g.fillRect(t.x + t.w - 3, 0, 3, 32);
  }
}

// ---- 5. Wooden Bridges, Ladders, Crystal Climb Blocks & Golden Side Arrows ----
export function getArrowHazards(L) {
  if (!L?.sideArrows) return [];
  // Keep 6P arrows cleanly above ML/MR score boxes (y=318..348) so arrows are never hidden
  const ay = L.size === 6 ? 256 : 316;
  return [
    { side: 'left', x: 38, y: ay, w: 26, h: 40 },
    { side: 'right', x: ARENA_W - 64, y: ay, w: 26, h: 40 }
  ];
}

export function drawBridgesAndLadders(g, L, sprites, arrowBlood = {}) {
  for (const br of L.bridges || []) {
    if (br.kind === 'step') continue; // collision-only steps over rendered stone staircase
    g.fillStyle = 'rgba(4,9,22,0.36)';
    g.fillRect(br.x, br.y + br.h, br.w, 6);
    if (!drawTiled(g, sprites.woodBridge, br.x, br.y - 2, br.w, 18, 48, 18)) {
      g.fillStyle = '#9a4f1b';
      g.fillRect(br.x, br.y, br.w, br.h);
    }
  }

  for (const lad of L.ladders || []) {
    const h = lad.y2 - lad.y1;
    if (lad.style === 'crystal') {
      if (!drawTiled(g, sprites.crystalLadder, lad.x - 18, lad.y1, 36, h, 36, 44)) {
        g.fillStyle = '#38bdf8';
        g.fillRect(lad.x - 12, lad.y1, 24, h);
      }
    } else {
      if (!drawTiled(g, sprites.woodLadder, lad.x - 18, lad.y1, 36, h, 36, 44)) {
        g.fillStyle = '#b45309';
        g.fillRect(lad.x - 12, lad.y1, 24, h);
      }
    }
  }

  for (const ar of getArrowHazards(L)) {
    const img = ar.side === 'left' ? sprites.sideArrowR : sprites.sideArrowL;
    if (img) g.drawImage(img, ar.x, ar.y, ar.w, ar.h);
    // Persistent crimson blood splatter on arrow triangle after a kill (no radius ring!)
    if (arrowBlood[ar.side]) {
      g.fillStyle = '#991b1b';
      const tipX = ar.side === 'left' ? ar.x + ar.w - 8 : ar.x + 2;
      g.fillRect(tipX, ar.y + 16, 6, 8);
      g.fillStyle = '#dc2626';
      g.fillRect(tipX + (ar.side === 'left' ? -4 : 3), ar.y + 12, 5, 7);
      g.fillRect(tipX, ar.y + 24, 3, 6);
      g.fillStyle = '#ef4444';
      g.fillRect(tipX + 1, ar.y + 18, 2, 3);
    }
  }
}

// ---- 6. Glowing Faceted Blue Gems ----
export function drawGems(g, L, sprites, tSec) {
  for (const gm of L.gems || []) {
    const bob = Math.sin(tSec * 2.8 + gm.x * 0.05) * 4;
    if (typeof g.createRadialGradient === 'function') {
      const gg = g.createRadialGradient(gm.x, gm.y + bob, 2, gm.x, gm.y + bob, 28);
      gg.addColorStop(0, 'rgba(125,211,252,0.58)');
      gg.addColorStop(0.5, 'rgba(14,165,233,0.22)');
      gg.addColorStop(1, 'rgba(14,165,233,0)');
      g.fillStyle = gg;
      g.beginPath(); g.arc(gm.x, gm.y + bob, 28, 0, Math.PI * 2); g.fill();
    }
    if (sprites.blueGem) {
      g.drawImage(sprites.blueGem, Math.round(gm.x - 16), Math.round(gm.y - 16 + bob), 32, 32);
    } else {
      g.fillStyle = '#38bdf8';
      g.fillRect(gm.x - 8, gm.y - 8 + bob, 16, 16);
    }
  }
}

// ---- 7. Metallic Spikes & Rotating Medieval Guard Battle Axes (with blood stains after kills, no radius ring) ----
export function drawHazards(g, L, shrines, sprites) {
  for (const hz of L.hazards) {
    if (hz.cluster && sprites.spikeCluster) {
      g.drawImage(sprites.spikeCluster, Math.round(hz.x - 10), Math.round(hz.y - 2), hz.w + 20, hz.h + 4);
    } else if (sprites.spikeSingle) {
      g.drawImage(sprites.spikeSingle, Math.round(hz.x - 2), Math.round(hz.y - 4), hz.w + 4, hz.h + 6);
    } else {
      g.fillStyle = '#cbd5e1';
      g.beginPath(); g.moveTo(hz.x, hz.y + hz.h); g.lineTo(hz.x + hz.w / 2, hz.y); g.lineTo(hz.x + hz.w, hz.y + hz.h); g.closePath(); g.fill();
    }
    if (hz.bloody) {
      const sx = hz.cluster ? [hz.x - 2, hz.x + hz.w / 2, hz.x + hz.w + 2] : [hz.x + hz.w / 2];
      for (const tx of sx) {
        g.fillStyle = '#991b1b';
        g.fillRect(Math.round(tx - 4), Math.round(hz.y + 4), 8, 9);
        g.fillStyle = '#dc2626';
        g.fillRect(Math.round(tx - 2), Math.round(hz.y + 0), 4, 8);
        g.fillRect(Math.round(tx - 5), Math.round(hz.y + 11), 3, 7);
        g.fillStyle = '#ef4444';
        g.fillRect(Math.round(tx - 1), Math.round(hz.y + 2), 2, 3);
      }
      // Small crimson drip on the grass base beneath bloody spike
      g.fillStyle = '#7f1d1d';
      g.fillRect(Math.round(hz.x - (hz.cluster ? 8 : 0)), Math.round(hz.y + hz.h - 2), hz.cluster ? hz.w + 16 : hz.w, 4);
    }
  }

  for (const s of shrines) {
    const drawW = Math.max(76, Math.round(s.axeLen * 1.32) + 18);
    const drawH = Math.round(drawW * (36 / 56));
    g.save();
    g.translate(s.axeX, s.axeY);
    g.rotate(s.angle);
    if (sprites.axe) {
      // Bold Viking crescent battle-axe silhouette anchored cleanly at handle pivot
      g.drawImage(sprites.axe, -8, Math.round(-drawH / 2), drawW, drawH);
    } else {
      g.fillStyle = '#9a4f1b';
      g.fillRect(0, -4, s.axeLen - 16, 8);
      g.fillStyle = '#e2e8f0';
      g.fillRect(s.axeLen - 18, -16, 18, 32);
    }
    // Persistent crimson blood splatter across axe blades after a kill
    if (s.bloody) {
      g.fillStyle = '#991b1b';
      g.fillRect(drawW - 22, -Math.round(drawH * 0.36), 9, 11);
      g.fillRect(drawW - 20, Math.round(drawH * 0.14), 8, 10);
      g.fillStyle = '#dc2626';
      g.fillRect(drawW - 18, -Math.round(drawH * 0.32), 6, 8);
      g.fillRect(drawW - 16, Math.round(drawH * 0.18), 5, 7);
      g.fillStyle = '#ef4444';
      g.fillRect(drawW - 16, -Math.round(drawH * 0.28), 2, 4);
      g.fillRect(drawW - 14, Math.round(drawH * 0.22), 2, 3);
    }
    g.restore();

    // Iron wall mount rivet at pivot
    g.fillStyle = '#0f172a';
    g.beginPath(); g.arc(s.axeX, s.axeY, 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#64748b';
    g.beginPath(); g.arc(s.axeX, s.axeY, 5, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#cbd5e1';
    g.fillRect(s.axeX - 2, s.axeY - 2, 2, 2);
  }
}

// ---- 7b. Pixel Skulls Left Behind at Hazard Kill Spots ----
export function drawSkulls(g, skulls = []) {
  for (const sk of skulls) {
    const x = Math.round(sk.x);
    const y = Math.round(sk.y);
    const alpha = Math.max(0.25, Math.min(1, (sk.ttl ?? 1) * 0.8));
    g.save();
    g.globalAlpha = alpha;
    // Small crimson blood pool right under the skull
    g.fillStyle = '#7f1d1d';
    g.fillRect(x - 13, y + 6, 26, 4);
    g.fillStyle = '#dc2626';
    g.fillRect(x - 9, y + 6, 18, 3);
    // Dark pixel skull outline
    g.fillStyle = '#0f172a';
    g.fillRect(x - 9, y - 10, 18, 12);
    g.fillRect(x - 6, y + 2, 12, 6);
    // Bone-white skull cranium & jaw
    g.fillStyle = '#f8fafc';
    g.fillRect(x - 7, y - 8, 14, 9);
    g.fillRect(x - 4, y + 1, 8, 5);
    // Subtle shading & player-color headband mark to identify who died
    g.fillStyle = sk.color || '#ef4444';
    g.fillRect(x - 7, y - 8, 14, 3);
    g.fillStyle = '#cbd5e1';
    g.fillRect(x - 7, y - 1, 14, 2);
    // Hollow dark eye sockets, nose & teeth notches
    g.fillStyle = '#0f172a';
    g.fillRect(x - 5, y - 4, 4, 4);
    g.fillRect(x + 1, y - 4, 4, 4);
    g.fillRect(x - 1, y + 0, 2, 2);
    g.fillRect(x - 2, y + 4, 1, 2);
    g.fillRect(x + 1, y + 4, 1, 2);
    // Tiny crimson drop on jaw
    g.fillStyle = '#dc2626';
    g.fillRect(x - 5, y + 2, 2, 3);
    g.restore();
  }
}

// ---- 8. Golden Royal Crown with Controlled Aura & Pixel Sparkles ----
export function drawCrown(g, cx, cy, scale = 1, glowT = 0, sprites = {}) {
  g.save();
  g.translate(Math.round(cx), Math.round(cy));
  g.scale(scale, scale);

  if (glowT > 0) {
    const pulse = 0.40 + 0.14 * Math.sin(glowT * 4.4);
    if (typeof g.createRadialGradient === 'function') {
      const rg = g.createRadialGradient(0, 0, 4, 0, 0, 48);
      rg.addColorStop(0, `rgba(255,244,140,${pulse + 0.25})`);
      rg.addColorStop(0.5, `rgba(250,204,21,${pulse * 0.65})`);
      rg.addColorStop(1, 'rgba(250,204,21,0)');
      g.fillStyle = rg;
      g.beginPath(); g.arc(0, 0, 48, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 4; i++) {
      const ang = glowT * 1.45 + i * 1.57;
      const sx = Math.round(Math.cos(ang) * 32);
      const sy = Math.round(Math.sin(ang * 1.2) * 18 - 4);
      g.fillStyle = i % 2 === 0 ? '#fef9c3' : '#fde047';
      g.fillRect(sx - 2, sy - 2, 4, 4);
    }
  }

  if (sprites.crown) {
    g.drawImage(sprites.crown, -28, -22, 56, 42);
  } else {
    g.fillStyle = '#facc15';
    g.fillRect(-16, -8, 32, 16);
  }
  g.restore();
}

// ---- 9. 7-Frame Animated Pixel-Art Characters ----
function pickSpriteKey(a) {
  const idx = a.lookIndex ?? a.baseIndex ?? a.slot ?? 0;
  return CHAR_SPRITE_KEYS[((idx % CHAR_SPRITE_KEYS.length) + CHAR_SPRITE_KEYS.length) % CHAR_SPRITE_KEYS.length];
}

function pickAnimFrame(a) {
  if (a.attackTimer > 0) return 6; // attack / cast frame
  if (!a.onGround && !a.onLadder) return a.vy < -20 ? 3 : 4; // jump / fall
  if (a.landTimer > 0) return 5; // land squash
  if (Math.abs(a.vx) > 10) return (Math.floor(a.animPhase) % 2 === 0) ? 1 : 2; // runA / runB
  return 0; // idle
}

export function drawCharacter(g, a, sprites) {
  const key = pickSpriteKey(a);
  const sheet = sprites[key];
  const frame = pickAnimFrame(a);
  const cx = Math.round(a.x + a.w / 2);
  const footY = Math.round(a.y + a.h);

  // Subtle grounded contact shadow beneath feet
  if (a.onGround) {
    g.fillStyle = 'rgba(0,0,0,0.38)';
    g.beginPath(); g.ellipse(cx, footY, 17, 4, 0, 0, Math.PI * 2); g.fill();
  }

  // Soft golden aura around current crown carrier
  if (a.crownId && typeof g.createRadialGradient === 'function') {
    const cg = g.createRadialGradient(cx, footY - 24, 6, cx, footY - 24, 38);
    cg.addColorStop(0, 'rgba(250,204,21,0.42)');
    cg.addColorStop(1, 'rgba(250,204,21,0)');
    g.fillStyle = cg;
    g.beginPath(); g.arc(cx, footY - 24, 38, 0, Math.PI * 2); g.fill();
  }

  g.save();
  g.translate(cx, footY);
  if (a.facing < 0) g.scale(-1, 1);

  if (sheet) {
    // 24x26 frame rendered crisp at 48x52 bottom-center anchored to hitbox feet!
    g.drawImage(sheet, frame * 24, 0, 24, 26, -24, -52, 48, 52);
  } else {
    g.fillStyle = a.color;
    g.fillRect(-16, -42, 32, 42);
  }
  g.restore();

  // Crisp flat player-colored name highlight above each character's head (like Dodav Gadi!)
  // Lifts cleanly above the crown when carrying so the crown and name never collide.
  const rawName = String(a.name || `P${(a.slot ?? 0) + 1}`).trim();
  const label = rawName.length > 10 ? rawName.slice(0, 9) + '…' : rawName;
  g.save();
  g.font = '700 11px "Play", system-ui, sans-serif';
  const tw = Math.ceil(g.measureText(label).width);
  const pillW = tw + 18;
  const pillH = 16;
  const px = Math.max(34, Math.min(ARENA_W - 34 - pillW, Math.round(cx - pillW / 2)));
  const py = Math.max(34, Math.round(footY - (a.crownId ? 88 : 70)));
  g.fillStyle = 'rgba(6, 12, 28, 0.90)';
  g.fillRect(px, py, pillW, pillH);
  g.strokeStyle = a.crownId ? '#fde047' : a.color;
  g.lineWidth = 1.8;
  g.strokeRect(px, py, pillW, pillH);
  // Color indicator dot
  g.fillStyle = a.color;
  g.beginPath();
  g.arc(px + 7, py + pillH / 2, 3.2, 0, Math.PI * 2);
  g.fill();
  g.textAlign = 'left';
  g.fillStyle = a.crownId ? '#fde047' : '#f8fafc';
  g.fillText(label, px + 13, py + 12);
  g.restore();
}

// ---- 10. Reference-Faithful HOME Bases & Score Panels ----
export function drawPlayerBasesAndHud(g, game) {
  const { actors, winningScore } = game;
  for (const a of actors) {
    // Clean subtle glowing HOME floor pad + corner bracket markers (zero dark bar behind boots!)
    g.fillStyle = a.color;
    g.globalAlpha = 0.14;
    g.fillRect(a.baseX - 36, a.baseY - 46, 72, 46);
    g.globalAlpha = 0.85;
    g.fillRect(a.baseX - 36, a.baseY - 3, 72, 5);
    g.strokeStyle = a.color;
    g.lineWidth = 3;
    g.beginPath();
    // Crisp L-shaped corner brackets around HOME zone
    g.moveTo(a.baseX - 36, a.baseY - 34); g.lineTo(a.baseX - 36, a.baseY - 46); g.lineTo(a.baseX - 24, a.baseY - 46);
    g.moveTo(a.baseX + 24, a.baseY - 46); g.lineTo(a.baseX + 36, a.baseY - 46); g.lineTo(a.baseX + 36, a.baseY - 34);
    g.moveTo(a.baseX - 36, a.baseY - 12); g.lineTo(a.baseX - 36, a.baseY); g.lineTo(a.baseX - 24, a.baseY);
    g.moveTo(a.baseX + 24, a.baseY); g.lineTo(a.baseX + 36, a.baseY); g.lineTo(a.baseX + 36, a.baseY - 12);
    g.stroke();
    g.globalAlpha = 1;

    // Crisp outlined HOME label tucked right below the player's ledge edge
    g.font = '700 11px "Pixelify Sans", monospace';
    g.textAlign = 'center';
    g.lineWidth = 3;
    g.strokeStyle = '#050914';
    g.strokeText('HOME', a.baseX, a.baseY + 14);
    g.fillStyle = '#f8fafc';
    g.fillText('HOME', a.baseX, a.baseY + 14);

    // Polished dark-navy rounded-rect score panel with thick player-colored border
    const boxW = 104;
    const boxH = 30;
    const bx = Math.max(42, Math.min(ARENA_W - 42 - boxW, Math.round(a.baseX - boxW / 2)));
    const by = a.baseY <= 220
      ? Math.max(38, a.baseY - 134)
      : Math.max(38, a.baseY - 110);

    // Panel dark backing + inner gloss strip
    g.fillStyle = 'rgba(5, 11, 28, 0.90)';
    g.fillRect(bx, by, boxW, boxH);
    g.fillStyle = 'rgba(255, 255, 255, 0.08)';
    g.fillRect(bx + 2, by + 2, boxW - 4, 9);
    g.strokeStyle = a.crownId ? '#fde047' : a.color;
    g.lineWidth = a.crownId ? 3 : 2.5;
    g.strokeRect(bx, by, boxW, boxH);

    // Color swatch square (matching reference images!)
    g.fillStyle = a.color;
    g.fillRect(bx + boxW - 24, by + 7, 16, 16);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 1;
    g.strokeRect(bx + boxW - 24, by + 7, 16, 16);

    // Bold score / target
    g.textAlign = 'left';
    g.font = '700 16px "Play", system-ui, sans-serif';
    g.fillStyle = a.crownId ? '#fde047' : '#ffffff';
    g.fillText(`${a.score}/${winningScore}`, bx + 10, by + 21);
  }
}

// ---- 11. FX, Banners & Notifications ----
export function drawVisualEffects(g, game, W, H, tSec, sprites) {
  // Minimal top-center goal label (no timer, no lives!)
  g.textAlign = 'center';
  g.font = '700 14px "Pixelify Sans", monospace';
  const hdr = `FIRST TO ${game.winningScore} CROWNS`;
  const hw = g.measureText(hdr).width + 26;
  g.fillStyle = 'rgba(4,9,24,0.86)';
  g.fillRect(W / 2 - hw / 2, 6, hw, 24);
  g.strokeStyle = 'rgba(250,204,21,0.55)';
  g.lineWidth = 1.5;
  g.strokeRect(W / 2 - hw / 2, 6, hw, 24);
  g.fillStyle = '#fde047';
  g.fillText(hdr, W / 2, 23);

  // Center banners: READY! / GO! / [WINNER] WINS!
  if (game.phase === 'ready' || game.phase === 'go') {
    const txt = game.phase === 'ready' ? 'READY!' : 'GO!';
    const fs = Math.round(Math.min(W * 0.14, H * 0.22));
    g.textAlign = 'center';
    g.font = `700 ${fs}px "Pixelify Sans", monospace`;
    g.lineWidth = Math.max(6, fs * 0.12);
    g.strokeStyle = '#050816';
    g.strokeText(txt, W / 2, H / 2 + fs * 0.28);
    g.fillStyle = game.phase === 'ready' ? '#facc15' : '#4ade80';
    g.fillText(txt, W / 2, H / 2 + fs * 0.28);
  } else if (game.phase === 'win' && game.winnerActor) {
    g.fillStyle = 'rgba(2,6,23,0.54)';
    g.fillRect(0, 0, W, H);
    const txt = `${game.winnerActor.name.toUpperCase()} WINS!`;
    const fs = Math.round(Math.min(W * 0.08, H * 0.14));
    g.textAlign = 'center';
    g.font = `700 ${fs}px "Pixelify Sans", monospace`;
    g.lineWidth = Math.max(6, fs * 0.12);
    g.strokeStyle = '#050816';
    g.strokeText(txt, W / 2, H / 2 + fs * 0.24);
    g.fillStyle = '#fde047';
    g.fillText(txt, W / 2, H / 2 + fs * 0.24);
    drawCrown(g, W / 2, H / 2 - fs * 0.88, Math.max(1.4, fs / 42), tSec, sprites);
  }

  // Short bottom delivery notifications (clean breathing gap above bottom border)
  if (game.phase === 'play') {
    let ny = H - 22;
    g.textAlign = 'center';
    g.font = '700 15px "Play", system-ui, sans-serif';
    for (let i = Math.max(0, game.notifications.length - 2); i < game.notifications.length; i++) {
      const n = game.notifications[i];
      const tw = g.measureText(n.text).width + 20;
      g.fillStyle = 'rgba(3,6,18,0.84)';
      g.fillRect(W / 2 - tw / 2, ny - 16, tw, 22);
      g.fillStyle = n.color;
      g.fillText(n.text, W / 2, ny);
      ny -= 26;
    }
  }
}
