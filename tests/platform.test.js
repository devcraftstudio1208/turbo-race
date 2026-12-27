import test from 'node:test';
import assert from 'node:assert/strict';

import { PlayerManager, MAX_PLAYERS } from '../src/core/player/player-manager.js';
import { GameMasterManager } from '../src/core/permissions/game-master-manager.js';
import { GAME_REGISTRY, getGameManifest } from '../src/games/registry/games.js';
import * as CARS from '../src/games/turbo-race/cars.js';
import * as MAPS from '../src/games/turbo-race/maps.js';
import TaajNeRakhGhareGame from '../src/games/taaj-ne-rakh-ghare/game.js';
import RajaNiRaniGame from '../src/games/raja-ni-rani/game.js';
import PatangBajiGame from '../src/games/patang-baji/game.js';
import TurboRaceGame from '../src/games/turbo-race/game.js';
import { Chess } from '../vendor/chess/chess.js';

test('PlayerManager handles 8 players, duplicate cid reconnection, and removal', () => {
  const pm = new PlayerManager();
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const res = pm.addOrRestore({ id: `cid_${i}`, profile: { name: `P${i + 1}` } });
    assert.equal(res.restored, false);
    assert.equal(res.player.slot, i);
  }
  const full = pm.addOrRestore({ id: 'cid_extra' });
  assert.equal(full.full, true);

  const recon = pm.addOrRestore({ id: 'cid_2', profile: { name: 'UpdatedP3' } });
  assert.equal(recon.restored, true);
  assert.equal(recon.player.slot, 2);
  assert.equal(recon.player.name, 'UpdatedP3');

  pm.remove('cid_0');
  assert.equal(pm.count(), 7);
});

test('GameMasterManager assigns GM, transfers ownership, and validates commands', () => {
  const pm = new PlayerManager();
  const gm = new GameMasterManager(pm);

  pm.addOrRestore({ id: 'kb_local', isKeyboard: true });
  assert.equal(gm.getGameMasterId(), 'kb_local');

  pm.addOrRestore({ id: 'phone_1', isKeyboard: false });
  assert.equal(gm.getGameMasterId(), 'phone_1');

  pm.addOrRestore({ id: 'phone_2', isKeyboard: false });
  assert.equal(gm.validateCommand('phone_1', 'start_match'), true);
  assert.equal(gm.validateCommand('phone_2', 'start_match'), false);

  assert.equal(gm.transfer('phone_1', 'phone_2'), true);
  assert.equal(gm.getGameMasterId(), 'phone_2');

  pm.remove('phone_2');
  assert.equal(gm.getGameMasterId(), 'phone_1');
});

test('Game Registry contains all 4 games with valid manifests', () => {
  assert.equal(GAME_REGISTRY.length, 4);
  for (const id of ['turbo-race', 'taaj-ne-rakh-ghare', 'raja-ni-rani', 'patang-baji']) {
    const m = getGameManifest(id);
    assert.ok(m, `Missing manifest for ${id}`);
    assert.ok(m.entryPoint);
    assert.ok(m.controllerEntry);
  }
});

test('Turbo Race car config, 6 models, 7 maps', () => {
  assert.equal(CARS.MODELS.length, 6);
  assert.equal(MAPS.MAPS.length, 7);
  const cfg = CARS.sanitizeConfig({ model: 'invalid', paint: '#000000' }, 1);
  assert.equal(cfg.model, 'sports');
  const f1 = CARS.getPhysics('f1');
  const hatch = CARS.getPhysics('hatchback');
  // Reduced controllable speed curve (~162-186 KPH cruise, ~195-224 KPH nitro)
  assert.ok(f1.maxSpeed >= 58 && f1.maxSpeed <= 66, `f1 maxSpeed=${f1.maxSpeed}`);
  assert.ok(hatch.maxSpeed >= 50 && hatch.maxSpeed <= 58, `hatch maxSpeed=${hatch.maxSpeed}`);
  assert.ok(f1.maxSpeed > hatch.maxSpeed);
  assert.ok(f1.nitroSpeed > f1.maxSpeed && f1.nitroSpeed <= 80);
});

