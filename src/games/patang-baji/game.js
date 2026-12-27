import { BaseGame } from '../shared/base-game.js';
import { getAvatar } from '../../core/utils/helpers.js';

const AI_COUNT = 10;
const AI_COLORS = ['#fbbf24', '#34d399', '#f472b6', '#60a5fa', '#a78bfa', '#fb923c', '#2dd4bf', '#f87171', '#a3e635', '#38bdf8'];
const SKIN_TONES = ['#f3c48f', '#d99a6c', '#b97a56', '#8d5524', '#e8b07a', '#c98b63'];
const THREAD_BONUS = { cotton: 0, glass: 10, titanium: 20 };
const CUT_RANGE = 3.8;

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function lerp(a, b, t) { return a + (b - a) * t; }

/**
 * Patang Baaji — 2D cartoon Uttarayan kite battle.
 *
 * Gameplay uses lightweight logical coordinates (x: -36..36, y: 6..38) so it
 * stays deterministic, cheap on low-end devices, and independent from the
 * canvas size. Rendering is a hand-drawn Canvas-2D festival scene: Indian
 * rooftops, kites, manjha strings and animated hands holding firki spools.
 */
export default class PatangBajiGame extends BaseGame {
  constructor(manifest) {
    super(manifest);
    // Kept for backwards compatibility with older callers/tests. No WebGL
    // scene is rendered in this game anymore.
    this.scene = null;
    this.camera = null;
    this.skyGroup = null;
    this.kites = [];
    this.cutNotices = [];
    this.keys = {};
    this.timeLeft = 120;
    this.windAngle = 0.4;
    this.windForce = 6;
    this.lastTel = 0;
    this.envModels = new Map();
    this.width = 1280;
    this.height = 720;
    this.quality = 'high';
    this.elapsed = 0;
    this.particles = [];
    this.slashes = [];
    this._meshes = [];
  }

  async loadAssets() {
    // Everything is drawn procedurally in 2D — zero model downloads, fast on
    // slow phones and instant first paint.
    return Promise.resolve();
  }

  async initialize(context) {
    await super.initialize(context);
    this.width = context.width || (typeof window !== 'undefined' ? window.innerWidth : 1280);
    this.height = context.height || (typeof window !== 'undefined' ? window.innerHeight : 720);
    this.quality = context.quality || 'high';
    // No 3D scene needed; keep `scene` null. The renderer is only cleared for
    // the canvas-sized HUD surface that draws the whole cartoon world.
    this.scene = null;
    this.camera = null;
  }

  configure(settings = {}) {
    super.configure(settings);
  }

  setQuality(key) {
    this.quality = key || 'high';
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
  }

  _makeCompatMesh() {
    // Minimal stand-ins so telemetry, controllers and legacy tests can still
    // inspect `kite.mesh.line.visible` when a kite gets cut.
    return { g: { visible: true }, line: { visible: true } };
  }

  preparePlayers(players = []) {
    super.preparePlayers(players);
    this.kites = [];
    this.particles = [];
    this.slashes = [];

    // Human players with distinct colors, player numbers & avatars
    players.forEach((p, idx) => {
      const cfg = p.gameData?.kiteCfg || {};
      const av = getAvatar(p.avatar);
      this.kites.push({
        id: p.id,
        slot: p.slot,
        name: p.name,
        avatarEmoji: av.emoji,
        color: p.color || '#22d3ee',
        shape: cfg.shape || 'diamond',
        thread: cfg.thread || 'glass',
        isAI: false,
        isKeyboard: Boolean(p.isKeyboard),
        x: (idx - (players.length - 1) / 2) * 7.5,
        y: 22,
        z: 2,
        vx: 0,
        vy: 0,
        tension: 50,
        score: 0,
        cuts: 0,
        cutState: false,
        respawnTimer: 0,
        cutCooldown: 0,
        boostCooldown: 0,
        inp: { x: 0, y: 0, pull: false, release: false, cut: false, boost: false },
        aiPhase: 0,
        rot: 0,
        spin: 0,
        cutReady: false,
        cutPulse: 0,
        pullGlow: 0,
        mesh: this._makeCompatMesh()
      });
    });

    // 10 AI Kites (clearly labelled AI in the HUD / above the kite)
    for (let i = 0; i < AI_COUNT; i++) {
      const color = AI_COLORS[i % AI_COLORS.length];
      this.kites.push({
        id: `ai_kite_${i}`,
        slot: 100 + i,
        name: `AI-${i + 1}`,
        avatarEmoji: '🤖',
        color,
        shape: ['diamond', 'fighter', 'delta'][i % 3],
        thread: 'cotton',
        isAI: true,
        isKeyboard: false,
        x: (Math.random() - 0.5) * 56,
        y: 14 + Math.random() * 20,
        z: -4 - Math.random() * 14,
        vx: 0,
        vy: 0,
        tension: 45,
        score: 0,
        cuts: 0,
        cutState: false,
        respawnTimer: 0,
        cutCooldown: 0,
        boostCooldown: 0,
        inp: { x: 0, y: 0, pull: false, release: false, cut: false, boost: false },
        aiPhase: Math.random() * Math.PI * 2,
        rot: 0,
        spin: 0,
        cutReady: false,
        cutPulse: 0,
        pullGlow: 0,
        mesh: this._makeCompatMesh()
      });
    }
  }

  start() {
    super.start();
    this.timeLeft = this.settings.durationSec || 120;
    this.cutNotices = [];
    this.particles = [];
    this.slashes = [];
    this.elapsed = 0;
    const wMap = { calm: 3, medium: 6, gusty: 11 };
    this.windForce = wMap[this.settings.windStrength] || 6;
  }

  handleInput(playerId, input) {
    const k = this.kites.find(x => x.id === playerId);
    if (!k || !input) return;
    k.inp = {
      x: clamp(Number(input.x) || 0, -1, 1),
      y: clamp(Number(input.y) || 0, -1, 1),
      pull: Boolean(input.pull),
      release: Boolean(input.release),
      cut: Boolean(input.cut),
      boost: Boolean(input.boost)
    };
  }

  handleKeyDown(e) { this.keys[e.code] = 1; }
  handleKeyUp(e) { this.keys[e.code] = 0; }

  _power(k) {
    return k.tension + (k.inp.cut ? 42 : 0) + (THREAD_BONUS[k.thread] || 0);
  }

