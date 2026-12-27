import { BaseGame } from '../shared/base-game.js';
import {
  ARENA_W,
  ARENA_H,
  loadTaajSprites,
  drawNightBackground,
  drawParallaxScenery,
  drawCastleStructures,
  drawOuterBorder,
  drawGrassPlatforms,
  drawBridgesAndLadders,
  getArrowHazards,
  drawGems,
  drawHazards,
  drawSkulls,
  drawCrown,
  drawCharacter,
  drawPlayerBasesAndHud,
  drawVisualEffects
} from './renderer.js';

const JUMP_VELOCITY = -790;
const GRAVITY = 1650;
const READY_DURATION = 1.4;
const GO_DURATION = 0.55;
const WIN_BANNER_DURATION = 2.6;
const UNLIMITED_LIVES = -1;

// Exact required player colors & distinct pixel character looks matching the 4 reference images
const PLAYER_PALETTE = [
  { color: '#3b82f6', hair: '#facc15', hat: null,      shirt: '#f8fafc', pants: '#2563eb' }, // P1: Blue (blonde)
  { color: '#ef4444', hair: '#78350f', hat: '#ef4444', shirt: '#ef4444', pants: '#1d4ed8' }, // P2: Red cap
  { color: '#22c55e', hair: '#713f12', hat: '#16a34a', shirt: '#22c55e', pants: '#15803d' }, // P3: Green cap
  { color: '#facc15', hair: '#92400e', hat: null,      shirt: '#f59e0b', pants: '#78350f' }, // P4: Yellow/Orange
  { color: '#a855f7', hair: '#a855f7', hat: null,      shirt: '#7e22ce', pants: '#4c1d95' }, // P5: Purple
  { color: '#f97316', hair: '#7c2d12', hat: '#f97316', shirt: '#ea580c', pants: '#9a3412' }, // P6: Orange cap
  { color: '#06b6d4', hair: '#155e75', hat: '#06b6d4', shirt: '#0891b2', pants: '#164e63' }, // P7: Cyan cap
  { color: '#ec4899', hair: '#831843', hat: '#ec4899', shirt: '#db2777', pants: '#9d174d' }  // P8: Pink cap
];

/** Automatic winning delivery target by total match size (2->3, 4->5, 6->7, 8->9). */
export function winningScoreForPlayers(count) {
  if (count <= 2) return 3;
  if (count <= 4) return 5;
  if (count <= 6) return 7;
  return 9;
}

/** Exact crown count shown in the 4 reference images: 1 for 2P/4P, 2 for 6P/8P. */
export function crownCountForPlayers(count) {
  return count <= 4 ? 1 : 2;
}

function normalizeMatchSize(count) {
  if (count <= 2) return 2;
  if (count <= 4) return 4;
  if (count <= 6) return 6;
  return 8;
}

/**
 * Builds the 4 distinct single-screen 1280x720 pixel-art arenas faithfully
 * matching the supplied 2P, 4P, 6P and 8P reference images.
 */
function buildFrame(tunnels = []) {
  const topWalls = [];
  const floors = [];
  const sorted = [...tunnels].sort((a, b) => a.x - b.x);
  let cursor = 0;
  for (const t of sorted) {
    if (t.x > cursor) {
      topWalls.push({ x: cursor, y: 0, w: t.x - cursor, h: 32, kind: 'wall' });
      floors.push({ x: cursor, y: 648, w: t.x - cursor, h: 72, kind: 'floor' });
    }
    cursor = t.x + t.w;
  }
  if (cursor < ARENA_W) {
    topWalls.push({ x: cursor, y: 0, w: ARENA_W - cursor, h: 32, kind: 'wall' });
    floors.push({ x: cursor, y: 648, w: ARENA_W - cursor, h: 72, kind: 'floor' });
  }
  return [
    ...topWalls,
    ...floors,
    { x: 0, y: 32, w: 30, h: 616, kind: 'wall' },
    { x: 1250, y: 32, w: 30, h: 616, kind: 'wall' }
  ];
}