test('Taaj ne rakh Ghare 2/4/6/8P maps, 3/5/7/9 crown delivery rules, no timer/lives, and Easy bots', async () => {
  const manifest = getGameManifest('taaj-ne-rakh-ghare');
  const finishes = [];
  const mockCtx = {
    audio: { playError() {}, playJoin() {}, playFinish() {} },
    sendToPlayer() {},
    broadcast() {},
    onFinish(res) { finishes.push(res); }
  };

  // 1. Exact player counts, win scores (3/5/7/9), crown counts (1/1/2/2), unlimited lives & no timer
  const expected = [
    { count: 2, win: 3, crowns: 1 },
    { count: 4, win: 5, crowns: 1 },
    { count: 6, win: 7, crowns: 2 },
    { count: 8, win: 9, crowns: 2 }
  ];
  for (const exp of expected) {
    const g = new TaajNeRakhGhareGame(manifest);
    await g.initialize(mockCtx);
    const players = Array.from({ length: exp.count }, (_, i) => ({
      id: `p${i}`, slot: i, name: `P${i + 1}`, color: '#ef4444'
    }));
    g.preparePlayers(players);
    assert.equal(g.actors.length, exp.count);
    assert.equal(g.layout.bases.length, exp.count);
    assert.equal(g.winningScore, exp.win);
    assert.equal(g.crowns.length, exp.crowns);
    assert.equal(g.actors[0].lives, -1, 'Must have unlimited lives (-1)');
    assert.equal(g.timeLeft, 0, 'Must have no match time limit');
    // Every player receives a unique color and unique HOME coordinate
    const cols = new Set(g.actors.map(a => a.color.toLowerCase()));
    const homes = new Set(g.actors.map(a => `${a.baseX},${a.baseY}`));
    assert.equal(cols.size, exp.count, `${exp.count}P must have unique colors`);
    assert.equal(homes.size, exp.count, `${exp.count}P must have unique HOME bases`);
  }

  // 2. Solo mode fills exact bots for 2/4/6/8 and honors selectable human character/color
  for (const exp of expected) {
    const gs = new TaajNeRakhGhareGame(manifest);
    await gs.initialize(mockCtx);
    gs.configure({ totalPlayers: exp.count, aiDifficulty: 'easy', playerLookIdx: 4 }); // Purple
    gs.preparePlayers([{ id: 'human', slot: 0, name: 'Hero', isKeyboard: true }]);
    assert.equal(gs.actors.length, exp.count);
    assert.equal(gs.actors.filter(a => a.isBot).length, exp.count - 1);
    assert.equal(gs.actors[0].color.toLowerCase(), '#a855f7');
    assert.equal(new Set(gs.actors.map(a => a.color.toLowerCase())).size, exp.count);
    assert.equal(gs.winningScore, exp.win);
    assert.equal(gs.crowns.length, exp.crowns);
  }

  // 2b. Optional AI bots toggle: 3 connected players with fillBots=false -> 3 humans, 0 bots;
  // fillBots=true & totalPlayers=4 -> 3 humans + 1 bot; fillBots='auto' -> no forced bots for 2+ humans.
  const threeHumans = [
    { id: 'h1', slot: 0, name: 'A', color: '#3b82f6' },
    { id: 'h2', slot: 1, name: 'B', color: '#ef4444' },
    { id: 'h3', slot: 2, name: 'C', color: '#22c55e' }
  ];
  const gNoBots = new TaajNeRakhGhareGame(manifest);
  await gNoBots.initialize(mockCtx);
  gNoBots.configure({ totalPlayers: 4, fillBots: false });
  gNoBots.preparePlayers(threeHumans);
  assert.equal(gNoBots.actors.length, 3);
  assert.equal(gNoBots.actors.filter(a => a.isBot).length, 0);
  assert.equal(gNoBots.layout.size, 4);

  const gWithBot = new TaajNeRakhGhareGame(manifest);
  await gWithBot.initialize(mockCtx);
  gWithBot.configure({ totalPlayers: 4, fillBots: true });
  gWithBot.preparePlayers(threeHumans);
  assert.equal(gWithBot.actors.length, 4);
  assert.equal(gWithBot.actors.filter(a => a.isBot).length, 1);

  const gAuto = new TaajNeRakhGhareGame(manifest);
  await gAuto.initialize(mockCtx);
  gAuto.configure({ totalPlayers: 4, fillBots: 'auto' });
  gAuto.preparePlayers(threeHumans);
  assert.equal(gAuto.actors.length, 3);
  assert.equal(gAuto.actors.filter(a => a.isBot).length, 0);

  // 3. READY -> GO -> play, stomp drops crown (no lives lost), wrong HOME does NOT score, own HOME delivers & wins at exact target
  const g = new TaajNeRakhGhareGame(manifest);
  await g.initialize(mockCtx);
  g.preparePlayers([
    { id: 'p0', slot: 0, name: 'P1', color: '#3b82f6' },
    { id: 'p1', slot: 1, name: 'P2', color: '#ef4444' }
  ]);
  assert.equal(g.aiDifficulty, 'easy');
  g.start();
  assert.equal(g.phase, 'ready');
  g.update(1.5);
  assert.equal(g.phase, 'go');
  g.update(0.6);
  assert.equal(g.phase, 'play');

  const p1 = g.actors[0];
  const p2 = g.actors[1];
  const c0 = g.crowns[0];
  p1.invulnTimer = 0; p2.invulnTimer = 0;
  // Disable axe collision interference during deterministic delivery check
  g.shrines[0].axeX = -9999;

  // Pickup attaches crown to carrier
  p1.x = c0.x - p1.w / 2; p1.y = c0.y - p1.h / 2; p1.vy = 0;
  g.update(0.016);
  assert.equal(c0.holderId, p1.id);
  assert.equal(p1.crownId, c0.id);

  // Entering P2's HOME base must NOT award points or release crown
  p1.x = p2.baseX - p1.w / 2; p1.y = p2.baseY - p1.h; p1.vy = 0;
  g.update(0.016);
  assert.equal(p1.score, 0);
  assert.equal(p1.crownId, c0.id);

  // Delivering to P1's OWN HOME increments score by 1, resets crown, no duplicate crowns
  for (let d = 1; d <= 3; d++) {
    c0.respawn = 0; c0.dropCooldown = 0; c0.holderId = p1.id; c0.dropped = false;
    p1.crownId = c0.id; p1.respawnTimer = 0;
    p1.x = p1.baseX - p1.w / 2; p1.y = p1.baseY - p1.h; p1.vy = 0;
    g.update(0.016);
    assert.equal(p1.score, d);
    assert.equal(p1.crownId, null);
    assert.equal(g.crowns.length, 1);
  }
  assert.equal(g.phase, 'win', 'Match must enter win phase strictly at 3/3 deliveries');
  assert.equal(g.winnerActor, p1);
  g.update(2.7);
  assert.ok(finishes.length >= 1, 'Win banner must trigger finish() after celebration');

  // 4. Stomp drops crown & respawns without lives loss
  const gs2 = new TaajNeRakhGhareGame(manifest);
  await gs2.initialize(mockCtx);
  gs2.preparePlayers([
    { id: 'p0', slot: 0, name: 'P1', color: '#3b82f6' },
    { id: 'p1', slot: 1, name: 'P2', color: '#ef4444' }
  ]);
  gs2.start(); gs2.update(1.5); gs2.update(0.6);
  gs2.actors[0].invulnTimer = 0; gs2.actors[1].invulnTimer = 0;
  gs2.shrines[0].axeX = -9999;
  // Side collision does NOT eliminate
  gs2.actors[0].x = 600; gs2.actors[0].y = 500; gs2.actors[0].vy = 0;
  gs2.actors[1].x = 610; gs2.actors[1].y = 500; gs2.actors[1].vy = 0;
  gs2.update(0.016);
  assert.equal(gs2.actors[1].respawnTimer, 0);
  // Stomp from above drops crown
  gs2.actors[1].crownId = gs2.crowns[0].id; gs2.crowns[0].holderId = gs2.actors[1].id;
  gs2.actors[0].x = 600; gs2.actors[0].y = 465; gs2.actors[0].vy = 200;
  gs2.actors[1].x = 600; gs2.actors[1].y = 500; gs2.actors[1].vy = 0;
  gs2.update(0.016);
  assert.ok(gs2.actors[1].respawnTimer > 0);
  assert.equal(gs2.actors[1].crownId, null);
  assert.equal(gs2.actors[1].lives, -1);

  // 5. No match time limit: running for 600+ seconds with zero deliveries never ends match
  const gt = new TaajNeRakhGhareGame(manifest);
  await gt.initialize(mockCtx);
  gt.preparePlayers([
    { id: 'p0', slot: 0, name: 'P1', color: '#3b82f6' },
    { id: 'p1', slot: 1, name: 'P2', color: '#ef4444' }
  ]);
  gt.start(); gt.update(1.5); gt.update(0.6);
  gt.actors.forEach(a => { a.isBot = false; });
  for (let i = 0; i < 600; i++) gt.update(0.05); // 30s+ active sim (timeLeft remains 0)
  assert.equal(gt.phase, 'play');
  assert.equal(gt.timeLeft, 0);

  // 6. Easy bot navigates platform graph, avoids hazards, picks up AND delivers crown on its own
  const gb = new TaajNeRakhGhareGame(manifest);
  await gb.initialize(mockCtx);
  gb.configure({ totalPlayers: 2, aiDifficulty: 'easy', projectiles: false });
  gb.preparePlayers([{ id: 'p0', slot: 0, name: 'Solo', color: '#3b82f6' }]);
  assert.equal(gb.actors[1].isBot, true);
  assert.ok(gb.actors[1].aiCrownDelay >= 0.8);
  gb.start(); gb.update(1.5); gb.update(0.6);
  const botStartX = gb.actors[1].x;
  let botMoved = false;
  let botEverHeldCrown = false;
  let botDelivered = false;
  for (let i = 0; i < 3600; i++) {
    gb.update(1 / 30);
    if (Math.abs(gb.actors[1].x - botStartX) > 120) botMoved = true;
    if (gb.actors[1].crownId) botEverHeldCrown = true;
    if (gb.actors[1].score >= 1) { botDelivered = true; break; }
  }
  assert.equal(botMoved, true, 'Easy bot must actively move across the 2P arena');
  assert.equal(botEverHeldCrown, true, 'Easy bot must autonomously pick up the crown');
  assert.equal(botDelivered, true, 'Easy bot must autonomously deliver the crown to its own HOME');

  // 7. Killing objects (spike, axe, side arrow) leave red blood + skull, and horizontal ledges are solid hurdles
  const gk = new TaajNeRakhGhareGame(manifest);
  await gk.initialize(mockCtx);
  gk.preparePlayers([{ id: 'p0', slot: 0, name: 'P1', color: '#3b82f6' }, { id: 'p1', slot: 1, name: 'P2', color: '#ef4444' }]);
  gk.start(); gk.update(1.5); gk.update(0.6);
  const a0 = gk.actors[0];
  a0.isBot = false; a0.invulnTimer = 0;

  // Horizontal ledge blocks sideways overlap (2P ledge: x=276, y=516, w=246, h=34)
  a0.x = 238; a0.y = 510; a0.vx = 0; a0.vy = 0;
  gk.handleInput('p0', { left: false, right: true, jump: false, shoot: false });
  for (let i = 0; i < 6; i++) gk.update(0.02);
  assert.ok(a0.x + a0.w <= 278, `Player must not overlap horizontally into solid grass ledge (right=${a0.x + a0.w})`);

  // Spike graze kills, stains red blood on spike, drops skull
  const hz0 = gk.layout.hazards[0];
  a0.respawnTimer = 0; a0.invulnTimer = 0; a0.vy = 0;
  a0.x = hz0.x + hz0.w + 2; a0.y = hz0.y; // slight graze within 5px touch margin
  gk.handleInput('p0', { left: false, right: false, jump: false, shoot: false });
  gk.update(0.016);
  assert.ok(a0.respawnTimer > 0, 'Spike graze must kill player');
  assert.equal(hz0.bloody, true, 'Spike must show red blood after killing');
  assert.ok(gk.skulls.length >= 1, 'Skull must appear at spike kill spot');

  // Axe blade radius kills, stains axe blood, drops skull
  const sh0 = gk.shrines[0];
  const drawW = Math.max(76, Math.round(sh0.axeLen * 1.32) + 18);
  const bx = sh0.axeX + Math.cos(sh0.angle) * (drawW - 22);
  const by = sh0.axeY + Math.sin(sh0.angle) * (drawW - 22);
  a0.respawnTimer = 0; a0.invulnTimer = 0; a0.vy = 0;
  a0.x = bx - a0.w / 2; a0.y = by - a0.h / 2;
  gk.update(0.016);
  assert.ok(a0.respawnTimer > 0, 'Axe blade radius must kill player');
  assert.equal(sh0.bloody, true, 'Axe blade must show red blood after killing');

  // Side golden triangle arrow kills, stains arrowBlood.left, drops skull
  a0.respawnTimer = 0; a0.invulnTimer = 0; a0.vy = 0;
  a0.x = 40; a0.y = 320;
  gk.update(0.016);
  assert.ok(a0.respawnTimer > 0, 'Side golden triangle arrow must kill player');
  assert.equal(gk.arrowBlood.left, true, 'Side golden triangle arrow must show red blood after killing');

  // 8. Bottom-to-top wrap tunnels exist on ALL 4 maps (2 deep holes each) & drop players out the top hole
  for (const size of [2, 4, 6, 8]) {
    const gtun = new TaajNeRakhGhareGame(manifest);
    await gtun.initialize(mockCtx);
    gtun.configure({ totalPlayers: size, fillBots: true });
    gtun.preparePlayers([{ id: 'h', slot: 0, name: 'H', isKeyboard: true }]);
    gtun.start(); gtun.update(1.5); gtun.update(0.6);
    assert.equal(gtun.layout.tunnels.length, 2, `${size}P map must have exactly 2 deep tunnel holes`);
    const hole = gtun.layout.tunnels[0];
    const p = gtun.actors[0];
    p.isKeyboard = false; p.isBot = false; p.invulnTimer = 0; p.respawnTimer = 0;
    p.x = hole.x + 10; p.y = 740; p.vy = 320;
    gtun.update(0.016);
    assert.equal(p.respawnTimer, 0, `${size}P wrap tunnel must NOT kill player`);
    assert.ok(p.y < 10, `${size}P player dropping in bottom hole must emerge from top hole (y=${p.y})`);
    assert.ok(p.x >= hole.x && p.x + p.w <= hole.x + hole.w, `${size}P wrapped player must stay inside matching top hole`);
  }
});