  update(dt) {
    dt = Math.min(0.05, Math.max(0, dt || 0));
    this.timeLeft = Math.max(0, this.timeLeft - dt);
    if (this.timeLeft <= 0) {
      this._finishMatch();
      return;
    }
    this.elapsed += dt;

    const now = performance.now() * 0.001;
    this.windAngle = Math.sin(now * 0.25) * 0.6;
    for (let i = this.cutNotices.length - 1; i >= 0; i--) {
      this.cutNotices[i].ttl -= dt;
      if (this.cutNotices[i].ttl <= 0) this.cutNotices.splice(i, 1);
    }
    const aiAggression = this.settings.aiDifficulty === 'hard' ? 0.85 : this.settings.aiDifficulty === 'easy' ? 0.3 : 0.55;

    for (const k of this.kites) {
      k.cutReady = false;
      k.cutPulse = Math.max(0, k.cutPulse - dt);
      if (k.cutState) {
        k.vy -= 14 * dt;
        k.y += k.vy * dt;
        k.x += Math.sin(now * 6 + k.aiPhase) * 4 * dt;
        k.spin += 5 * dt;
        k.rot = k.spin;
        k.mesh.g.visible = true;
        k.mesh.line.visible = false;
        k.respawnTimer -= dt;
        if (k.respawnTimer <= 0) {
          k.cutState = false;
          k.x = clamp((Math.random() - 0.5) * 44, -30, 30);
          k.y = 18 + Math.random() * 14;
          k.vx = k.vy = 0;
          k.tension = 50;
          k.spin = 0;
          k.rot = 0;
          k.cutCooldown = 0.6;
          k.mesh.line.visible = true;
        }
        continue;
      }

      if (k.cutCooldown > 0) k.cutCooldown -= dt;
      if (k.boostCooldown > 0) k.boostCooldown -= dt;

      if (k.isKeyboard) {
        k.inp = {
          x: (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0),
          y: (this.keys.ArrowUp || this.keys.KeyW ? 1 : 0) - (this.keys.ArrowDown || this.keys.KeyS ? 1 : 0),
          pull: Boolean(this.keys.Space),
          release: Boolean(this.keys.ShiftLeft || this.keys.ShiftRight),
          cut: Boolean(this.keys.KeyF || this.keys.Enter),
          boost: Boolean(this.keys.KeyE)
        };
      } else if (k.isAI) {
        k.inp.x = Math.sin(now * 0.9 + k.aiPhase) * aiAggression;
        k.inp.y = Math.cos(now * 0.7 + k.aiPhase * 1.3) * aiAggression;
        k.inp.pull = Math.sin(now * 1.5 + k.aiPhase) > 0.3;
        k.inp.cut = Math.random() < 0.02 * aiAggression;
        k.inp.release = false;
        k.inp.boost = false;
      }

      const speed = (k.inp.boost && k.boostCooldown <= 0) ? 34 : (k.inp.pull ? 26 : 21);
      if (k.inp.boost && k.boostCooldown <= 0) k.boostCooldown = 2.5;

      const windX = Math.sin(this.windAngle) * this.windForce * (k.inp.release ? 1.5 : 0.55);
      k.vx += (k.inp.x * speed + windX - k.vx) * Math.min(1, 5.5 * dt);
      k.vy += (k.inp.y * speed + (k.inp.pull ? 4 : -1.2) - k.vy) * Math.min(1, 5.5 * dt);

      k.x = clamp(k.x + k.vx * dt, -36, 36);
      k.y = clamp(k.y + k.vy * dt, 6, 38);

      if (k.inp.pull) k.tension = Math.min(100, k.tension + 45 * dt);
      else if (k.inp.release) k.tension = Math.max(10, k.tension - 50 * dt);
      else k.tension += (50 - k.tension) * 2 * dt;

      k.pullGlow += ((k.inp.pull ? 1 : 0) - k.pullGlow) * Math.min(1, 8 * dt);
      // Tilt into the direction of travel; pulling lifts the nose.
      const targetRot = clamp(-k.vx * 0.022 + (k.inp.pull ? -0.12 : 0), -0.6, 0.6);
      k.rot += (targetRot - k.rot) * Math.min(1, 7 * dt);
      k.mesh.g.position?.set?.(k.x, k.y, k.z);
    }

    // String-cutting interactions. Mark nearby rivals so the HUD can clearly
    // tell a player when their manjha is in range ("CUT READY").
    const sparks = [];
    for (let i = 0; i < this.kites.length; i++) {
      const a = this.kites[i];
      if (a.cutState) continue;
      for (let j = i + 1; j < this.kites.length; j++) {
        const b = this.kites[j];
        if (b.cutState) continue;
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d >= CUT_RANGE || Math.abs(a.y - b.y) >= 3.2) continue;
        if (a.team && b.team && a.team === b.team) continue;

        if (!a.isAI) a.cutReady = true;
        if (!b.isAI) b.cutReady = true;

        const powerA = this._power(a);
        const powerB = this._power(b);
        const attacker = a.inp.cut ? a : b.inp.cut ? b : null;
        if (!attacker || Math.abs(powerA - powerB) <= 12) continue;
        const winner = powerA > powerB ? a : b;
        const loser = powerA > powerB ? b : a;
        loser.cutState = true;
        loser.respawnTimer = 3.0;
        loser.vy = -4;
        loser.vx = 0;
        loser.spin = 0;
        loser.inp = { x: 0, y: 0, pull: false, release: false, cut: false, boost: false };
        loser.mesh.line.visible = false;
        winner.cutCooldown = 0.35;
        winner.cuts += 1;
        winner.score += loser.isAI ? 100 : 150;
        winner.cutPulse = 0.45;
        this.cutNotices.push({ text: `KAI PO CHE! ${winner.name} cut ${loser.name}!`, color: winner.color, ttl: 2.4 });
        if (this.cutNotices.length > 3) this.cutNotices.shift();
        this.slashes.push({
          x: (a.x + b.x) / 2,
          y: (a.y + b.y) / 2,
          color: winner.color,
          ttl: 0.42,
          max: 0.42,
          angle: (Math.random() - 0.5) * 1.2
        });
        sparks.push({ x: loser.x, y: loser.y, color: '#fef9c3', count: 10 });
        if (!winner.isAI) {
          this.ctx.audio?.playJoin?.();
          this.ctx.audio?.playBoom?.();
        }
        this.ctx.sendToPlayer?.(loser.id, { type: 'game_fx', fx: 'cut' });
      }
    }
    for (const s of sparks) this._burst(s.x, s.y, s.color, s.count);
    this._updateFx(dt);