export function buildArenaLayout(playerCount) {
  const size = normalizeMatchSize(playerCount);

  if (size === 2 || size === 4) {
    // Images 1 (2P) & 2 (4P): iconic central carved stone castle wall,
    // flanking grass-capped brick shelves, 1 central golden crown + rotating axe,
    // and 2 bottom-to-top invisible wrap tunnel holes flanking the center plinth.
    const is4 = size === 4;
    const tunnels = [
      { x: 528, w: 76 },
      { x: 676, w: 76 }
    ];
    const border = buildFrame(tunnels);
    const bases = is4
      ? [
          { x: 112, y: 192, corner: 'tl' }, // P1 Top-Left (Blue)
          { x: 1168, y: 192, corner: 'tr' }, // P2 Top-Right (Green)
          { x: 112, y: 648, corner: 'bl' }, // P3 Bottom-Left (Yellow)
          { x: 1168, y: 648, corner: 'br' }  // P4 Bottom-Right (Red)
        ]
      : [
          { x: 112, y: 192, corner: 'tl' }, // P1 Top-Left (Blue)
          { x: 1168, y: 648, corner: 'br' } // P2 Bottom-Right (Red)
        ];

    const platforms = [
      ...border,
      // Raised top grass/soil overhangs flanking central tower (generous player headroom underneath!)
      { x: 356, y: 32, w: 138, h: 52, kind: 'overhang' },
      { x: 786, y: 32, w: 138, h: 52, kind: 'overhang' },
      // Top-Left & Top-Right player ledges
      { x: 30, y: 192, w: 176, h: 34, kind: 'ledge' },
      { x: 1074, y: 192, w: 176, h: 34, kind: 'ledge' },
      // Center crown cap ledge (raised + trimmed for clean headroom & step-around clearance from y=274)
      { x: 522, y: 184, w: 236, h: 34, kind: 'ledge' },
      // Upper-mid flanking shelves (with silver spikes)
      { x: 256, y: 274, w: 242, h: 32, kind: 'ledge' },
      { x: 782, y: 274, w: 242, h: 32, kind: 'ledge' },
      // Mid-level 4-shelf tier (outer shelves clear crystal shafts at x=238 & x=1042!)
      { x: 96, y: 396, w: 116, h: 32, kind: 'ledge' },
      { x: 392, y: 396, w: 158, h: 32, kind: 'ledge' },
      { x: 730, y: 396, w: 158, h: 32, kind: 'ledge' },
      { x: 1068, y: 396, w: 116, h: 32, kind: 'ledge' },
      // Lower wide shelves
      { x: 276, y: 516, w: 246, h: 34, kind: 'ledge' },
      { x: 758, y: 516, w: 246, h: 34, kind: 'ledge' },
      // Bottom corner overhangs (alcoves for BL/BR HOME bases)
      { x: 30, y: 516, w: 172, h: 34, kind: 'ledge' },
      { x: 1078, y: 516, w: 172, h: 34, kind: 'ledge' },
      // Deep central plinth pillar standing between the 2 bottom wrap tunnel holes
      { x: 604, y: 616, w: 72, h: 104, kind: 'plinth' }
    ];

    const hazards = is4
      ? [
          { x: 318, y: 248, w: 30, h: 26, cluster: false },
          { x: 932, y: 248, w: 30, h: 26, cluster: false },
          { x: 356, y: 490, w: 30, h: 26, cluster: false },
          { x: 894, y: 490, w: 30, h: 26, cluster: false },
          { x: 286, y: 622, w: 30, h: 26, cluster: true },
          { x: 964, y: 622, w: 30, h: 26, cluster: true }
        ]
      : [
          { x: 318, y: 248, w: 30, h: 26, cluster: false },
          { x: 932, y: 248, w: 30, h: 26, cluster: false },
          { x: 286, y: 622, w: 30, h: 26, cluster: true },
          { x: 964, y: 622, w: 30, h: 26, cluster: true }
        ];

    const ladders = [
      // Blue stone climb steps / shafts perfectly aligned straight down both sides
      { x: 238, y1: 516, y2: 648, style: 'crystal' },
      { x: 1042, y1: 516, y2: 648, style: 'crystal' },
      { x: 238, y1: 396, y2: 516, style: 'crystal' },
      { x: 1042, y1: 396, y2: 516, style: 'crystal' }
    ];

    const bgWall = [
      { x: 496, y: 32, w: 288, h: 616 },
      { x: 294, y: 274, w: 692, h: 258 }
    ];

    const gems = [
      { x: 472, y: 162 },
      { x: 164, y: 468 },
      { x: 478, y: 580 },
      { x: 1110, y: 614 }
    ];

    const crownPlaces = [{ x: 640, y: 332, name: 'CENTRAL CROWN', axeOffsetX: -86, axeOffsetY: -24, axeLen: 54, axeSpeed: 1.25 }];

    return {
      w: ARENA_W,
      h: ARENA_H,
      size,
      defaultLives: UNLIMITED_LIVES,
      winningScore: winningScoreForPlayers(size),
      bases,
      platforms,
      tunnels,
      bridges: [],
      hazards,
      ladders,
      bgWall,
      windows: [],
      columns: [],
      doors: [],
      chains: [],
      stairs: [],
      vines: [
        { x: 368, y: 84, h: 46 },
        { x: 912, y: 84, h: 46 }
      ],
      gems,
      sideArrows: true,
      crownPlaces,
      crownPos: { x: crownPlaces[0].x, y: crownPlaces[0].y },
      movers: []
    };
  }

  if (size === 6) {
    // Image 3 (6P): multi-level fortress with 6 side HOME bases (TL/TR/ML/MR/BL/BR),
    // wooden bridges, stone columns, arched windows, ladders, TWO crowns, and 2 wrap tunnel holes.
    const tunnels = [
      { x: 536, w: 72 },
      { x: 672, w: 72 }
    ];
    const border = buildFrame(tunnels);
    const bases = [
      { x: 102, y: 196, corner: 'tl' },
      { x: 1178, y: 196, corner: 'tr' },
      { x: 102, y: 428, corner: 'ml' },
      { x: 1178, y: 428, corner: 'mr' },
      { x: 102, y: 648, corner: 'bl' },
      { x: 1178, y: 648, corner: 'br' }
    ];

    const platforms = [
      ...border,
      // Raised top overhangs (generous player clearance underneath)
      { x: 356, y: 32, w: 120, h: 48, kind: 'overhang' },
      { x: 804, y: 32, w: 120, h: 48, kind: 'overhang' },
      // Top outer HOME ledges
      { x: 30, y: 196, w: 170, h: 30, kind: 'ledge' },
      { x: 1080, y: 196, w: 170, h: 30, kind: 'ledge' },
      // Top column decks
      { x: 282, y: 204, w: 174, h: 28, kind: 'ledge' },
      { x: 824, y: 204, w: 174, h: 28, kind: 'ledge' },
      // Upper center stone bridge ledge
      { x: 540, y: 210, w: 200, h: 28, kind: 'ledge' },
      // Mid-outer HOME ledges
      { x: 30, y: 428, w: 170, h: 30, kind: 'ledge' },
      { x: 1080, y: 428, w: 170, h: 30, kind: 'ledge' },
      // Upper flanking crown-guard shelves (right trimmed clear of wooden ladder at x=970)
      { x: 266, y: 304, w: 162, h: 28, kind: 'ledge' },
      { x: 852, y: 304, w: 94, h: 28, kind: 'ledge' },
      // Mid-inner steps flanking center window
      { x: 472, y: 332, w: 100, h: 28, kind: 'ledge' },
      { x: 708, y: 332, w: 100, h: 28, kind: 'ledge' },
      // Left & Right crown decks
      { x: 274, y: 428, w: 210, h: 32, kind: 'ledge' },
      { x: 796, y: 428, w: 210, h: 32, kind: 'ledge' },
      // Center lower plinth below arched window (raised for >=48px clearance above y=538)
      { x: 552, y: 454, w: 176, h: 36, kind: 'ledge' },
      // Lower bridge ledges (trimmed clear of crystal shafts at x=224 & x=1056)
      { x: 248, y: 538, w: 132, h: 28, kind: 'ledge' },
      { x: 446, y: 538, w: 112, h: 28, kind: 'ledge' },
      { x: 722, y: 538, w: 112, h: 28, kind: 'ledge' },
      { x: 900, y: 538, w: 132, h: 28, kind: 'ledge' },
      // Deep center plinth pillar standing between the 2 bottom wrap tunnel holes
      { x: 608, y: 620, w: 64, h: 100, kind: 'plinth' }
    ];

    const bridges = [
      { x: 200, y: 198, w: 82, h: 12 },
      { x: 998, y: 198, w: 82, h: 12 },
      { x: 200, y: 428, w: 74, h: 12 },
      { x: 1006, y: 428, w: 74, h: 12 },
      { x: 572, y: 328, w: 136, h: 12 },
      { x: 380, y: 538, w: 66, h: 12 },
      { x: 834, y: 538, w: 66, h: 12 }
    ];

    const ladders = [
      { x: 970, y1: 304, y2: 428, style: 'wood' },
      { x: 580, y1: 538, y2: 648, style: 'wood' },
      { x: 224, y1: 428, y2: 648, style: 'crystal' },
      { x: 1056, y1: 428, y2: 648, style: 'crystal' },
      { x: 1056, y1: 196, y2: 428, style: 'crystal' },
      { x: 224, y1: 196, y2: 428, style: 'crystal' }
    ];

    const hazards = [
      { x: 294, y: 278, w: 28, h: 26, cluster: true },
      { x: 878, y: 278, w: 28, h: 26, cluster: true },
      { x: 264, y: 512, w: 28, h: 26, cluster: false },
      { x: 988, y: 512, w: 28, h: 26, cluster: false },
      { x: 256, y: 622, w: 28, h: 26, cluster: true },
      { x: 996, y: 622, w: 28, h: 26, cluster: true }
    ];

    const bgWall = [
      { x: 472, y: 32, w: 336, h: 616 },
      { x: 274, y: 304, w: 732, h: 234 }
    ];

    const windows = [
      { x: 640, y: 120, w: 54, h: 86 },
      { x: 640, y: 400, w: 60, h: 90 },
      { x: 520, y: 476, w: 38, h: 58 },
      { x: 760, y: 476, w: 38, h: 58 },
      { x: 640, y: 602, w: 46, h: 62 }
    ];

    const columns = [
      { x: 342, y1: 32, y2: 204 },
      { x: 938, y1: 32, y2: 204 }
    ];

    const crownPlaces = [
      { x: 400, y: 368, name: 'WEST CROWN', axeOffsetX: -66, axeOffsetY: -10, axeLen: 64, axeSpeed: 1.3 },
      { x: 880, y: 368, name: 'EAST CROWN', axeOffsetX: -66, axeOffsetY: -10, axeLen: 64, axeSpeed: -1.3 }
    ];

    const gems = [
      { x: 372, y: 150 },
      { x: 774, y: 168 },
      { x: 1054, y: 486 },
      { x: 224, y: 590 }
    ];

    return {
      w: ARENA_W,
      h: ARENA_H,
      size,
      defaultLives: UNLIMITED_LIVES,
      winningScore: winningScoreForPlayers(size),
      bases,
      platforms,
      tunnels,
      bridges,
      hazards,
      ladders,
      bgWall,
      windows,
      columns,
      doors: [],
      chains: [
        { x1: 540, y1: 522, x2: 618, y2: 590 },
        { x1: 740, y1: 522, x2: 662, y2: 590 }
      ],
      stairs: [],
      vines: [
        { x: 286, y: 332, h: 48 },
        { x: 994, y: 332, h: 48 }
      ],
      gems,
      sideArrows: true,
      crownPlaces,
      crownPos: { x: crownPlaces[0].x, y: crownPlaces[0].y },
      movers: []
    };
  }

  // Image 4 (8P): grand multi-level fortress with 8 HOME bases (4 top, 4 bottom),
  // twin stone columns, wooden bridges, 3+ wooden ladders, stairs, TWO crowns, and 2 wrap tunnel holes.
  const tunnels = [
    { x: 538, w: 72 },
    { x: 670, w: 72 }
  ];
  const border = buildFrame(tunnels);
  const bases = [
    { x: 100, y: 196, corner: 'tl' },
    { x: 454, y: 204, corner: 'tml' },
    { x: 826, y: 204, corner: 'tmr' },
    { x: 1180, y: 196, corner: 'tr' },
    { x: 100, y: 648, corner: 'bl' },
    { x: 454, y: 648, corner: 'bml' },
    { x: 826, y: 648, corner: 'bmr' },
    { x: 1180, y: 648, corner: 'br' }
  ];

  const platforms = [
    ...border,
    // Top outer & inner HOME decks (4 players across the top; inner trimmed clear of wood ladders 526/754)
    { x: 30, y: 196, w: 156, h: 30, kind: 'ledge' },
    { x: 274, y: 204, w: 228, h: 30, kind: 'ledge' },
    { x: 778, y: 204, w: 228, h: 30, kind: 'ledge' },
    { x: 1094, y: 196, w: 156, h: 30, kind: 'ledge' },
    // Mid outer wings & wide crown decks
    { x: 30, y: 392, w: 158, h: 30, kind: 'ledge' },
    { x: 266, y: 392, w: 256, h: 32, kind: 'ledge' },
    { x: 758, y: 392, w: 256, h: 32, kind: 'ledge' },
    { x: 1092, y: 392, w: 158, h: 30, kind: 'ledge' },
    // Center flanking ladder landings & upper bridge (clear of wood ladders 526/754)
    { x: 550, y: 298, w: 44, h: 26, kind: 'ledge' },
    { x: 686, y: 298, w: 44, h: 26, kind: 'ledge' },
    // Central deck below stairs
    { x: 540, y: 508, w: 200, h: 32, kind: 'ledge' },
    // Lower side ledges above bottom alcoves (trimmed clear of crystal shafts at x=212 & x=1068)
    { x: 236, y: 530, w: 160, h: 30, kind: 'ledge' },
    { x: 884, y: 530, w: 160, h: 30, kind: 'ledge' },
    // Deep central plinth pillar standing between the 2 bottom wrap tunnel holes
    { x: 610, y: 620, w: 60, h: 100, kind: 'plinth' }
  ];

  const bridges = [
    { x: 186, y: 198, w: 88, h: 12 },
    { x: 1006, y: 198, w: 88, h: 12 },
    { x: 594, y: 298, w: 92, h: 12 },
    { x: 188, y: 392, w: 78, h: 12 },
    { x: 1014, y: 392, w: 78, h: 12 },
    // Real walkable steps matching the 8P diagonal stone staircase (y=508 -> 392)
    ...Array.from({ length: 6 }, (_, i) => ({
      x: 544 + i * 22,
      y: 488 - i * 16,
      w: 28,
      h: 10,
      kind: 'step'
    }))
  ];

  const ladders = [
    { x: 526, y1: 204, y2: 392, style: 'wood' },
    { x: 754, y1: 204, y2: 392, style: 'wood' },
    { x: 740, y1: 392, y2: 508, style: 'wood' },
    { x: 212, y1: 392, y2: 648, style: 'crystal' },
    { x: 1068, y1: 392, y2: 648, style: 'crystal' },
    { x: 472, y1: 508, y2: 648, style: 'crystal' },
    { x: 808, y1: 508, y2: 648, style: 'crystal' }
  ];

  const hazards = [
    { x: 356, y: 504, w: 28, h: 26 },
    { x: 896, y: 504, w: 28, h: 26 },
    { x: 256, y: 622, w: 28, h: 26 },
    { x: 996, y: 622, w: 28, h: 26 }
  ];

  const bgWall = [
    { x: 496, y: 32, w: 288, h: 616 },
    { x: 266, y: 204, w: 748, h: 326 }
  ];

  const windows = [
    { x: 640, y: 122, w: 50, h: 80 }
  ];

  const doors = [
    { x: 320, y: 648, w: 68, h: 96 },
    { x: 960, y: 648, w: 68, h: 96 }
  ];

  const chains = [
    { x1: 312, y1: 234, x2: 368, y2: 316 },
    { x1: 492, y1: 234, x2: 432, y2: 316 },
    { x1: 968, y1: 234, x2: 912, y2: 316 },
    { x1: 788, y1: 234, x2: 848, y2: 316 },
    { x1: 316, y1: 424, x2: 316, y2: 530 },
    { x1: 964, y1: 424, x2: 964, y2: 530 }
  ];

  const stairs = [
    { x: 544, y: 396, w: 132, h: 112 }
  ];

  const vines = [
    { x: 286, y: 424, h: 52 },
    { x: 500, y: 424, h: 46 },
    { x: 780, y: 424, h: 46 },
    { x: 994, y: 424, h: 52 }
  ];

  const columns = [
    { x: 296, y1: 32, y2: 204 },
    { x: 332, y1: 32, y2: 204 },
    { x: 948, y1: 32, y2: 204 },
    { x: 984, y1: 32, y2: 204 }
  ];

  const crownPlaces = [
    { x: 376, y: 336, name: 'WEST CROWN', axeOffsetX: -72, axeOffsetY: -10, axeLen: 64, axeSpeed: 1.3 },
    { x: 904, y: 336, name: 'EAST CROWN', axeOffsetX: -72, axeOffsetY: -10, axeLen: 64, axeSpeed: -1.3 }
  ];

  const gems = [
    { x: 222, y: 318 },
    { x: 1056, y: 318 },
    { x: 640, y: 596 }
  ];

  return {
    w: ARENA_W,
    h: ARENA_H,
    size,
    defaultLives: UNLIMITED_LIVES,
    winningScore: winningScoreForPlayers(size),
    bases,
    platforms,
    tunnels,
    bridges,
    hazards,
    ladders,
    bgWall,
    windows,
    columns,
    doors,
    chains,
    stairs,
    vines,
    gems,
    sideArrows: false,
    crownPlaces,
    crownPos: { x: crownPlaces[0].x, y: crownPlaces[0].y },
    movers: []
  };
}