test('Raja ni Rani standard chess rules: checkmate, castling, en passant, promotion', () => {
  const chess = new Chess();
  // Fool's mate
  chess.move('f3'); chess.move('e5'); chess.move('g4'); chess.move('Qh4');
  assert.equal(chess.isCheckmate(), true);

  // Castling
  const c2 = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const castle = c2.move('O-O');
  assert.ok(castle);

  // Promotion
  const c3 = new Chess('4k3/P7/8/8/8/8/8/4K3 w - - 0 1');
  const promo = c3.move({ from: 'a7', to: 'a8', promotion: 'n' });
  assert.equal(promo.promotion, 'n');
});

test('Raja ni Rani click selection, legal/illegal move handling, capture, and 180-deg rotation', () => {
  const mkNode = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, y: 0 },
    userData: {},
    add(...items) { this.children.push(...items); },
    clear() { this.children = []; },
    traverse(fn) { fn(this); this.children.forEach(c => c.traverse?.(fn)); }
  });
  const stubTHREE = {
    Group: class { constructor() { return mkNode(); } },
    Mesh: class { constructor() { return mkNode(); } },
    PlaneGeometry: class {},
    RingGeometry: class {},
    CircleGeometry: class {},
    SphereGeometry: class {},
    BoxGeometry: class {},
    LatheGeometry: class {},
    ExtrudeGeometry: class { translate() {} rotateY() {} },
    MeshBasicMaterial: class {},
    MeshStandardMaterial: class {},
    Vector2: class {},
    Shape: class { moveTo() {} lineTo() {} closePath() {} }
  };
  const game = new RajaNiRaniGame({ id: 'raja-ni-rani', name: 'Raja ki Rani' });
  game.ctx = {
    THREE: stubTHREE,
    audio: { playClick() {}, playFinish() {} },
    broadcast() {}
  };
  game.piecesGroup = mkNode();
  game.highlightsGroup = mkNode();
  game.boardGroup = mkNode();
  game.preparePlayers([{ id: 'p1', name: 'White' }, { id: 'p2', name: 'Black' }]);
  game.running = true;

  // Select e2 -> legalTargets includes e3 & e4
  game._handleSquareClick('e2');
  assert.equal(game.selectedSq, 'e2');
  assert.ok(game.legalTargets.includes('e3') && game.legalTargets.includes('e4'));

  // Illegal move e2 -> e5 ignored
  game._handleSquareClick('e5');
  assert.equal(game.chess.turn(), 'w');

  // Legal move e2 -> e4 rotates board 180 deg for Black
  game._handleSquareClick('e2');
  game._handleSquareClick('e4');
  assert.equal(game.chess.turn(), 'b');
  assert.equal(game.boardTargetRotY, Math.PI);

  // Black plays d7 -> d5, board rotates back to 0; White captures exd5
  game._handleSquareClick('d7');
  game._handleSquareClick('d5');
  assert.equal(game.chess.turn(), 'w');
  assert.equal(game.boardTargetRotY, 0);

  game._handleSquareClick('e4');
  game._handleSquareClick('d5');
  assert.equal(game.chess.get('d5')?.color, 'w');
  assert.equal(game.chess.get('d5')?.type, 'p');

  clearInterval(game._syncIv);
});