    if (performance.now() - this.lastTel > 150) {
      this.lastTel = performance.now();
      for (const k of this.kites) {
        if (!k.isAI) {
          this.ctx.sendToPlayer?.(k.id, {
            type: 'game_tel',
            score: k.score,
            cuts: k.cuts,
            tension: Math.round(k.tension),
            timeLeft: Math.ceil(this.timeLeft),
            cutReady: Boolean(k.cutReady),
            cutState: Boolean(k.cutState),
            pull: Boolean(k.inp.pull),
            release: Boolean(k.inp.release)
          });
        }
      }
    }
  }

  _burst(x, y, color, count) {
    if (this.particles.length > 90) return;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 9;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.45 + Math.random() * 0.35,
        max: 0.8,
        color: i % 3 === 0 ? '#ffffff' : color,
        size: 2 + Math.random() * 2.5
      });
    }
  }

  _updateFx(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy -= 9 * dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].ttl -= dt;
      if (this.slashes[i].ttl <= 0) this.slashes.splice(i, 1);
    }
  }

  _finishMatch() {
    const humans = this.kites.filter(k => !k.isAI);
    const sorted = [...(humans.length ? humans : this.kites)].sort((a, b) => b.score - a.score);
    this.ctx.audio?.playFinish?.();
    this.finish(sorted.map((k, i) => ({
      rank: i + 1,
      playerId: k.id,
      name: k.name,
      color: k.color,
      detail: `Kites Cut: ${k.cuts}`,
      score: `${k.score} PTS`
    })));
  }

  // ───────────────────────────────────────────────────────────────────────
  //  2D CARTOON RENDERING
  // ───────────────────────────────────────────────────────────────────────

  _layout(W, H) {
    const narrow = W < 640;
    const short = H < 520;
    const humans = this.kites.filter(k => !k.isAI);
    const cols = Math.min(Math.max(1, humans.length), narrow ? (humans.length > 2 ? 2 : 1) : 4);
    const rows = Math.ceil(Math.max(1, humans.length) / cols);
    const chipH = short ? 20 : 24;
    const chipGap = 5;
    const topBase = short ? 52 : 64;
    const hudBottom = topBase + rows * (chipH + chipGap);
    const terraceH = clamp(H * 0.19, short ? 62 : 90, 168);
    const field = {
      left: 26,
      right: W - 26,
      top: Math.min(hudBottom + 6, H - terraceH - 60),
      bottom: H - terraceH + 12
    };
    return { W, H, narrow, short, humans, cols, rows, chipH, chipGap, topBase, hudBottom, terraceH, field };
  }

  _toScreen(k, x, y, L) {
    const { field } = L;
    const sx = field.left + ((x + 38) / 76) * (field.right - field.left);
    const sy = field.bottom - ((y - 5) / 34) * (field.bottom - field.top);
    return { sx, sy, depth: k.z };
  }

  render() {
    const { renderer: R, hudCtx: g } = this.ctx || {};
    if (!g) return;
    const W = this.width || this.ctx.width || window.innerWidth;
    const H = this.height || this.ctx.height || window.innerHeight;
    if (W !== this.width || H !== this.height) this.resize(W, H);

    if (R) {
      R.setScissorTest?.(false);
      R.setViewport?.(0, 0, W, H);
      R.clear?.();
    }
    g.clearRect(0, 0, W, H);

    const L = this._layout(W, H);
    const t = this.elapsed;
    const reduced = this.quality === 'low';
    const now = performance.now() * 0.001;

    this._drawSky(g, L, t, reduced);
    this._drawCity(g, L, t, reduced);
    this._drawBunting(g, L, t);
    this._drawStrings(g, L, t);
    this._drawSlashes(g, L);
    this._drawKites(g, L, t, now);
    this._drawParticles(g, L);
    this._drawTerrace(g, L, t);
    this._drawHud(g, L, t);
  }

  _drawSky(g, L, t, reduced) {
    const { W, H, field } = L;
    const skyBottom = H - L.terraceH * 0.42;
    const sky = g.createLinearGradient(0, 0, 0, skyBottom);
    sky.addColorStop(0, '#38bdf8');
    sky.addColorStop(0.42, '#7dd3fc');
    sky.addColorStop(0.78, '#fde68a');
    sky.addColorStop(1, '#fdba74');
    g.fillStyle = sky;
    g.fillRect(0, 0, W, H);

    // Warm Uttarayan sun with soft halo
    const sunX = W * 0.82;
    const sunY = Math.max(field.top + 46, H * 0.2);
    const halo = g.createRadialGradient(sunX, sunY, 8, sunX, sunY, 150);
    halo.addColorStop(0, 'rgba(255,251,235,0.95)');
    halo.addColorStop(0.28, 'rgba(254,240,138,0.55)');
    halo.addColorStop(1, 'rgba(254,215,170,0)');
    g.fillStyle = halo;
    g.beginPath(); g.arc(sunX, sunY, 150, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fef3c7';
    g.beginPath(); g.arc(sunX, sunY, 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = 'rgba(253,224,71,0.85)';
    g.beginPath(); g.arc(sunX, sunY, 25, 0, Math.PI * 2); g.fill();

    // Fluffy cartoon clouds drifting with the wind
    const cloudCount = reduced ? 5 : 9;
    for (let i = 0; i < cloudCount; i++) {
      const speed = 5 + (i % 3) * 3;
      const cx = ((i * 173 + t * speed + Math.sin(this.windAngle) * 22) % (W + 220)) - 110;
      const cy = field.top + 16 + ((i * 53) % Math.max(40, (H - L.terraceH - field.top - 80)));
      const s = 0.55 + (i % 4) * 0.17;
      this._drawCloud(g, cx, cy, s);
    }

    // A few tiny birds in a V
    g.strokeStyle = 'rgba(15,23,42,0.42)';
    g.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) {
      const bx = ((W * 0.18 + i * 12 + t * 9) % (W + 40)) - 20;
      const by = field.top + 34 + i * 7 + Math.sin(t * 1.4 + i) * 3;
      g.beginPath();
      g.moveTo(bx - 5, by - 3 + Math.sin(t * 7 + i) * 1.5);
      g.lineTo(bx, by);
      g.lineTo(bx + 5, by - 3 - Math.sin(t * 7 + i) * 1.5);
      g.stroke();
    }

    // Strong sun rays to make the sky feel festive
    g.save();
    g.globalAlpha = 0.09;
    g.fillStyle = '#fffbeb';
    for (let i = 0; i < 8; i++) {
      const a = i * 0.785 + t * 0.08;
      g.beginPath();
      g.moveTo(sunX, sunY);
      g.lineTo(sunX + Math.cos(a - 0.07) * 190, sunY + Math.sin(a - 0.07) * 190);
      g.lineTo(sunX + Math.cos(a + 0.07) * 190, sunY + Math.sin(a + 0.07) * 190);
      g.closePath();
      g.fill();
    }
    g.restore();
  }

  _drawCloud(g, x, y, s) {
    g.save();
    g.translate(x, y);
    g.scale(s, s);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    g.beginPath();
    g.arc(-24, 4, 16, 0, Math.PI * 2);
    g.arc(-6, -6, 21, 0, Math.PI * 2);
    g.arc(17, -2, 18, 0, Math.PI * 2);
    g.arc(34, 6, 13, 0, Math.PI * 2);
    g.rect(-24, 4, 58, 14);
    g.fill();
    g.fillStyle = 'rgba(186,230,253,0.55)';
    g.beginPath();
    g.ellipse(6, 13, 40, 6, 0, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  _drawCity(g, L, t, reduced) {
    const { W, H, terraceH, field } = L;
    const horizon = H - terraceH - 4;

    // Distant hazy silhouette (Ashram road / old Ahmedabad skyline)
    g.fillStyle = 'rgba(125,211,252,0.55)';
    for (let i = 0; i < 16; i++) {
      const bw = W / 14 + (i % 3) * 8;
      const bh = 34 + ((i * 13) % 5) * 14;
      const bx = (i * (W / 15)) - 10;
      g.fillRect(bx, horizon - bh - 28, bw, bh + 28);
      if (i % 4 === 0) {
        // Temple shikhara
        g.beginPath();
        g.moveTo(bx + bw * 0.18, horizon - bh - 28);
        g.quadraticCurveTo(bx + bw * 0.5, horizon - bh - 76, bx + bw * 0.82, horizon - bh - 28);
        g.closePath(); g.fill();
        g.fillRect(bx + bw * 0.5 - 1.5, horizon - bh - 88, 3, 18);
      }
    }

    // Mid-row Indian pol houses, havelis & terraces
    const palette = [
      ['#f97316', '#fdba74'], ['#0ea5e9', '#7dd3fc'], ['#e11d48', '#fda4af'],
      ['#16a34a', '#86efac'], ['#eab308', '#fde047'], ['#7c3aed', '#c4b5fd'],
      ['#c2410c', '#fdba74'], ['#0f766e', '#5eead4']
    ];
    const count = Math.max(6, Math.ceil(W / 120));
    const bw = W / count;
    for (let i = 0; i < count; i++) {
      const [base, light] = palette[i % palette.length];
      const bx = i * bw - 2;
      const h = 58 + ((i * 37) % 4) * 16 + (i % 3) * 8;
      const top = horizon - h;
      // facade
      g.fillStyle = base;
      g.fillRect(bx, top, bw + 4, h + 6);
      g.fillStyle = light;
      g.fillRect(bx, top, bw + 4, 6);
      // carved windows with arched tops
      const colsN = Math.max(2, Math.floor(bw / 30));
      for (let c = 0; c < colsN; c++) {
        const wx = bx + 10 + c * ((bw - 20) / colsN);
        const wy = top + 18 + ((i + c) % 2) * 14;
        g.fillStyle = c % 2 === (i % 2) ? '#fef3c7' : '#0c4a6e';
        g.beginPath();
        g.moveTo(wx, wy + 20);
        g.lineTo(wx, wy + 6);
        g.quadraticCurveTo(wx + 8, wy - 4, wx + 16, wy + 6);
        g.lineTo(wx + 16, wy + 20);
        g.closePath(); g.fill();
        if (c % 3 === 0) {
          g.fillStyle = 'rgba(120,53,15,0.35)';
          g.fillRect(wx + 2, wy + 10, 12, 2);
        }
      }
      // chhajja / balcony ledge
      g.fillStyle = 'rgba(15,23,42,0.35)';
      g.fillRect(bx - 2, top + 8, bw + 8, 3);
      // rooftop elements
      if (i % 3 === 0) {
        // terracotta water tank
        g.fillStyle = '#0c4a6e';
        g.fillRect(bx + bw * 0.62, top - 22, 20, 22);
        g.fillStyle = '#38bdf8';
        g.beginPath(); g.ellipse(bx + bw * 0.62 + 10, top - 22, 10, 4, 0, 0, Math.PI * 2); g.fill();
      }
      if (i % 4 === 1) {
        // rooftop flag (Indian tricolour)
        const fx = bx + bw * 0.3;
        const wave = Math.sin(t * 4 + i) * 3;
        g.strokeStyle = '#78350f'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(fx, top); g.lineTo(fx, top - 30); g.stroke();
        g.fillStyle = '#f97316';
        g.beginPath(); g.moveTo(fx, top - 30); g.lineTo(fx + 20, top - 26 + wave * 0.3); g.lineTo(fx, top - 22); g.closePath(); g.fill();
        g.fillStyle = '#f8fafc';
        g.beginPath(); g.moveTo(fx, top - 22); g.lineTo(fx + 20, top - 18 + wave); g.lineTo(fx, top - 14); g.closePath(); g.fill();
        g.fillStyle = '#16a34a';
        g.beginPath(); g.moveTo(fx, top - 14); g.lineTo(fx + 20, top - 10 + wave); g.lineTo(fx, top - 6); g.closePath(); g.fill();
      }
      if (i % 3 === 2) {
        // satellite / clothesline or tulsi planter
        g.fillStyle = '#14532d';
        g.beginPath(); g.arc(bx + bw * 0.28, top - 8, 10, 0, Math.PI * 2); g.fill();
        g.fillStyle = '#78350f';
        g.fillRect(bx + bw * 0.28 - 7, top - 2, 14, 6);
      }
      // adjacent building shade line
      g.fillStyle = 'rgba(15,23,42,0.18)';
      g.fillRect(bx + bw, top, 3, h + 6);
    }

    // Palm / neem tree silhouettes peeking between houses
    for (let i = 0; i < 4; i++) {
      const tx = ((i + 0.45) * W) / 4;
      const ty = horizon - 28;
      g.strokeStyle = '#78350f'; g.lineWidth = 5;
      g.beginPath(); g.moveTo(tx, horizon); g.quadraticCurveTo(tx + 8, ty + 20, tx + 2, ty); g.stroke();
      g.fillStyle = '#15803d';
      for (let k = 0; k < 6; k++) {
        const a = -Math.PI + k * 0.6 + Math.sin(t * 1.2 + i + k) * 0.6;
        g.beginPath();
        g.ellipse(tx + 2 + Math.cos(a) * 22, ty + Math.sin(a) * 14, 18, 5, a * 0.45, 0, Math.PI * 2);
        g.fill();
      }
    }

    // Soft warm haze at horizon
    const haze = g.createLinearGradient(0, horizon - 130, 0, horizon);
    haze.addColorStop(0, 'rgba(255,237,213,0)');
    haze.addColorStop(1, 'rgba(255,237,213,0.34)');
    g.fillStyle = haze;
    g.fillRect(0, horizon - 130, W, 130);
  }

  _drawBunting(g, L, t) {
    const { W, field } = L;
    const y0 = field.top - 4;
    const sway = Math.sin(t * 1.8) * 4;
    g.strokeStyle = 'rgba(120,53,15,0.75)';
    g.lineWidth = 1.6;
    g.beginPath();
    g.moveTo(0, y0);
    g.quadraticCurveTo(W * 0.25, y0 + 28 + sway, W * 0.5, y0 + 10);
    g.quadraticCurveTo(W * 0.75, y0 - 8 - sway, W, y0 + 12);
    g.stroke();
    const colors = ['#f97316', '#f8fafc', '#16a34a', '#facc15', '#ec4899', '#38bdf8'];
    const n = Math.max(12, Math.floor(W / 38));
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const px = u * W;
      const sag = Math.sin(u * Math.PI) * (16 + sway * 0.3) + 6;
      const py = y0 + (u < 0.5 ? (1 - Math.cos(u * Math.PI * 2)) * 12 : (1 - Math.cos((u - 0.5) * Math.PI * 4)) * 5);
      g.fillStyle = colors[i % colors.length];
      g.beginPath();
      g.moveTo(px - 8, py + sag - 1);
      g.lineTo(px + 8, py + sag - 1);
      g.lineTo(px + Math.sin(t * 5 + i) * 2, py + sag + 16);
      g.closePath(); g.fill();
    }
  }

  _handAnchor(k, index, L) {
    const { W, H, terraceH, humans } = L;
    const n = Math.max(1, humans.length);
    const idx = Math.max(0, humans.indexOf(k));
    const margin = Math.min(96, W * 0.12);
    const usable = W - margin * 2;
    const x = n === 1 ? W * 0.5 : margin + (idx / (n - 1)) * usable;
    const spoolY = H - terraceH + 34 + (idx % 2) * 4;
    return { x, y: spoolY, idx };
  }

  _drawStrings(g, L, t) {
    const { field } = L;
    // AI strings first (thin, muted, anchored to rooftop corners / neighbouring terraces)
    for (const k of this.kites) {
      if (k.isAI) {
        if (k.cutState || !k.mesh.line.visible) continue;
        const p = this._toScreen(k, k.x, k.y, L);
        const ax = clamp(p.sx * 0.35 + L.W * 0.15, 14, L.W - 14);
        const ay = L.H - L.terraceH + 6;
        this._strokeString(g, ax, ay, p.sx, p.sy, k, t, 1.1, 0.34, false);
      }
    }
    // Human manjha strings from animated hand/firki anchor to the kite
    for (const k of this.kites) {
      if (k.isAI) continue;
      if (k.cutState || !k.mesh.line.visible) continue;
      const anchor = this._handAnchor(k, k.slot, L);
      const p = this._toScreen(k, k.x, k.y, L);
      const sx = anchor.x + (k.inp.release ? 10 : 0);
      const sy = anchor.y - 26;
      this._strokeString(g, sx, sy, p.sx, p.sy, k, t, k.inp.pull ? 3.1 : 2.4, 0.96, true);
    }
  }

  _strokeString(g, ax, ay, kx, ky, k, t, width, alpha, isHuman) {
    const dx = kx - ax;
    const dy = ky - ay;
    const len = Math.hypot(dx, dy) || 1;
    const pulling = k.inp.pull && !k.inp.release;
    const releasing = k.inp.release;
    // Perpendicular bow: taut (slight) when pulling, deep slack loop when releasing.
    const bow = releasing ? 0.18 : pulling ? 0.025 : 0.075;
    const nx = -dy / len;
    const ny = dx / len;
    const wobble = Math.sin(t * 5 + k.aiPhase) * (releasing ? 12 : 3);
    const mx = (ax + kx) / 2 + nx * (len * bow + wobble);
    const my = (ay + ky) / 2 + ny * (len * bow + wobble) + (releasing ? 22 : 0);

    g.save();
    g.lineCap = 'round';
    g.globalAlpha = alpha;
    g.strokeStyle = 'rgba(15,23,42,0.35)';
    g.lineWidth = width + 2.2;
    g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(mx, my, kx, ky); g.stroke();

    // Manjha with glass sparkle for human kites
    const grad = g.createLinearGradient(ax, ay, kx, ky);
    if (isHuman) {
      grad.addColorStop(0, k.color);
      grad.addColorStop(0.45, '#fef9c3');
      grad.addColorStop(1, k.tension > 78 ? '#fde047' : '#ffffff');
    } else {
      grad.addColorStop(0, 'rgba(226,232,240,0.4)');
      grad.addColorStop(1, 'rgba(255,255,255,0.9)');
    }
    g.strokeStyle = grad;
    g.lineWidth = width;
    g.beginPath(); g.moveTo(ax, ay); g.quadraticCurveTo(mx, my, kx, ky); g.stroke();

    // Sparkling glass-coated manjha when pulled tight
    if (isHuman && (pulling || k.tension > 74)) {
      g.globalAlpha = 0.75;
      const dots = Math.min(16, Math.floor(len / 26));
      for (let i = 1; i < dots; i++) {
        const u = (i + ((t * 1.6) % 1)) / dots;
        const inv = 1 - u;
        const px = inv * inv * ax + 2 * inv * u * mx + u * u * kx;
        const py = inv * inv * ay + 2 * inv * u * my + u * u * ky;
        g.fillStyle = i % 2 ? '#ffffff' : '#fde047';
        g.beginPath(); g.arc(px, py, i % 3 === 0 ? 2.1 : 1.3, 0, Math.PI * 2); g.fill();
      }
    }
    g.restore();
  }

  _drawSlashes(g, L) {
    for (const s of this.slashes) {
      const p = this._toScreen({ z: 0 }, s.x, s.y, L);
      const prog = 1 - s.ttl / s.max;
      g.save();
      g.translate(p.sx, p.sy);
      g.rotate(s.angle);
      g.globalAlpha = Math.max(0, 1 - prog);
      g.strokeStyle = '#ffffff';
      g.lineWidth = 5 * (1 - prog * 0.5);
      g.lineCap = 'round';
      g.beginPath();
      g.arc(0, 0, 26 + prog * 26, -0.9, 0.9);
      g.stroke();
      g.strokeStyle = s.color;
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, 34 + prog * 30, -0.6, 0.6);
      g.stroke();
      g.restore();
    }
  }

  _drawKites(g, L, t, now) {
    // Sort so distant-looking small kites render under bigger foreground ones.
    const order = [...this.kites].sort((a, b) => (b.isAI ? 1 : 0) - (a.isAI ? 1 : 0) || a.y - b.y);
    for (const k of order) {
      const p = this._toScreen(k, k.x, k.y, L);
      const baseScale = clamp(Math.min(L.W, L.H) / 760, 0.62, 1.28);
      const scale = baseScale * (k.isAI ? 0.62 + ((k.slot % 3) * 0.07) : 0.92);
      const bob = Math.sin(now * 2.2 + k.aiPhase) * (k.isAI ? 2.4 : 1.6);
      const kx = p.sx + Math.sin(now * 1.7 + k.aiPhase) * 2;
      const ky = p.sy + bob;

      // Cut-ready target ring around any rival inside cutting range
      if (!k.cutState && k.cutReady && !k.isAI) {
        const pulse = 0.5 + 0.5 * Math.sin(now * 12);
        g.save();
        g.strokeStyle = `rgba(254,240,138,${0.55 + pulse * 0.35})`;
        g.lineWidth = 3;
        g.setLineDash([7, 5]);
        g.beginPath(); g.arc(kx, ky, scale * 34, 0, Math.PI * 2); g.stroke();
        g.restore();
      }

      // If any human has a rival within range, highlight the rival with a
      // pulsing target reticle so "cut" is easy to read visually.
      if (k.isAI && !k.cutState) {
        const hunter = this.kites.find(h => !h.isAI && !h.cutState && Math.hypot(h.x - k.x, h.y - k.y) < CUT_RANGE);
        if (hunter) {
          const pulse = 0.5 + 0.5 * Math.sin(now * 12);
          g.save();
          g.translate(kx, ky);
          g.rotate(now * 0.8);
          g.strokeStyle = hunter.cutReady ? `rgba(250,204,21,${0.65 + pulse * 0.35})` : 'rgba(255,255,255,0.7)';
          g.lineWidth = 2.5;
          const r = scale * 34 + pulse * 3;
          for (let q = 0; q < 4; q++) {
            g.beginPath();
            g.arc(0, 0, r, q * Math.PI / 2 + 0.18, q * Math.PI / 2 + 1.12);
            g.stroke();
          }
          g.restore();
          if (hunter.cutReady) {
            // Small "CUT!" callout near the pair
            const label = 'CUT!';
            g.font = '700 11px "Nunito", system-ui, sans-serif';
            const tw = g.measureText(label).width + 12;
            const lx = clamp(kx, tw / 2 + 4, L.W - tw / 2 - 4);
            g.fillStyle = 'rgba(250,204,21,0.95)';
            this._roundRect(g, lx - tw / 2, ky - r - 26, tw, 17, 6); g.fill();
            g.fillStyle = '#111827';
            g.textAlign = 'center';
            g.fillText(label, lx, ky - r - 14);
          }
        }
      }

      if (k.cutState) {
        // Free-falling cut kite: string is gone, kite tumbles and fades near bottom
        const fallFade = clamp((k.y - 2) / 8, 0, 1);
        g.save();
        g.globalAlpha = 0.25 + fallFade * 0.75;
        this._drawKite(g, k, kx, ky, scale, now, true);
        g.restore();
        continue;
      }

      // Human ownership callout above kite
      if (!k.isAI) {
        const cleanName = (k.name || '').replace(/\s*P\d+\s*$/i, '').trim() || (k.name || 'Player');
        const label = `P${k.slot + 1} ${k.avatarEmoji ? k.avatarEmoji + ' ' : ''}${cleanName}`;
        g.font = '800 12px "Nunito", system-ui, sans-serif';
        const tw = Math.min(L.W - 16, g.measureText(label).width + 18);
        const ly = clamp(ky - scale * 46 - 22, L.field.top - 2, L.H - L.terraceH - 18);
        g.fillStyle = 'rgba(15,23,42,0.9)';
        this._roundRect(g, kx - tw / 2, ly, tw, 22, 8); g.fill();
        g.strokeStyle = k.color; g.lineWidth = 2;
        this._roundRect(g, kx - tw / 2, ly, tw, 22, 8); g.stroke();
        g.fillStyle = '#ffffff';
        g.textAlign = 'center';
        g.fillText(label, kx, ly + 15, tw - 8);
        // little pointer triangle
        g.fillStyle = 'rgba(15,23,42,0.9)';
        g.beginPath(); g.moveTo(kx - 5, ly + 22); g.lineTo(kx + 5, ly + 22); g.lineTo(kx, ly + 28); g.closePath(); g.fill();
      } else {
        g.font = '700 9px "Nunito", system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillStyle = 'rgba(15,23,42,0.58)';
        const nameW = g.measureText(k.name).width + 10;
        const nameY = clamp(ky - scale * 38 - 15, L.field.top - 4, L.H - L.terraceH - 26);
        this._roundRect(g, kx - nameW / 2, nameY, nameW, 13, 5); g.fill();
        g.fillStyle = '#e2e8f0';
        g.fillText(k.name, kx, nameY + 10);
      }

      // Small boost/pull speed streaks
      if (!k.cutState && (k.inp.pull || k.inp.boost)) {
        g.strokeStyle = k.inp.boost ? 'rgba(250,204,21,0.8)' : 'rgba(255,255,255,0.65)';
        g.lineWidth = 2;
        for (let s = 0; s < 3; s++) {
          const ox = kx + (s - 1) * 9;
          const oy = ky + scale * 34 + s * 2;
          g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox - k.vx * 1.2, oy + 12 + (k.inp.boost ? 6 : 0)); g.stroke();
        }
      }

      g.save();
      g.translate(kx, ky);
      g.rotate(k.rot || 0);
      if (k.cutPulse > 0) {
        g.shadowColor = k.color;
        g.shadowBlur = 18;
      }
      g.scale(scale, scale);
      this._drawKiteShape(g, k, now);
      g.restore();
    }
  }

  _drawKite(g, k, x, y, scale, now, falling) {
    g.save();
    g.translate(x, y);
    g.rotate(k.rot || 0);
    g.scale(scale, scale);
    this._drawKiteShape(g, k, now, falling);
    g.restore();
  }

  _drawKiteShape(g, k, now, falling = false) {
    const { shape, color } = k;
    let pts;
    if (shape === 'delta') {
      pts = [[0, -1.48], [1.16, 0.68], [0, 0.22], [-1.16, 0.68]];
    } else if (shape === 'fighter') {
      pts = [[0, -1.42], [1.2, -0.1], [0.62, 1.26], [-0.62, 1.26], [-1.2, -0.1]];
    } else {
      pts = [[0, -1.46], [1.12, 0.04], [0, 1.34], [-1.12, 0.04]];
    }

    // Wavy tail with festive bows
    const tailLen = shape === 'fighter' ? 2.5 : 2.9;
    const sway = Math.sin(now * 6 + k.aiPhase) * 0.22;
    const bottomY = shape === 'delta' ? 0.9 : 1.26;
    g.strokeStyle = '#78350f';
    g.lineWidth = 0.075;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(0, bottomY - 0.1);
    g.bezierCurveTo(sway * 2.4, bottomY + 0.8, -sway * 2.8, bottomY + 1.6, sway * 2, bottomY + tailLen);
    g.stroke();
    for (let i = 1; i <= 3; i++) {
      const u = i / 3.4;
      const tx = sway * 2 * Math.sin(u * Math.PI * 1.4) * 0.9;
      const ty = bottomY + 0.2 + u * tailLen;
      g.fillStyle = i % 2 ? '#facc15' : '#f8fafc';
      g.beginPath();
      g.moveTo(tx - 0.28, ty - 0.12); g.lineTo(tx, ty); g.lineTo(tx - 0.28, ty + 0.12); g.closePath(); g.fill();
      g.beginPath();
      g.moveTo(tx + 0.28, ty - 0.12); g.lineTo(tx, ty); g.lineTo(tx + 0.28, ty + 0.12); g.closePath(); g.fill();
    }

    // Coloured halo behind human kites for instant ownership recognition
    if (!k.isAI) {
      g.save();
      g.globalAlpha = 0.28;
      g.fillStyle = color;
      g.beginPath(); g.arc(0, -0.05, 1.72 + Math.sin(now * 4 + k.aiPhase) * 0.06, 0, Math.PI * 2); g.fill();
      g.restore();
    }

    // Sail with light-to-dark paper gradient
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    const sail = g.createLinearGradient(-1.2, -1.5, 1.2, 1.4);
    sail.addColorStop(0, this._lighten(color, 0.32));
    sail.addColorStop(0.55, color);
    sail.addColorStop(1, this._darken(color, 0.22));
    g.fillStyle = sail;
    g.fill();

    // Decorative Indian kite panels clipped to the sail
    g.save();
    g.clip();
    g.globalAlpha = 0.28;
    g.fillStyle = '#ffffff';
    g.beginPath(); g.moveTo(-1.5, -0.4); g.lineTo(1.5, -0.9); g.lineTo(1.5, -0.42); g.lineTo(-1.5, 0.08); g.closePath(); g.fill();
    g.fillStyle = '#0f172a';
    g.beginPath(); g.moveTo(-1.5, 0.3); g.lineTo(1.5, -0.14); g.lineTo(1.5, 0.08); g.lineTo(-1.5, 0.52); g.closePath(); g.fill();
    g.globalAlpha = 0.85;
    g.fillStyle = k.isAI ? 'rgba(255,255,255,0.7)' : '#fef08a';
    g.beginPath(); g.arc(0, 0.05, 0.22, 0, Math.PI * 2); g.fill();
    g.restore();

    // Bamboo spars
    g.strokeStyle = 'rgba(254,243,199,0.95)';
    g.lineWidth = 0.065;
    g.beginPath(); g.moveTo(0, pts[0][1]); g.lineTo(0, bottomY); g.stroke();
    g.beginPath(); g.moveTo(pts[pts.length - 1][0], pts[pts.length - 1][1] + 0.04); g.lineTo(pts[1][0], pts[1][1] + 0.04); g.stroke();

    // Crisp cartoon outline
    g.beginPath();
    pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
    g.closePath();
    g.strokeStyle = '#0f172a';
    g.lineWidth = 0.105;
    g.lineJoin = 'round';
    g.stroke();

    // Gloss highlight
    g.strokeStyle = 'rgba(255,255,255,0.65)';
    g.lineWidth = 0.07;
    g.beginPath(); g.moveTo(-0.1, -1.18); g.lineTo(-0.6, -0.28); g.stroke();

    // Little knot at tail junction
    g.fillStyle = '#fef3c7';
    g.beginPath(); g.arc(0, bottomY, 0.1, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#0f172a'; g.lineWidth = 0.04; g.stroke();
  }

  _drawParticles(g, L) {
    for (const p of this.particles) {
      const s = this._toScreen({ z: 0 }, p.x, p.y, L);
      g.save();
      g.globalAlpha = clamp(p.life / 0.5, 0, 1);
      g.fillStyle = p.color;
      g.beginPath(); g.arc(s.sx, s.sy, p.size, 0, Math.PI * 2); g.fill();
      g.restore();
    }
  }

  _drawTerrace(g, L, t) {
    const { W, H, terraceH, humans } = L;
    const topY = H - terraceH;

    // Soft drop shadow onto the city below
    const shadow = g.createLinearGradient(0, topY - 26, 0, topY + 12);
    shadow.addColorStop(0, 'rgba(15,23,42,0)');
    shadow.addColorStop(1, 'rgba(15,23,42,0.3)');
    g.fillStyle = shadow;
    g.fillRect(0, topY - 26, W, 38);

    // Terrace wall (warm Indian cream with ochre band & carved arcade)
    g.fillStyle = '#92400e';
    g.fillRect(0, topY + 10, W, terraceH);
    const wall = g.createLinearGradient(0, topY, 0, H);
    wall.addColorStop(0, '#fde68a');
    wall.addColorStop(0.35, '#fcd34d');
    wall.addColorStop(1, '#d97706');
    g.fillStyle = wall;
    g.fillRect(0, topY + 10, W, terraceH);

    // Parapet coping
    g.fillStyle = '#fffbeb';
    g.fillRect(0, topY, W, 9);
    g.fillStyle = 'rgba(120,53,15,0.55)';
    g.fillRect(0, topY + 9, W, 4);
    for (let x = 8; x < W; x += 46) {
      g.fillStyle = '#f59e0b';
      this._roundRect(g, x, topY + 22, 30, Math.min(26, terraceH - 34), 5); g.fill();
      g.fillStyle = '#78350f';
      g.beginPath(); g.arc(x + 15, topY + 34, 7, Math.PI, 0); g.fill();
      g.fillRect(x + 10, topY + 34, 10, Math.min(10, terraceH - 50));
    }
    // Toran / marigold garland along the terrace edge
    for (let x = 10; x < W; x += 26) {
      const sag = Math.sin((x / 26) * 1.1) * 3;
      g.fillStyle = x % 52 < 26 ? '#f97316' : '#facc15';
      g.beginPath(); g.arc(x, topY + 15 + sag, 5.5, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#16a34a';
      g.fillRect(x - 1, topY + 8 + sag, 2, 4);
    }

    // Player hands + firki spools on the terrace
    const humanIdx = new Map(humans.map((k, i) => [k, i]));
    for (const k of humans) {
      const idx = humanIdx.get(k);
      const anchor = this._handAnchor(k, idx, L);
      this._drawHandAndFirki(g, k, anchor.x, anchor.y, t, L);
    }

    // (Keyboard/touch controls are folded into the single tutorial line
    // drawn by _drawHud, so nothing overlaps the player status plates.)
  }

  _drawHandAndFirki(g, k, x, y, t, L) {
    const pulling = k.inp.pull;
    const releasing = k.inp.release;
    const cutting = k.inp.cut;
    const skin = SKIN_TONES[(k.slot || 0) % SKIN_TONES.length];
    const lift = pulling ? 12 : cutting ? 8 : releasing ? 5 : 0;
    const pulse = 0.5 + 0.5 * Math.sin(t * 8 + (k.slot || 0));
    const tensionN = clamp(k.tension / 100, 0, 1);

    g.save();
    const cx = x;
    const cy = y - lift;

    // Sleeve / kurta arm rising from bottom edge toward the wrist
    g.fillStyle = k.color;
    g.beginPath();
    g.moveTo(cx - 30, L.H + 4);
    g.quadraticCurveTo(cx - 28, cy + 38, cx - 18, cy + 16);
    g.lineTo(cx + 18, cy + 16);
    g.quadraticCurveTo(cx + 30, cy + 40, cx + 32, L.H + 4);
    g.closePath(); g.fill();
    g.strokeStyle = 'rgba(15,23,42,0.55)'; g.lineWidth = 2; g.stroke();
    // Kurta cuff + gold trim
    g.fillStyle = '#fef3c7';
    g.beginPath(); g.ellipse(cx, cy + 22, 21, 7, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#b45309'; g.lineWidth = 1.5; g.stroke();
    g.fillStyle = '#f59e0b';
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.arc(cx + i * 7, cy + 25, 1.5, 0, Math.PI * 2); g.fill(); }

    // Rotate the firki/hand around the wrist as the player drags/pulls
    const tilt = pulling ? -0.42 + Math.sin(t * 9) * 0.05 : releasing ? 0.26 : cutting ? -0.62 + Math.sin(t * 32) * 0.16 : Math.sin(t * 2 + (k.slot || 0)) * 0.06;
    g.translate(cx, cy);
    g.rotate(tilt);

    // Halo/ring: tension gauge behind the firki
    g.strokeStyle = 'rgba(15,23,42,0.28)';
    g.lineWidth = 6;
    g.beginPath(); g.arc(0, -4, 34, Math.PI * 0.82, Math.PI * 2.18); g.stroke();
    g.strokeStyle = k.tension > 78 ? '#ef4444' : k.cutState ? '#64748b' : k.cutReady ? '#facc15' : k.color;
    g.lineWidth = 6;
    g.lineCap = 'round';
    g.beginPath(); g.arc(0, -4, 34, Math.PI * 0.82, Math.PI * 0.82 + Math.PI * 1.36 * (k.cutState ? 0 : tensionN)); g.stroke();

    // Wooden firki (spool) body
    g.fillStyle = '#78350f';
    this._roundRect(g, -8, -34, 16, 58, 6); g.fill();
    g.fillStyle = '#b45309';
    this._roundRect(g, 4, -32, 6, 54, 3); g.fill();
    // Spool flanges
    g.fillStyle = '#f59e0b';
    this._roundRect(g, -22, -30, 44, 8, 4); g.fill();
    this._roundRect(g, -22, 16, 44, 8, 4); g.fill();
    g.strokeStyle = '#78350f'; g.lineWidth = 2;
    this._roundRect(g, -22, -30, 44, 8, 4); g.stroke();
    this._roundRect(g, -22, 16, 44, 8, 4); g.stroke();
    // Wound manjha on the spool — winds/unwinds with tension
    const wraps = 12;
    for (let i = 0; i < wraps; i++) {
      const wy = -21 + i * 3.1;
      g.strokeStyle = i % 2 ? '#fef9c3' : '#fde047';
      g.lineWidth = 2;
      const shift = releasing ? Math.sin(t * 14 + i) * 3 : 0;
      g.beginPath(); g.moveTo(-11 + shift, wy); g.lineTo(11 + shift, wy + 1.2); g.stroke();
    }
    g.fillStyle = k.cutState ? '#64748b' : '#fde047';
    g.fillRect(-11, -22, 4, 36);

    // Hand gripping the spool (fingers wrap around when pulling)
    const handCol = skin;
    g.fillStyle = handCol;
    g.strokeStyle = '#5b3a1a'; g.lineWidth = 2;
    // palm
    g.beginPath();
    g.ellipse(0, 4, 28, 24, 0, 0, Math.PI * 2);
    g.fill(); g.stroke();
    if (releasing) {
      // Open palm gesture: fingers spread upward, string slips free
      for (let f = 0; f < 4; f++) {
        const fx = -21 + f * 14;
        const fy = -14 - (f === 1 || f === 2 ? 8 : 3) - Math.sin(t * 10 + f) * 2;
        g.fillStyle = handCol;
        this._roundRect(g, fx - 6, fy - 20, 12, 30, 6); g.fill(); g.stroke();
      }
      g.fillStyle = '#fef3c7';
      g.beginPath(); g.ellipse(0, 10, 18, 9, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#b45309'; g.lineWidth = 1.5; g.stroke();
    } else if (pulling) {
      // Clenched fist pulling the string taut
      for (let f = 0; f < 4; f++) {
        const fx = -21 + f * 14;
        g.fillStyle = handCol;
        this._roundRect(g, fx - 7, 6 + (f % 2) * 2, 14, 21, 6); g.fill(); g.stroke();
        g.fillStyle = 'rgba(120,53,15,0.25)';
        g.fillRect(fx - 1, 12, 2, 10);
      }
      // thumb across the front
      g.fillStyle = handCol;
      this._roundRect(g, 18, -4, 13, 28, 6); g.fill(); g.stroke();
      // tension sparks around the grip
      g.fillStyle = pulse > 0.45 ? '#fef08a' : '#fde047';
      for (let s = 0; s < 4; s++) {
        const a = -2.2 + s * 0.45;
        g.beginPath(); g.arc(Math.cos(a) * 36, Math.sin(a) * 36, 2.2, 0, Math.PI * 2); g.fill();
      }
    } else {
      // Relaxed fingers curled around the spool handle
      for (let f = 0; f < 4; f++) {
        const fx = -20 + f * 13;
        g.fillStyle = handCol;
        this._roundRect(g, fx - 6, 0 + (f % 2) * 3, 12, 25, 6); g.fill(); g.stroke();
      }
      g.fillStyle = handCol;
      this._roundRect(g, -30, -4, 14, 26, 6); g.fill(); g.stroke();
    }

    // Cut whip indicator: energised manjha arc
    if (cutting || k.cutPulse > 0) {
      g.strokeStyle = k.cutPulse > 0 ? '#fef08a' : '#ffffff';
      g.lineWidth = 3.5;
      g.globalAlpha = k.cutPulse > 0 ? k.cutPulse / 0.45 : 0.95;
      g.beginPath();
      g.arc(0, -20, 44, -2.3, -0.85);
      g.stroke();
      g.globalAlpha = 1;
    }

    // Kit string tip from the spool up toward the kite (anchor matches _drawStrings)
    g.restore();

    // Status plate under each hand: player tag, state and tension bar
    const plateW = clamp(L.W / Math.max(2, L.humans.length) - 12, 92, 190);
    const plateX = clamp(x - plateW / 2, 6, L.W - plateW - 6);
    const plateY = L.H - 22;
    g.fillStyle = 'rgba(15,23,42,0.9)';
    this._roundRect(g, plateX, plateY, plateW, 19, 7); g.fill();
    g.strokeStyle = k.color; g.lineWidth = 1.5;
    this._roundRect(g, plateX, plateY, plateW, 19, 7); g.stroke();
    g.fillStyle = k.color;
    this._roundRect(g, plateX + 3, plateY + 4, 4, 11, 2); g.fill();

    // "Keyboard P1" -> "Keyboard" so plates don't read "P1 Keyboard P1"
    const cleanName = (k.name || '').replace(/\s*P\d+\s*$/i, '').trim() || (k.name || 'Player');
    const shortName = cleanName.length > 10 ? cleanName.slice(0, 9) + '…' : cleanName;
    const stateText = k.cutState ? 'CUT!' : cutting ? 'WHIP!' : pulling ? 'PULL' : releasing ? 'SLACK' : k.cutReady ? 'IN RANGE' : `${Math.round(k.tension)}%`;
    g.font = '800 10px "Nunito", system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillStyle = '#f8fafc';
    const leftTxt = `P${k.slot + 1} ${shortName}`;
    g.fillText(leftTxt, plateX + 11, plateY + 13, Math.max(30, plateW - 68));
    g.textAlign = 'right';
    g.fillStyle = k.cutState ? '#94a3b8' : k.cutReady ? '#facc15' : pulling ? '#86efac' : releasing ? '#7dd3fc' : '#fde68a';
    g.fillText(stateText, plateX + plateW - 6, plateY + 13);
  }

  _drawHud(g, L, t) {
    const { W, narrow, short, humans, cols, chipH, chipGap, topBase } = L;

    // Header: Lilita One title + Nunito round/wind info
    g.save();
    g.textAlign = narrow ? 'left' : 'center';
    const hx = narrow ? 14 : W / 2;
    g.font = `400 ${short ? 17 : 22}px "Lilita One", "Trebuchet MS", system-ui, sans-serif`;
    g.lineJoin = 'round';
    g.strokeStyle = 'rgba(12,74,110,0.85)';
    g.lineWidth = 4;
    g.strokeText('PATANG BAAJI', hx, short ? 22 : 28);
    g.fillStyle = '#fff7ed';
    g.fillText('PATANG BAAJI', hx, short ? 22 : 28);

    const windDir = this.windAngle >= 0 ? 'EAST' : 'WEST';
    const windStrength = (this.settings.windStrength || 'medium').toUpperCase();
    const windLabel = `ROUND ${Math.ceil(this.timeLeft)}s  •  WIND: ${windDir}${narrow || short ? '' : ` (${windStrength})`}`;
    g.font = `800 ${short ? 10 : 12}px "Nunito", system-ui, sans-serif`;
    g.textAlign = narrow ? 'left' : 'center';
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(12,74,110,0.75)';
    g.strokeText(windLabel, hx, short ? 37 : 45);
    g.fillStyle = '#ffffff';
    g.fillText(windLabel, hx, short ? 37 : 45);
    g.restore();

    // Player chips (4 columns desktop, 2 on narrow portrait). Each chip
    // reports score, cuts and tension; gold border + CUT READY when a rival
    // is in range.
    const gridX = 12;
    const gridW = W - 24;
    const chipW = (gridW - chipGap * (cols - 1)) / cols;
    for (let i = 0; i < humans.length; i++) {
      const k = humans[i];
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = gridX + col * (chipW + chipGap);
      const y = topBase + row * (chipH + chipGap);
      const ready = k.cutReady && !k.cutState;
      g.fillStyle = k.cutState ? 'rgba(30,41,59,0.68)' : 'rgba(15,23,42,0.86)';
      this._roundRect(g, x, y, chipW, chipH, 7); g.fill();
      g.strokeStyle = ready ? '#fde047' : k.color;
      g.lineWidth = ready ? 2.2 : 1.4;
      this._roundRect(g, x, y, chipW, chipH, 7); g.stroke();
      g.fillStyle = k.cutState ? '#64748b' : k.color;
      this._roundRect(g, x + 3, y + 4, 4, chipH - 8, 2); g.fill();

      g.textAlign = 'left';
      g.font = `800 ${short ? 10 : 11.5}px "Nunito", system-ui, sans-serif`;
      g.fillStyle = k.cutState ? '#94a3b8' : '#f8fafc';
      const label = `P${k.slot + 1} ${k.avatarEmoji ? k.avatarEmoji + ' ' : ''}${(k.name || '').replace(/\s*P\d+\s*$/i, '').trim() || k.name || 'Player'}`;
      g.fillText(label, x + 12, y + (short ? 13.5 : 15.5), Math.max(30, chipW - 68));

      g.textAlign = 'right';
      g.font = `800 ${short ? 10 : 11.5}px "Nunito", system-ui, sans-serif`;
      g.fillStyle = ready ? '#fde047' : k.cutState ? '#94a3b8' : '#fef3c7';
      const scoreTxt = k.cutState ? 'CUT!' : ready ? 'CUT READY' : `${k.score} pts`;
      g.fillText(scoreTxt, x + chipW - 7, y + (short ? 13.5 : 15.5));

      // Thin tension bar along the bottom of the chip
      const tw = chipW - 18;
      const ty = y + chipH - 5;
      g.fillStyle = 'rgba(255,255,255,0.16)';
      this._roundRect(g, x + 12, ty, tw, 2.5, 1.5); g.fill();
      g.fillStyle = k.tension > 78 ? '#f87171' : ready ? '#fde047' : '#4ade80';
      this._roundRect(g, x + 12, ty, tw * clamp(k.tension / 100, 0, 1), 2.5, 1.5); g.fill();
    }

    // AI count pill at the top-right on wide screens, tiny summary otherwise
    if (!narrow && !short) {
      const aiAlive = this.kites.filter(k => k.isAI && !k.cutState).length;
      const txt = `AI KITES ${aiAlive}/10`;
      g.font = '800 11px "Nunito", system-ui, sans-serif';
      g.textAlign = 'right';
      g.fillStyle = 'rgba(15,23,42,0.72)';
      this._roundRect(g, W - 126, 12, 114, 22, 8); g.fill();
      g.fillStyle = '#e0f2fe';
      g.fillText(txt, W - 18, 27);
    }

    // Kai Po Che notices — bold ribbon above the terrace, never hiding hands
    let ny = L.H - L.terraceH - 22;
    for (let i = this.cutNotices.length - 1; i >= 0; i--) {
      const n = this.cutNotices[i];
      g.font = `400 ${narrow ? 14 : 18}px "Lilita One", "Trebuchet MS", system-ui, sans-serif`;
      const tw = Math.min(W - 20, g.measureText(n.text).width + 30);
      const nx = (W - tw) / 2;
      g.fillStyle = 'rgba(15,23,42,0.9)';
      this._roundRect(g, nx, ny - 19, tw, 26, 10); g.fill();
      g.strokeStyle = n.color; g.lineWidth = 2;
      this._roundRect(g, nx, ny - 19, tw, 26, 10); g.stroke();
      g.textAlign = 'center';
      g.fillStyle = '#fde68a';
      g.fillText(n.text, W / 2, ny - 1, tw - 14);
      ny -= 30;
    }

    // Slim live help line for new players, tucked in the sky above the
    // terrace. It yields to KAI PO CHE ribbons while they are on screen so
    // the two never overlap.
    if (!this.cutNotices.length && L.H > 500 && L.field.bottom - L.field.top > 150) {
      const hasKb = humans.some(k => k.isKeyboard);
      let help = hasKb
        ? 'SPACE drag  •  SHIFT release  •  F / ENTER cut   |   Tighten manjha, get close to a rival, then CUT!'
        : 'Hold PULL to tighten manjha, get close to a rival, then press CUT!  |  RELEASE to drift with the wind';
      if (L.narrow) {
        help = hasKb ? 'SPACE drag • SHIFT release • F cut — get close, then CUT!' : 'PULL to tighten • RELEASE to drift • get close, then CUT!';
      }
      g.font = '700 11px "Nunito", system-ui, sans-serif';
      g.textAlign = 'center';
      const tw = Math.min(W - 24, g.measureText(help).width + 24);
      g.fillStyle = 'rgba(15,23,42,0.62)';
      this._roundRect(g, W / 2 - tw / 2, L.H - L.terraceH - 78, tw, 20, 9); g.fill();
      g.fillStyle = '#fef3c7';
      g.fillText(help, W / 2, L.H - L.terraceH - 64, tw - 16);
    }
  }

  _roundRect(g, x, y, w, h, r) {
    const rr = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
    g.beginPath();
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y);
    g.quadraticCurveTo(x + w, y, x + w, y + rr);
    g.lineTo(x + w, y + h - rr);
    g.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
    g.lineTo(x + rr, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - rr);
    g.lineTo(x, y + rr);
    g.quadraticCurveTo(x, y, x + rr, y);
    g.closePath();
  }

  _hexToRgb(hex) {
    const h = String(hex || '#38bdf8').replace('#', '');
    const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
    const n = parseInt(full, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  _lighten(hex, amt) {
    const [r, g, b] = this._hexToRgb(hex);
    return `rgb(${Math.round(lerp(r, 255, amt))},${Math.round(lerp(g, 255, amt))},${Math.round(lerp(b, 255, amt))})`;
  }

  _darken(hex, amt) {
    const [r, g, b] = this._hexToRgb(hex);
    return `rgb(${Math.round(lerp(r, 0, amt))},${Math.round(lerp(g, 0, amt))},${Math.round(lerp(b, 0, amt))})`;
  }

  destroy() {
    super.destroy();
    this.kites = [];
    this.particles = [];
    this.slashes = [];
    this.scene = null;
    this.camera = null;
  }
}

// Tiny helper local to _drawStrings to avoid recomputing L.W inline.