function segmentIntersectsRect(x1, y1, x2, y2, rx, ry, rw, rh) {
  if (Math.max(x1, x2) < rx || Math.min(x1, x2) > rx + rw || Math.max(y1, y2) < ry || Math.min(y1, y2) > ry + rh) return false;
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    const x = x1 + (x2 - x1) * t;
    const y = y1 + (y2 - y1) * t;
    if (x >= rx && x <= rx + rw && y >= ry && y <= ry + rh) return true;
  }
  return false;
}

export default class TaajNeRakhGhareGame extends BaseGame {
  constructor(manifest) {
    super(manifest);
    this.layout = buildArenaLayout(2);
    this.actors = [];
    this.projectiles = [];
    this.notifications = [];
    this.crowns = [];
    this.shrines = [];
    this.movers = [];
    this.solids = [];
    this.particles = [];
    this.skulls = [];
    this.arrowBlood = { left: false, right: false };
    this.keys = {};
    this.timeLeft = 0; // NO match time limit
    this.winningScore = 3;
    this.lastTel = 0;
    this.sprites = {};
    this.elapsed = 0;
    this.aiDifficulty = 'easy';
    this.phase = 'play';
    this.phaseTimer = 0;
    this.winnerActor = null;
    this.width = 1280;
    this.height = 720;
    this._syncLayoutRefs();
  }

  async initialize(context) {
    await super.initialize(context);
    if (context?.width && context?.height) {
      this.width = context.width;
      this.height = context.height;
    }
  }

  async loadAssets() {
    await loadTaajSprites(this.sprites);
  }

  _syncLayoutRefs(maxShrines = 0) {
    const L = this.layout;
    this.movers = [];
    this.solids = [...L.platforms, ...(L.bridges || [])];
    const places = L.crownPlaces || [{ x: L.crownPos.x, y: L.crownPos.y }];
    const active = maxShrines > 0 ? places.slice(0, maxShrines) : places;
    this.shrines = active.map((c, i) => ({
      x: c.x,
      y: c.y,
      name: c.name || `CROWN ${i + 1}`,
      axeX: c.x + (c.axeOffsetX ?? -70),
      axeY: c.y + (c.axeOffsetY ?? -12),
      axeLen: c.axeLen ?? 66,
      angle: i % 2 === 0 ? -Math.PI * 0.72 : -Math.PI * 0.28,
      speed: c.axeSpeed ?? (i % 2 === 0 ? 1.35 : -1.35)
    }));
  }