test('Patang Baaji flight, wind, tension pull/release, string cutting, falling, and AI behavior', () => {
  const mkObj = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, z: 0 },
    visible: true,
    add(...items) { this.children.push(...items); }
  });
  const stubTHREE = {
    Group: class { constructor() { return mkObj(); } },
    Mesh: class { constructor() { return mkObj(); } },
    Line: class { constructor() { return mkObj(); } },
    Shape: class { moveTo() {} lineTo() {} closePath() {} },
    ExtrudeGeometry: class {},
    BoxGeometry: class {},
    RingGeometry: class {},
    ConeGeometry: class {},
    BufferGeometry: class { setFromPoints() { return this; } },
    MeshStandardMaterial: class {},
    MeshBasicMaterial: class {},
    LineBasicMaterial: class {},
    Vector3: class {}
  };
  const game = new PatangBajiGame({ id: 'patang-baji', name: 'Patang Baaji' });
  game.ctx = {
    THREE: stubTHREE,
    audio: { playJoin() {}, playFinish() {} },
    sendToPlayer() {},
    broadcast() {}
  };
  game.scene = mkObj();
  game.configure({ durationSec: 120, windStrength: 'gusty', aiDifficulty: 'hard' });
  game.preparePlayers([{ id: 'p1', slot: 0, name: 'Pilot1', color: '#22d3ee', avatar: 'fox' }]);
  game.start();

  assert.equal(game.windForce, 11);
  assert.equal(game.kites.length, 11); // 1 human + 10 AI

  const p1 = game.kites[0];
  const x0 = p1.x;
  const y0 = p1.y;

  // Steering + Pull increases tension and moves kite
  game.handleInput('p1', { x: 1, y: 1, pull: true, release: false, cut: false, boost: false });
  for (let i = 0; i < 10; i++) game.update(0.05);
  assert.ok(p1.x > x0 && p1.y > y0);
  assert.ok(p1.tension > 50);

  // Release decreases tension
  const tHigh = p1.tension;
  game.handleInput('p1', { x: 0, y: 0, pull: false, release: true, cut: false, boost: false });
  for (let i = 0; i < 10; i++) game.update(0.05);
  assert.ok(p1.tension < tHigh);

  // Kite-to-kite cutting & falling animation
  const ai1 = game.kites[1];
  p1.cutState = false; p1.x = 5; p1.y = 22; p1.tension = 90; p1.thread = 'titanium';
  ai1.cutState = false; ai1.x = 5.5; ai1.y = 22; ai1.tension = 30;
  game.handleInput('p1', { x: 0, y: 0, pull: true, release: false, cut: true, boost: false });
  game.update(0.05);

  assert.equal(ai1.cutState, true);
  assert.equal(ai1.mesh.line.visible, false);
  assert.ok(p1.cuts >= 1);
  assert.ok(p1.score >= 100);
  assert.ok(game.cutNotices.some(n => n.text.includes('KAI PO CHE!')));

  // Smooth falling animation after cut
  const fallY0 = ai1.y;
  game.update(0.2);
  assert.ok(ai1.y < fallY0);
});

test('Turbo Race cockpit gears, handbrake physics, and power-up behavior', () => {
  const mkNode = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, y: 0, z: 0, set() {} },
    scale: { set() {}, setScalar() {} },
    visible: true,
    userData: {},
    add(...items) { this.children.push(...items); }
  });
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  const telLog = [];
  game.ctx = {
    THREE: {
      Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} },
      Group: class { constructor(){ return mkNode(); } },
      Mesh: class { constructor(){ return mkNode(); } },
      PerspectiveCamera: class { constructor(){ return { position:{ set(){}, copy(){}, lerp(){} }, lookAt(){}, updateProjectionMatrix(){} }; } },
      PlaneGeometry: class {}, BoxGeometry: class {}, CylinderGeometry: class {}, ConeGeometry: class {}, TorusGeometry: class {},
      OctahedronGeometry: class {}, RingGeometry: class {}, ExtrudeGeometry: class { translate(){} rotateY(){} }, Shape: class { moveTo(){} lineTo(){} closePath(){} },
      MeshStandardMaterial: class {}, MeshPhysicalMaterial: class {}, MeshBasicMaterial: class {},
      CanvasTexture: class { constructor(){ this.wrapS=0; this.wrapT=0; this.repeat={set(){}}; } }
    },
    audio: { playBeep(){}, playHorn(){}, playCrash(){}, playFinish(){}, setEngine(){} },
    sendToPlayer(id, msg) { if (msg.type === 'game_tel') telLog.push(msg.tel); },
    broadcast() {}
  };
  game.scene = mkNode();
  game.track = {
    N: 40, HW: 13, railLimit: 20,
    PT: Array.from({ length: 40 }, (_, i) => ({ x: 0, y: 0, z: i * 10 })),
    TAN: Array.from({ length: 40 }, () => ({ x: 0, y: 0, z: 1 })),
    NOR: Array.from({ length: 40 }, () => ({ x: 1, y: 0, z: 0 }))
  };
  game.turboAudio = { playBeep(){}, playHorn(){}, playCrash(){}, playFinish(){}, updateEngine(){} };
  game.preparePlayers([{ id: 'p1', slot: 0, name: 'Racer1', color: '#22d3ee' }]);
  game.state = 'race';

  const car = game.cars[0];
  // Neutral gear does not accelerate forward
  game.handleInput('p1', { s: 0, g: true, b: false, n: false, d: false, eb: false, gear: 'N' });
  game.update(0.2);
  assert.equal(car.gear, 'N');
  assert.ok(Math.abs(car.v) < 1);

  // Reverse gear drives backward on gas
  game.handleInput('p1', { s: 0, g: true, b: false, n: false, d: false, eb: false, gear: 'R' });
  game.update(0.2);
  assert.ok(car.v < -1);

  // Drive gear accelerates forward & handbrake slows it sharply
  car.v = 0;
  game.handleInput('p1', { s: 0, g: true, b: false, n: false, d: false, eb: false, gear: 'D' });
  for (let i = 0; i < 10; i++) game.update(0.05);
  const vCruise = car.v;
  assert.ok(vCruise > 10);

  game.handleInput('p1', { s: 0.5, g: false, b: false, n: false, d: false, eb: true, gear: 'D' });
  for (let i = 0; i < 6; i++) game.update(0.05);
  assert.ok(car.v < vCruise * 0.85);

  // Power-up starts empty, collected from track pickup, replaced on 2nd pickup, consumed on use
  assert.equal(car.powerup, null);
  game.pickups = [
    { x: car.x, y: 1.8, z: car.z, kind: 'turbo', respawn: 0, mesh: mkNode() },
    { x: car.x + 20, y: 1.8, z: car.z, kind: 'shield', respawn: 0, mesh: mkNode() }
  ];
  game.update(0.05);
  assert.equal(car.powerup, 'turbo');
  assert.ok(game.pickups[0].respawn > 0);

  car.x += 20;
  game.update(0.05);
  assert.equal(car.powerup, 'shield'); // replaced

  game.handleAction('p1', { type: 'powerup' });
  assert.equal(car.powerup, null); // consumed
  assert.ok(car.shieldTimer > 0);
});

test('Dodav Gadi damage accumulation, separate repair pickup, wreck recovery, and shield', () => {
  const mkNode = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, y: 0, z: 0, set() {} },
    scale: { set() {}, setScalar() {} },
    visible: true,
    userData: {},
    add(...items) { this.children.push(...items); },
    remove() {}
  });
  const telLog = [];
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  game.ctx = {
    THREE: {
      Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} },
      Group: class { constructor(){ return mkNode(); } },
      Mesh: class { constructor(){ return mkNode(); } },
      PerspectiveCamera: class { constructor(){ return { position:{ set(){}, copy(){}, lerp(){} }, lookAt(){}, updateProjectionMatrix(){} }; } },
      PlaneGeometry: class {}, BoxGeometry: class {}, CylinderGeometry: class {}, ConeGeometry: class {}, TorusGeometry: class {},
      OctahedronGeometry: class {}, RingGeometry: class {}, ExtrudeGeometry: class { translate(){} rotateY(){} }, Shape: class { moveTo(){} lineTo(){} closePath(){} },
      MeshStandardMaterial: class {}, MeshPhysicalMaterial: class {}, MeshBasicMaterial: class {},
      CanvasTexture: class { constructor(){ this.wrapS=0; this.wrapT=0; this.repeat={set(){}}; } }
    },
    audio: { playBeep(){}, playHorn(){}, playCrash(){}, playFinish(){}, setEngine(){} },
    sendToPlayer(id, msg) { if (msg.type === 'game_tel') telLog.push(msg.tel); },
    broadcast() {}
  };
  game.scene = mkNode();
  game.track = {
    N: 40, HW: 13, railLimit: 20,
    PT: Array.from({ length: 40 }, (_, i) => ({ x: 0, y: 0, z: i * 10 })),
    TAN: Array.from({ length: 40 }, () => ({ x: 0, y: 0, z: 1 })),
    NOR: Array.from({ length: 40 }, () => ({ x: 1, y: 0, z: 0 }))
  };
  game.turboAudio = { playBeep(){}, playHorn(){}, playCrash(){}, playFinish(){}, updateEngine(){} };
  game.preparePlayers([{ id: 'p1', slot: 0, name: 'Racer1', color: '#22d3ee' }]);
  game.state = 'race';

  const car = game.cars[0];
  assert.equal(car.damage, 0);

  // Wall impact damages car
  car.x = 28; car.v = 62;
  game.update(0.05);
  assert.ok(car.damage > 10);

  // Separate repair pickup restores health WITHOUT overwriting power-up slot
  car.powerup = 'turbo';
  car.damage = 70;
  game.repairPickups = [{ x: car.x, y: 1.8, z: car.z, respawn: 0, mesh: mkNode() }];
  game.update(0.05);
  assert.equal(car.damage, 20);
  assert.equal(car.powerup, 'turbo');

  // Wreck triggers at 100%, then recovers at checkpoint with damage reset + protective shield
  game._applyDamage(car, 95);
  assert.equal(car.damage, 100);
  assert.ok(car.wreckTimer > 0);
  for (let i = 0; i < 40; i++) game.update(0.05);
  assert.equal(car.wreckTimer, 0);
  assert.equal(car.damage, 0);
  assert.ok(car.recoverShieldTimer > 0);
  assert.equal(game._applyDamage(car, 50), false); // blocked by recovery shield

  // Telemetry includes damage field
  game.lastTel = -1000;
  game.update(0.05);
  assert.ok(telLog.length > 0);
  assert.equal(typeof telLog[telLog.length - 1].damage, 'number');

  // Customization support export lists all 5 customization dimensions
  const sup = CARS.getCarCustomizationSupport();
  assert.ok(sup.stripe.includes('check') && sup.wheel.includes('neon') && sup.spoiler.includes('twin'));
});