  preparePlayers(players = []) {
    super.preparePlayers(players);
    const list = [...players];
    const requestedSize = Number(this.settings.totalPlayers) || 0;
    const fillBots = this.settings.fillBots ?? 'auto';
    const shouldFillBots = fillBots === true || (fillBots === 'auto' && list.length <= 1);
    const targetTotal = shouldFillBots
      ? normalizeMatchSize(Math.max(list.length, requestedSize || (list.length <= 1 ? 2 : list.length)))
      : list.length;

    // Optional selectable look/color for the primary human player (e.g. Solo Setup picker)
    const rawLookIdx = this.settings.playerLookIdx;
    const chosenLookIdx = (rawLookIdx !== undefined && rawLookIdx !== null && rawLookIdx !== '')
      ? Math.max(0, Math.min(PLAYER_PALETTE.length - 1, Number(rawLookIdx) || 0))
      : null;

    // Unique palette assignment so every player/bot has a distinct character & color
    const usedColors = new Set();
    const resolvedPlayers = list.map((p, idx) => {
      let look = PLAYER_PALETTE[idx % PLAYER_PALETTE.length];
      let color = p.color || look.color;
      if (chosenLookIdx !== null && !p.isBot && (p.isKeyboard || idx === 0)) {
        look = PLAYER_PALETTE[chosenLookIdx];
        color = look.color;
      } else {
        const match = PLAYER_PALETTE.find(pl => pl.color.toLowerCase() === String(color).toLowerCase());
        if (match) look = match;
      }
      if (usedColors.has(String(color).toLowerCase())) {
        const free = PLAYER_PALETTE.find(pl => !usedColors.has(pl.color.toLowerCase())) || look;
        look = free;
        color = free.color;
      }
      usedColors.add(String(color).toLowerCase());
      return { p, look, color };
    });

    while (resolvedPlayers.length < targetTotal) {
      const idx = resolvedPlayers.length;
      const pal = PLAYER_PALETTE.find(pl => !usedColors.has(pl.color.toLowerCase())) || PLAYER_PALETTE[idx % PLAYER_PALETTE.length];
      usedColors.add(pal.color.toLowerCase());
      resolvedPlayers.push({
        p: {
          id: `bot_${idx + 1}`,
          slot: idx,
          name: `BOT ${idx + 1}`,
          color: pal.color,
          isBot: true,
          team: idx % 2 === 0 ? 'A' : 'B'
        },
        look: pal,
        color: pal.color
      });
    }

    this.aiDifficulty = this.settings.aiDifficulty || 'easy';
    this.layout = buildArenaLayout(resolvedPlayers.length);
    this.winningScore = winningScoreForPlayers(resolvedPlayers.length);
    const crownCount = crownCountForPlayers(resolvedPlayers.length);
    this.crownCount = crownCount;
    this._syncLayoutRefs(crownCount);

    // Spawn 1 crown (2P/4P) or 2 crowns (6P/8P) matching the 4 reference images
    this.crowns = [];
    for (let i = 0; i < crownCount; i++) {
      const shrine = this.shrines[i];
      this.crowns.push({
        id: `crown_${i}`,
        placeIndex: i,
        name: shrine.name,
        homeX: shrine.x,
        homeY: shrine.y,
        x: shrine.x,
        y: shrine.y,
        vy: 0,
        holderId: null,
        dropCooldown: 0,
        respawn: 0,
        dropped: false,
        spin: i * 1.1
      });
    }
    this.crown = this.crowns[0];

    this.actors = resolvedPlayers.map(({ p, look, color }, idx) => {
      const base = this.layout.bases[idx % this.layout.bases.length];
      return {
        id: p.id,
        slot: p.slot ?? idx,
        name: p.name || `P${idx + 1}`,
        color,
        look,
        lookIndex: Math.max(0, PLAYER_PALETTE.indexOf(look)),
        landTimer: 0,
        attackTimer: 0,
        team: this.settings.mode === 'team' ? (p.team || (idx % 2 === 0 ? 'A' : 'B')) : p.id,
        isKeyboard: Boolean(p.isKeyboard),
        isBot: Boolean(p.isBot),
        baseIndex: idx % this.layout.bases.length,
        baseX: base.x,
        baseY: base.y,
        x: base.x - 18,
        y: base.y - 44,
        w: 36,
        h: 44,
        vx: 0,
        vy: 0,
        facing: base.x < ARENA_W / 2 ? 1 : -1,
        onGround: false,
        onLadder: false,
        coyoteTimer: 0,
        jumpBuffer: 0,
        prevJump: false,
        animPhase: idx * 1.1,
        lives: UNLIMITED_LIVES,
        score: 0,
        respawnTimer: 0,
        invulnTimer: 1.0,
        fireCooldown: 0,
        eliminated: false,
        crownId: null,
        // Lightweight Easy AI navigation & stuck-recovery state
        aiTimer: 0,
        aiCrownDelay: this.aiDifficulty === 'easy' ? (0.8 + (idx % 3) * 0.45) : 0,
        aiNextX: base.x,
        aiWantJump: false,
        aiWantClimb: false,
        aiLastX: base.x - 18,
        aiStuckTime: 0,
        aiRecoverDir: 0,
        aiRecoverTimer: 0,
        inp: { left: false, right: false, jump: false, shoot: false }
      };
    });

    this.projectiles = [];
    this.particles = [];
    this.skulls = [];
    this.arrowBlood = { left: false, right: false };
    this.notifications = [];
  }

  start() {
    super.start();
    this.timeLeft = 0; // Unlimited time — match ends ONLY on reaching winningScore
    this.projectiles = [];
    this.particles = [];
    this.skulls = [];
    this.arrowBlood = { left: false, right: false };
    for (const hz of this.layout.hazards || []) hz.bloody = false;
    for (const s of this.shrines || []) s.bloody = false;
    this.notifications = [];
    this.elapsed = 0;
    this.phase = 'ready';
    this.phaseTimer = READY_DURATION;
    this.winnerActor = null;
    this._addNotice(`FIRST TO ${this.winningScore} CROWN DELIVERIES WINS!`, '#facc15');
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
  }