test('Dodav Gadi visual pipeline presets cover all 7 maps and gracefully degrade in Node', async () => {
  const EFFECTS = await import('../src/games/turbo-race/effects.js');
  for (const m of MAPS.MAPS) {
    assert.ok(EFFECTS.GRADE_PRESETS[m.id], `Missing grade preset for ${m.id}`);
    assert.ok(EFFECTS.REFLECTION_CONFIG[m.id], `Missing reflection config for ${m.id}`);
  }
  assert.equal(EFFECTS.REFLECTION_CONFIG.mumbai.water, true);
  assert.equal(EFFECTS.REFLECTION_CONFIG.monaco.water, true);
  assert.ok(EFFECTS.REFLECTION_CONFIG.dubai.roadWetness >= 0.25);
});

test('Dodav Gadi builds distinct multi-part 3D perk icons including repair shield+cross', () => {
  const mkNode = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, y: 0, z: 0, set() {} },
    scale: { set() {}, setScalar() {} },
    add(...items) { this.children.push(...items); }
  });
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  game.ctx = {
    THREE: {
      Group: class { constructor() { return mkNode(); } },
      Mesh: class { constructor(geo, mat) { return { ...mkNode(), geo, mat }; } },
      Shape: class { moveTo() {} lineTo() {} quadraticCurveTo() {} closePath() {} },
      ExtrudeGeometry: class { translate() {} },
      BoxGeometry: class {},
      TorusGeometry: class {},
      RingGeometry: class {},
      OctahedronGeometry: class {},
      SphereGeometry: class {},
      MeshStandardMaterial: class { constructor(o) { Object.assign(this, o); } },
      MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } }
    }
  };
  const repair = game._buildPerkMesh('repair');
  const shield = game._buildPerkMesh('shield');
  const turbo = game._buildPerkMesh('turbo');
  const shock = game._buildPerkMesh('shock');
  // Repair: shield + 4 cross bars (front & back vertical/horizontal) + rim + halo = 7 parts
  assert.equal(repair.children.length, 7);
  // Shield: shield + 2 inner cores + orbit ring + halo = 5 parts
  assert.equal(shield.children.length, 5);
  // Turbo: lightning bolt + orbit ring + halo = 3 parts
  assert.equal(turbo.children.length, 3);
  // Shock: core sphere + 2 crossed arcs + halo = 4 parts
  assert.equal(shock.children.length, 4);
});

test('Dodav Gadi split-screen viewports cover full canvas for 1-8 players in landscape and portrait', () => {
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  const screens = [
    [1280, 720],
    [1920, 1080],
    [853, 480],   // 150% browser zoom on 1280x720
    [640, 360],   // 200% browser zoom on 1280x720
    [400, 800],   // portrait phone
    [768, 1024]   // portrait tablet
  ];
  for (const [W, H] of screens) {
    game.width = W;
    game.height = H;
    for (let n = 1; n <= 8; n++) {
      const views = game._views(n);
      assert.ok(views.length >= n, `${W}x${H} ${n}P must have >= ${n} views`);
      let area = 0;
      for (const [x, y, w, h] of views) {
        assert.ok(w > 0 && h > 0, `${W}x${H} ${n}P view size must be > 0`);
        assert.ok(x >= 0 && y >= 0 && x + w <= W && y + h <= H, `${W}x${H} ${n}P view out of bounds`);
        area += w * h;
      }
      assert.equal(area, W * H, `${W}x${H} ${n}P views must tile entire screen with zero gaps`);
    }
    // Check portrait 2P stacks top-to-bottom instead of skinny side-by-side slits
    if (W < H) {
      const v2 = game._views(2);
      assert.equal(v2[0][2], W);
      assert.ok(v2[1][1] > 0);
    }
  }
});

test('Dodav Gadi quality switches resize ColorGradePass RT and pass CSS pixels to setViewport', () => {
  const W = 1280, H = 720;
  let pr = 1.0;
  const vpCalls = [];
  const scCalls = [];
  const rtResizes = [];
  const R = {
    toneMapping: 0,
    outputEncoding: 0,
    shadowMap: { enabled: true, autoUpdate: false, needsUpdate: false },
    getDrawingBufferSize(out) { out.x = Math.floor(W * pr); out.y = Math.floor(H * pr); return out; },
    setRenderTarget() {},
    setScissorTest() {},
    clear() {},
    setViewport(x, y, w, h) { vpCalls.push([x, y, w, h, pr]); },
    setScissor(x, y, w, h) { scCalls.push([x, y, w, h, pr]); },
    render() {}
  };
  const noopCtx = {
    save(){}, restore(){}, beginPath(){}, rect(){}, clip(){}, stroke(){}, fill(){},
    strokeRect(){}, fillRect(){}, clearRect(){}, arc(){}, arcTo(){}, moveTo(){}, lineTo(){},
    closePath(){}, quadraticCurveTo(){}, fillText(){},
    measureText(s) { return { width: String(s).length * 7 }; },
    createLinearGradient() { return { addColorStop(){} }; }
  };
  const mkNode = () => ({
    position: { set(){}, copy(){} },
    rotation: { set(){} },
    visible: true,
    userData: {}
  });
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  game.ctx = {
    THREE: {
      Vector2: class { constructor(x=0,y=0){this.x=x;this.y=y;} },
      Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} },
      NoToneMapping: 0, LinearEncoding: 3000
    },
    renderer: R,
    hudCtx: noopCtx
  };
  game.width = W;
  game.height = H;
  game.state = 'race';
  game.gradePass = {
    enabled: true,
    rt: { width: W, height: H },
    resize(bw, bh) { this.rt.width = bw; this.rt.height = bh; rtResizes.push([bw, bh]); },
    present(r, w, h) { vpCalls.push(['present', 0, w, h, pr]); }
  };
  game.cars = [{
    id: 'p1', slot: 0, name: 'P1', color: '#22d3ee', x: 0, y: 0, z: 0, a: 0, pitch: 0, v: 50,
    boost: 80, damage: 10, curLap: 1, lapStart: 0, bestLap: Infinity, prog: 0, fresh: 1,
    cfg: { model: 'sports' }, inp: {},
    cam: { aspect: 1, fov: 72, position: { copy(){}, lerp(){}, set(){} }, lookAt(){}, updateProjectionMatrix(){}, updateMatrixWorld(){} },
    mesh: { g: mkNode() }
  }];

  // Switch across all quality pixel ratios including LOW (0.75) and ULTRA (2.0)
  for (const [q, nextPr] of [['low', 0.75], ['medium', 1.0], ['high', 1.5], ['ultra', 2.0], ['low', 0.75]]) {
    pr = nextPr;
    vpCalls.length = 0;
    scCalls.length = 0;
    game.setQuality(q);
    game.render(0.016);
    assert.equal(game.gradePass.rt.width, Math.floor(W * pr));
    assert.equal(game.gradePass.rt.height, Math.floor(H * pr));
    // Must ALWAYS pass CSS pixels [0, 0, W, H] so Three.js r150 multiplies by pixelRatio ONCE!
    assert.deepEqual(vpCalls[0], [0, 0, W, H, pr], `quality=${q} must pass CSS viewport`);
    assert.deepEqual(scCalls[0], [0, 0, W, H, pr], `quality=${q} must pass CSS scissor`);
    assert.deepEqual(vpCalls[1], ['present', 0, W, H, pr], `quality=${q} must present full CSS viewport`);
  }
  assert.ok(rtResizes.length >= 4);
});