  _spawnParticles(x, y, color, count = 10) {
    const n = Math.min(count, 28);
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + (Math.random() - 0.5) * 0.5;
      const spd = 60 + Math.random() * 150;
      this.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 60,
        color,
        size: 4 + Math.floor(Math.random() * 4),
        life: 0.35 + Math.random() * 0.25
      });
    }
  }

  handleInput(playerId, input) {
    const a = this.actors.find(x => x.id === playerId);
    if (!a || !input) return;
    a.inp = {
      left: Boolean(input.left),
      right: Boolean(input.right),
      jump: Boolean(input.jump),
      shoot: Boolean(input.shoot)
    };
  }

  handleKeyDown(e) { this.keys[e.code] = 1; }
  handleKeyUp(e) { this.keys[e.code] = 0; }

  _addNotice(text, color = '#facc15') {
    this.notifications.push({ text, color, ttl: 2.6 });
    if (this.notifications.length > 3) this.notifications.shift();
  }

  _resetCrownHome(c, delay = 1.0) {
    const shrine = this.shrines[c.placeIndex];
    c.holderId = null;
    c.dropped = false;
    c.vy = 0;
    c.x = shrine.x;
    c.y = shrine.y;
    c.respawn = delay;
    c.dropCooldown = delay;
  }

  _dropCrown(a) {
    if (!a.crownId) return;
    const c = this.crowns.find(x => x.id === a.crownId);
    a.crownId = null;
    if (!c) return;
    c.holderId = null;
    const cx = a.x + a.w / 2;
    if (a.y > ARENA_H - 90 || cx < 36 || cx > ARENA_W - 36) {
      this._resetCrownHome(c, 1.0);
    } else {
      c.x = cx;
      c.y = Math.max(46, a.y + 4);
      c.vy = -120;
      c.dropped = true;
      c.dropCooldown = 0.65;
      c.respawn = 0;
    }
  }

  _respawnAtHome(a, reason = 'hit a hazard', bloodSpot = null) {
    if (a.respawnTimer > 0 || a.invulnTimer > 0) return;
    const kx = bloodSpot?.x ?? (a.x + a.w / 2);
    const ky = bloodSpot?.y ?? (a.y + a.h - 10);
    this._dropCrown(a);
    this._spawnParticles(kx, ky, '#dc2626', 14);
    this._spawnParticles(kx, ky, '#7f1d1d', 8);
    this._spawnParticles(a.x + a.w / 2, a.y + a.h / 2, a.color, 6);
    if (bloodSpot) {
      this.skulls.push({ x: kx, y: ky, color: a.color, name: a.name, ttl: 14 });
      if (this.skulls.length > 10) this.skulls.shift();
    }
    this.ctx.audio?.playError?.();
    this._addNotice(`${a.name} ${reason}!`, a.color);
    a.respawnTimer = 1.1;
  }

  _findLadderFor(a) {
    const cx = a.x + a.w / 2;
    for (const lad of this.layout.ladders || []) {
      if (Math.abs(cx - lad.x) < 24 && a.y + a.h >= lad.y1 - 8 && a.y <= lad.y2 + 10) {
        return lad;
      }
    }
    return null;
  }

  _findStandingSolid(a) {
    const cx = a.x + a.w / 2;
    const feet = a.y + a.h;
    for (let i = 0; i < this.solids.length; i++) {
      const p = this.solids[i];
      if (p.kind === 'wall' && p.h > 100) continue;
      if (cx >= p.x - 4 && cx <= p.x + p.w + 4 && feet >= p.y - 8 && feet <= p.y + 16) return i;
    }
    return -1;
  }

  _planNextNode(fromIdx, toIdx, curX = null) {
    const nodes = this.solids.map((p, i) => ({ ...p, i, cx: p.x + p.w / 2 }))
      .filter(n => !(n.kind === 'wall' && n.h > 100));
    if (fromIdx < 0 || toIdx < 0) return null;
    if (fromIdx === toIdx) return this.solids[toIdx];
    const ladders = this.layout.ladders || [];

    const adj = new Map();
    for (const n of nodes) adj.set(n.i, []);
    for (const a of nodes) {
      for (const b of nodes) {
        if (a.i === b.i) continue;
        const gap = Math.max(0, Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w)));
        const rise = a.y - b.y;
        const hasLadder = ladders.some(l =>
          l.x >= Math.max(a.x, b.x) - 34 && l.x <= Math.min(a.x + a.w, b.x + b.w) + 34 &&
          l.y1 <= Math.min(a.y, b.y) + 18 && l.y2 >= Math.max(a.y, b.y) - 18
        );
        if (hasLadder || (rise <= 172 && (rise <= 0 ? gap <= 280 : gap <= Math.max(60, 235 - rise * 0.85)))) {
          const refX = (a.i === fromIdx && curX !== null) ? curX : a.cx;
          const cost = Math.abs(b.cx - refX) * 0.5 + Math.abs(b.y - a.y) + (hasLadder ? -30 : 40) + gap * 0.6;
          adj.get(a.i).push({ to: b.i, hasLadder, cost: Math.max(10, cost) });
        }
      }
    }

    // Distance-weighted Dijkstra so bots take the closest ladder/route instead of leftmost index
    const dist = new Map([[fromIdx, 0]]);
    const prev = new Map([[fromIdx, null]]);
    const unvisited = new Set(nodes.map(n => n.i));
    while (unvisited.size) {
      let cur = -1;
      let best = Infinity;
      for (const id of unvisited) {
        const d = dist.get(id) ?? Infinity;
        if (d < best) { best = d; cur = id; }
      }
      if (cur < 0 || cur === toIdx) break;
      unvisited.delete(cur);
      for (const e of (adj.get(cur) || [])) {
        const alt = best + e.cost;
        if (alt < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, alt);
          prev.set(e.to, { from: cur, viaLadder: e.hasLadder });
        }
      }
    }
    if (!prev.has(toIdx)) return null;
    let step = toIdx;
    let info = prev.get(step);
    while (info && info.from !== fromIdx) {
      step = info.from;
      info = prev.get(step);
    }
    return { ...this.solids[step], viaLadder: Boolean(info?.viaLadder) };
  }

  _aiThink(a, dt) {
    const diff = this.aiDifficulty;
    const thinkEvery = diff === 'easy' ? 0.34 : diff === 'hard' ? 0.10 : 0.20;
    a.inp.left = false;
    a.inp.right = false;
    a.inp.jump = false;
    a.inp.shoot = false;

    // Gentle start delay on Easy so human players aren't rushed on frame 1
    if (!a.crownId && a.aiCrownDelay > 0) {
      a.aiCrownDelay = Math.max(0, a.aiCrownDelay - dt);
      return;
    }

    // Stuck recovery: push away and hop if blocked against a wall or step
    if (a.aiRecoverTimer > 0) {
      a.aiRecoverTimer -= dt;
      a.inp.left = a.aiRecoverDir < 0;
      a.inp.right = a.aiRecoverDir > 0;
      if (a.onGround || a.onLadder) a.inp.jump = true;
      return;
    }

    const cx = a.x + a.w / 2;
    const cy = a.y + a.h / 2;
    if (Math.abs(a.x - a.aiLastX) < 10) {
      a.aiStuckTime += dt;
      if (a.aiStuckTime > 0.95) {
        a.aiStuckTime = 0;
        const st = this._findStandingSolid(a);
        const sol = st >= 0 ? this.solids[st] : null;
        // If stuck on a shelf above a lower target, push outward off the nearest ledge edge
        if (sol && sol.y < a.y + a.h + 12 && sol.kind === 'ledge') {
          a.aiRecoverDir = cx < sol.x + sol.w / 2 ? -1 : 1;
        } else {
          a.aiRecoverDir = cx < ARENA_W / 2 ? 1 : -1;
        }
        a.aiRecoverTimer = 0.45;
        return;
      }
    } else {
      a.aiStuckTime = 0;
      a.aiLastX = a.x;
    }

    if (a.aiTimer > 0) {
      a.aiTimer -= dt;
      a.inp.left = cx > a.aiNextX + 10;
      a.inp.right = cx < a.aiNextX - 10;
      // Continuous spike-hop check between thinks (skip when aligned on a ladder)
      const ladNow = this._findLadderFor(a);
      if (!a.aiWantClimb && !ladNow) {
        for (const hz of this.layout.hazards) {
          const hx = hz.x + hz.w / 2;
          if (Math.abs((hz.y + hz.h) - (a.y + a.h)) < 26 && Math.abs(hx - cx) < 52 && Math.sign(a.aiNextX - cx) === Math.sign(hx - cx)) {
            a.aiWantJump = true;
          }
        }
      }
      if (a.aiWantClimb && ladNow && a.y + a.h > ladNow.y1 + 6) a.inp.jump = true;
      else if (a.aiWantJump && a.onGround) { a.inp.jump = true; a.aiWantJump = false; }
      return;
    }
    a.aiTimer = thinkEvery * (0.85 + Math.random() * 0.4);

    // 1. Choose target: OWN HOME if carrying crown, else nearest available crown
    let tx = a.baseX;
    let ty = a.baseY - 22;
    if (!a.crownId) {
      let bestCrown = null;
      let bestD = Infinity;
      for (const c of this.crowns) {
        if (c.holderId || c.respawn > 0.1) continue;
        const d = Math.hypot(c.x - cx, c.y - cy);
        if (d < bestD) { bestD = d; bestCrown = c; }
      }
      if (bestCrown) {
        tx = bestCrown.x;
        ty = bestCrown.y;
      } else {
        const carrier = this.actors.find(o => o !== a && o.crownId && o.respawnTimer <= 0);
        if (carrier) {
          tx = carrier.x + carrier.w / 2;
          ty = carrier.y + carrier.h / 2;
        } else {
          tx = this.shrines[0].x;
          ty = this.shrines[0].y;
        }
      }
    }

    // 2. If close to crown / own HOME (including floating central crowns between two shelves), leap directly for it!
    a.aiShortHop = false;
    if (Math.abs(ty - cy) < 92 && Math.abs(tx - cx) < 240 && ty >= cy - 110) {
      a.aiNextX = tx;
      a.aiWantClimb = false;
      const dx = Math.abs(tx - cx);
      const lowHop = ty >= cy - 75 && ty <= cy + 20 && dx > 42 && dx < 120;
      a.aiWantJump = a.onGround && (lowHop || (ty < cy - 22 && dx < 98));
      a.aiShortHop = lowHop;
    } else {
      // 3. Graph pathfinding across platforms + bridges + ladders (prefer platforms at/below target, never trapped above it)
      const fromIdx = this._findStandingSolid(a);
      let toIdx = -1;
      let bestTargetScore = Infinity;
      for (let i = 0; i < this.solids.length; i++) {
        const p = this.solids[i];
        if (p.kind === 'wall' && p.h > 100) continue;
        const under = tx >= p.x - 18 && tx <= p.x + p.w + 18 && p.y >= ty - 16 && p.y <= ty + 96;
        const abovePenalty = p.y < ty - 24 ? 360 : 0;
        const sc = Math.abs((p.x + p.w / 2) - tx) + Math.abs(p.y - (ty + 36)) * 0.9 + abovePenalty - (under ? 240 : 0);
        if (sc < bestTargetScore) { bestTargetScore = sc; toIdx = i; }
      }
      const nextSolid = (fromIdx >= 0 && toIdx >= 0) ? this._planNextNode(fromIdx, toIdx, cx) : null;
      const curLad = this._findLadderFor(a);

      if (fromIdx < 0 && curLad && ty < cy - 24 && a.y + a.h > curLad.y1 - 6) {
        // Stay aligned and keep climbing straight up the ladder until cleanly above its top deck
        a.aiNextX = curLad.x;
        a.aiWantClimb = true;
        a.aiWantJump = true;
      } else if (nextSolid) {
        const curSolid = this.solids[fromIdx];
        const nextCx = nextSolid.x + nextSolid.w / 2;
        if (nextSolid.y < curSolid.y - 18) {
          // Going UP: prefer the CLOSEST ladder to the bot (never cross the whole floor to a far ladder!)
          const matchingLads = (this.layout.ladders || []).filter(l =>
            l.y2 >= curSolid.y - 20 && l.y1 <= nextSolid.y + 24 &&
            l.x >= curSolid.x - 48 && l.x <= curSolid.x + curSolid.w + 48
          );
          const lad = matchingLads.sort((l1, l2) => Math.abs(l1.x - cx) - Math.abs(l2.x - cx))[0];
          if (lad) {
            a.aiNextX = lad.x;
            a.aiWantClimb = Math.abs(cx - lad.x) < 28;
            a.aiWantJump = a.aiWantClimb;
          } else {
            // Solid horizontal ledges block head-on jumps from underneath: step clear of the edge first!
            const underNext = cx > nextSolid.x - a.w * 0.5 && cx < nextSolid.x + nextSolid.w + a.w * 0.5;
            if (underNext) {
              const leftClr = nextSolid.x - a.w;
              const rightClr = nextSolid.x + nextSolid.w + a.w;
              a.aiNextX = Math.abs(cx - leftClr) < Math.abs(cx - rightClr) ? leftClr : rightClr;
              a.aiWantClimb = false;
              a.aiWantJump = false;
            } else {
              a.aiNextX = nextCx;
              a.aiWantClimb = false;
              if (Math.abs(cx - nextCx) < Math.max(130, nextSolid.w * 0.72)) a.aiWantJump = true;
            }
          }
        } else if (nextSolid.y > curSolid.y + 24) {
          // Going DOWN: walk completely past the nearest edge (past full hitbox width + margin)
          const leftE = curSolid.x - a.w - 14;
          const rightE = curSolid.x + curSolid.w + a.w + 14;
          a.aiNextX = Math.abs(nextCx - leftE) < Math.abs(nextCx - rightE) ? leftE : rightE;
          a.aiWantClimb = false;
        } else {
          a.aiNextX = Math.abs(ty - cy) < 68 ? tx : nextCx;
          a.aiWantClimb = false;
          const gap = Math.max(0, Math.max(nextSolid.x - (curSolid.x + curSolid.w), curSolid.x - (nextSolid.x + nextSolid.w)));
          if (gap > 10 && (cx < curSolid.x + 28 || cx > curSolid.x + curSolid.w - 28)) a.aiWantJump = true;
        }
      } else {
        a.aiNextX = tx;
        a.aiWantJump = ty < cy - 34 && a.onGround;
      }
    }

    // Gentle spike hop when walking toward a ground spike (skip while climbing ladders)
    if (!a.aiWantClimb && !a.onLadder) {
      for (const hz of this.layout.hazards) {
        const hx = hz.x + hz.w / 2;
        if (Math.abs((hz.y + hz.h) - (a.y + a.h)) < 26 && Math.abs(hx - cx) < 52 && Math.sign(a.aiNextX - cx) === Math.sign(hx - cx)) {
          a.aiWantJump = true;
        }
      }
    }

    // Rare relaxed shot on Easy difficulty
    const shootChance = diff === 'easy' ? 0.25 : diff === 'hard' ? 0.85 : 0.5;
    if (this.settings.projectiles !== false && a.fireCooldown <= 0 && Math.random() < shootChance) {
      for (const o of this.actors) {
        if (o === a || o.respawnTimer > 0 || o.team === a.team) continue;
        const dx = o.x - a.x;
        if (Math.abs(dx) < 280 && Math.abs((o.y + o.h / 2) - cy) < 42 && Math.sign(dx) === a.facing) {
          a.inp.shoot = true;
          break;
        }
      }
    }

    a.inp.left = cx > a.aiNextX + 10;
    a.inp.right = cx < a.aiNextX - 10;
    if (a.aiWantClimb && a.onLadder) a.inp.jump = true;
    else if (a.aiWantJump && a.onGround) { a.inp.jump = true; a.aiWantJump = false; }
  }

  update(dt) {
    const vw = this.width || this.ctx?.width || 1280;
    const vh = this.height || this.ctx?.height || 720;
    if (this._needsLandscape(vw, vh)) return;

    this.elapsed += dt;

    // Match lifecycle: READY! -> GO! -> PLAY -> WIN (NO timer limit, NO lives limit!)
    if (this.phase === 'ready') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.phase = 'go';
        this.phaseTimer = GO_DURATION;
        this.ctx.audio?.playJoin?.();
      }
      return;
    }
    if (this.phase === 'go') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) this.phase = 'play';
    }
    if (this.phase === 'win') {
      this.phaseTimer -= dt;
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const pt = this.particles[i];
        pt.life -= dt;
        pt.vy += 260 * dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        if (pt.life <= 0) this.particles.splice(i, 1);
      }
      if (Math.random() < 0.35) {
        const col = this.winnerActor?.color || '#facc15';
        this._spawnParticles(Math.random() * ARENA_W, 40, Math.random() > 0.5 ? col : '#fde047', 3);
      }
      if (this.phaseTimer <= 0) this._finalizeMatch();
      return;
    }

    // Rotate crown guard axes gently
    for (const s of this.shrines) s.angle += s.speed * dt;

    // Crown respawn & dropped crown physics
    for (const c of this.crowns) {
      if (c.dropped && !c.holderId) {
        c.vy += 1500 * dt;
        c.y += c.vy * dt;
        c.spin += dt * 5;
        let landed = false;
        for (const p of this.solids) {
          if (p.kind === 'wall' && p.h > 100) continue;
          if (c.x > p.x + 6 && c.x < p.x + p.w - 6 && c.y + 14 >= p.y && c.y + 14 <= p.y + 22 && c.vy >= 0) {
            c.y = p.y - 14;
            c.vy = 0;
            c.dropped = false;
            c.dropCooldown = Math.max(c.dropCooldown, 0.25);
            landed = true;
            break;
          }
        }
        if (!landed && c.y > ARENA_H + 10) {
          const tun = (this.layout.tunnels || []).reduce((best, t) =>
            (!best || Math.abs((t.x + t.w / 2) - c.x) < Math.abs((best.x + best.w / 2) - c.x)) ? t : best, null);
          if (tun) {
            c.x = Math.max(tun.x + 14, Math.min(tun.x + tun.w - 14, c.x));
            c.y = 12;
            c.vy = Math.min(c.vy, 420);
          } else {
            this._resetCrownHome(c, 0.8);
          }
        }
      }
      if (c.respawn > 0) {
        c.respawn = Math.max(0, c.respawn - dt);
        if (c.respawn === 0) {
          const shrine = this.shrines[c.placeIndex];
          c.x = shrine.x;
          c.y = shrine.y;
          c.vy = 0;
          c.dropped = false;
        }
      }
      if (c.dropCooldown > 0) c.dropCooldown = Math.max(0, c.dropCooldown - dt);
    }
    if (this.crowns[0]) this.crown = this.crowns[0];

    for (let i = this.notifications.length - 1; i >= 0; i--) {
      this.notifications[i].ttl -= dt;
      if (this.notifications[i].ttl <= 0) this.notifications.splice(i, 1);
    }
    for (let i = this.skulls.length - 1; i >= 0; i--) {
      this.skulls[i].ttl -= dt;
      if (this.skulls[i].ttl <= 0) this.skulls.splice(i, 1);
    }

    // Clamp physics step so tab-switch or slow frame hitches never tunnel players through floors
    dt = Math.min(Math.max(dt, 0), 0.05);

    const { hazards } = this.layout;
    const solids = this.solids;

    for (const a of this.actors) {
      if (a.respawnTimer > 0) {
        a.respawnTimer = Math.max(0, a.respawnTimer - dt);
        if (a.respawnTimer === 0) {
          a.x = a.baseX - a.w / 2;
          a.y = a.baseY - a.h;
          a.vx = 0;
          a.vy = 0;
          a.onGround = false;
          a.invulnTimer = 1.6;
          a.aiStuckTime = 0;
          a.aiRecoverTimer = 0;
        }
        continue;
      }
      if (a.invulnTimer > 0) a.invulnTimer -= dt;
      if (a.fireCooldown > 0) a.fireCooldown -= dt;
      if (a.landTimer > 0) a.landTimer = Math.max(0, a.landTimer - dt);
      if (a.attackTimer > 0) a.attackTimer = Math.max(0, a.attackTimer - dt);

      if (a.isKeyboard) {
        a.inp = {
          left: Boolean(this.keys.ArrowLeft || this.keys.KeyA),
          right: Boolean(this.keys.ArrowRight || this.keys.KeyD),
          jump: Boolean(this.keys.ArrowUp || this.keys.KeyW || this.keys.Space),
          shoot: Boolean(this.keys.KeyF || this.keys.Enter || this.keys.ShiftLeft)
        };
      } else if (a.isBot) {
        this._aiThink(a, dt);
      }

      const moveDir = (a.inp.right ? 1 : 0) - (a.inp.left ? 1 : 0);
      if (moveDir !== 0) {
        a.facing = moveDir;
        a.animPhase += dt * 13;
      }
      const maxSpd = a.isBot
        ? (this.aiDifficulty === 'easy' ? (a.crownId ? 175 : 195) : this.aiDifficulty === 'hard' ? 305 : (a.crownId ? 225 : 248))
        : 340;
      a.vx = moveDir * maxSpd;

      const lad = this._findLadderFor(a);
      a.onLadder = Boolean(lad);

      if (a.onGround) a.coyoteTimer = 0.1;
      else a.coyoteTimer = Math.max(0, a.coyoteTimer - dt);

      const jumpPressed = Boolean(a.inp.jump);
      if (jumpPressed && !a.prevJump) a.jumpBuffer = 0.12;
      else a.jumpBuffer = Math.max(0, a.jumpBuffer - dt);
      a.prevJump = jumpPressed;

      if (lad && jumpPressed) {
        a.vy = -275;
        a.onGround = false;
        a.coyoteTimer = 0;
        a.jumpBuffer = 0;
      } else if ((a.jumpBuffer > 0 || (jumpPressed && a.onGround)) && a.coyoteTimer > 0) {
        a.vy = (a.isBot && a.aiShortHop) ? -520 : JUMP_VELOCITY;
        a.aiShortHop = false;
        a.onGround = false;
        a.coyoteTimer = 0;
        a.jumpBuffer = 0;
        this._spawnParticles(a.x + a.w / 2, a.y + a.h, '#cbd5e1', 4);
      }

      if (a.inp.shoot && this.settings.projectiles !== false && a.fireCooldown <= 0) {
        a.fireCooldown = a.isBot ? (this.aiDifficulty === 'easy' ? 2.2 : this.aiDifficulty === 'hard' ? 0.75 : 1.35) : 0.45;
        a.attackTimer = 0.22;
        this.projectiles.push({
          ownerId: a.id,
          ownerName: a.name,
          team: a.team,
          color: a.color,
          x: a.x + (a.facing > 0 ? a.w + 4 : -10),
          y: a.y + a.h * 0.45,
          vx: a.facing * 680,
          r: 7,
          life: 1.5
        });
      }

      a.vy = (lad && jumpPressed) ? -275 : Math.min(950, a.vy + GRAVITY * dt);
      a.x += a.vx * dt;
      a.x = Math.max(30, Math.min(ARENA_W - 30 - a.w, a.x));

      // Horizontal solid collisions: thick grass/soil ledges & plinths are real solid hurdles (no overlap!)
      const climbingThrough = Boolean(lad && (jumpPressed || a.y + a.h <= lad.y1 + 12));
      for (const p of solids) {
        if (p.kind === 'bridge' || p.kind === 'step') continue;
        if (climbingThrough && p.kind !== 'wall') continue;
        if (a.x < p.x + p.w && a.x + a.w > p.x && a.y < p.y + p.h && a.y + a.h > p.y) {
          if (a.vx > 0) a.x = p.x - a.w;
          else if (a.vx < 0) a.x = p.x + p.w;
        }
      }

      // Vertical collisions: solid top landing AND solid underside bump on thick grass/soil ledges
      const wasOnGround = a.onGround;
      const prevTop = a.y;
      const prevBottom = a.y + a.h;
      a.y += a.vy * dt;
      a.onGround = false;

      for (const p of solids) {
        if (a.x < p.x + p.w && a.x + a.w > p.x && a.y < p.y + p.h && a.y + a.h > p.y) {
          if (a.vy >= 0 && prevBottom <= p.y + 22) {
            if (!wasOnGround && a.vy > 180) a.landTimer = 0.14;
            a.y = p.y - a.h;
            a.vy = 0;
            a.onGround = true;
          } else if (a.vy < 0 && !climbingThrough && p.kind !== 'bridge' && p.kind !== 'step' && prevTop >= p.y + p.h - 24) {
            a.y = p.y + p.h;
            a.vy = 0;
          }
        }
      }

      // Invisible bottom-to-top wrap tunnel through the 2 deep floor holes (all 4 maps!)
      if (a.y > ARENA_H + 12) {
        const tun = (this.layout.tunnels || []).reduce((best, t) =>
          (!best || Math.abs((t.x + t.w / 2) - (a.x + a.w / 2)) < Math.abs((best.x + best.w / 2) - (a.x + a.w / 2))) ? t : best, null);
        if (tun) {
          a.x = Math.max(tun.x + 4, Math.min(tun.x + tun.w - a.w - 4, a.x));
          a.y = -a.h + 4;
          a.vy = Math.min(a.vy, 520);
          this._spawnParticles(a.x + a.w / 2, 16, '#38bdf8', 6);
        } else {
          this._respawnAtHome(a, 'fell');
        }
        continue;
      }

      // Killing objects: Spikes (single & cluster) — generous graze radius, stains red blood & drops skull (no ring!)
      for (const hz of hazards) {
        const hx0 = hz.cluster ? hz.x - 12 : hz.x - 5;
        const hx1 = hz.cluster ? hz.x + hz.w + 12 : hz.x + hz.w + 5;
        const hy0 = hz.y - 5;
        const hy1 = hz.y + hz.h + 2;
        if (a.x + a.w > hx0 && a.x < hx1 && a.y + a.h > hy0 && a.y < hy1) {
          if (a.invulnTimer <= 0) {
            hz.bloody = true;
            this._respawnAtHome(a, 'hit spikes', { x: a.x + a.w / 2, y: hz.y + hz.h - 6 });
          }
          break;
        }
      }
      if (a.respawnTimer > 0) continue;

      // Killing objects: Rotating Viking battle axes — full shaft + blade radius matching drawn sprite (no ring!)
      if (a.invulnTimer <= 0) {
        let hit = false;
        const acx = a.x + a.w / 2;
        const acy = a.y + a.h / 2;
        for (const s of this.shrines) {
          const drawW = Math.max(76, Math.round(s.axeLen * 1.32) + 18);
          const bladeDist = drawW - 22;
          const bladeRad = Math.round(drawW * (36 / 56) * 0.44);
          const tipX = s.axeX + Math.cos(s.angle) * (drawW - 6);
          const tipY = s.axeY + Math.sin(s.angle) * (drawW - 6);
          const bladeX = s.axeX + Math.cos(s.angle) * bladeDist;
          const bladeY = s.axeY + Math.sin(s.angle) * bladeDist;
          const hitShaft = segmentIntersectsRect(s.axeX, s.axeY, tipX, tipY, a.x, a.y, a.w, a.h);
          const hitBlade = Math.hypot(acx - bladeX, acy - bladeY) < (bladeRad + 16);
          if (hitShaft || hitBlade) {
            s.bloody = true;
            this._respawnAtHome(a, 'was hit by the axe', { x: acx, y: a.y + a.h - 8 });
            hit = true;
            break;
          }
        }
        if (hit) continue;

        // Killing objects: Side golden triangle arrows (2P, 4P, 6P) — stains red blood & drops skull (no ring!)
        for (const ar of getArrowHazards(this.layout)) {
          if (a.x + a.w > ar.x - 4 && a.x < ar.x + ar.w + 4 && a.y + a.h > ar.y - 4 && a.y < ar.y + ar.h + 4) {
            this.arrowBlood[ar.side] = true;
            this._respawnAtHome(a, 'hit the wall spike', { x: ar.side === 'left' ? ar.x + ar.w + 10 : ar.x - 10, y: ar.y + ar.h - 6 });
            hit = true;
            break;
          }
        }
        if (hit) continue;
      }

      // Crown pickup (max 1 crown per player)
      if (!a.crownId) {
        for (const c of this.crowns) {
          if (c.holderId || c.respawn > 0 || c.dropCooldown > 0) continue;
          const cx = a.x + a.w / 2;
          const cy = a.y + a.h / 2;
          if (Math.hypot(cx - c.x, cy - c.y) < 48) {
            c.holderId = a.id;
            c.dropped = false;
            c.vy = 0;
            a.crownId = c.id;
            this.ctx.audio?.playJoin?.();
            this._addNotice(`${a.name} GOT THE CROWN!`, '#fde047');
            this._spawnParticles(c.x, c.y, '#fde047', 10);
            break;
          }
        }
      }

      // Delivery check — ONLY the player's OWN HOME base awards +1 point!
      if (a.crownId) {
        const cx = a.x + a.w / 2;
        const cy = a.y + a.h;
        if (Math.hypot(cx - a.baseX, cy - a.baseY) < 52) {
          const c = this.crowns.find(x => x.id === a.crownId);
          a.crownId = null;
          a.score += 1;
          if (a.isBot) a.aiCrownDelay = this.aiDifficulty === 'easy' ? (0.9 + Math.random() * 0.8) : 0.25;
          if (c) this._resetCrownHome(c, 1.4);
          this.ctx.audio?.playFinish?.();
          this._addNotice(`${a.name.toUpperCase()} DELIVERED THE CROWN! (${a.score}/${this.winningScore})`, '#4ade80');
          this._spawnParticles(a.baseX, a.baseY - 28, a.color, 16);

          const teamTotal = this.settings.mode === 'team'
            ? this.actors.filter(x => x.team === a.team).reduce((s, x) => s + x.score, 0)
            : a.score;
          if (teamTotal >= this.winningScore) {
            this._finishMatch(a);
            return;
          }
        }
      }
    }

    // Stomp check (only falling from above; drops crown, NO lives lost!)
    for (const a of this.actors) {
      if (a.respawnTimer > 0 || a.vy <= 60) continue;
      for (const b of this.actors) {
        if (a === b || b.respawnTimer > 0 || b.invulnTimer > 0 || a.team === b.team) continue;
        const overlapX = a.x + a.w > b.x + 4 && a.x < b.x + b.w - 4;
        const feetY = a.y + a.h;
        if (overlapX && feetY >= b.y && feetY <= b.y + b.h * 0.48) {
          a.vy = -520;
          this._respawnAtHome(b, `was stomped by ${a.name}`);
        }
      }
    }

    // Projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      let remove = p.life <= 0 || p.x < 30 || p.x > ARENA_W - 30;
      if (!remove) {
        for (const a of this.actors) {
          if (a.id !== p.ownerId && a.team !== p.team && a.respawnTimer <= 0 && a.invulnTimer <= 0) {
            if (p.x + p.r > a.x && p.x - p.r < a.x + a.w && p.y + p.r > a.y && p.y - p.r < a.y + a.h) {
              this._respawnAtHome(a, `was blasted by ${p.ownerName || 'a rival'}`);
              remove = true;
              break;
            }
          }
        }
      }
      if (remove) this.projectiles.splice(i, 1);
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      pt.vy += 420 * dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    // Held crowns remain visibly attached above the carrying character's head
    for (const c of this.crowns) {
      if (c.holderId) {
        const h = this.actors.find(x => x.id === c.holderId);
        if (h && h.respawnTimer <= 0) {
          c.x = h.x + h.w / 2;
          c.y = h.y - 20 + Math.sin(this.elapsed * 6) * 1.5;
        } else {
          c.holderId = null;
        }
      }
    }

    if (performance.now() - this.lastTel > 120) {
      this.lastTel = performance.now();
      for (const a of this.actors) {
        if (!a.isBot) {
          this.ctx.sendToPlayer(a.id, {
            type: 'game_tel',
            lives: UNLIMITED_LIVES,
            unlimitedLives: true,
            score: a.score,
            winningScore: this.winningScore,
            hasCrown: Boolean(a.crownId),
            crowns: this.crowns.length,
            timeLeft: 0
          });
        }
      }
    }
  }

  _finishMatch(winner = null) {
    const sorted = [...this.actors].sort((a, b) => (b.score - a.score) || ((b.crownId ? 1 : 0) - (a.crownId ? 1 : 0)));
    this.winnerActor = winner || sorted[0] || null;
    this.phase = 'win';
    this.phaseTimer = WIN_BANNER_DURATION;
    this.ctx.audio?.playFinish?.();
    if (this.winnerActor) {
      this._spawnParticles(ARENA_W / 2, ARENA_H / 2 - 20, this.winnerActor.color || '#facc15', 26);
    }
  }

  _finalizeMatch() {
    const sorted = [...this.actors].sort((a, b) => (b.score - a.score) || ((b.crownId ? 1 : 0) - (a.crownId ? 1 : 0)));
    const winner = this.winnerActor || sorted[0] || null;
    this.finish(sorted.map((a, i) => ({
      rank: i + 1,
      playerId: a.id,
      name: a.name,
      color: a.color,
      detail: a === winner ? `Winner — first to ${this.winningScore} crown deliveries!` : `${a.score} / ${this.winningScore} delivered`,
      score: `${a.score} / ${this.winningScore}`
    })));
  }

  _needsLandscape(W, H) {
    return W < 720 && H > W * 1.15;
  }

  _drawPortraitOverlay(g, W, H) {
    g.fillStyle = 'rgba(4,8,24,0.94)';
    g.fillRect(0, 0, W, H);
    g.textAlign = 'center';
    g.fillStyle = '#facc15';
    g.font = '700 24px "Pixelify Sans", monospace';
    g.fillText('ROTATE PHONE TO LANDSCAPE', W / 2, H / 2);
  }

  render() {
    const { renderer: R, hudCtx: g } = this.ctx;
    const W = this.width || this.ctx.width || window.innerWidth;
    const H = this.height || this.ctx.height || window.innerHeight;
    if (R) {
      R.setScissorTest(false);
      R.setViewport?.(0, 0, W, H);
      R.clear();
    }
    g.clearRect(0, 0, W, H);

    // Fill letterbox neatly with royal night sky
    g.fillStyle = '#06112b';
    g.fillRect(0, 0, W, H);

    const scale = Math.min(W / ARENA_W, H / ARENA_H);
    const ox = Math.round((W - ARENA_W * scale) / 2);
    const oy = Math.round((H - ARENA_H * scale) / 2);
    const tSec = performance.now() / 1000;
    const L = this.layout;

    g.save();
    g.translate(ox, oy);
    g.scale(scale, scale);
    g.beginPath();
    g.rect(0, 0, ARENA_W, ARENA_H);
    g.clip();
    g.imageSmoothingEnabled = false;

    // 1. Sky, stars & moon
    drawNightBackground(g, this.sprites, tSec);
    // 2. Parallax clouds, far mountains, distant castle & pine forest
    drawParallaxScenery(g, this.sprites, tSec);
    // 3. Central carved dark-grey stone castle structures, columns, arched windows, doors, chains, stairs
    drawCastleStructures(g, L, this.sprites);
    // 4. Outer soil/cobblestone border & dense inner leafy foliage frame
    drawOuterBorder(g, L, this.sprites);
    // 5. Lush leafy grass + rocky soil platforms & hanging mossy vines
    drawGrassPlatforms(g, L, this.sprites);
    // 6. Wooden bridges, wooden ladders, crystal climb columns & side arrows
    drawBridgesAndLadders(g, L, this.sprites, this.arrowBlood);
    // 7. Glowing faceted blue crystal gems
    drawGems(g, L, this.sprites, tSec);
    // 8. Metallic spikes, rotating medieval guard battle axes & fallen skulls
    drawHazards(g, L, this.shrines, this.sprites);
    drawSkulls(g, this.skulls);
    // 9. HOME zones & player-colored score panels
    drawPlayerBasesAndHud(g, this);
    // 10. Animated 7-frame pixel-art characters
    for (const a of this.actors) {
      if (a.respawnTimer > 0) continue;
      if (a.invulnTimer > 0 && Math.floor(tSec * 12) % 2 === 0) continue;
      drawCharacter(g, a, this.sprites);
    }
    // 11. Glowing golden royal crown(s)
    for (const c of this.crowns) {
      if (c.respawn > 0 && !c.holderId) continue;
      const bob = c.holderId || c.dropped ? 0 : Math.sin(tSec * 4 + c.spin) * 4;
      drawCrown(g, c.x, c.y + bob, c.holderId ? 0.68 : 1.0, c.holderId ? 0 : tSec + c.spin, this.sprites);
    }
    // 12. Projectiles & pixel particles
    for (const p of this.projectiles) {
      g.beginPath(); g.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      g.fillStyle = p.color; g.fill();
      g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.stroke();
    }
    for (const pt of this.particles) {
      g.fillStyle = pt.color;
      g.globalAlpha = Math.max(0, Math.min(1, pt.life * 2));
      g.fillRect(Math.round(pt.x - pt.size / 2), Math.round(pt.y - pt.size / 2), pt.size, pt.size);
    }
    g.globalAlpha = 1;

    g.restore();

    // 13. Top-center goal badge, READY/GO/WIN banners & delivery notifications
    drawVisualEffects(g, this, W, H, tSec, this.sprites);

    if (this._needsLandscape(W, H)) this._drawPortraitOverlay(g, W, H);
  }
}