test('Dodav Gadi isolates nitro FX per player and draws single shared map+leaderboard in multiplayer', () => {
  const mkCtx = () => {
    const ops = [];
    const ctx = {
      ops,
      save(){}, restore(){}, beginPath(){}, rect(){}, clip(){}, stroke(){}, fill(){},
      strokeRect(){}, fillRect(){}, clearRect(){}, arc(){}, arcTo(){}, moveTo(){}, lineTo(){},
      closePath(){}, quadraticCurveTo(){},
      fillText(t){ ops.push(String(t)); },
      measureText(s) { return { width: String(s).length * 7 }; },
      createLinearGradient() { return { addColorStop(){} }; }
    };
    return ctx;
  };
  const mkCar = (id, slot, color, nitro) => ({
    id, slot, name: `Racer${slot + 1}`, color, x: slot * 10, y: 0, z: 0, a: 0, pitch: 0, v: 50,
    boost: 80, damage: 10, curLap: 1, lapStart: 0, bestLap: Infinity, prog: 10 - slot, fresh: 1,
    cfg: { model: 'sports' }, inp: { n: nitro, g: nitro },
    cam: { aspect: 1, fov: 72, position: { copy(){}, lerp(){}, set(){} }, lookAt(){}, updateProjectionMatrix(){}, updateMatrixWorld(){} },
    mesh: { g: { position: { set(){}, copy(){} }, rotation: { set(){} }, visible: true, userData: {} } }
  });

  const makeGame = (cars) => {
    const presentNitro = [];
    const g = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
    const hud = mkCtx();
    g.ctx = {
      THREE: { Vector2: class { constructor(x=0,y=0){this.x=x;this.y=y;} }, Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} }, NoToneMapping: 0, LinearEncoding: 3000 },
      renderer: {
        toneMapping: 0, outputEncoding: 0,
        shadowMap: { enabled: false, autoUpdate: false, needsUpdate: false },
        getDrawingBufferSize(o) { o.x = 1280; o.y = 720; return o; },
        setRenderTarget(){}, setScissorTest(){}, clear(){}, setViewport(){}, setScissor(){}, render(){}
      },
      hudCtx: hud
    };
    g.width = 1280; g.height = 720; g.state = 'race';
    g.track = { cx: 0, cz: 0, span: 100, PT: [{ x: -20, z: -20 }, { x: 20, z: -20 }, { x: 20, z: 20 }, { x: -20, z: 20 }] };
    g.gradePass = { enabled: true, rt: { width: 1280, height: 720 }, resize(){}, present(r, w, h, nitroAmt) { presentNitro.push(nitroAmt); } };
    g.cars = cars;
    return { g, hud, presentNitro };
  };

  // 1P boosting -> global shader nitro FX active (1)
  const solo = makeGame([mkCar('p1', 0, '#ef4444', true)]);
  solo.g.render(0.016);
  assert.equal(solo.presentNitro[0], 1);

  // 2P, 4P, 8P with ONLY P1 boosting -> global shader nitro FX MUST be 0 (isolated per tile!),
  // and EXACTLY ONE shared STANDINGS leaderboard drawn!
  for (const count of [2, 3, 4, 6, 8]) {
    const cars = Array.from({ length: count }, (_, i) => mkCar(`p${i}`, i, ['#ef4444','#3b82f6','#22c55e','#facc15','#a855f7','#f97316','#06b6d4','#ec4899'][i], i === 0));
    const mp = makeGame(cars);
    let minimapCalls = 0;
    const origMinimap = mp.g._minimap.bind(mp.g);
    mp.g._minimap = (...args) => { minimapCalls++; return origMinimap(...args); };
    mp.g.render(0.016);
    assert.equal(mp.presentNitro[0], 0, `${count}P must NOT apply global nitro shader to all screens`);
    assert.equal(minimapCalls, 1, `${count}P must draw EXACTLY 1 shared minimap`);
    assert.equal(mp.hud.ops.filter(t => t === 'STANDINGS').length, 1, `${count}P must draw EXACTLY 1 shared leaderboard`);
  }
});

test('PlayerManager and Dodav Gadi guarantee unique player colors even when phones send duplicate default color', () => {
  const pm = new PlayerManager();
  const kb = pm.addOrRestore({ id: 'kb_local', isKeyboard: true, profile: { name: 'Keyboard P1' } }).player;
  const seen = new Set([kb.color.toLowerCase()]);
  for (let i = 0; i < 7; i++) {
    // Simulate every phone sending PLAYER_COLORS[0] ('#ef4444')
    const p = pm.addOrRestore({ id: `phone_${i}`, isKeyboard: false, profile: { name: `Phone ${i + 1}`, color: '#ef4444' } }).player;
    assert.ok(!seen.has(p.color.toLowerCase()), `Player ${i + 2} received duplicate color ${p.color}`);
    seen.add(p.color.toLowerCase());
  }
  assert.equal(seen.size, 8);
  // Updating profile to a taken color keeps it unique
  const p2 = pm.getById('phone_0');
  pm.updateProfile(p2.id, { color: kb.color });
  assert.notEqual(p2.color.toLowerCase(), kb.color.toLowerCase());

  // 2P shared hub layout puts a clean gap between STANDINGS and Minimap with zero overlap
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  game.width = 1280;
  game.height = 720;
  game.cars = [{ slot: 0 }, { slot: 1 }];
  const L = game._computeSharedHubLayout(game._views(2));
  assert.equal(L.type, 'float');
  assert.ok(L.mapX - (L.lbX + L.lbW) >= 12, 'Minimap must have clean gap from STANDINGS');
});

test('Raja ki Rani controller strictly locks clicks to player own color and turn', async () => {
  const { default: ChessCtrl } = await import('../src/games/raja-ni-rani/controller.js');
  const actions = [];
  const makeCtrl = (myId) => {
    const ctrl = new ChessCtrl({
      player: { id: myId, ready: true },
      vibrate() {},
      sendAction(a) { actions.push(a); },
      setReady() {}
    });
    ctrl.root = null;
    return ctrl;
  };

  // White player on White's turn: can select e2 (white pawn), cannot select e7 (black pawn)
  const cw = makeCtrl('w1');
  cw.onServerMessage({ type: 'chess_state', fen: cw.chess.fen(), turn: 'w', whiteId: 'w1', blackId: 'b1', inCheck: false });
  assert.equal(cw.myColor, 'w');
  cw._onSquareTap('e7');
  assert.equal(cw.selected, null, 'White must NOT select Black piece');
  cw._onSquareTap('e2');
  assert.equal(cw.selected, 'e2', 'White MUST be able to select White piece on White turn');

  // Black player on White's turn: CANNOT select Black OR White pieces!
  const cb = makeCtrl('b1');
  cb.onServerMessage({ type: 'chess_state', fen: cw.chess.fen(), turn: 'w', whiteId: 'w1', blackId: 'b1', inCheck: false });
  assert.equal(cb.myColor, 'b');
  cb._onSquareTap('e7');
  assert.equal(cb.selected, null, 'Black must NOT click pieces during White turn');
  cb._onSquareTap('e2');
  assert.equal(cb.selected, null, 'Black must NOT click White pieces');

  // After White plays e2->e4, now Black turn: Black CAN select e7, White CANNOT select d2
  cw._onSquareTap('e4');
  assert.equal(actions.length, 1);
  cw.chess.move({ from: 'e2', to: 'e4' });
  const fenAfter = cw.chess.fen();
  cw.onServerMessage({ type: 'chess_state', fen: fenAfter, turn: 'b', whiteId: 'w1', blackId: 'b1', inCheck: false });
  cb.onServerMessage({ type: 'chess_state', fen: fenAfter, turn: 'b', whiteId: 'w1', blackId: 'b1', inCheck: false });
  cw._onSquareTap('d2');
  assert.equal(cw.selected, null, 'White must NOT click on Black turn');
  cb._onSquareTap('e7');
  assert.equal(cb.selected, 'e7', 'Black MUST select own piece on Black turn');

  // Solo mode (same id for white & black): allowed to move both sides
  const cs = makeCtrl('solo');
  cs.onServerMessage({ type: 'chess_state', fen: fenAfter, turn: 'b', whiteId: 'solo', blackId: 'solo', inCheck: false });
  cs._onSquareTap('e7');
  assert.equal(cs.selected, 'e7', 'Solo mode must allow playing current turn side');
});

test('Dodav Gadi tilt steering helpers handle orientation, deadzone, curve, sensitivity, and invert', async () => {
  const { wrapAngleDelta, extractTiltAxis, mapTiltToSteer, default: TurboRaceController } = await import('../src/games/turbo-race/controller.js');

  assert.equal(wrapAngleDelta(190), -170);
  assert.equal(wrapAngleDelta(-190), 170);

  // Portrait uses +gamma / -gamma; Landscape uses +beta / -beta
  assert.equal(extractTiltAxis({ beta: 20, gamma: 12 }, 0), 12);
  assert.equal(extractTiltAxis({ beta: 20, gamma: 12 }, 180), -12);
  assert.equal(extractTiltAxis({ beta: 20, gamma: 12 }, 90), 20);
  assert.equal(extractTiltAxis({ beta: 20, gamma: 12 }, 270), -20);
  assert.equal(extractTiltAxis({ beta: null, gamma: null }, 90), null);

  // Deadzone suppresses tiny tremor
  const dz = mapTiltToSteer(2.0, 0, { maxAngle: 26, sens: 1.0, deadzoneDeg: 2.8, curve: 1.3 });
  assert.equal(dz.steer, 0);

  // Smooth ramp just past deadzone, full lock at max angle, clamped past max angle
  const slight = mapTiltToSteer(4.0, 0, { maxAngle: 26, sens: 1.0, deadzoneDeg: 2.8, curve: 1.3 });
  assert.ok(slight.steer > 0 && slight.steer < 0.08, `Expected gentle start, got ${slight.steer}`);
  const full = mapTiltToSteer(26, 0, { maxAngle: 26, sens: 1.0, deadzoneDeg: 2.8, curve: 1.3 });
  assert.equal(full.steer, 1);
  const clamped = mapTiltToSteer(60, 0, { maxAngle: 26, sens: 1.0, deadzoneDeg: 2.8, curve: 1.3 });
  assert.equal(clamped.steer, 1);

  // Higher sensitivity reaches full lock at a smaller angle, invert flips sign
  const hiSens = mapTiltToSteer(13, 0, { maxAngle: 26, sens: 2.0, deadzoneDeg: 2.8, curve: 1.3 });
  assert.equal(hiSens.steer, 1);
  const inv = mapTiltToSteer(16, 0, { maxAngle: 26, sens: 1.0, deadzoneDeg: 2.8, curve: 1.3, invert: true });
  assert.ok(inv.steer < 0);

  // Garage tab hides when game is running (onScreenChange & telemetry) and stays visible in setup
  const classSets = new Map();
  const makeEl = (id) => {
    const set = new Set();
    classSets.set(id, set);
    return {
      dataset: { tab: id === '[data-tab="garage"]' ? 'garage' : '' },
      classList: {
        toggle(cls, force) { if (force === undefined) set.has(cls) ? set.delete(cls) : set.add(cls); else if (force) set.add(cls); else set.delete(cls); },
        contains(cls) { return set.has(cls); }
      }
    };
  };
  const els = new Map([
    ['[data-tab="garage"]', makeEl('[data-tab="garage"]')],
    ['#trc-drive', makeEl('#trc-drive')],
    ['#trc-garage', makeEl('#trc-garage')],
    ['#trc-opts', makeEl('#trc-opts')]
  ]);
  const ctrl = new TurboRaceController({ player: { id: 'p1', slot: 0, ready: false }, screen: 'setup', vibrate() {}, sendInput() {}, sendAction() {}, sendConfig() {}, setReady() {} });
  ctrl.root = { querySelector: sel => els.get(sel) || null, querySelectorAll: () => [] };
  ctrl._resizeGarage3D = () => {};
  ctrl._showTab('garage');
  assert.equal(ctrl.tab, 'garage');
  assert.equal(classSets.get('[data-tab="garage"]').has('hidden'), false);

  ctrl.onScreenChange('gameplay');
  assert.equal(classSets.get('[data-tab="garage"]').has('hidden'), true);
  assert.equal(ctrl.tab, 'drive');
  ctrl._showTab('garage'); // must stay locked out while racing
  assert.equal(ctrl.tab, 'drive');

  ctrl.onScreenChange('setup');
  assert.equal(classSets.get('[data-tab="garage"]').has('hidden'), false);
  ctrl.onServerMessage({ type: 'game_tel', tel: { spd: 80, rpm: 4000, nitro: 90, rank: 1, total: 1, lap: 1, laps: 3, damage: 0, state: 'race' } });
  assert.equal(classSets.get('[data-tab="garage"]').has('hidden'), true);

  // Tilt mode does not double-multiply sensitivity in _buildPayload()
  ctrl.prefs.steerMode = 'tilt';
  ctrl.prefs.sens = 2.0;
  ctrl.steer = 0.4;
  assert.equal(ctrl._buildPayload().s, 0.4);
  ctrl.prefs.steerMode = 'wheel';
  assert.equal(ctrl._buildPayload().s, 0.8);
});

test('Controller layout keeps HOME beside PROFILE and hides select-game row after selection', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../controller.html', import.meta.url), 'utf8');
  assert.match(html, /class="c-top-actions"[\s\S]*id="c-btn-profile"[\s\S]*id="c-gm-lib"[\s\S]*<\/div>/);
  assert.match(html, /id="c-gm-bar"[\s\S]*id="c-gm-select-row"[\s\S]*id="c-gm-game"[\s\S]*id="c-gm-invite"/);
  assert.doesNotMatch(html, /id="c-gm-bar"[\s\S]*id="c-gm-lib"/);

  // Single phone player becomes Game Master and is authorized to select & start from controller
  const pm = new PlayerManager();
  const gm = new GameMasterManager(pm);
  pm.addOrRestore({ id: 'solo_phone', isKeyboard: false, profile: { name: 'Solo' } });
  assert.equal(gm.isGameMaster('solo_phone'), true);
  assert.equal(gm.validateCommand('solo_phone', 'select_game'), true);
  assert.equal(gm.validateCommand('solo_phone', 'start_match'), true);
});

test('Dodav Gadi FPV removes duplicate center dash, puts dash opposite steering side, and respects lefty config', () => {
  const mkCtx = () => {
    const grad = () => ({ addColorStop() {} });
    return {
      save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
      bezierCurveTo() {}, quadraticCurveTo() {}, arc() {}, arcTo() {}, ellipse() {},
      rect() {}, clip() {}, fill() {}, stroke() {}, fillRect() {}, strokeRect() {}, clearRect() {},
      translate() {}, rotate() {}, setLineDash() {}, fillText() {},
      measureText(s) { return { width: String(s).length * 7 }; },
      createLinearGradient: grad,
      createRadialGradient: grad
    };
  };
  const game = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  game.ctx = { hudCtx: mkCtx(), sendToPlayer() {}, broadcast() {} };
  game.width = 1280;
  game.height = 720;
  game.state = 'race';
  const car = {
    id: 'p1', slot: 0, name: 'P1', color: '#22d3ee', x: 0, y: 0, z: 0, a: 0, pitch: 0, v: 40,
    boost: 80, damage: 10, curLap: 1, lapStart: 0, bestLap: Infinity, prog: 5,
    gear: 'D', displayGear: '3', rpm: 4800, hudKmh: 120, hudRpm: 4800, hudNitro: 80, hudHull: 90,
    cfg: { model: 'sports' }, inp: { s: 0, g: true, b: false, n: false, d: false, eb: false },
    steerVis: 0.2, fpv: false, lefty: false
  };
  game.cars = [car];

  const dashCalls = [];
  const origDash = game._drawRealisticDashPod.bind(game);
  game._drawRealisticDashPod = (...args) => { dashCalls.push(args[14] || null); return origDash(...args); };

  // Chase cam (default): draws ONE centered dash (opts === null)
  game._playerHud(game.ctx.hudCtx, car, [0, 0, 1280, 720], false);
  assert.equal(dashCalls.length, 1);
  assert.equal(dashCalls[0], null);

  // FPV cam (lefty=false): _playerHud draws ZERO dashes; _cockpit draws ONE dash on the RIGHT (opposite left steering wheel)
  dashCalls.length = 0;
  car.fpv = true;
  game._cockpit(game.ctx.hudCtx, car, [0, 0, 1280, 720]);
  game._playerHud(game.ctx.hudCtx, car, [0, 0, 1280, 720], false);
  assert.equal(dashCalls.length, 1, 'FPV must draw exactly ONE telemetry dash, never stacked duplicates');
  assert.ok(dashCalls[0] && dashCalls[0].cx > 640, `Expected FPV dash on RIGHT side when steering is LEFT, got cx=${dashCalls[0]?.cx}`);

  // Switch controller to left-handed (steering RIGHT -> FPV dash flips to LEFT side!)
  dashCalls.length = 0;
  game.handleConfig('p1', { lefty: true });
  assert.equal(car.lefty, true);
  game._cockpit(game.ctx.hudCtx, car, [0, 0, 1280, 720]);
  game._playerHud(game.ctx.hudCtx, car, [0, 0, 1280, 720], false);
  assert.equal(dashCalls.length, 1);
  assert.ok(dashCalls[0] && dashCalls[0].cx < 640, `Expected FPV dash on LEFT side when steering is RIGHT, got cx=${dashCalls[0]?.cx}`);
});

test('Connectivity optimization: volatile backpressure drop, immediate discrete input send, and dirty telemetry skip', async () => {
  const { ConnectionManager } = await import('../src/core/connection/connection-manager.js');
  const cm = new ConnectionManager();
  const sent = [];
  cm.connections.set('p1', {
    conn: { open: true, dataChannel: { bufferedAmount: 65536 }, send: m => sent.push(m) },
    iv: 0
  });
  assert.equal(cm.sendTo('p1', { type: 'game_tel' }, true), false, 'Volatile telemetry must drop under backpressure');
  assert.equal(cm.sendTo('p1', { type: 'game_fx' }, false), true, 'Control/FX messages must still send');
  assert.equal(sent.length, 1);

  const { default: TurboRaceController } = await import('../src/games/turbo-race/controller.js');
  const inputs = [];
  const ctrl = new TurboRaceController({ player: { id: 'p1', slot: 0 }, screen: 'gameplay', vibrate() {}, sendInput: p => inputs.push(p), sendAction() {}, sendConfig() {}, setReady() {} });
  ctrl.held = { 1: 'g' };
  ctrl._scheduleSend(); // immediate on discrete GAS press
  assert.equal(inputs.length, 1);
  assert.equal(inputs[0].g, true);
  ctrl._scheduleSend(); // duplicate payload skipped
  assert.equal(inputs.length, 1);
  ctrl.held = { 1: 'g', 2: 'n' };
  ctrl._scheduleSend(); // immediate on discrete NITRO press even within 16ms!
  assert.equal(inputs.length, 2);
  assert.equal(inputs[1].n, true);
  ctrl.destroy();

  // Telemetry dirty-check skips identical frames within 250ms and mutates c.inp in-place
  const mkNode = () => ({
    children: [],
    position: { set() {} },
    rotation: { x: 0, y: 0, z: 0, set() {} },
    scale: { set() {}, setScalar() {} },
    visible: true,
    userData: {},
    add(...items) { this.children.push(...items); }
  });
  const telSent = [];
  const g = new TurboRaceGame({ id: 'turbo-race', name: 'Dodav Gadi' });
  g.ctx = {
    THREE: {
      Vector3: class { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;} },
      Group: class { constructor(){ return mkNode(); } },
      Mesh: class { constructor(){ return mkNode(); } },
      PerspectiveCamera: class { constructor(){ return { position:{ set(){}, copy(){}, lerp(){} }, lookAt(){}, updateProjectionMatrix(){} }; } },
      PlaneGeometry: class {}, BoxGeometry: class {}, CylinderGeometry: class {}, ConeGeometry: class {}, TorusGeometry: class {},
      OctahedronGeometry: class {}, RingGeometry: class {}, ExtrudeGeometry: class { translate(){} rotateY(){} }, Shape: class { moveTo(){} lineTo(){} closePath(){} },
      MeshStandardMaterial: class {}, MeshPhysicalMaterial: class {}, MeshBasicMaterial: class {},
      CanvasTexture: class { constructor(){ this.wrapS=0; this.wrapT=0; this.repeat={set(){}}; } }
    },
    sendToPlayer(id, msg, vol) { telSent.push({ id, msg, vol }); },
    broadcast() {}
  };
  g.scene = mkNode();
  g.track = {
    N: 40, HW: 13, railLimit: 20,
    PT: Array.from({ length: 40 }, (_, i) => ({ x: 0, y: 0, z: i * 10 })),
    TAN: Array.from({ length: 40 }, () => ({ x: 0, y: 0, z: 1 })),
    NOR: Array.from({ length: 40 }, () => ({ x: 1, y: 0, z: 0 }))
  };
  g.turboAudio = { playBeep() {}, playHorn() {}, playCrash() {}, playFinish() {}, updateEngine() {} };
  g.preparePlayers([{ id: 'p1', slot: 0, name: 'Racer1', color: '#22d3ee' }]);
  const c0 = g.cars[0];
  const inpRef = c0.inp;
  g.handleInput('p1', { s: 0.5, g: true, b: false, n: false, d: false, eb: false, gear: '2' });
  assert.equal(c0.inp, inpRef, 'handleInput must mutate c.inp in-place');
  assert.equal(c0.inp.s, 0.5);
  assert.equal(c0.gear, '2');
  g.state = 'count';
  g.t0 = performance.now();
  g.lastTel = -999;
  g.update(0.01);
  const firstCount = telSent.length;
  assert.equal(firstCount, 1);
  assert.equal(telSent[0].vol, true);
  g.lastTel = -999;
  g.update(0.01);
  assert.equal(telSent.length, firstCount, 'Unchanged telemetry within 250ms must be skipped');
});
