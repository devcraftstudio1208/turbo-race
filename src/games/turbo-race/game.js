import { BaseGame } from '../shared/base-game.js';
import * as CARS from './cars.js';
import * as MAPS from './maps.js';
import * as EFFECTS from './effects.js';
import { TurboRaceAudio } from './audio.js';
import { QUALITY_PRESETS } from '../../core/utils/device-detection.js';
import { fmtTime, ord, PLAYER_COLORS } from '../../core/utils/helpers.js';

const FINISH_WAIT = 30000;

export default class TurboRaceGame extends BaseGame {
  constructor(manifest) {
    super(manifest);
    this.scene = null;
    this.track = null;
    this.mapGroup = null;
    this.cars = [];
    this.pickups = [];
    this.repairPickups = [];
    this.smokeParticles = [];
    this.keys = {};
    this.state = 'count'; // count | race | over
    this.t0 = 0;
    this.finishAt = 0;
    this.countStep = 4;
    this.lastTel = 0;
    this.turboAudio = null;
    this.width = typeof window !== 'undefined' ? window.innerWidth : 1280;
    this.height = typeof window !== 'undefined' ? window.innerHeight : 720;
    this.envRT = null;
    this.envRenderer = null;
    this.planarRefl = null;
    this.particles = null;
    this.gradePass = null;
    this.quality = null;
    this._prevRenderState = null;
  }

  async initialize(context) {
    await super.initialize(context);
    const { THREE, renderer: R } = context;
    this.scene = new THREE.Scene();
    this.turboAudio = new TurboRaceAudio(context.audio);
    this.width = context.width || window.innerWidth;
    this.height = context.height || window.innerHeight;
    this.quality = context.quality || 'high';

    // Cinematic tone mapping + sRGB output for Dodav Gadi only; restored in
    // destroy() so Raja ki Rani and the other games keep their original look.
    if (R) {
      this._prevRenderState = {
        toneMapping: R.toneMapping,
        toneMappingExposure: R.toneMappingExposure,
        outputEncoding: R.outputEncoding,
        shadowAutoUpdate: R.shadowMap ? R.shadowMap.autoUpdate : undefined
      };
      if (THREE.ACESFilmicToneMapping !== undefined) R.toneMapping = THREE.ACESFilmicToneMapping;
      R.toneMappingExposure = 1.08;
      if (THREE.sRGBEncoding !== undefined) R.outputEncoding = THREE.sRGBEncoding;
      // Shadows are refreshed once per frame (not once per split-screen view).
      if (R.shadowMap) {
        R.shadowMap.autoUpdate = false;
        R.shadowMap.type = THREE.PCFSoftShadowMap;
      }
      this.planarRefl = new EFFECTS.PlanarReflection(THREE, this.quality === 'medium' ? 256 : 512);
      const bufSize = R.getDrawingBufferSize ? R.getDrawingBufferSize(new THREE.Vector2()) : { x: this.width, y: this.height };
      this.gradePass = new EFFECTS.ColorGradePass(THREE, R, bufSize.x || this.width, bufSize.y || this.height);
    }
    if (this.scene) {
      this.particles = new EFFECTS.ParticleSystem(THREE, this.scene, 560);
    }
  }

  _applyEnvironment() {
    const { THREE, renderer: R } = this.ctx || {};
    if (!THREE || !R || !this.scene) return;
    try {
      if (this.envRT) {
        try { this.envRT.dispose?.(); } catch {}
        this.envRT = null;
      }
      const def = this.track?.def || MAPS.getMap(this.settings.mapId || 'forest');
      this.envRT = EFFECTS.createBiomeHDREnvironment(THREE, R, def) || CARS.createStudioEnvironment(THREE, R);
      if (this.envRT) {
        this.envRenderer = R;
        this.scene.environment = this.envRT.texture;
      }
    } catch (err) {
      console.warn('[TurboRace] environment skipped:', err);
    }
  }

  setQuality(key) {
    this.quality = key || 'high';
    const R = this.ctx?.renderer;
    if (!R) return;
    const preset = QUALITY_PRESETS[this.quality] || QUALITY_PRESETS.medium;
    const low = this.quality === 'low';
    if (R.shadowMap) {
      R.shadowMap.enabled = !low;
      R.shadowMap.needsUpdate = true;
    }
    R.toneMappingExposure = low ? 1.0 : 1.08;
    if (this.planarRefl) {
      this.planarRefl.setSize(this.quality === 'medium' ? 256 : 512);
    }
    const sun = this.mapGroup?.userData?.sunLight;
    if (sun?.shadow) {
      const size = preset.shadowMapSize || (this.quality === 'ultra' || this.quality === 'high' ? 2048 : 1024);
      if (sun.shadow.mapSize?.x !== size) {
        sun.shadow.mapSize.set?.(size, size);
        if (sun.shadow.map) { sun.shadow.map.dispose?.(); sun.shadow.map = null; }
      }
    }
    const shafts = this.mapGroup?.userData?.volShafts;
    if (shafts) shafts.visible = !low;
    this.resize(this.width, this.height);
  }

  async loadAssets() {
    // Load ONLY active players' selected car models + core start/finish props first
    // so clicking Play / Select Game launches rapidly, then stream remaining assets quietly.
    const needed = Array.isArray(this.settings.preloadModels) && this.settings.preloadModels.length
      ? [...new Set(this.settings.preloadModels)]
      : ['hatchback'];
    await Promise.all([
      ...needed.map(id => CARS.preloadCarModel(id)),
      MAPS.preloadCoreEnvModels()
    ]);
    // Background warm-up without blocking launch
    setTimeout(() => {
      CARS.preloadAllCarModels();
      MAPS.preloadAllEnvModels();
    }, 300);
  }

  configure(settings = {}) {
    super.configure(settings);
    const mapId = this.settings.mapId || 'forest';
    const def = MAPS.getMap(mapId);
    this.settings.mapId = def.id;
    this.settings.laps = Math.max(1, Math.min(10, parseInt(this.settings.laps || def.defaultLaps, 10)));

    if (this.scene) {
      if (this.mapGroup) {
        this.scene.remove(this.mapGroup);
        MAPS.disposeObject(this.mapGroup);
      }
      this.track = MAPS.buildTrackData(this.ctx.THREE, def, 600);
      this.mapGroup = MAPS.buildMapScene(this.ctx.THREE, this.scene, this.track);
      this._applyEnvironment();
      if (this.planarRefl) this.planarRefl.attachOverlays(this.mapGroup, this.track, def);
      if (this.gradePass) this.gradePass.setPreset(def.id);
      this._buildTrackPickups();
      this._buildRepairPickups();
      this.cars.forEach((c, i) => this._placeCar(c, i));
      this.setQuality(this.quality || this.ctx.quality || 'high');
    }
  }

  preparePlayers(players = []) {
    super.preparePlayers(players);
    const { THREE } = this.ctx;

    for (const c of this.cars) {
      if (c.mesh) {
        this.scene.remove(c.mesh.g);
        MAPS.disposeObject(c.mesh.g);
      }
    }
    this.cars = [];

    const usedColors = new Set();
    players.forEach((p, idx) => {
      const cfg = CARS.sanitizeConfig(p.gameData?.carCfg, p.slot);
      let playerColor = p.color;
      if (!playerColor || usedColors.has(String(playerColor).toLowerCase())) {
        playerColor = PLAYER_COLORS.find(col => !usedColors.has(col.toLowerCase())) || PLAYER_COLORS[idx % PLAYER_COLORS.length];
      }
      usedColors.add(String(playerColor).toLowerCase());
      const mesh = CARS.buildCarMesh(THREE, cfg, playerColor, true);
      this.scene.add(mesh.g);

      const car = {
        id: p.id,
        slot: p.slot,
        name: p.name,
        color: playerColor,
        isKeyboard: p.isKeyboard,
        cfg,
        mesh,
        cam: new THREE.PerspectiveCamera(72, 1, 0.6, 1800),
        fpv: false,
        fresh: 1,
        inp: { s: 0, g: false, b: false, n: false, d: false },
        x: 0, y: 0, z: 0, a: 0,
        pitch: 0, driftA: 0, v: 0,
        wheelSpin: 0,
        idx: 0, prog: 0,
        curLap: 1, lapStart: 0, bestLap: Infinity,
        done: 0, dnf: false, boost: 100,
        damage: 0, wreckTimer: 0, recoverShieldTimer: 0, lastSmokeAt: 0,
        gear: 'D', displayGear: '1', rpm: 900, ebrake: false,
        hudKmh: 0, hudRpm: 900, hudNitro: 100, hudHull: 100,
        powerup: null, surgeTimer: 0, shieldTimer: 0,
        hornTimer: 0, inPit: false,
        lefty: Boolean(p.gameData?.lefty),
        _lastTelKey: '', _lastTelAt: 0
      };
      this._placeCar(car, idx);
      this.cars.push(car);
    });
  }

  _placeCar(c, i) {
    if (!this.track) return;
    const { N, PT, TAN, NOR } = this.track;
    const k = (N - 8 - (i >> 1) * 9 + N) % N;
    const o = i % 2 ? 5.5 : -5.5;
    Object.assign(c, {
      x: PT[k].x + NOR[k].x * o,
      y: PT[k].y,
      z: PT[k].z + NOR[k].z * o,
      a: Math.atan2(TAN[k].x, TAN[k].z),
      pitch: 0,
      driftA: 0,
      v: 0,
      wheelSpin: 0,
      idx: k,
      prog: k - N,
      curLap: 1,
      lapStart: 0,
      bestLap: Infinity,
      done: 0,
      dnf: false,
      boost: 100,
      damage: 0,
      wreckTimer: 0,
      recoverShieldTimer: 0,
      lastSmokeAt: 0,
      hornTimer: 0,
      inPit: false,
      fresh: 1,
      inp: { s: 0, g: false, b: false, n: false, d: false }
    });
  }

  start() {
    super.start();
    this.cars.forEach((c, i) => this._placeCar(c, i));
    this.state = 'count';
    this.finishAt = 0;
    this.countStep = 4;
    this.t0 = performance.now();
    this.ctx.broadcast({ type: 'game_state', gameId: this.manifest.id, state: 'count' });
  }

  pause() {
    super.pause();
    this._pauseAt = performance.now();
    if (this.turboAudio) this.turboAudio.updateEngine(0, false, false);
  }

  resume() {
    super.resume();
    if (this._pauseAt) {
      const d = performance.now() - this._pauseAt;
      this.t0 += d;
      if (this.finishAt) this.finishAt += d;
      this.cars.forEach(c => { if (c.lapStart) c.lapStart += d; });
      this._pauseAt = 0;
    }
  }

  handleConfig(playerId, config) {
    const c = this.cars.find(x => x.id === playerId);
    if (!c || !config || typeof config !== 'object') return;
    if ('lefty' in config) c.lefty = Boolean(config.lefty);
  }

  handleInput(playerId, input) {
    const c = this.cars.find(x => x.id === playerId);
    if (!c || !input) return;
    if (input.gear && ['P', 'R', 'N', 'D', '1', '2', '3', '4', '5', '6'].includes(String(input.gear))) {
      c.gear = String(input.gear);
    }
    const inp = c.inp || (c.inp = { s: 0, g: false, b: false, n: false, d: false, eb: false });
    inp.s = Math.max(-1, Math.min(1, Number(input.s) || 0));
    inp.g = Boolean(input.g);
    inp.b = Boolean(input.b);
    inp.n = Boolean(input.n);
    inp.d = Boolean(input.d);
    inp.eb = Boolean(input.eb);
  }

  _buildPerkMesh(kind) {
    const { THREE } = this.ctx;
    const grp = new THREE.Group();
    const canExtrude = typeof THREE.Shape === 'function' && typeof THREE.ExtrudeGeometry === 'function';

    const makeShieldGeo = () => {
      const sh = new THREE.Shape();
      sh.moveTo(0, 1.35);
      sh.lineTo(1.05, 0.92);
      sh.lineTo(0.95, -0.15);
      if (typeof sh.quadraticCurveTo === 'function') {
        sh.quadraticCurveTo(0.75, -0.95, 0, -1.4);
        sh.quadraticCurveTo(-0.75, -0.95, -0.95, -0.15);
      } else {
        sh.lineTo(0, -1.4);
        sh.lineTo(-0.95, -0.15);
      }
      sh.lineTo(-1.05, 0.92);
      sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.32, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.06, bevelSegments: 2 });
      geo.translate?.(0, 0, -0.16);
      return geo;
    };

    const addHaloRing = (color, rIn = 1.65, rOut = 1.98) => {
      if (!THREE.RingGeometry) return;
      const ring = new THREE.Mesh(
        new THREE.RingGeometry(rIn, rOut, 24),
        new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.65, side: THREE.DoubleSide })
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.set(0, -1.52, 0);
      grp.add(ring);
    };

    if (kind === 'repair') {
      // Recovery: 3D Emerald Shield + raised glowing White "+" Cross on BOTH sides!
      if (canExtrude) {
        const shieldMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x22c55e, emissiveIntensity: 0.65, roughness: 0.22, metalness: 0.35 });
        grp.add(new THREE.Mesh(makeShieldGeo(), shieldMat));
        const rimMat = new THREE.MeshStandardMaterial({ color: 0x86efac, emissive: 0x4ade80, emissiveIntensity: 0.5, roughness: 0.18, metalness: 0.7 });
        const crossMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xe2fce8, emissiveIntensity: 0.9, roughness: 0.15 });
        for (const zSide of [-0.26, 0.26]) {
          const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.38, 1.18, 0.14), crossMat);
          vBar.position.set(0, 0.06, zSide);
          const hBar = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.38, 0.14), crossMat);
          hBar.position.set(0, 0.06, zSide);
          grp.add(vBar, hBar);
        }
        grp.add(new THREE.Mesh(new THREE.TorusGeometry(1.42, 0.07, 8, 24), rimMat));
      } else {
        const mat = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 0.7, roughness: 0.25 });
        grp.add(new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.58, 0.58), mat), new THREE.Mesh(new THREE.BoxGeometry(0.58, 2.1, 0.58), mat));
      }
      addHaloRing(0x4ade80);
    } else if (kind === 'shield') {
      if (canExtrude) {
        const mat = new THREE.MeshStandardMaterial({ color: 0x06b6d4, emissive: 0x22d3ee, emissiveIntensity: 0.75, roughness: 0.16, metalness: 0.55 });
        grp.add(new THREE.Mesh(makeShieldGeo(), mat));
        const innerMat = new THREE.MeshStandardMaterial({ color: 0xe0f2fe, emissive: 0x67e8f9, emissiveIntensity: 0.85, roughness: 0.1 });
        for (const zSide of [-0.26, 0.26]) {
          const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), innerMat);
          core.position.set(0, 0.08, zSide);
          grp.add(core);
        }
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.48, 0.08, 8, 24), innerMat);
        ring.rotation.x = Math.PI / 2.2;
        grp.add(ring);
      } else {
        grp.add(new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), new THREE.MeshStandardMaterial({ color: 0x22d3ee, emissive: 0x22d3ee, emissiveIntensity: 0.55 })));
      }
      addHaloRing(0x22d3ee);
    } else if (kind === 'turbo') {
      if (canExtrude) {
        const sh = new THREE.Shape();
        sh.moveTo(0.28, 1.45);
        sh.lineTo(-0.78, 0.08);
        sh.lineTo(-0.08, 0.08);
        sh.lineTo(-0.34, -1.45);
        sh.lineTo(0.84, 0.18);
        sh.lineTo(0.12, 0.18);
        sh.closePath();
        const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.36, bevelEnabled: true, bevelThickness: 0.09, bevelSize: 0.06, bevelSegments: 2 });
        geo.translate?.(0, 0, -0.18);
        const boltMat = new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xfacc15, emissiveIntensity: 0.9, roughness: 0.18, metalness: 0.45 });
        grp.add(new THREE.Mesh(geo, boltMat));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.075, 8, 24), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
        ring.rotation.x = Math.PI / 3;
        grp.add(ring);
      } else {
        grp.add(new THREE.Mesh(new THREE.OctahedronGeometry(1.3, 0), new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xf97316, emissiveIntensity: 0.55 })));
      }
      addHaloRing(0xf97316);
    } else {
      const coreMat = new THREE.MeshStandardMaterial({ color: 0xa855f7, emissive: 0xc084fc, emissiveIntensity: 0.95, roughness: 0.15, metalness: 0.6 });
      grp.add(new THREE.Mesh(THREE.SphereGeometry ? new THREE.SphereGeometry(0.72, 16, 12) : new THREE.OctahedronGeometry(0.9, 0), coreMat));
      const arcMat = new THREE.MeshBasicMaterial({ color: 0xe879f9 });
      const r1 = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.09, 8, 24), arcMat);
      r1.rotation.x = Math.PI / 3;
      const r2 = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.09, 8, 24), arcMat);
      r2.rotation.x = -Math.PI / 3;
      r2.rotation.z = Math.PI / 3;
      grp.add(r1, r2);
      addHaloRing(0xc084fc);
    }
    return grp;
  }

  _buildTrackPickups() {
    this.pickups = [];
    if (!this.track || !this.mapGroup || !this.ctx?.THREE) return;
    const { N, PT, NOR, HW } = this.track;
    const pool = ['turbo', 'shield', 'shock'];
    const count = 6;
    for (let i = 0; i < count; i++) {
      const idx = Math.floor((N * (i + 0.5)) / count) % N;
      const laneOff = ((i % 3) - 1) * Math.min(6, HW * 0.45);
      const x = PT[idx].x + NOR[idx].x * laneOff;
      const y = PT[idx].y + 2.05;
      const z = PT[idx].z + NOR[idx].z * laneOff;
      const kind = pool[i % pool.length];
      const mesh = this._buildPerkMesh(kind);
      mesh.position.set(x, y, z);
      this.mapGroup.add(mesh);
      this.pickups.push({ x, y, z, kind, respawn: 0, mesh });
    }
  }

  _buildRepairPickups() {
    this.repairPickups = [];
    if (!this.track || !this.mapGroup || !this.ctx?.THREE) return;
    const { N, PT, NOR, HW } = this.track;
    const count = 3;
    for (let i = 0; i < count; i++) {
      const idx = Math.floor((N * (i + 0.2)) / count) % N;
      const laneOff = ((i % 2) ? 1 : -1) * Math.min(5.5, HW * 0.42);
      const x = PT[idx].x + NOR[idx].x * laneOff;
      const y = PT[idx].y + 2.05;
      const z = PT[idx].z + NOR[idx].z * laneOff;
      const grp = this._buildPerkMesh('repair');
      grp.position.set(x, y, z);
      this.mapGroup.add(grp);
      this.repairPickups.push({ x, y, z, respawn: 0, mesh: grp });
    }
  }

  _applyDamage(c, amount) {
    if (!c || amount <= 0 || this.state !== 'race') return false;
    if (c.shieldTimer > 0 || c.recoverShieldTimer > 0 || c.wreckTimer > 0 || c.done || c.dnf) return false;
    c.damage = Math.min(100, c.damage + amount);
    if (c.damage >= 100) {
      c.wreckTimer = 1.6;
      c.v = 0;
      c.driftA = 0;
      if (this.turboAudio) this.turboAudio.playCrash(1.6);
      this.ctx.sendToPlayer(c.id, { type: 'game_fx', fx: 'wreck' });
    }
    return true;
  }

  _syncDamageVisuals(c, now) {
    if (!c.mesh) return;
    const dmgRatio = Math.max(0, Math.min(1, (c.damage || 0) / 100));
    if (c.mesh.scratchGroup) {
      c.mesh.scratchGroup.visible = c.damage >= 28;
    }
    if (Array.isArray(c.mesh.paintMats)) {
      const darkFactor = 1 - dmgRatio * 0.36;
      for (const pm of c.mesh.paintMats) {
        if (pm.mat?.color && pm.baseColor) {
          pm.mat.color.copy(pm.baseColor).multiplyScalar(darkFactor);
        }
      }
    }
    // Flash car gently during recovery shield
    if (c.recoverShieldTimer > 0) {
      c.mesh.b.visible = Math.floor(now / 110) % 2 === 0;
    } else {
      c.mesh.b.visible = true;
    }
    // Emit GPU pooled engine smoke / fire embers above 50% damage (replaces boxy smoke)
    if (c.damage >= 50 && now - (c.lastSmokeAt || 0) > (c.damage >= 80 ? 75 : 155)) {
      c.lastSmokeAt = now;
      const sx = c.x + Math.sin(c.a) * 1.4;
      const sz = c.z + Math.cos(c.a) * 1.4;
      if (this.particles?.enabled) {
        this.particles.emitDamageSmoke(sx, c.y, sz, c.damage >= 80);
      } else if (this.scene && this.ctx?.THREE) {
        const { THREE } = this.ctx;
        const col = c.damage >= 80 ? 0x334155 : 0x94a3b8;
        const puff = new THREE.Mesh(
          new THREE.BoxGeometry(0.9, 0.9, 0.9),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6 })
        );
        puff.position.set(sx, c.y + 1.85, sz);
        this.scene.add(puff);
        this.smokeParticles.push({ mesh: puff, life: 0.9, maxLife: 0.9 });
        if (this.smokeParticles.length > 36) {
          const old = this.smokeParticles.shift();
          this.scene.remove(old.mesh);
          old.mesh.geometry?.dispose?.();
          old.mesh.material?.dispose?.();
        }
      }
    }
  }

  _recoverCarAtCheckpoint(c) {
    if (!this.track) return;
    const { PT, TAN } = this.track;
    const k = ((c.idx | 0) + PT.length) % PT.length;
    c.x = PT[k].x;
    c.y = PT[k].y;
    c.z = PT[k].z;
    c.a = Math.atan2(TAN[k].x, TAN[k].z);
    c.pitch = 0;
    c.driftA = 0;
    c.v = 0;
    c.damage = 0;
    c.wreckTimer = 0;
    c.recoverShieldTimer = 2.8;
    if (c.mesh?.scratchGroup) c.mesh.scratchGroup.visible = false;
  }

  _usePowerup(c) {
    if (!c || !c.powerup || this.state !== 'race') return;
    const pwr = c.powerup;
    c.powerup = null;
    if (pwr === 'turbo') {
      c.boost = Math.min(100, c.boost + 45);
      c.surgeTimer = 1.8;
    } else if (pwr === 'shield') {
      c.shieldTimer = 4.5;
    } else if (pwr === 'shock') {
      c.hornTimer = 0.6;
      for (const o of this.cars) {
        if (o === c || o.shieldTimer > 0) continue;
        const dx = o.x - c.x;
        const dz = o.z - c.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 0 && dist < 24) {
          o.v *= 0.65;
          o.x += (dx / dist) * 3.5;
          o.z += (dz / dist) * 3.5;
        }
      }
    }
    if (this.turboAudio) this.turboAudio.playBeep(true);
    this.ctx.sendToPlayer(c.id, { type: 'game_fx', fx: 'powerup', powerup: pwr });
  }

  handleAction(playerId, action) {
    const c = this.cars.find(x => x.id === playerId);
    if (!c || !action) return;
    if (action.type === 'cam') c.fpv = !c.fpv;
    if (action.type === 'horn') {
      c.hornTimer = 0.45;
      if (this.turboAudio) this.turboAudio.playHorn();
    }
    if (action.type === 'gear' && ['P', 'R', 'N', 'D', '1', '2', '3', '4', '5', '6'].includes(String(action.gear))) {
      c.gear = String(action.gear);
    }
    if (action.type === 'powerup') {
      this._usePowerup(c);
    }
  }

  handleKeyDown(e) {
    this.keys[e.code] = 1;
    if (e.repeat) return;
    const kbCar = this.cars.find(c => c.isKeyboard) || this.cars[0];
    if (!kbCar) return;
    if (e.code === 'KeyC') kbCar.fpv = !kbCar.fpv;
    if (e.code === 'KeyQ') this._usePowerup(kbCar);
    if (e.code === 'KeyH') {
      kbCar.hornTimer = 0.45;
      if (this.turboAudio) this.turboAudio.playHorn();
    }
  }

  handleKeyUp(e) {
    this.keys[e.code] = 0;
  }

  resize(w, h) {
    this.width = w;
    this.height = h;
    if (this.gradePass && this.ctx?.renderer) {
      const R = this.ctx.renderer;
      const sz = R.getDrawingBufferSize ? R.getDrawingBufferSize(new this.ctx.THREE.Vector2()) : { x: w, y: h };
      this.gradePass.resize(sz.x || w, sz.y || h);
    }
  }

  _better(a, b) {
    if (a.done && b.done) return a.done < b.done;
    if (a.done) return true;
    if (b.done) return false;
    if (a.dnf !== b.dnf) return !a.dnf;
    return a.prog > b.prog;
  }

  _trackHeightAndSlope(x, z, bi) {
    const { PT, TAN } = this.track;
    const dx = x - PT[bi].x;
    const dz = z - PT[bi].z;
    const proj = dx * TAN[bi].x + dz * TAN[bi].z;
    return { y: PT[bi].y + proj * TAN[bi].y, tan: TAN[bi] };
  }

  update(dt) {
    if (!this.track || this.state === 'over') return;
    const now = performance.now();

    if (this.state === 'count') {
      const rem = Math.ceil(3 - (now - this.t0) / 1000);
      if (rem < this.countStep && rem >= 1) {
        this.countStep = rem;
        this.turboAudio.playBeep(false);
      }
      if (now - this.t0 >= 3000) {
        this.state = 'race';
        this.t0 = now;
        this.cars.forEach(c => { c.lapStart = now; });
        this.turboAudio.playBeep(true);
        this.ctx.broadcast({ type: 'game_state', gameId: this.manifest.id, state: 'race' });
      }
    }

    const { N, HW, PT, NOR } = this.track;
    const mapId = this.settings.mapId;
    const laps = this.settings.laps;
    let maxEngineRatio = 0;
    let anyNitro = false;

    for (const c of this.cars) {
      if (c.hornTimer > 0) c.hornTimer = Math.max(0, c.hornTimer - dt);
      if (c.surgeTimer > 0) c.surgeTimer = Math.max(0, c.surgeTimer - dt);
      if (c.shieldTimer > 0) c.shieldTimer = Math.max(0, c.shieldTimer - dt);
      if (c.recoverShieldTimer > 0) c.recoverShieldTimer = Math.max(0, c.recoverShieldTimer - dt);

      if (c.wreckTimer > 0) {
        c.wreckTimer = Math.max(0, c.wreckTimer - dt);
        c.v *= Math.pow(0.05, dt);
        const kW = 1 - Math.exp(-12 * dt);
        c.hudKmh = (c.hudKmh || 0) + (Math.abs(c.v) * 3 - (c.hudKmh || 0)) * kW;
        c.hudRpm = (c.hudRpm || 900) + (900 - (c.hudRpm || 900)) * kW;
        c.hudHull = (c.hudHull ?? 100) + (Math.max(0, 100 - (c.damage || 0)) - (c.hudHull ?? 100)) * kW;
        if (c.wreckTimer === 0) this._recoverCarAtCheckpoint(c);
        this._syncDamageVisuals(c, now);
        continue;
      }

      if (c.isKeyboard) {
        c.inp = {
          s: (this.keys.ArrowRight || this.keys.KeyD ? 1 : 0) - (this.keys.ArrowLeft || this.keys.KeyA ? 1 : 0),
          g: Boolean(this.keys.ArrowUp || this.keys.KeyW),
          b: Boolean(this.keys.ArrowDown || this.keys.KeyS),
          n: Boolean(this.keys.Space),
          d: Boolean(this.keys.ShiftLeft || this.keys.ShiftRight),
          eb: Boolean(this.keys.KeyB)
        };
      }

      const go = this.state === 'race' && !c.done && !c.dnf;
      const p = go ? c.inp : { s: 0, g: false, b: false, n: false, d: false, eb: false };
      c.ebrake = Boolean(p.eb);

      let best = 1e9;
      let bi = c.idx;
      for (let d = -35; d <= 35; d++) {
        const k = (c.idx + d + N) % N;
        const q = (PT[k].x - c.x) ** 2 + (PT[k].z - c.z) ** 2;
        if (q < best) { best = q; bi = k; }
      }
      let dIdx = bi - c.idx;
      if (dIdx > N / 2) dIdx -= N;
      if (dIdx < -N / 2) dIdx += N;
      c.prog += dIdx;
      c.idx = bi;

      const { y: groundY, tan } = this._trackHeightAndSlope(c.x, c.z, bi);
      c.y += (groundY - c.y) * Math.min(1, 22 * dt);

      const off = (c.x - PT[bi].x) * NOR[bi].x + (c.z - PT[bi].z) * NOR[bi].z;
      const inPitZone = mapId === 'speedway' && (bi >= 545 || bi <= 55);
      c.inPit = inPitZone && off > HW + 2 && off < HW + 18;

      const railLim = this.track.railLimit || (HW + 7.5);
      const leftLim = -railLim;
      const rightLim = inPitZone ? (HW + 17) : railLim;

      if (off < leftLim || off > rightLim) {
        const clamped = off < leftLim ? leftLim : rightLim;
        c.x = PT[bi].x + NOR[bi].x * clamped;
        c.z = PT[bi].z + NOR[bi].z * clamped;
        const impactSpd = Math.abs(c.v);
        if (impactSpd > 16) {
          this.turboAudio.playCrash(impactSpd / 55);
          this._applyDamage(c, Math.min(32, (impactSpd - 14) * 0.65));
          this.particles?.emitSparks(c.x, c.y, c.z, 12);
          this.ctx.sendToPlayer(c.id, { type: 'game_fx', fx: 'crash' });
        }
        c.v *= 0.9;
      }

      const phys = CARS.getPhysics(c.cfg.model);
      const dmgRatio = Math.max(0, Math.min(1, (c.damage || 0) / 100));
      const dmgSpeedMult = 1 - dmgRatio * 0.16;
      const dmgAccelMult = 1 - dmgRatio * 0.14;
      const dirSlope = (Math.sin(c.a) * tan.x + Math.cos(c.a) * tan.z) * tan.y;
      c.pitch += (Math.asin(Math.max(-0.55, Math.min(0.55, dirSlope))) - c.pitch) * Math.min(1, 14 * dt);

      const nitro = p.n && p.g && c.boost > 0 && c.gear !== 'P' && c.gear !== 'N' && c.gear !== 'R';
      const ebrake = Boolean(p.eb);
      const drifting = (p.d || ebrake) && Math.abs(c.v) > 16 && Math.abs(p.s) > 0.12;
      const boostDelta = c.inPit ? 65 : (nitro ? -phys.nitroDrain : phys.nitroGain + (drifting ? 6 : 0));
      c.boost = Math.max(0, Math.min(100, c.boost + boostDelta * dt));
      if (c.inPit && c.damage > 0) c.damage = Math.max(0, c.damage - 28 * dt);

      const gear = c.gear || 'D';
      const manualNum = ['1', '2', '3', '4', '5', '6'].includes(gear) ? parseInt(gear, 10) : 0;
      const surgeMult = c.surgeTimer > 0 ? 1.22 : 1.0;

      if (gear === 'P') {
        c.v *= Math.pow(0.05, dt);
      } else if (gear === 'R') {
        if (p.g) c.v -= phys.accel * 0.6 * dmgAccelMult * dt;
        if (p.b) c.v += 58 * dt;
      } else if (gear !== 'N') {
        const torqueMult = manualNum ? (1.18 - manualNum * 0.03) : 1.0;
        if (p.g) c.v += (nitro ? phys.nitroAccel : phys.accel) * torqueMult * surgeMult * dmgAccelMult * dt;
        if (p.b) c.v -= 64 * dt;
      }

      if (go) {
        if (!p.g && !p.b && Math.abs(c.v) < 1.5) c.v *= 0.85;
        else c.v -= dirSlope * 32 * dt;
      }

      const offroad = !c.inPit && Math.abs(off) > HW + 2;
      const dragBase = ebrake ? 0.24 : (offroad ? phys.offroadDrag : (drifting ? 0.52 : 0.62));
      c.v *= Math.pow(dragBase, dt);

      let topSpd = ((nitro ? phys.nitroSpeed : phys.maxSpeed) + (c.surgeTimer > 0 ? 10 : 0)) * dmgSpeedMult;
      if (manualNum) topSpd *= (0.32 + (manualNum / 6) * 0.68);
      c.v = Math.max(gear === 'R' ? -18 : -15, Math.min(c.v, topSpd));

      // Compute display gear & arcade RPM (900..7800)
      if (gear === 'P' || gear === 'N' || gear === 'R') {
        c.displayGear = gear;
      } else if (manualNum) {
        c.displayGear = String(manualNum);
      } else if (c.v < -1) {
        c.displayGear = 'R';
      } else {
        const ratio = Math.min(0.999, Math.abs(c.v) / Math.max(1, phys.maxSpeed));
        c.displayGear = String(Math.min(6, Math.max(1, Math.floor(ratio * 6) + 1)));
      }
      const gIdx = Math.max(1, parseInt(c.displayGear, 10) || 1);
      const gearRatio = gear === 'N' && p.g ? 0.85 : Math.min(1, (Math.abs(c.v) / Math.max(1, phys.maxSpeed)) * (6 / gIdx));
      const targetRpm = 900 + gearRatio * 6900 + (nitro ? 450 : 0);
      c.rpm += (Math.min(8000, targetRpm) - c.rpm) * Math.min(1, 10 * dt);

      // Frame-rate-independent smoothed telemetry so needles & digits never jitter or jump
      const kSpd = 1 - Math.exp(-14 * dt);
      const kRpm = 1 - Math.exp(-12 * dt);
      const rawKmh = Math.abs(c.v) * 3;
      const nextHudKmh = (c.hudKmh || 0) + (rawKmh - (c.hudKmh || 0)) * kSpd;
      c.hudKmh = nextHudKmh < 0.35 && rawKmh < 0.35 ? 0 : nextHudKmh;
      c.hudRpm = (c.hudRpm || 900) + (c.rpm - (c.hudRpm || 900)) * kRpm;
      c.hudNitro = (c.hudNitro ?? 100) + (c.boost - (c.hudNitro ?? 100)) * kSpd;
      const rawHull = Math.max(0, 100 - (c.damage || 0));
      c.hudHull = (c.hudHull ?? 100) + (rawHull - (c.hudHull ?? 100)) * kRpm;

      const turnMult = ebrake ? 1.48 : (drifting ? 1.38 : 1.0);
      const dmgWobble = c.damage > 55 ? Math.sin(now * 0.01 + c.slot) * (dmgRatio - 0.55) * 0.35 : 0;
      c.a -= (p.s + dmgWobble) * phys.turnRate * turnMult * dt * Math.min(1, Math.abs(c.v) / 18) * Math.sign(c.v);
      c.steerVis = (c.steerVis || 0) + ((p.s || 0) - (c.steerVis || 0)) * Math.min(1, 9 * dt);
      const targetDrift = drifting ? -p.s * (ebrake ? 0.42 : 0.34) : 0;
      c.driftA += (targetDrift - c.driftA) * Math.min(1, 10 * dt);

      c.x += Math.sin(c.a) * c.v * dt;
      c.z += Math.cos(c.a) * c.v * dt;
      c.wheelSpin += c.v * dt * 1.1;

      if (go) {
        maxEngineRatio = Math.max(maxEngineRatio, Math.abs(c.v) / phys.maxSpeed);
        if (nitro) anyNitro = true;
        if (this.particles?.enabled) {
          const sinA = Math.sin(c.a);
          const cosA = Math.cos(c.a);
          if (drifting) {
            this.particles.emitDriftSmoke(c.x - sinA * 2.6 - cosA * 1.35, c.y, c.z - cosA * 2.6 + sinA * 1.35, ebrake ? 1.2 : 0.85);
            this.particles.emitDriftSmoke(c.x - sinA * 2.6 + cosA * 1.35, c.y, c.z - cosA * 2.6 - sinA * 1.35, ebrake ? 1.2 : 0.85);
          }
          if (nitro) {
            this.particles.emitNitro(c.x - sinA * 3.5, c.y, c.z - cosA * 3.5, sinA, cosA);
          }
          if (offroad && Math.abs(c.v) > 12 && Math.random() < 0.55) {
            this.particles.emitOffroadSpray(c.x - sinA * 2.8, c.y, c.z - cosA * 2.8, mapId);
          }
        }
      }

      if (c.mesh) {
        c.mesh.f.visible = Boolean(nitro);
        if (nitro) {
          c.mesh.f.scale.setScalar(0.85 + Math.random() * 0.35);
        }
        c.mesh.b.rotation.z += ((p.s || 0) * (drifting ? 0.14 : 0.08) - c.mesh.b.rotation.z) * Math.min(1, 8 * dt);
        c.mesh.b.rotation.y = c.driftA;

        // Wheel spin & front wheel steering
        for (const w of c.mesh.wheels) {
          w.spinGroup.rotation.x = c.wheelSpin * (w.spinDir || 1);
          if (w.isFront) {
            w.pivot.rotation.y = -(p.s || 0) * 0.36;
          }
        }
        if (c.mesh.steeringWheel) {
          c.mesh.steeringWheel.rotation.z = -(p.s || 0) * 0.45;
        }
        // Brake light intensity + bloom-like glow sprites (respect per-lamp GLB baseline!)
        for (const tl of c.mesh.tailLights) {
          if (tl.material && 'emissiveIntensity' in tl.material) {
            tl.material.emissiveIntensity = p.b ? (tl.brakeEmissive ?? 3.0) : (tl.baseEmissive ?? 1.25);
          }
        }
        if (c.mesh.tailGlows) {
          for (const sp of c.mesh.tailGlows) {
            if (sp.material) sp.material.opacity = p.b ? 0.92 : 0.42 + Math.sin(now * 0.006 + c.slot) * 0.05;
          }
        }
        if (c.mesh.headGlows) {
          for (const sp of c.mesh.headGlows) {
            if (sp.material) sp.material.opacity = nitro ? 0.9 : 0.56;
          }
        }
        if (c.mesh.underglow) {
          c.mesh.underglow.material.opacity = 0.8 + Math.sin(now * 0.005 + c.slot) * 0.14;
        }

        if (c.mesh.marker) {
          const baseY = c.mesh.g.userData.markerBaseY || 5.2;
          c.mesh.marker.rotation.y += 2.5 * dt;
          c.mesh.marker.position.y = baseY + Math.sin(now * 0.006 + c.slot) * 0.25;
        }
        if (c.mesh.hornRing) {
          c.mesh.hornRing.visible = c.hornTimer > 0;
          const sc = 1 + (0.45 - c.hornTimer) * 5;
          c.mesh.hornRing.scale.set(sc, sc, 1);
        }
      }
      this._syncDamageVisuals(c, now);

      if (go) {
        const lapNow = Math.floor(c.prog / N) + 1;
        if (lapNow > c.curLap) {
          const lapTime = (now - c.lapStart) / 1000;
          if (lapTime > 2 && lapTime < c.bestLap) c.bestLap = lapTime;
          c.lapStart = now;
          c.curLap = lapNow;
        }
        if (c.prog >= laps * N) {
          const finalLap = (now - c.lapStart) / 1000;
          if (finalLap > 2 && finalLap < c.bestLap) c.bestLap = finalLap;
          c.done = (now - this.t0) / 1000;
          if (!this.finishAt) this.finishAt = now;
          this.turboAudio.playFinish();
          this.ctx.sendToPlayer(c.id, { type: 'game_fx', fx: 'finish' });
        }
      }
    }

    this.turboAudio.updateEngine(maxEngineRatio, anyNitro, this.state === 'race');

    // Track Power-up Pickups (1 slot per car; collecting replaces current)
    for (const pk of this.pickups) {
      if (pk.respawn > 0) {
        pk.respawn = Math.max(0, pk.respawn - dt);
        if (pk.mesh) pk.mesh.visible = pk.respawn <= 0;
        continue;
      }
      if (pk.mesh) {
        pk.mesh.rotation.y += 2.2 * dt;
        pk.mesh.position.y = pk.y + Math.sin(now * 0.005 + pk.x) * 0.35;
      }
      if (this.state !== 'race') continue;
      for (const c of this.cars) {
        if (c.done || c.dnf) continue;
        if (Math.hypot(c.x - pk.x, c.z - pk.z) < 7.0) {
          c.powerup = pk.kind;
          pk.respawn = 6.0;
          if (pk.mesh) pk.mesh.visible = false;
          if (this.turboAudio) this.turboAudio.playBeep(false);
          break;
        }
      }
    }

    // Separate Repair Pickups (restores 50% hull health without replacing 1-slot power-up)
    for (const rp of this.repairPickups) {
      if (rp.respawn > 0) {
        rp.respawn = Math.max(0, rp.respawn - dt);
        if (rp.mesh) rp.mesh.visible = rp.respawn <= 0;
        continue;
      }
      if (rp.mesh) {
        rp.mesh.rotation.y -= 2.0 * dt;
        rp.mesh.position.y = rp.y + Math.sin(now * 0.005 + rp.z) * 0.32;
      }
      if (this.state !== 'race') continue;
      for (const c of this.cars) {
        if (c.done || c.dnf || c.wreckTimer > 0 || c.damage <= 0) continue;
        if (Math.hypot(c.x - rp.x, c.z - rp.z) < 7.2) {
          c.damage = Math.max(0, c.damage - 50);
          rp.respawn = 8.0;
          if (rp.mesh) rp.mesh.visible = false;
          if (this.turboAudio) this.turboAudio.playBeep(true);
          this.ctx.sendToPlayer(c.id, { type: 'game_fx', fx: 'repair' });
          break;
        }
      }
    }

    // Smoke particles drift upward and fade
    for (let i = this.smokeParticles.length - 1; i >= 0; i--) {
      const sp = this.smokeParticles[i];
      sp.life -= dt;
      sp.mesh.position.y += 3.8 * dt;
      sp.mesh.scale.setScalar(1 + (1 - sp.life / sp.maxLife) * 1.4);
      if (sp.mesh.material) sp.mesh.material.opacity = Math.max(0, (sp.life / sp.maxLife) * 0.6);
      if (sp.life <= 0) {
        this.scene?.remove?.(sp.mesh);
        sp.mesh.geometry?.dispose?.();
        sp.mesh.material?.dispose?.();
        this.smokeParticles.splice(i, 1);
      }
    }

    // Car-to-car collisions
    for (let i = 0; i < this.cars.length; i++) {
      for (let j = i + 1; j < this.cars.length; j++) {
        const a = this.cars[i];
        const b = this.cars[j];
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        if (d > 0 && d < 5.4) {
          const k = (5.4 - d) / 2 / d;
          a.x -= dx * k; a.z -= dz * k;
          b.x += dx * k; b.z += dz * k;
          const relV = Math.abs(a.v - b.v);
          if (relV > 12 && this.state === 'race') {
            const hitDmg = Math.min(26, (relV - 10) * 0.55);
            this._applyDamage(a, hitDmg);
            this._applyDamage(b, hitDmg);
            this.particles?.emitSparks((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, 16);
            this.turboAudio.playCrash(Math.min(1.5, relV / 50));
            this.ctx.sendToPlayer(a.id, { type: 'game_fx', fx: 'crash' });
            this.ctx.sendToPlayer(b.id, { type: 'game_fx', fx: 'crash' });
          }
        }
      }
    }

    if (this.particles?.enabled) {
      const pScale = QUALITY_PRESETS[this.quality || 'high']?.particleScale || 1.0;
      const focus = this.cars[0];
      if (focus) this.particles.updateAmbient(dt, focus.x, focus.y, focus.z, mapId, pScale);
      this.particles.update(dt);
    }

    if (this.state === 'race' && this.finishAt && now - this.finishAt >= FINISH_WAIT) {
      for (const c of this.cars) {
        if (!c.done) c.dnf = true;
      }
      this._concludeRace();
      return;
    }

    if (this.state === 'race' && this.cars.length > 0 && this.cars.every(c => c.done || c.dnf)) {
      this._concludeRace();
      return;
    }

    // ~30 Hz dirty-checked, backpressure-safe telemetry so steering stays instant
    if (now - this.lastTel >= 33) {
      this.lastTel = now;
      const total = this.cars.length;
      for (const c of this.cars) {
        const rank = 1 + this.cars.filter(o => o !== c && this._better(o, c)).length;
        const spdVal = Math.round(Number.isFinite(c.hudKmh) ? c.hudKmh : Math.abs(c.v) * 3);
        const rpmVal = Math.round(Number.isFinite(c.hudRpm) ? c.hudRpm : c.rpm);
        const nitroVal = Math.round(Number.isFinite(c.hudNitro) ? c.hudNitro : c.boost);
        const dmgVal = Math.round(c.damage || 0);
        const lapVal = Math.min(laps, Math.max(1, c.curLap));
        const wrecked = c.wreckTimer > 0;
        const shielded = c.shieldTimer > 0 || c.recoverShieldTimer > 0;
        const telKey = `${spdVal}|${Math.round(rpmVal / 25)}|${c.gear}|${c.displayGear}|${c.ebrake ? 1 : 0}|${c.powerup || ''}|${rank}|${lapVal}|${nitroVal}|${dmgVal}|${wrecked ? 1 : 0}|${shielded ? 1 : 0}|${this.state}`;
        if (telKey === c._lastTelKey && now - (c._lastTelAt || 0) < 250) continue;
        c._lastTelKey = telKey;
        c._lastTelAt = now;
        this.ctx.sendToPlayer(c.id, {
          type: 'game_tel',
          tel: {
            spd: spdVal,
            rpm: rpmVal,
            gear: c.gear,
            displayGear: c.displayGear,
            ebrake: c.ebrake,
            powerup: c.powerup,
            rank,
            total,
            lap: lapVal,
            laps,
            nitro: nitroVal,
            damage: dmgVal,
            wrecked,
            shielded,
            state: this.state
          }
        }, true);
      }
    }
  }

  _concludeRace() {
    this.state = 'over';
    this.turboAudio.updateEngine(0, false, false);
    const ranked = [...this.cars].sort((a, b) => (this._better(a, b) ? -1 : 1));
    const results = ranked.map((c, idx) => ({
      rank: idx + 1,
      playerId: c.id,
      name: c.name,
      color: c.color,
      detail: `${CARS.getModel(c.cfg.model).name} • Best ${Number.isFinite(c.bestLap) ? fmtTime(c.bestLap) : '--.-'}`,
      score: c.done ? fmtTime(c.done) : 'DNF'
    }));
    this.finish(results);
  }

  _views(n) {
    const W = Math.max(1, this.width);
    const H = Math.max(1, this.height);
    if (n <= 1) return [[0, 0, W, H]];
    const grid = (cols, rows) => {
      const out = [];
      for (let r = 0; r < rows; r++) {
        const y0 = Math.round((r * H) / rows);
        const y1 = Math.round(((r + 1) * H) / rows);
        for (let c = 0; c < cols; c++) {
          const x0 = Math.round((c * W) / cols);
          const x1 = Math.round(((c + 1) * W) / cols);
          out.push([x0, y0, x1 - x0, y1 - y0]);
        }
      }
      return out;
    };
    const portrait = W < H;
    if (n === 2) return W >= H * 1.15 ? grid(2, 1) : grid(1, 2);
    if (n === 3) return W < H * 0.9 ? grid(1, 3) : grid(2, 2);
    if (n === 4) return grid(2, 2);
    if (n <= 6) return portrait ? grid(2, 3) : grid(3, 2);
    return portrait ? grid(2, 4) : grid(4, 2);
  }

  _txt(g, s, x, y, z, col = '#fff', al = 'center', heading = false) {
    // Racing HUD uses Rajdhani (secondary); headings/countdown use Play (primary).
    g.font = heading
      ? `700 ${Math.round(z)}px "Play", "Segoe UI", system-ui, sans-serif`
      : `700 ${Math.round(z)}px "Rajdhani", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = al;
    g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(2,6,18,0.78)';
    g.fillText(s, x + Math.max(1, z * 0.045), y + Math.max(1.5, z * 0.06));
    g.fillStyle = col;
    g.fillText(s, x, y);
  }

  _hero(g, s, x, y, z, col = '#fff') {
    // Big display text with layered 2D shadow for countdown / GO! / results.
    g.font = `700 ${Math.round(z)}px "Play", "Segoe UI", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(2,6,18,0.32)';
    g.fillText(s, x + z * 0.075, y + z * 0.11);
    g.fillStyle = 'rgba(2,6,18,0.55)';
    g.fillText(s, x + z * 0.04, y + z * 0.06);
    g.fillStyle = col;
    g.fillText(s, x, y);
  }

  _rgba(hex, a) {
    const s = String(hex || '').trim();
    let m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) {
      const n = parseInt(m[1], 16);
      return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
    }
    m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) {
      const r = parseInt(m[1][0] + m[1][0], 16);
      const gg = parseInt(m[1][1] + m[1][1], 16);
      const b = parseInt(m[1][2] + m[1][2], 16);
      return `rgba(${r},${gg},${b},${a})`;
    }
    return `rgba(56,189,248,${a})`;
  }

  _ink(hex) {
    // Dark ink on bright paints, white ink on dark paints.
    const m = /^#([0-9a-f]{6})$/i.exec(String(hex || ''));
    const n = m ? parseInt(m[1], 16) : 0x38bdf8;
    const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
    return lum > 0.6 ? '#061020' : '#ffffff';
  }

  _rr(g, x, y, w, h, r) {
    const rr = Math.max(0, Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2));
    g.beginPath();
    if (typeof g.roundRect === 'function') { g.roundRect(x, y, w, h, rr); return; }
    g.moveTo(x + rr, y);
    g.lineTo(x + w - rr, y); g.arcTo(x + w, y, x + w, y + rr, rr);
    g.lineTo(x + w, y + h - rr); g.arcTo(x + w, y + h, x + w - rr, y + h, rr);
    g.lineTo(x + rr, y + h); g.arcTo(x, y + h, x, y + h - rr, rr);
    g.lineTo(x, y + rr); g.arcTo(x, y, x + rr, y, rr);
    g.closePath();
  }

  _fit(g, s, maxW) {
    let out = String(s ?? '');
    if (g.measureText(out).width <= maxW) return out;
    while (out.length > 1 && g.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    return out + '…';
  }

  _glass(g, x, y, w, h, r, accent = null) {
    // Clean, flat modern motorsport broadcast surface — NO drop shadows, NO double strokes!
    const rr = Math.max(0, Math.min(r, w / 2, h / 2));
    g.fillStyle = 'rgba(9,13,24,0.84)';
    this._rr(g, x, y, w, h, rr);
    g.fill();
    // Single ultra-thin 1px hairline border (only soft subtle accent tint if passed)
    g.strokeStyle = accent ? this._rgba(accent, 0.28) : 'rgba(255,255,255,0.10)';
    g.lineWidth = 1;
    this._rr(g, x + 0.5, y + 0.5, w - 1, h - 1, rr);
    g.stroke();
  }

  _chip(g, x, y, w, h, fill, stroke, r = null) {
    const rr = r == null ? h / 2 : r;
    this._rr(g, x, y, w, h, rr);
    g.fillStyle = fill; g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = Math.max(1, h * 0.065); g.stroke(); }
  }

  _bar(g, x, y, w, h, pct, c1, c2, glow = false) {
    const p = Math.max(0, Math.min(1, pct));
    const rr = h / 2;
    // groove
    this._rr(g, x, y, w, h, rr);
    g.fillStyle = 'rgba(2,6,16,0.72)'; g.fill();
    this._rr(g, x + 1.5, y + 1.5, Math.max(0, w - 3), h - 3, Math.max(0, rr - 1.5));
    g.fillStyle = 'rgba(255,255,255,0.07)'; g.fill();
    if (p > 0.001) {
      const fw = Math.min(w, Math.max(h, w * p));
      if (glow) {
        this._rr(g, x - h * 0.15, y - h * 0.15, fw + h * 0.3, h * 1.3, rr * 1.3);
        g.fillStyle = this._rgba(c2, 0.22); g.fill();
      }
      const grad = g.createLinearGradient(x, y, x + w, y);
      grad.addColorStop(0, c1); grad.addColorStop(1, c2);
      this._rr(g, x, y, fw, h, rr);
      g.fillStyle = grad; g.fill();
      // glass highlight strip on top of the fill
      this._rr(g, x + Math.max(1, h * 0.12), y + h * 0.14, Math.max(0, fw - h * 0.24), h * 0.30, h * 0.15);
      g.fillStyle = 'rgba(255,255,255,0.30)'; g.fill();
    }
    // groove rim
    g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1;
    this._rr(g, x + 0.5, y + 0.5, w - 1, h - 1, rr); g.stroke();
  }

  _minimap(g, x, y, s, me) {
    if (!this.track) return;
    const r = Math.min(12, s * 0.16);
    // Clean flat dark translucent map card — NO drop shadow, NO heavy borders!
    g.fillStyle = 'rgba(9,13,24,0.84)';
    this._rr(g, x, y, s, s, r); g.fill();

    g.save();
    this._rr(g, x, y, s, s, r); g.clip();

    const m = p => [
      x + s / 2 + ((p.x - this.track.cx) * s) / this.track.span,
      y + s / 2 + ((p.z - this.track.cz) * s) / this.track.span
    ];
    const trace = () => {
      g.beginPath();
      this.track.PT.forEach((p, idx) => (idx === 0 ? g.moveTo(...m(p)) : g.lineTo(...m(p))));
      g.closePath();
    };
    g.lineJoin = 'round';
    trace();
    g.strokeStyle = 'rgba(148,163,184,0.32)';
    g.lineWidth = Math.max(4, s / 13);
    g.stroke();
    trace();
    g.strokeStyle = '#f8fafc';
    g.lineWidth = Math.max(1.6, s / 36);
    g.stroke();

    // start/finish marker
    const f = m(this.track.PT[0]);
    g.fillStyle = '#facc15';
    this._rr(g, f[0] - 2.5, f[1] - s / 13, 5, s / 6.5, 2); g.fill();

    for (const c of this.cars) {
      const q = m(c);
      const isMe = c === me;
      const sharedMode = me === null;
      const z = s * (isMe ? 0.068 : sharedMode ? 0.072 : 0.044);
      g.fillStyle = c.color || '#38bdf8';
      g.beginPath(); g.arc(q[0], q[1], z, 0, Math.PI * 2); g.fill();
      if (sharedMode || isMe) {
        const nf = Math.max(8, Math.round(z * 1.35));
        g.font = `700 ${nf}px "Play", system-ui, sans-serif`;
        g.textAlign = 'center';
        g.fillStyle = this._ink(c.color);
        g.fillText(String((c.slot | 0) + 1), q[0], q[1] + nf * 0.36);
      }
    }
    g.restore();

    // Single whisper-thin hairline frame (no double border, no shadow)
    g.strokeStyle = 'rgba(255,255,255,0.12)';
    g.lineWidth = 1;
    this._rr(g, x + 0.5, y + 0.5, s - 1, s - 1, r); g.stroke();
  }

  _cockpit(g, c, [x, y, w, h]) {
    // Separate FPV cockpit: windshield frame, rear-view mirror, sculpted carbon dash,
    // steering wheel WITH gloved driver hands on the user's controller side, and the
    // dedicated FPV telemetry dashboard on the opposite side (zero overlapping dashes!).
    const accent = c.color || '#38bdf8';
    const cx = x + w / 2;
    const wheelOnRight = Boolean(c.lefty);
    const wheelCx = x + w * (wheelOnRight ? 0.73 : 0.27);
    const dashCx = x + w * (wheelOnRight ? 0.27 : 0.73);
    const halfW = w * 0.46;
    const R = Math.max(22, Math.min(halfW * 0.24, h * 0.19, 132)); // steering wheel radius
    const wheelTop = y + h - R * 1.62;
    const wheelCy = wheelTop + R;
    const dashCenterY = wheelTop - R * 0.24;
    const dashSideY = wheelTop - R * 0.04;
    const rpmRaw = Number.isFinite(c.hudRpm) ? c.hudRpm : (c.rpm || 900);
    const rpmNorm = Math.max(0, Math.min(1, (rpmRaw - 900) / 7100));
    const kmhRaw = Number.isFinite(c.hudKmh) ? c.hudKmh : Math.abs(c.v) * 3;
    const nitroRaw = Number.isFinite(c.hudNitro) ? c.hudNitro : (c.boost || 0);
    const hullRaw = Number.isFinite(c.hudHull) ? c.hudHull : Math.max(0, 100 - (c.damage || 0));
    const boosting = Boolean(c.inp && c.inp.n && c.inp.g) && (c.boost || 0) > 0;

    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.textBaseline = 'alphabetic';

    // --- Windshield: roof shade + roof edge ---
    const topShade = g.createLinearGradient(0, y, 0, y + h * 0.2);
    topShade.addColorStop(0, 'rgba(2,5,12,0.86)');
    topShade.addColorStop(0.55, 'rgba(2,5,12,0.42)');
    topShade.addColorStop(1, 'rgba(2,5,12,0)');
    g.fillStyle = topShade;
    g.fillRect(x, y, w, h * 0.2);

    const roofH = Math.max(8, h * 0.045);
    const roofG = g.createLinearGradient(0, y, 0, y + roofH);
    roofG.addColorStop(0, '#0b101c'); roofG.addColorStop(1, '#1a2333');
    g.fillStyle = roofG;
    g.fillRect(x, y, w, roofH);
    g.fillStyle = 'rgba(148,197,255,0.22)';
    g.fillRect(x, y + roofH - 1.5, w, 1.5);

    // Rear-view mirror hanging from the header
    const mw = Math.min(w * 0.20, R * 1.15);
    const mh = Math.max(12, Math.min(w * 0.042, R * 0.26));
    const mx = cx - mw / 2;
    const my = y + roofH + Math.max(4, h * 0.012);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    this._rr(g, mx + 3, my + 5, mw, mh, mh * 0.34); g.fill();
    this._rr(g, mx, my, mw, mh, mh * 0.34);
    const mg = g.createLinearGradient(0, my, mw, my + mh);
    mg.addColorStop(0, '#26344d'); mg.addColorStop(0.5, '#0f1829'); mg.addColorStop(1, '#1c2740');
    g.fillStyle = mg; g.fill();
    g.save(); this._rr(g, mx, my, mw, mh, mh * 0.34); g.clip();
    g.fillStyle = 'rgba(148,197,255,0.16)';
    g.beginPath();
    g.moveTo(mx + mw * 0.10, my); g.lineTo(mx + mw * 0.34, my);
    g.lineTo(mx + mw * 0.12, my + mh); g.lineTo(mx, my + mh); g.closePath(); g.fill();
    g.restore();
    g.strokeStyle = '#060a12'; g.lineWidth = Math.max(2, mh * 0.16);
    this._rr(g, mx, my, mw, mh, mh * 0.34); g.stroke();
    g.strokeStyle = 'rgba(148,197,255,0.25)'; g.lineWidth = 1;
    this._rr(g, mx + 1.5, my + 1.5, mw - 3, mh - 3, mh * 0.28); g.stroke();

    // A-pillars framing the windshield
    const drawPillar = (side) => {
      const edge = side < 0 ? x : x + w;
      const innerTop = x + (side < 0 ? w * 0.075 : w * 0.925);
      const innerBot = x + (side < 0 ? w * 0.018 : w * 0.982);
      const botY = dashSideY + R * 0.25;
      g.beginPath();
      g.moveTo(edge, y); g.lineTo(innerTop, y); g.lineTo(innerBot, botY); g.lineTo(edge, botY + R * 0.2); g.closePath();
      const pg = g.createLinearGradient(innerTop, 0, innerBot, 0);
      pg.addColorStop(0, '#1a2436'); pg.addColorStop(0.5, '#0b111d'); pg.addColorStop(1, '#05080f');
      g.fillStyle = pg; g.fill();
      g.strokeStyle = 'rgba(148,197,255,0.22)'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(innerTop, y); g.lineTo(innerBot, botY); g.stroke();
    };
    drawPillar(-1); drawPillar(1);

    // --- Soft shadow the dash throws up onto the windshield ---
    const dashTopCurve = () => {
      g.moveTo(x, dashSideY);
      g.bezierCurveTo(x + w * 0.16, dashCenterY, x + w * 0.34, dashCenterY, cx, dashCenterY);
      g.bezierCurveTo(x + w * 0.66, dashCenterY, x + w * 0.84, dashCenterY, x + w, dashSideY);
    };
    g.save();
    g.strokeStyle = 'rgba(0,0,0,0.30)'; g.lineWidth = Math.max(6, R * 0.12);
    g.beginPath(); dashTopCurve(); g.stroke();
    g.restore();

    // --- Dashboard body with a curved top + carbon weave & accent stitch ---
    const carbonPat = this._getCarbonPattern(g);
    g.beginPath();
    dashTopCurve();
    g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.closePath();
    const dg = g.createLinearGradient(0, dashCenterY, 0, y + h);
    dg.addColorStop(0, '#1d283c');
    dg.addColorStop(0.12, '#121a2a');
    dg.addColorStop(0.36, '#080c16');
    dg.addColorStop(1, '#03050a');
    g.fillStyle = dg; g.fill();
    if (carbonPat) {
      g.save();
      g.globalAlpha = 0.28;
      g.fillStyle = carbonPat;
      g.fill();
      g.restore();
    }
    if (typeof g.setLineDash === 'function') {
      g.save();
      g.setLineDash([Math.max(3, R * 0.045), Math.max(3, R * 0.04)]);
      g.strokeStyle = this._rgba(accent, 0.5);
      g.lineWidth = Math.max(1, R * 0.015);
      g.beginPath();
      g.moveTo(x + w * 0.02, dashSideY + R * 0.055);
      g.bezierCurveTo(x + w * 0.16, dashCenterY + R * 0.045, x + w * 0.34, dashCenterY + R * 0.045, cx, dashCenterY + R * 0.045);
      g.bezierCurveTo(x + w * 0.66, dashCenterY + R * 0.045, x + w * 0.84, dashCenterY + R * 0.045, x + w * 0.98, dashSideY + R * 0.055);
      g.stroke();
      g.restore();
    }

    // Top-edge sheen + ambient accent light strip
    g.save();
    g.strokeStyle = 'rgba(186,222,255,0.42)'; g.lineWidth = Math.max(1.5, R * 0.03);
    g.beginPath(); dashTopCurve(); g.stroke();
    const drawAmbient = (yy, lw, alpha) => {
      const amb = g.createLinearGradient(x, 0, x + w, 0);
      amb.addColorStop(0, this._rgba(accent, 0));
      amb.addColorStop(0.18, this._rgba(accent, 0.85));
      amb.addColorStop(0.5, this._rgba(accent, 0.95));
      amb.addColorStop(0.82, this._rgba(accent, 0.85));
      amb.addColorStop(1, this._rgba(accent, 0));
      g.strokeStyle = amb; g.lineCap = 'round'; g.lineWidth = lw; g.globalAlpha = alpha;
      g.beginPath();
      g.moveTo(x + w * 0.03, dashSideY + R * 0.12);
      g.bezierCurveTo(x + w * 0.16, yy, x + w * 0.34, yy, cx, yy);
      g.bezierCurveTo(x + w * 0.66, yy, x + w * 0.84, yy, x + w * 0.97, dashSideY + R * 0.12);
      g.stroke();
    };
    const ambY = dashCenterY + R * 0.085;
    drawAmbient(ambY, Math.max(6, R * 0.10), 0.22);
    drawAmbient(ambY, Math.max(2, R * 0.035), 1);
    g.restore();

    // Subtle driver-side steering column shroud behind wheel
    const colW = R * 0.72;
    const colH = R * 1.15;
    this._rr(g, wheelCx - colW / 2, wheelCy - R * 0.15, colW, colH, R * 0.16);
    g.fillStyle = '#070b14'; g.fill();
    g.strokeStyle = 'rgba(148,163,184,0.18)'; g.lineWidth = 1; g.stroke();

    // Outer air vents near the left/right edges (never behind wheel or dash)
    for (const sgn of [-1, 1]) {
      const vw = R * 0.44, vh = R * 0.24;
      const vx = sgn < 0 ? x + Math.max(12, w * 0.03) : x + w - Math.max(12, w * 0.03) - vw;
      const vy = dashSideY + R * 0.22;
      if (Math.abs(vx + vw / 2 - wheelCx) < R * 1.2 || Math.abs(vx + vw / 2 - dashCx) < R * 1.4) continue;
      this._rr(g, vx, vy, vw, vh, vh * 0.4);
      g.fillStyle = '#04070e'; g.fill();
      g.strokeStyle = 'rgba(148,163,184,0.4)'; g.lineWidth = Math.max(1, R * 0.025); g.stroke();
      g.fillStyle = 'rgba(148,163,184,0.32)';
      for (let k = 0; k < 3; k++) g.fillRect(vx + vw * 0.14, vy + vh * (0.28 + k * 0.2), vw * 0.72, Math.max(1, vh * 0.07));
    }

    // --- Steering wheel WITH GLOVED HANDS (placed on user's controller steering side!) ---
    const steer = (c.steerVis || 0) * 0.82;
    const cosS = Math.cos(steer);
    const sinS = Math.sin(steer);
    const gripL = { x: wheelCx - cosS * R, y: wheelCy - sinS * R };
    const gripR = { x: wheelCx + cosS * R, y: wheelCy + sinS * R };

    // Helper: driver forearm + sleeve extending smoothly to the rotated grip
    const drawArmBehind = (grip, sideSign) => {
      const shX = wheelCx + sideSign * R * 1.08;
      const shY = y + h + R * 0.48;
      const armW = Math.max(10, R * 0.36);
      const sleeveG = g.createLinearGradient(shX, shY, grip.x, grip.y);
      sleeveG.addColorStop(0, '#090e1a');
      sleeveG.addColorStop(0.55, '#172033');
      sleeveG.addColorStop(1, '#263248');
      g.save();
      g.lineCap = 'round';
      g.strokeStyle = '#050811';
      g.lineWidth = armW + 4;
      g.beginPath(); g.moveTo(shX, shY); g.lineTo(grip.x - sideSign * R * 0.04, grip.y + R * 0.08); g.stroke();
      g.strokeStyle = sleeveG;
      g.lineWidth = armW;
      g.beginPath(); g.moveTo(shX, shY); g.lineTo(grip.x - sideSign * R * 0.04, grip.y + R * 0.08); g.stroke();
      // Player color racing stripe along outer forearm sleeve
      g.strokeStyle = this._rgba(accent, 0.85);
      g.lineWidth = Math.max(2, armW * 0.16);
      g.beginPath();
      g.moveTo(shX + sideSign * armW * 0.25, shY);
      g.lineTo(grip.x + sideSign * armW * 0.14, grip.y + R * 0.18);
      g.stroke();
      // Wrapped fingers tucked behind the wheel rim
      g.translate(grip.x, grip.y);
      g.rotate(steer);
      g.fillStyle = '#0b1020';
      this._rr(g, -sideSign * R * 0.06 - R * 0.11, -R * 0.20, R * 0.22, R * 0.40, R * 0.09);
      g.fill();
      g.restore();
    };

    const drawGloveFront = (grip, sideSign) => {
      g.save();
      g.translate(grip.x, grip.y);
      g.rotate(steer);
      const gw = R * 0.24;
      const gh = R * 0.42;
      // Cuff band in player color
      g.fillStyle = accent;
      this._rr(g, -gw * 0.56, gh * 0.22, gw * 1.12, gh * 0.22, R * 0.05);
      g.fill();
      // Main leather racing glove gripping outer rim
      const glG = g.createLinearGradient(-gw / 2, -gh / 2, gw / 2, gh / 2);
      glG.addColorStop(0, '#334155');
      glG.addColorStop(0.45, '#1e293b');
      glG.addColorStop(1, '#0b1120');
      g.fillStyle = glG;
      this._rr(g, -gw / 2, -gh * 0.42, gw, gh * 0.72, R * 0.10);
      g.fill();
      g.strokeStyle = 'rgba(226,232,240,0.28)';
      g.lineWidth = Math.max(1, R * 0.02);
      g.stroke();
      // Knuckle guard ridge
      g.fillStyle = 'rgba(148,163,184,0.34)';
      this._rr(g, -gw * 0.36, -gh * 0.26, gw * 0.72, gh * 0.14, R * 0.04);
      g.fill();
      // Thumb wrapped inward over wheel spoke
      g.fillStyle = '#273449';
      this._rr(g, sideSign < 0 ? gw * 0.12 : -gw * 0.68, -gh * 0.10, gw * 0.56, gh * 0.22, R * 0.07);
      g.fill();
      g.strokeStyle = 'rgba(148,163,184,0.25)';
      g.lineWidth = Math.max(0.8, R * 0.015);
      g.stroke();
      g.restore();
    };

    // 1. Forearms & back fingers behind wheel rim
    drawArmBehind(gripL, -1);
    drawArmBehind(gripR, 1);

    // 2. Rotated GT steering wheel
    g.save();
    g.translate(wheelCx, wheelCy);
    g.rotate(steer);

    const rimW = R * 0.135;
    g.lineCap = 'round';
    const spokeG = g.createLinearGradient(0, -R, 0, R);
    spokeG.addColorStop(0, '#3a4860'); spokeG.addColorStop(0.5, '#1a2334'); spokeG.addColorStop(1, '#0a0f1a');
    g.strokeStyle = spokeG;
    g.lineWidth = R * 0.125;
    g.beginPath();
    g.moveTo(-R * 0.88, 0); g.lineTo(R * 0.88, 0);
    g.moveTo(0, R * 0.05); g.lineTo(0, R * 0.92);
    g.stroke();
    g.strokeStyle = 'rgba(186,222,255,0.20)'; g.lineWidth = Math.max(1, R * 0.02);
    g.beginPath(); g.moveTo(-R * 0.84, -R * 0.055); g.lineTo(R * 0.84, -R * 0.055); g.stroke();

    // rim shadow + rim
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = rimW * 1.25;
    g.beginPath(); g.arc(R * 0.02, R * 0.035, R, 0, Math.PI * 2); g.stroke();
    const rimG = g.createLinearGradient(0, -R, 0, R * 0.4);
    rimG.addColorStop(0, '#44526b'); rimG.addColorStop(0.28, '#202b3e'); rimG.addColorStop(1, '#0a0f1a');
    g.strokeStyle = rimG; g.lineWidth = rimW;
    g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(186,222,255,0.42)'; g.lineWidth = Math.max(1.2, R * 0.028);
    g.beginPath(); g.arc(0, 0, R + rimW * 0.30, Math.PI * 1.08, Math.PI * 1.92); g.stroke();
    g.strokeStyle = accent; g.lineWidth = rimW * 0.34;
    g.beginPath(); g.arc(0, 0, R, -Math.PI * 0.5 - 0.09, -Math.PI * 0.5 + 0.09); g.stroke();

    // hub + carbon plate + shift LEDs + GT thumb buttons + horn roundel
    const hubW = R * 0.66, hubH = R * 0.44;
    this._rr(g, -hubW / 2, -hubH / 2, hubW, hubH, hubH * 0.32);
    const hg = g.createLinearGradient(0, -hubH / 2, 0, hubH / 2);
    hg.addColorStop(0, '#39475f'); hg.addColorStop(0.5, '#18202f'); hg.addColorStop(1, '#090d16');
    g.fillStyle = hg; g.fill();
    if (carbonPat) {
      g.save();
      g.globalAlpha = 0.38;
      g.fillStyle = carbonPat;
      g.fill();
      g.restore();
    }
    g.strokeStyle = 'rgba(186,222,255,0.34)'; g.lineWidth = Math.max(1, R * 0.02); g.stroke();
    for (let li = 0; li < 7; li++) {
      const lit = rpmNorm >= (li + 1) / 7 - 0.08;
      g.fillStyle = lit ? (li >= 5 ? '#ef4444' : li >= 3 ? '#facc15' : '#22c55e') : 'rgba(255,255,255,0.14)';
      g.beginPath();
      g.arc((li - 3) * (hubW * 0.115), -hubH * 0.31, Math.max(1.8, R * 0.025), 0, Math.PI * 2);
      g.fill();
    }
    const btnCols = [['#22c55e', '#38bdf8'], ['#facc15', '#ef4444']];
    for (let side = 0; side < 2; side++) {
      const bx = (side === 0 ? -1 : 1) * hubW * 0.32;
      for (let bi = 0; bi < 2; bi++) {
        g.fillStyle = btnCols[side][bi];
        g.beginPath();
        g.arc(bx, (bi === 0 ? -0.04 : 0.18) * hubH, Math.max(2.2, R * 0.032), 0, Math.PI * 2);
        g.fill();
      }
    }
    g.fillStyle = 'rgba(2,5,12,0.72)';
    g.beginPath(); g.arc(0, hubH * 0.08, R * 0.13, 0, Math.PI * 2); g.fill();
    g.strokeStyle = accent; g.lineWidth = Math.max(1.5, R * 0.035);
    g.beginPath(); g.arc(0, hubH * 0.08, R * 0.095, 0, Math.PI * 2); g.stroke();
    g.fillStyle = accent;
    g.beginPath(); g.arc(0, hubH * 0.08, R * 0.032, 0, Math.PI * 2); g.fill();
    g.restore();

    // 3. Racing gloves & thumbs wrapped over front of steering rim
    drawGloveFront(gripL, -1);
    drawGloveFront(gripR, 1);

    // --- Separate FPV telemetry dashboard mounted on the OPPOSITE side of the steering wheel ---
    const isSolo = this.cars.length === 1;
    const tier = (isSolo && w >= 620 && h >= 380) ? 'full' : (w >= 420 && h >= 280) ? 'medium' : 'compact';
    const baseU = Math.max(4.5, Math.min(w / (tier === 'full' ? 54 : tier === 'medium' ? 46 : 36), h / (tier === 'full' ? 32 : 26)));
    const dashMaxW = Math.max(100, w * 0.44 - Math.max(8, baseU * 0.8));
    if (dashMaxW >= 165) {
      const uDash = Math.max(4.8, Math.min(baseU, dashMaxW / (tier === 'full' ? 27.5 : 24.0)));
      this._drawRealisticDashPod(g, c, x, y, w, h, uDash, tier, accent, nitroRaw, kmhRaw, rpmNorm, hullRaw, boosting, {
        cx: dashCx,
        maxW: dashMaxW,
        bottomPad: Math.max(6, Math.min(14, h * 0.024))
      });
    } else {
      const barH = Math.max(24, Math.min(34, h * 0.15));
      const hbH = Math.max(9, Math.min(13, h * 0.055));
      const bW = Math.min(dashMaxW, 210);
      const bX = dashCx - bW / 2;
      const hbY = y + h - hbH - Math.max(5, h * 0.02);
      const bY = hbY - barH - 4;
      this._drawCompactDashBar(g, c, bX, bY, bW, barH, hbY, hbH, accent, nitroRaw, kmhRaw, hullRaw, boosting);
    }

    // soft edge vignette so the cockpit blends into split-screen borders
    const edge = g.createLinearGradient(x, 0, x + w, 0);
    edge.addColorStop(0, 'rgba(0,0,0,0.35)'); edge.addColorStop(0.06, 'rgba(0,0,0,0)');
    edge.addColorStop(0.94, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(0,0,0,0.35)');
    g.fillStyle = edge; g.fillRect(x, y, w, h);

    g.restore();
  }

  _drawCompactDashBar(g, c, bX, bY, bW, barH, hbY, hbH, accent, nitroPct, kmh, hullPct, boosting) {
    const nVal = Math.max(0, Math.min(100, Math.round(nitroPct)));
    const hVal = Math.max(0, Math.min(100, Math.round(hullPct)));
    this._glass(g, bX, bY, bW, barH, barH * 0.35, boosting ? '#f97316' : accent);
    const nw = bW * 0.34;
    this._bar(g, bX + 8, bY + barH * 0.32, nw, barH * 0.36, nVal / 100, boosting ? '#fde047' : '#22c55e', '#4ade80', false);
    g.textAlign = 'left';
    g.font = `700 ${Math.max(8, Math.round(barH * 0.28))}px "Rajdhani", system-ui, sans-serif`;
    g.fillStyle = c.inPit ? '#67e8f9' : '#cbd5e1';
    g.fillText(`${c.inPit ? 'PIT' : 'N'} ${nVal}%`, bX + 10, bY + barH * 0.24);
    g.textAlign = 'center';
    g.font = `700 ${Math.max(11, Math.round(barH * 0.58))}px "Play", system-ui, sans-serif`;
    g.fillStyle = '#fde047';
    g.fillText(c.displayGear || 'D', bX + bW * 0.54, bY + barH * 0.72);
    g.textAlign = 'right';
    g.font = `700 ${Math.max(11, Math.round(barH * 0.56))}px "Play", system-ui, sans-serif`;
    g.fillStyle = '#f8fafc';
    g.fillText(`${Math.round(kmh)}`, bX + bW - 30, bY + barH * 0.68);
    g.font = `700 ${Math.max(8, Math.round(barH * 0.32))}px "Rajdhani", system-ui, sans-serif`;
    g.fillStyle = '#7dd3fc';
    g.fillText('KPH', bX + bW - 8, bY + barH * 0.66);
    const hullC1 = hVal > 55 ? '#16a34a' : hVal > 25 ? '#d97706' : '#dc2626';
    const hullC2 = hVal > 55 ? '#86efac' : hVal > 25 ? '#fde047' : '#fca5a5';
    this._glass(g, bX, hbY, bW, hbH, hbH / 2, hullC2);
    this._bar(g, bX + hbH * 1.15, hbY + 2, bW - hbH * 1.45, hbH - 4, hVal / 100, hullC1, hullC2, false);
    g.fillStyle = hullC1;
    g.beginPath(); g.arc(bX + hbH * 0.56, hbY + hbH * 0.5, hbH * 0.42, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#fff';
    g.fillRect(bX + hbH * 0.49, hbY + hbH * 0.28, hbH * 0.14, hbH * 0.44);
    g.fillRect(bX + hbH * 0.34, hbY + hbH * 0.43, hbH * 0.44, hbH * 0.14);
    if (c.powerup) {
      const pf = Math.max(8, Math.round(barH * 0.34));
      g.textAlign = 'center';
      g.font = `700 ${pf}px "Rajdhani", system-ui, sans-serif`;
      g.fillStyle = '#facc15';
      g.fillText(`PWR: ${c.powerup.toUpperCase()}`, bX + bW / 2, bY - 4);
    }
  }

  _getCarbonPattern(g) {
    if (this._carbonPat !== undefined) return this._carbonPat;
    if (typeof document === 'undefined' || typeof g?.createPattern !== 'function') {
      this._carbonPat = null;
      return null;
    }
    try {
      const tile = document.createElement('canvas');
      tile.width = 12;
      tile.height = 12;
      const cx = tile.getContext('2d');
      cx.fillStyle = '#090d16';
      cx.fillRect(0, 0, 12, 12);
      cx.fillStyle = '#182235';
      cx.fillRect(0, 0, 6, 3);
      cx.fillRect(6, 3, 6, 3);
      cx.fillRect(3, 6, 6, 3);
      cx.fillRect(9, 9, 3, 3);
      cx.fillRect(0, 9, 3, 3);
      cx.fillStyle = 'rgba(255,255,255,0.06)';
      cx.fillRect(0, 0, 6, 1);
      cx.fillRect(6, 3, 6, 1);
      cx.fillRect(3, 6, 6, 1);
      this._carbonPat = g.createPattern(tile, 'repeat');
    } catch {
      this._carbonPat = null;
    }
    return this._carbonPat;
  }

  _drawRealisticDashPod(g, c, x, y, w, h, u, tier, accent, nitroPct, kmh, rpmNorm, hullPct, boosting, opts = null) {
    // Sculpted GT/F1 Carbon-Fiber Twin-Pod Telemetry Dashboard (default center OR separate FPV side anchor)
    const midX = opts && Number.isFinite(opts.cx) ? opts.cx : x + w / 2;
    const maxW = opts && Number.isFinite(opts.maxW) ? opts.maxW : w - Math.max(10, u * 1.4);
    const bottomPad = opts && Number.isFinite(opts.bottomPad) ? opts.bottomPad : Math.max(5, u * 0.55);
    const hullBarH = Math.max(13, u * (tier === 'full' ? 1.55 : 1.4));
    const clH = u * (tier === 'full' ? 8.6 : 7.6);
    const clW = Math.min(maxW, u * (tier === 'full' ? 27.5 : 24.0));
    const clX = midX - clW / 2;
    const clY = y + h - clH - hullBarH - Math.max(8, bottomPad + u * 0.4);
    const podR = clH * 0.49;
    const nCx = clX + podR * 1.02;
    const sCx = clX + clW - podR * 1.02;
    const podCy = clY + clH * 0.50;
    const brX = nCx + podR * 0.25;
    const brW = sCx - nCx - podR * 0.50;
    const brY = clY + clH * 0.08;
    const brH = clH * 0.84;
    const carbonPat = this._getCarbonPattern(g);
    const hasRadial = typeof g.createRadialGradient === 'function';
    const now = performance.now();

    // 1. Clean flat twin-pod silhouette (no muddy offset drop shadow!)
    g.save();

    // 2. Sculpted outer metallic titanium chassis bezel
    const outerMetal = g.createLinearGradient(0, clY, 0, clY + clH);
    outerMetal.addColorStop(0, '#64748b');
    outerMetal.addColorStop(0.18, '#334155');
    outerMetal.addColorStop(0.55, '#0f172a');
    outerMetal.addColorStop(1, '#475569');
    g.fillStyle = outerMetal;
    this._rr(g, brX, brY, brW, brH, u * 0.82); g.fill();
    g.beginPath(); g.arc(nCx, podCy, podR, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(sCx, podCy, podR, 0, Math.PI * 2); g.fill();

    // Outer nitro/accent edge aura
    g.strokeStyle = boosting ? '#fb923c' : this._rgba(accent, 0.72);
    g.lineWidth = Math.max(1.4, u * 0.14);
    this._rr(g, brX + 1, brY + 1, brW - 2, brH - 2, u * 0.8); g.stroke();

    // 3. Carbon-fiber recessed inner bridge plate
    const innerPad = Math.max(3, clH * 0.055);
    const inX = brX + innerPad * 0.8;
    const inY = brY + innerPad;
    const inW = brW - innerPad * 1.6;
    const inH = brH - innerPad * 2;
    this._rr(g, inX, inY, inW, inH, u * 0.58);
    g.fillStyle = '#070b14'; g.fill();
    if (carbonPat) {
      g.save();
      g.globalAlpha = 0.78;
      g.fillStyle = carbonPat;
      g.fill();
      g.restore();
    }
    g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1; g.stroke();

    // Recessed corner hex mounting screws
    const screwR = Math.max(1.4, u * 0.16);
    for (const [sx, sy] of [
      [inX + screwR * 3.1, inY + screwR * 3.1],
      [inX + inW - screwR * 3.1, inY + screwR * 3.1],
      [inX + screwR * 3.1, inY + inH - screwR * 3.1],
      [inX + inW - screwR * 3.1, inY + inH - screwR * 3.1]
    ]) {
      g.fillStyle = '#475569';
      g.beginPath(); g.arc(sx, sy, screwR, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0f172a';
      g.fillRect(sx - screwR * 0.55, sy - 0.6, screwR * 1.1, 1.2);
    }

    // 4. Recessed OLED central GEAR screen
    const lcdW = inW * 0.56;
    const lcdH = inH * 0.58;
    const lcdX = midX - lcdW / 2;
    const lcdY = inY + inH * 0.25;
    this._rr(g, lcdX, lcdY, lcdW, lcdH, u * 0.42);
    const lcdG = g.createLinearGradient(0, lcdY, 0, lcdY + lcdH);
    lcdG.addColorStop(0, '#020612');
    lcdG.addColorStop(0.55, '#071225');
    lcdG.addColorStop(1, '#020612');
    g.fillStyle = lcdG; g.fill();
    g.strokeStyle = 'rgba(148,163,184,0.34)'; g.lineWidth = 1.2; g.stroke();

    // 15-LED Shift Light Brow recessed along top arch
    const ledCount = 15;
    const browW = inW * 0.72;
    const ledW = browW / ledCount * 0.72;
    const ledGap = browW / ledCount * 0.28;
    const ledH = Math.max(4, inH * 0.105);
    const ledY = inY + inH * 0.085;
    const redlineFlash = rpmNorm >= 0.94 && Math.floor(now / 70) % 2 === 0;
    for (let li = 0; li < ledCount; li++) {
      const thresh = (li + 1) / ledCount;
      const lit = redlineFlash || rpmNorm >= thresh - 0.05;
      const lx = midX - browW / 2 + li * (ledW + ledGap);
      const col = redlineFlash ? '#38bdf8' : li >= 10 ? '#ef4444' : li >= 5 ? '#facc15' : '#22c55e';
      g.fillStyle = lit ? col : 'rgba(15,23,42,0.92)';
      this._rr(g, lx, ledY, ledW, ledH, 2); g.fill();
      if (lit) {
        g.fillStyle = 'rgba(255,255,255,0.55)';
        g.fillRect(lx + 1, ledY + 1, Math.max(1, ledW - 2), Math.max(1, ledH * 0.3));
      } else {
        g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 0.7; g.stroke();
      }
    }

    // Shift Up / Down chevrons inside OLED
    const shiftUp = rpmNorm > 0.78;
    const shiftDn = rpmNorm < 0.26 && kmh > 30;
    const axL = lcdX + lcdW * 0.17;
    const axR = lcdX + lcdW * 0.83;
    const aMid = lcdY + lcdH * 0.45;
    const aSz = Math.max(4, u * 0.48);
    g.fillStyle = shiftUp ? '#4ade80' : 'rgba(148,163,184,0.22)';
    g.beginPath(); g.moveTo(axL, aMid - aSz); g.lineTo(axL + aSz * 0.85, aMid + aSz * 0.55); g.lineTo(axL - aSz * 0.85, aMid + aSz * 0.55); g.closePath(); g.fill();
    g.fillStyle = shiftDn ? '#38bdf8' : 'rgba(148,163,184,0.22)';
    g.beginPath(); g.moveTo(axR, aMid + aSz * 0.7); g.lineTo(axR + aSz * 0.85, aMid - aSz * 0.85); g.lineTo(axR - aSz * 0.85, aMid - aSz * 0.85); g.closePath(); g.fill();

    // Giant OLED Gear Numeral + status pill
    this._txt(g, c.displayGear || 'D', midX, lcdY + lcdH * 0.70, lcdH * 0.68, shiftUp ? '#4ade80' : '#fde047', 'center', true);
    const pwrLabel = c.powerup ? `${c.powerup.toUpperCase()}` : (c.ebrake ? 'E-BRAKE' : boosting ? 'BOOST' : c.inPit ? 'PIT LIM' : 'GEAR');
    const pwrCol = c.powerup ? '#facc15' : c.ebrake ? '#f87171' : boosting ? '#fb923c' : c.inPit ? '#22d3ee' : '#7dd3fc';
    g.font = `700 ${Math.max(8, Math.round(u * 0.68))}px "Rajdhani", system-ui, sans-serif`;
    g.textAlign = 'center'; g.fillStyle = pwrCol;
    g.fillText(pwrLabel, midX, lcdY + lcdH * 0.94);

    // Subtle OLED glass glare
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.beginPath(); g.moveTo(lcdX, lcdY); g.lineTo(lcdX + lcdW * 0.65, lcdY); g.lineTo(lcdX + lcdW * 0.25, lcdY + lcdH * 0.45); g.lineTo(lcdX, lcdY + lcdH * 0.45); g.closePath(); g.fill();

    // 5. Realistic Recessed Analog-Digital Gauge Pod Helper
    const drawPod = (cx, isSpeed) => {
      const rOuter = podR * 0.94;
      const rFace = podR * 0.85;
      const a0 = Math.PI * 0.72;
      const span = Math.PI * 1.56;
      const frac = isSpeed ? Math.max(0, Math.min(1, kmh / 240)) : Math.max(0, Math.min(1, nitroPct / 100));
      const arcFrac = isSpeed ? rpmNorm : frac;

      // Brushed metal bevel ring
      const bez = g.createLinearGradient(cx - rOuter, podCy - rOuter, cx + rOuter, podCy + rOuter);
      bez.addColorStop(0, '#e2e8f0');
      bez.addColorStop(0.32, '#475569');
      bez.addColorStop(0.68, '#0f172a');
      bez.addColorStop(1, '#94a3b8');
      g.fillStyle = bez;
      g.beginPath(); g.arc(cx, podCy, rOuter, 0, Math.PI * 2); g.fill();

      // Deep concave radial instrument face
      if (hasRadial) {
        const face = g.createRadialGradient(cx - rFace * 0.2, podCy - rFace * 0.28, rFace * 0.08, cx, podCy, rFace);
        face.addColorStop(0, '#19263e');
        face.addColorStop(0.55, '#0a1222');
        face.addColorStop(1, '#03060c');
        g.fillStyle = face;
      } else {
        g.fillStyle = '#070e1c';
      }
      g.beginPath(); g.arc(cx, podCy, rFace, 0, Math.PI * 2); g.fill();

      // 20 glowing LED arc segments around outer perimeter
      const segs = 20;
      const rArc = rFace * 0.84;
      g.lineWidth = Math.max(2.6, rFace * 0.125);
      g.lineCap = 'butt';
      for (let i = 0; i < segs; i++) {
        const sf = (i + 0.5) / segs;
        const sa = a0 + span * (i / segs) + 0.018;
        const sb = a0 + span * ((i + 1) / segs) - 0.018;
        const lit = arcFrac >= i / segs + 0.015;
        let col = 'rgba(255,255,255,0.10)';
        if (lit) {
          if (isSpeed) col = sf > 0.82 ? '#ef4444' : sf > 0.58 ? '#facc15' : '#22d3ee';
          else col = c.inPit ? '#22d3ee' : boosting ? '#fde047' : nitroPct > 25 ? '#4ade80' : '#ef4444';
        }
        g.strokeStyle = col;
        g.beginPath(); g.arc(cx, podCy, rArc, sa, sb); g.stroke();
      }

      // Precision calibrated radial tick marks
      const ticks = isSpeed ? 12 : 10;
      for (let k = 0; k <= ticks; k++) {
        const ta = a0 + span * (k / ticks);
        const major = k % 2 === 0;
        const redZone = isSpeed ? k >= 10 : k <= 2;
        g.strokeStyle = redZone ? 'rgba(248,113,113,0.92)' : major ? 'rgba(248,250,252,0.88)' : 'rgba(148,163,184,0.52)';
        g.lineWidth = Math.max(1, rFace * (major ? 0.042 : 0.022));
        const rIn = rFace * (major ? 0.60 : 0.66);
        const rOut = rFace * 0.74;
        g.beginPath();
        g.moveTo(cx + Math.cos(ta) * rIn, podCy + Math.sin(ta) * rIn);
        g.lineTo(cx + Math.cos(ta) * rOut, podCy + Math.sin(ta) * rOut);
        g.stroke();
      }

      // Live pivoting metallic motorsport needle
      const na = a0 + span * frac;
      g.strokeStyle = isSpeed ? '#ef4444' : (c.inPit ? '#22d3ee' : boosting ? '#fde047' : '#4ade80');
      g.lineWidth = Math.max(1.8, rFace * 0.055);
      g.lineCap = 'round';
      g.beginPath();
      g.moveTo(cx - Math.cos(na) * rFace * 0.14, podCy - Math.sin(na) * rFace * 0.14);
      g.lineTo(cx + Math.cos(na) * rFace * 0.68, podCy + Math.sin(na) * rFace * 0.68);
      g.stroke();
      g.fillStyle = '#0f172a';
      g.beginPath(); g.arc(cx, podCy, rFace * 0.12, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#cbd5e1';
      g.beginPath(); g.arc(cx, podCy, rFace * 0.05, 0, Math.PI * 2); g.fill();

      // Digital high-contrast telemetry numerals
      g.textAlign = 'center';
      if (isSpeed) {
        g.font = `700 ${Math.max(8, Math.round(u * 0.62))}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = '#7dd3fc';
        g.fillText('KPH', cx, podCy - rFace * 0.25);
        g.font = `700 ${Math.max(12, Math.round(u * 1.56))}px "Play", system-ui, sans-serif`;
        g.fillStyle = '#f8fafc';
        g.fillText(String(Math.round(kmh)), cx, podCy + rFace * 0.34);
        g.font = `700 ${Math.max(7, Math.round(u * 0.58))}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = '#94a3b8';
        g.fillText(`${Math.round(c.rpm || 0)}`, cx, podCy + rFace * 0.66);
      } else {
        g.font = `700 ${Math.max(8, Math.round(u * 0.62))}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = c.inPit ? '#67e8f9' : '#94a3b8';
        g.fillText(c.inPit ? 'PIT' : 'NITRO', cx, podCy - rFace * 0.25);
        g.font = `700 ${Math.max(12, Math.round(u * 1.5))}px "Play", system-ui, sans-serif`;
        g.fillStyle = c.inPit ? '#67e8f9' : boosting ? '#fde047' : '#f8fafc';
        g.fillText(`${Math.round(nitroPct)}%`, cx, podCy + rFace * 0.35);
        g.font = `700 ${Math.max(7, Math.round(u * 0.56))}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = boosting ? '#fb923c' : '#4ade80';
        g.fillText(boosting ? 'ACTIVE' : 'ERS', cx, podCy + rFace * 0.66);
      }

      // Glossy curved lens glass highlight
      g.save();
      g.beginPath(); g.arc(cx, podCy, rFace * 0.96, 0, Math.PI * 2); g.clip();
      const gl = g.createLinearGradient(cx, podCy - rFace, cx, podCy + rFace * 0.15);
      gl.addColorStop(0, 'rgba(255,255,255,0.22)');
      gl.addColorStop(0.55, 'rgba(255,255,255,0.03)');
      gl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gl;
      g.beginPath();
      if (typeof g.ellipse === 'function') {
        g.ellipse(cx - rFace * 0.12, podCy - rFace * 0.48, rFace * 0.68, rFace * 0.36, -0.22, 0, Math.PI * 2);
      } else {
        g.arc(cx - rFace * 0.12, podCy - rFace * 0.46, rFace * 0.45, 0, Math.PI * 2);
      }
      g.fill();
      g.restore();
    };

    drawPod(nCx, false);
    drawPod(sCx, true);

    // 6. Integrated segmented "+" Chassis Integrity / Hull Bar
    const hbW = Math.min(clW * 0.78, u * 18.0);
    const hbX = midX - hbW / 2;
    const hbY = y + h - hullBarH - bottomPad;
    const hullC1 = hullPct > 55 ? '#16a34a' : hullPct > 25 ? '#d97706' : '#dc2626';
    const hullC2 = hullPct > 55 ? '#86efac' : hullPct > 25 ? '#fde047' : '#fca5a5';
    this._rr(g, hbX, hbY, hbW, hullBarH, hullBarH / 2);
    g.fillStyle = '#070b14'; g.fill();
    g.strokeStyle = hullC2; g.lineWidth = 1.25; g.stroke();
    // 16 segmented LED health cells
    const hCells = 16;
    const cellX0 = hbX + hullBarH * 1.16;
    const cellTotalW = hbW - hullBarH * 1.48;
    const cellW = cellTotalW / hCells * 0.8;
    const cellGap = cellTotalW / hCells * 0.2;
    const litCells = Math.round((hullPct / 100) * hCells);
    for (let i = 0; i < hCells; i++) {
      const cxCell = cellX0 + i * (cellW + cellGap);
      g.fillStyle = i < litCells ? (i < litCells * 0.65 ? hullC1 : hullC2) : 'rgba(255,255,255,0.09)';
      this._rr(g, cxCell, hbY + hullBarH * 0.22, cellW, hullBarH * 0.56, 2); g.fill();
    }
    // Raised medical "+" badge
    g.fillStyle = hullC1;
    g.beginPath(); g.arc(hbX + hullBarH * 0.58, hbY + hullBarH * 0.5, hullBarH * 0.42, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 0.9; g.stroke();
    g.fillStyle = '#fff';
    g.fillRect(hbX + hullBarH * 0.51, hbY + hullBarH * 0.28, hullBarH * 0.14, hullBarH * 0.44);
    g.fillRect(hbX + hullBarH * 0.36, hbY + hullBarH * 0.43, hullBarH * 0.44, hullBarH * 0.14);
    g.textAlign = 'center';
    g.font = `700 ${Math.round(hullBarH * 0.68)}px "Play", system-ui, sans-serif`;
    g.fillStyle = '#f8fafc';
    g.fillText(`${Math.round(hullPct)}%`, cellX0 + cellTotalW / 2, hbY + hullBarH * 0.72);
    g.restore();
  }

  _drawNitroBoostFx(g, x, y, w, h, accent, now, slot = 0) {
    // Strictly clipped per-player nitro boost highlight (zero spillover to other players!)
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();

    const pulse = 0.72 + Math.sin(now * 0.025 + slot) * 0.28;
    const cx = x + w / 2;
    const cy = y + h / 2;
    const outerR = Math.hypot(w, h) * 0.56;
    if (typeof g.createRadialGradient === 'function') {
      const vg = g.createRadialGradient(cx, cy, Math.min(w, h) * 0.30, cx, cy, outerR);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(0.68, this._rgba(accent, 0.10 * pulse));
      vg.addColorStop(1, this._rgba(accent, 0.42 * pulse));
      g.fillStyle = vg;
      g.fillRect(x, y, w, h);
    }

    // Animated radial speed lines along the boosting player's viewport edges
    const lines = Math.max(12, Math.min(22, Math.round(Math.min(w, h) / 22)));
    g.lineCap = 'round';
    for (let i = 0; i < lines; i++) {
      const ang = (i / lines) * Math.PI * 2 + Math.sin(now * 0.008 + i * 1.7 + slot) * 0.06;
      const phase = ((now * 0.006 + i * 0.37) % 1);
      const rOuter = outerR * (0.98 - phase * 0.08);
      const rInner = rOuter - Math.min(w, h) * (0.11 + (i % 3) * 0.045);
      g.strokeStyle = i % 3 === 0 ? `rgba(255,255,255,${0.55 * (1 - phase)})` : this._rgba(accent, 0.65 * (1 - phase));
      g.lineWidth = i % 2 === 0 ? 2.2 : 1.3;
      g.beginPath();
      g.moveTo(cx + Math.cos(ang) * rInner, cy + Math.sin(ang) * rInner);
      g.lineTo(cx + Math.cos(ang) * rOuter, cy + Math.sin(ang) * rOuter);
      g.stroke();
    }

    // Bright glowing inner border in the player's own color
    g.strokeStyle = this._rgba(accent, 0.92);
    g.lineWidth = Math.max(3, Math.min(6, Math.min(w, h) * 0.012));
    g.strokeRect(x + 2, y + 2, w - 4, h - 4);
    g.restore();
  }

  _computeSharedHubLayout(V) {
    if (this.cars.length <= 1) return null;
    const W = this.width;
    const H = this.height;
    const hasSpareSlot = V.length > this.cars.length;
    const gap = 14;
    if (hasSpareSlot) {
      const [sx, sy, sw, sh] = V[this.cars.length];
      return { type: 'spare', sx, sy, sw, sh, gap, rect: [sx, sy, sw, sh] };
    }
    const topSafe = 10;
    const useSideBySide = W >= 740;
    const rowH = this.cars.length >= 7 ? 15 : this.cars.length >= 5 ? 17 : 20;
    const lbH = Math.min(H * 0.25, 30 + this.cars.length * rowH + 6);
    if (useSideBySide) {
      const maxHubW = Math.max(300, Math.min(W - 460, 500));
      const ms = Math.max(72, Math.min(108, lbH));
      const hubH = Math.max(ms, lbH);
      const lbW = Math.max(200, maxHubW - ms - gap);
      const hw = lbW + gap + ms;
      const hx = Math.round(W / 2 - hw / 2);
      return { type: 'float', side: true, hx, hy: topSafe, hw, hh: hubH, lbX: hx, lbY: topSafe, lbW, lbH: hubH, mapX: hx + lbW + gap, mapY: topSafe + Math.round((hubH - ms) / 2), ms, rect: [hx, topSafe, hw, hubH] };
    }
    const ms = Math.max(66, Math.min(88, Math.round(H * 0.16)));
    const lbW = Math.min(Math.max(190, W - 210), 260);
    const smallLbH = Math.min(lbH, 120);
    const hw = Math.max(lbW, ms);
    const hx = Math.round(W / 2 - hw / 2);
    const mapX = Math.round(W / 2 - ms / 2);
    const hh = smallLbH + gap + ms;
    return { type: 'float', side: false, hx, hy: topSafe, hw, hh, lbX: Math.round(W / 2 - lbW / 2), lbY: topSafe, lbW, lbH: smallLbH, mapX, mapY: topSafe + smallLbH + gap, ms, rect: [hx, topSafe, hw, hh] };
  }

  _drawSharedRaceHub(g, V, layout = null) {
    // EXACTLY ONE shared Leaderboard + ONE shared Minimap for all multiplayer races (2P–8P)
    if (this.cars.length <= 1) return;
    const L = layout || this._computeSharedHubLayout(V);
    if (!L) return;
    const laps = this.settings.laps || 3;
    const ranked = [...this.cars].sort((a, b) => (this._better(a, b) ? -1 : 1));
    const leadProg = ranked[0]?.prog || 0;

    const drawLeaderboardBox = (lx, ly, lw, lh, compactRows = false) => {
      // Flat, clean shadow-free esports STANDINGS card
      this._glass(g, lx, ly, lw, lh, 10, null);
      const u = Math.max(6, Math.min(10.5, lh / Math.max(3.8, ranked.length + 1.8)));
      const hdrH = compactRows ? Math.max(20, u * 2.2) : Math.max(25, u * 2.5);

      g.fillStyle = '#ef4444';
      this._rr(g, lx + 8, ly + 5, Math.max(30, u * 3.0), Math.max(13, hdrH - 10), 4); g.fill();
      g.font = `700 ${Math.max(8, Math.round(u * 0.88))}px "Play", system-ui, sans-serif`;
      g.textAlign = 'center'; g.fillStyle = '#fff';
      g.fillText('LIVE', lx + 8 + Math.max(15, u * 1.5), ly + 5 + Math.max(13, hdrH - 10) * 0.72);

      g.textAlign = 'left'; g.fillStyle = '#f8fafc';
      g.font = `700 ${Math.max(10, Math.round(u * 1.12))}px "Play", system-ui, sans-serif`;
      g.fillText('STANDINGS', lx + Math.max(44, u * 4.3), ly + hdrH * 0.68);
      g.textAlign = 'right'; g.fillStyle = '#7dd3fc';
      g.font = `700 ${Math.max(9, Math.round(u * 0.92))}px "Rajdhani", system-ui, sans-serif`;
      g.fillText(`${laps} LAPS`, lx + lw - 10, ly + hdrH * 0.68);

      const availH = lh - hdrH - 8;
      const rowH = Math.max(14, availH / Math.max(1, ranked.length));
      const rf = Math.max(9, Math.min(13, Math.round(rowH * 0.60)));
      for (let i = 0; i < ranked.length; i++) {
        const rCar = ranked[i];
        const col = rCar.color || '#38bdf8';
        const ry = ly + hdrH + 2 + i * rowH;
        // Flat color-coded row tint clipped cleanly inside rounded row (no borders/shadows!)
        g.save();
        this._rr(g, lx + 6, ry + 1, lw - 12, Math.max(10, rowH - 2), 4);
        g.clip();
        g.fillStyle = this._rgba(col, 0.22);
        g.fillRect(lx + 6, ry + 1, lw - 12, Math.max(10, rowH - 2));
        g.fillStyle = col;
        g.fillRect(lx + 6, ry + 1, 4, Math.max(10, rowH - 2));
        g.restore();

        // Solid flat colored player slot dot (no double stroke!)
        const dotR = Math.max(5.5, Math.min(8.5, rowH * 0.34));
        const dotX = lx + 18 + dotR;
        const dotY = ry + rowH / 2;
        g.fillStyle = col;
        g.beginPath(); g.arc(dotX, dotY, dotR, 0, Math.PI * 2); g.fill();
        g.font = `700 ${Math.max(7, Math.round(dotR * 1.24))}px "Play", system-ui, sans-serif`;
        g.textAlign = 'center'; g.fillStyle = this._ink(col);
        g.fillText(String((rCar.slot | 0) + 1), dotX, dotY + dotR * 0.40);

        // Rank + player name
        g.font = `700 ${rf}px "Rajdhani", system-ui, sans-serif`;
        g.textAlign = 'left'; g.fillStyle = i === 0 ? '#fde047' : '#cbd5e1';
        g.fillText(`#${i + 1}`, dotX + dotR + 6, ry + rowH * 0.68);
        g.fillStyle = '#f8fafc';
        g.fillText(this._fit(g, (rCar.name || 'P').toUpperCase(), lw * 0.42), dotX + dotR + 26, ry + rowH * 0.68);

        // Lap + gap
        const rLap = Math.min(laps, Math.max(1, rCar.curLap));
        const gap = i === 0 ? 'LEAD' : rCar.done ? fmtTime(rCar.done) : rCar.dnf ? 'DNF' : `+${((Math.max(0, leadProg - rCar.prog)) * 0.12).toFixed(1)}s`;
        g.textAlign = 'right'; g.fillStyle = i === 0 ? '#4ade80' : '#e2e8f0';
        g.fillText(`L${rLap} · ${gap}`, lx + lw - 10, ry + rowH * 0.68);
      }
    };

    if (L.type === 'spare') {
      const { sx, sy, sw, sh, gap } = L;
      g.save();
      g.fillStyle = 'rgba(4,8,20,0.92)';
      g.fillRect(sx, sy, sw, sh);
      g.strokeStyle = 'rgba(148,163,184,0.3)';
      g.lineWidth = 2;
      g.strokeRect(sx + 1, sy + 1, sw - 2, sh - 2);
      const pad = 12;
      if (sw >= sh * 1.15) {
        const ms = Math.min(sh - pad * 2, sw * 0.45);
        const lbW = sw - ms - pad * 2 - gap;
        drawLeaderboardBox(sx + pad, sy + pad, lbW, sh - pad * 2, false);
        this._minimap(g, sx + sw - ms - pad, sy + (sh - ms) / 2, ms, null);
      } else {
        const ms = Math.min(sw - pad * 2, sh * 0.44);
        const lbH = sh - ms - pad * 2 - gap;
        drawLeaderboardBox(sx + pad, sy + pad, sw - pad * 2, lbH, true);
        this._minimap(g, sx + (sw - ms) / 2, sy + sh - ms - pad, ms, null);
      }
      g.restore();
      return;
    }

    drawLeaderboardBox(L.lbX, L.lbY, L.lbW, L.lbH, this.cars.length >= 5 || !L.side);
    this._minimap(g, L.mapX, L.mapY, L.ms, null);
  }

  _playerHud(g, c, [x, y, w, h], hasOverviewMap = false) {
    // Pro Broadcast Motorsport Dashboard:
    // - 1P (full): single screen gets full timing tower + minimap + timing card + carbon twin-pod dash.
    // - 2P–8P (multiplayer): NO duplicate minimap or leaderboard! Each player gets their OWN color-coded
    //   frame, identity badge, carbon dashboard pod / compact bar, and isolated nitro boost FX.
    const isSolo = this.cars.length === 1;
    const tier = (isSolo && w >= 620 && h >= 380) ? 'full' : (w >= 420 && h >= 280) ? 'medium' : 'compact';
    const u = Math.max(4.5, Math.min(w / (tier === 'full' ? 54 : tier === 'medium' ? 46 : 36), h / (tier === 'full' ? 32 : 26)));
    const laps = this.settings.laps || 3;
    const pad = Math.max(5, u * 0.65);
    const accent = c.color || '#38bdf8';
    const ranked = [...this.cars].sort((a, b) => (this._better(a, b) ? -1 : 1));
    const rank = ranked.indexOf(c) + 1;
    const lapNow = Math.min(laps, Math.max(1, c.curLap));
    const kmhRaw = Number.isFinite(c.hudKmh) ? c.hudKmh : Math.abs(c.v) * 3;
    const kmh = Math.round(kmhRaw);
    const rpmRaw = Number.isFinite(c.hudRpm) ? c.hudRpm : (c.rpm || 900);
    const rpmNorm = Math.max(0, Math.min(1, (rpmRaw - 900) / 7100));
    const nitroRaw = Number.isFinite(c.hudNitro) ? c.hudNitro : (c.boost || 0);
    const nitroPct = Math.max(0, Math.min(100, Math.round(nitroRaw)));
    const hullRaw = Number.isFinite(c.hudHull) ? c.hudHull : Math.max(0, 100 - (c.damage || 0));
    const hullPct = Math.max(0, Math.min(100, Math.round(hullRaw)));
    const boosting = Boolean(c.inp && c.inp.n && c.inp.g) && (c.boost || 0) > 0;
    const underTopBar = y < 68 && x + w > this.width - 230;
    // Clear the 3D circular Mute / Fullscreen / Pause buttons cleanly with breathing room!
    const topRightPad = underTopBar ? Math.max(76, pad) : pad;

    // Isolated per-player nitro boost highlight (only THIS player's screen lights up!)
    if (boosting && this.state === 'race') {
      this._drawNitroBoostFx(g, x, y, w, h, accent, performance.now(), c.slot);
    }

    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();

    if (!isSolo) {
      // Crisp single flat divider line between split-screen player views (no thick stroke box!)
      g.strokeStyle = this._rgba(accent, boosting ? 0.95 : 0.65);
      g.lineWidth = boosting ? 3 : 2;
      g.strokeRect(x + 1, y + 1, w - 2, h - 2);
    }

    if (!isSolo) {
      // Clean flat shadow-free player tag — clears #top-bar and centered shared hub cleanly!
      const pillW = Math.min(w - pad * 2, Math.max(148, Math.min(256, w * 0.54)));
      const pillH = Math.max(24, Math.min(34, h * 0.12));
      let px = x + pad;
      let py = y + pad;
      const hub = this._sharedHubRect;
      const hitsHub = (ax, ay, aw, ah) => {
        if (!hub) return false;
        const m = 8;
        return ax < hub[0] + hub[2] + m && ax + aw > hub[0] - m && ay < hub[1] + hub[3] + m && ay + ah > hub[1] - m;
      };
      if (hitsHub(px, py, pillW, pillH)) {
        const rightPx = x + w - pillW - pad;
        const rightPy = y + topRightPad;
        if (!hitsHub(rightPx, rightPy, pillW, pillH)) {
          px = rightPx;
          py = rightPy;
        } else {
          py = Math.min(y + h - pillH - 64, hub[1] + hub[3] + 8);
        }
      }
      g.save();
      this._rr(g, px, py, pillW, pillH, 8);
      g.clip();
      g.fillStyle = 'rgba(9,13,24,0.86)';
      g.fillRect(px, py, pillW, pillH);
      g.fillStyle = this._rgba(accent, 0.24);
      g.fillRect(px, py, pillW, pillH);
      g.fillStyle = accent;
      g.fillRect(px, py, 4, pillH);
      g.restore();

      // Solid flat colored player slot dot (no double stroke!)
      const dr = Math.max(7, pillH * 0.30);
      const dx = px + 14 + dr;
      const dy = py + pillH / 2;
      g.fillStyle = accent;
      g.beginPath(); g.arc(dx, dy, dr, 0, Math.PI * 2); g.fill();
      g.textAlign = 'center';
      g.font = `700 ${Math.max(8, Math.round(dr * 1.28))}px "Play", system-ui, sans-serif`;
      g.fillStyle = this._ink(accent);
      g.fillText(String((c.slot | 0) + 1), dx, dy + dr * 0.40);

      // Name + Rank + Lap (generous fit width so "KEYBOARD P1" never clips!)
      g.textAlign = 'left';
      g.font = `700 ${Math.max(10, Math.round(pillH * 0.42))}px "Play", system-ui, sans-serif`;
      g.fillStyle = '#f8fafc';
      g.fillText(this._fit(g, (c.name || 'P').toUpperCase(), pillW * 0.52), dx + dr + 7, py + pillH * 0.65);

      g.textAlign = 'right';
      g.font = `700 ${Math.max(9, Math.round(pillH * 0.40))}px "Rajdhani", system-ui, sans-serif`;
      g.fillStyle = '#fde047';
      g.fillText(`#${rank} · L${lapNow}/${laps}`, px + pillW - 9, py + pillH * 0.64);

      if (boosting && this.state === 'race') {
        const bx = (px + pillW + 60 < x + w - (underTopBar ? 190 : 6)) ? px + pillW + 6 : px;
        const by = bx === px ? py + pillH + 5 : py + 3;
        this._rr(g, bx, by, 52, Math.max(18, pillH - 6), 6);
        g.fillStyle = accent; g.fill();
        g.textAlign = 'center';
        g.font = `700 ${Math.max(8, Math.round(pillH * 0.36))}px "Play", system-ui, sans-serif`;
        g.fillStyle = this._ink(accent);
        g.fillText('NITRO', bx + 26, by + Math.max(18, pillH - 6) * 0.68);
      }
    }

    if (tier === 'compact') {
      // ---------- COMPACT 5P–8P / ZOOMED TILE BOTTOM BAR (Chase Cam only; FPV draws its own side dash) ----------
      if (!c.fpv) {
        const barH = Math.max(24, Math.min(34, h * 0.15));
        const hbH = Math.max(9, Math.min(13, h * 0.055));
        const bW = Math.min(w - pad * 2, 230);
        const bX = x + w / 2 - bW / 2;
        const hbY = y + h - hbH - Math.max(4, pad * 0.55);
        const bY = hbY - barH - 4;
        this._drawCompactDashBar(g, c, bX, bY, bW, barH, hbY, hbH, accent, nitroPct, kmh, hullPct, boosting);
      }
    } else {
      // ---------- FULL (1P ONLY): Single-screen Timing Tower + Minimap + Timing Card ----------
      if (isSolo) {
        const towerW = Math.min(w * 0.24, u * 13.5);
        const showRows = Math.min(ranked.length, 8);
        const hdrH = u * 3.1;
        const rowH = u * 1.48;
        const towerH = hdrH + showRows * rowH + u * 0.55;
        const tx0 = x + pad;
        const ty0 = y + pad;
        this._glass(g, tx0, ty0, towerW, towerH, u * 0.72, accent);

        g.fillStyle = 'rgba(239,68,68,0.88)';
        this._rr(g, tx0 + u * 0.35, ty0 + u * 0.35, u * 2.5, u * 1.2, u * 0.32); g.fill();
        g.font = `700 ${Math.round(u * 0.78)}px "Play", system-ui, sans-serif`;
        g.textAlign = 'center'; g.fillStyle = '#fff';
        g.fillText('LIVE', tx0 + u * 1.6, ty0 + u * 1.23);

        g.font = `700 ${Math.round(u * 1.05)}px "Play", system-ui, sans-serif`;
        g.textAlign = 'left'; g.fillStyle = '#f8fafc';
        g.fillText('RACE', tx0 + u * 3.25, ty0 + u * 1.32);

        g.font = `700 ${Math.round(u * 0.92)}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = '#cbd5e1';
        g.fillText(`LAP ${lapNow} / ${laps}`, tx0 + u * 0.6, ty0 + u * 2.6);
        g.textAlign = 'right'; g.fillStyle = '#7dd3fc';
        g.fillText(this.settings.mapId ? this.settings.mapId.toUpperCase() : 'TRACK', tx0 + towerW - u * 0.6, ty0 + u * 2.6);

        const leadProg = ranked[0]?.prog || 0;
        for (let i = 0; i < showRows; i++) {
          const rCar = ranked[i];
          const ry = ty0 + hdrH + i * rowH;
          const rCol = rCar.color || '#38bdf8';
          g.fillStyle = this._rgba(rCol, rCar === c ? 0.30 : 0.14);
          this._rr(g, tx0 + u * 0.25, ry, towerW - u * 0.5, rowH - u * 0.14, u * 0.28); g.fill();
          g.fillStyle = rCol;
          g.fillRect(tx0 + u * 0.48, ry + u * 0.2, u * 0.26, rowH - u * 0.52);

          g.font = `700 ${Math.round(u * 0.92)}px "Rajdhani", system-ui, sans-serif`;
          g.textAlign = 'left'; g.fillStyle = rCar === c ? '#fde047' : '#94a3b8';
          g.fillText(String(i + 1), tx0 + u * 1.0, ry + rowH * 0.7);
          g.fillStyle = '#f8fafc';
          g.fillText(this._fit(g, (rCar.name || 'P').toUpperCase(), towerW * 0.46), tx0 + u * 2.0, ry + rowH * 0.7);
          g.textAlign = 'right';
          const gap = i === 0 ? 'LEAD' : rCar.done ? fmtTime(rCar.done) : rCar.dnf ? 'DNF' : `+${((Math.max(0, leadProg - rCar.prog)) * 0.12).toFixed(1)}s`;
          g.fillStyle = i === 0 ? '#4ade80' : '#cbd5e1';
          g.fillText(gap, tx0 + towerW - u * 0.55, ry + rowH * 0.7);
        }

        const ms = Math.min(w, h) * 0.21;
        const my = Math.min(y + h - ms - pad, ty0 + towerH + pad * 1.1);
        if (my > ty0 + towerH + 4) this._minimap(g, x + pad, my, ms, c);

        const rw = u * 14.0;
        const rh = u * 6.4;
        const rx = x + w - rw - pad;
        const ry = y + topRightPad;
        this._glass(g, rx, ry, rw, rh, u * 0.72, accent);

        g.textAlign = 'left';
        g.font = `700 ${Math.round(u * 1.8)}px "Play", system-ui, sans-serif`;
        g.fillStyle = '#f8fafc';
        g.fillText(`${rank}`, rx + u * 0.85, ry + u * 2.25);
        const rkW = g.measureText(`${rank}`).width;
        g.font = `700 ${Math.round(u * 1.0)}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = '#94a3b8';
        g.fillText(`/${this.cars.length}`, rx + u * 0.95 + rkW, ry + u * 2.25);

        const curT = (this.state === 'race' && !c.done && !c.dnf) ? (performance.now() - c.lapStart) / 1000 : (c.done || 0);
        g.textAlign = 'right';
        g.font = `700 ${Math.round(u * 1.25)}px "Rajdhani", system-ui, sans-serif`;
        g.fillStyle = '#fde047';
        g.fillText(fmtTime(curT), rx + rw - u * 0.8, ry + u * 2.15);

        g.fillStyle = 'rgba(239,68,68,0.85)';
        g.fillRect(rx + u * 0.65, ry + u * 2.75, rw - u * 1.3, 2);

        g.textAlign = 'left'; g.fillStyle = '#94a3b8';
        g.font = `700 ${Math.round(u * 0.88)}px "Rajdhani", system-ui, sans-serif`;
        g.fillText('BEST LAP', rx + u * 0.8, ry + u * 4.15);
        g.textAlign = 'right'; g.fillStyle = '#f8fafc';
        g.fillText(c.bestLap < Infinity ? fmtTime(c.bestLap) : '--.--', rx + rw - u * 0.8, ry + u * 4.15);

        g.textAlign = 'left'; g.fillStyle = '#94a3b8';
        g.fillText('CAMERA', rx + u * 0.8, ry + u * 5.55);
        g.textAlign = 'right'; g.fillStyle = '#7dd3fc';
        g.fillText(c.fpv ? 'COCKPIT (FPV)' : 'CHASE CAM', rx + rw - u * 0.8, ry + u * 5.55);
      }

      // ---------- BOTTOM-CENTER: REALISTIC CARBON TWIN-POD DASHBOARD (Chase Cam only!) ----------
      // In FPV, _cockpit() draws the steering wheel+hands on the controller side and the
      // separate FPV dashboard on the opposite side — never stack a duplicate center dash!
      if (!c.fpv) {
        this._drawRealisticDashPod(g, c, x, y, w, h, u, tier, accent, nitroRaw, kmhRaw, rpmNorm, hullRaw, boosting);
      }
    }

    // ---------- Center status banners ----------
    const banner = (text, cy, size, color) => {
      g.font = `700 ${Math.round(size)}px "Play", "Segoe UI", system-ui, sans-serif`;
      const tw2 = g.measureText(text).width;
      const bw2 = Math.min(w - u * 2, tw2 + size * 1.7);
      const bh2 = size * 1.8;
      const bx2 = x + w / 2 - bw2 / 2;
      const by2 = cy - bh2 * 0.70;
      g.fillStyle = 'rgba(0,0,0,0.3)';
      this._rr(g, bx2 + 2, by2 + 4, bw2, bh2, bh2 / 2); g.fill();
      this._rr(g, bx2, by2, bw2, bh2, bh2 / 2);
      g.fillStyle = 'rgba(5,10,22,0.86)'; g.fill();
      g.strokeStyle = color; g.lineWidth = Math.max(1.5, size * 0.09); g.stroke();
      this._txt(g, text, x + w / 2, cy, size, color, 'center', true);
    };
    if (c.wreckTimer > 0) {
      banner('WRECKED · RECOVERING', y + h * 0.46, Math.max(10, Math.min(u * 1.7, w * 0.048)), '#f87171');
    } else if (c.recoverShieldTimer > 0 || c.shieldTimer > 0) {
      banner('SHIELD ACTIVE', y + h * 0.22, Math.max(9, u * 1.05), '#22d3ee');
    }
    if (c.hornTimer > 0) banner('BEEP!', y + h * 0.36, Math.max(10, u * 1.35), '#facc15');
    if (c.inPit) banner('PIT · BOOST & REPAIR', y + h * 0.30, Math.max(10, u * 1.2), '#22c55e');

    g.restore();
  }

  render(dt) {
    const { renderer: R, hudCtx: g } = this.ctx;
    const W = this.width;
    const H = this.height;
    const now = performance.now();

    R.setScissorTest(false);
    R.clear();
    g.clearRect(0, 0, W, H);

    if (!this.cars.length) return;

    // Tight player-following soft shadow frustum in 1P (3.8x sharper penumbra under car!)
    const sun = this.mapGroup?.userData?.sunLight;
    const sunOff = this.mapGroup?.userData?.sunOffset;
    if (sun?.shadow && sun.target && sunOff && this.cars.length === 1) {
      const hero = this.cars[0];
      sun.target.position.set(hero.x, hero.y, hero.z);
      sun.position.set(hero.x + sunOff.x * 0.45, hero.y + sunOff.y * 0.45, hero.z + sunOff.z * 0.45);
      const sc = sun.shadow.camera;
      if (sc && sc.right !== 105) {
        sc.left = -105; sc.right = 105; sc.top = 105; sc.bottom = -105;
        sc.near = 10; sc.far = 520;
        sc.updateProjectionMatrix();
      }
      sun.target.updateMatrixWorld();
    } else if (sun?.shadow && sun.target && sunOff) {
      sun.target.position.set(0, 0, 0);
      sun.position.copy(sunOff);
      const sc = sun.shadow.camera;
      if (sc && sc.right !== 360) {
        sc.left = -360; sc.right = 360; sc.top = 360; sc.bottom = -360;
        sc.near = 20; sc.far = 1100;
        sc.updateProjectionMatrix();
      }
    }

    // One shadow refresh for all split-screen cameras per frame.
    if (R.shadowMap && R.shadowMap.enabled && !R.shadowMap.autoUpdate) R.shadowMap.needsUpdate = true;

    const V = this._views(this.cars.length);
    const useRefl = Boolean(this.planarRefl?.enabled && this.quality !== 'low' && this.cars.length <= 2);
    const useGrade = Boolean(this.gradePass?.enabled);
    const useBloom = this.quality !== 'low';
    const prevTM = R.toneMapping;
    const prevEnc = R.outputEncoding;

    // Guarantee ColorGradePass RT ALWAYS matches renderer drawing buffer (prevents shrinking on quality change or zoom!)
    if (useGrade && R.getDrawingBufferSize && this.ctx.THREE?.Vector2) {
      const buf = R.getDrawingBufferSize(new this.ctx.THREE.Vector2());
      const bw = Math.max(1, Math.round(buf.x));
      const bh = Math.max(1, Math.round(buf.y));
      if (this.gradePass.rt.width !== bw || this.gradePass.rt.height !== bh) {
        this.gradePass.resize(bw, bh);
      }
    }

    // Position every car mesh first so planar reflection pass sees accurate poses
    for (const o of this.cars) {
      o.mesh.g.position.set(o.x, o.y, o.z);
      o.mesh.g.rotation.set(-o.pitch, o.a, 0, 'YXZ');
      o.mesh.g.visible = true;
    }

    if (useGrade) {
      R.setRenderTarget(this.gradePass.rt);
      R.setScissorTest(false);
      R.clear();
      R.toneMapping = this.ctx.THREE.NoToneMapping;
      if (this.ctx.THREE.LinearEncoding !== undefined) R.outputEncoding = this.ctx.THREE.LinearEncoding;
    }

    const hasOverviewMap = V.length > this.cars.length;
    const sharedHubLayout = this._computeSharedHubLayout(V);
    this._sharedHubRect = sharedHubLayout ? sharedHubLayout.rect : null;
    let maxNitroFx = 0;

    this.cars.forEach((c, n) => {
      const [x, y, w, h] = V[n];
      const s = Math.sin(c.a);
      const k = Math.cos(c.a);
      for (const o of this.cars) o.mesh.g.visible = !(o === c && c.fpv);

      const cam = c.cam;
      const aspect = Math.max(0.25, w / Math.max(1, h));
      cam.aspect = aspect;
      const baseFov = aspect < 1.25 ? Math.min(92, 72 + (1.25 - aspect) * 28) : 72;
      cam.fov = baseFov + Math.max(0, c.v - 38) * 0.28;
      cam.updateProjectionMatrix();

      if (c.fpv) {
        const eyeY = c.cfg.model === 'suv' ? 3.9 : 3.2;
        cam.position.set(c.x + s * 0.6, c.y + eyeY, c.z + k * 0.6);
        cam.lookAt(c.x + s * 30, c.y + eyeY - 0.5 + Math.sin(c.pitch) * 30, c.z + k * 30);
      } else {
        const target = new this.ctx.THREE.Vector3(c.x - s * 19, c.y + 8.5 - Math.sin(c.pitch) * 5, c.z - k * 19);
        if (c.fresh) cam.position.copy(target);
        else cam.position.lerp(target, 1 - Math.exp(-6 * dt));
        cam.lookAt(c.x, c.y + 2.6, c.z);
      }
      c.fresh = 0;

      // Global shader nitro vignette ONLY in 1P single-screen mode;
      // in multiplayer split-screen, each boosting player gets isolated per-viewport boost FX.
      if (this.cars.length === 1 && c.inp?.n && c.inp?.g && c.boost > 0 && this.state === 'race') maxNitroFx = 1;

      if (useRefl && n === 0) {
        cam.updateMatrixWorld();
        this.planarRefl.capture(R, this.scene, cam, now * 0.001);
        if (useGrade) R.setRenderTarget(this.gradePass.rt);
      }

      // Three.js r150 setViewport/setScissor ALWAYS multiply by renderer._pixelRatio
      // (even when rendering to a WebGLRenderTarget!), so pass CSS pixels here ONCE.
      const x0 = Math.round(x);
      const y0 = Math.round(y);
      const vw = Math.max(1, Math.round(x + w) - x0);
      const vh = Math.max(1, Math.round(y + h) - y0);
      const vy = H - (y0 + vh);
      R.setScissorTest(true);
      R.setViewport(x0, vy, vw, vh);
      R.setScissor(x0, vy, vw, vh);
      R.render(this.scene, cam);
      if (c.fpv) this._cockpit(g, c, V[n]);
      this._playerHud(g, c, V[n], hasOverviewMap);
    });

    if (useGrade) {
      R.toneMapping = prevTM;
      R.outputEncoding = prevEnc;
      this.gradePass.present(R, W, H, maxNitroFx, useBloom);
    }

    if (this.cars.length > 1) {
      this._drawSharedRaceHub(g, V, sharedHubLayout);
    }

    if (this.state === 'count') {
      const elapsed = (now - this.t0) / 1000;
      const lit = Math.min(3, Math.floor(elapsed) + 1);
      const bw = Math.min(360, W * 0.42, H * 0.72);
      const bh = bw * 0.34;
      const bx = W / 2 - bw / 2;
      const by = H * 0.26;
      // Rounded glass start-light housing with soft 2D shadow
      const sr = bh * 0.26;
      g.fillStyle = 'rgba(0,0,0,0.30)';
      this._rr(g, bx + 5, by + 10, bw, bh, sr); g.fill();
      this._rr(g, bx, by, bw, bh, sr);
      const hg = g.createLinearGradient(0, by, 0, by + bh);
      hg.addColorStop(0, 'rgba(34,48,78,0.95)'); hg.addColorStop(0.5, 'rgba(12,19,36,0.95)'); hg.addColorStop(1, 'rgba(4,8,18,0.97)');
      g.fillStyle = hg; g.fill();
      const hgl = g.createLinearGradient(0, by, 0, by + bh * 0.5);
      hgl.addColorStop(0, 'rgba(255,255,255,0.18)'); hgl.addColorStop(1, 'rgba(255,255,255,0)');
      this._rr(g, bx + 5, by + 5, bw - 10, bh * 0.46, sr * 0.8); g.fillStyle = hgl; g.fill();
      g.strokeStyle = 'rgba(125,211,252,0.55)'; g.lineWidth = Math.max(1.5, bh * 0.035);
      this._rr(g, bx + 1, by + 1, bw - 2, bh - 2, sr); g.stroke();
      for (let i = 0; i < 3; i++) {
        const cx = bx + bw * (0.22 + i * 0.28);
        const cy = by + bh * 0.5;
        const rr2 = bh * 0.28;
        const on = i < lit;
        g.beginPath(); g.arc(cx, cy + rr2 * 0.14, rr2, 0, Math.PI * 2);
        g.fillStyle = 'rgba(2,5,12,0.7)'; g.fill();
        g.beginPath(); g.arc(cx, cy, rr2, 0, Math.PI * 2);
        if (on) {
          const rg = g.createRadialGradient(cx - rr2 * 0.3, cy - rr2 * 0.35, rr2 * 0.1, cx, cy, rr2);
          const act = i === 2 ? ['#fecaca', '#ef4444', '#991b1b'] : ['#fde68a', '#f59e0b', '#b45309'];
          rg.addColorStop(0, act[0]); rg.addColorStop(0.45, act[1]); rg.addColorStop(1, act[2]);
          g.fillStyle = rg;
        } else {
          const og = g.createLinearGradient(0, cy - rr2, 0, cy + rr2);
          og.addColorStop(0, '#3a4860'); og.addColorStop(1, '#141c2c');
          g.fillStyle = og;
        }
        g.fill();
        g.strokeStyle = 'rgba(2,6,16,0.85)'; g.lineWidth = Math.max(1.5, rr2 * 0.14); g.stroke();
        if (on) {
          g.beginPath(); g.ellipse(cx - rr2 * 0.3, cy - rr2 * 0.38, rr2 * 0.38, rr2 * 0.22, -0.4, 0, Math.PI * 2);
          g.fillStyle = 'rgba(255,255,255,0.42)'; g.fill();
        }
      }
      this._hero(g, String(Math.max(1, Math.ceil(3 - elapsed))), W / 2, by + bh + H * 0.135, H * 0.105, '#fde047');
    }

    if (this.state === 'race' && now - this.t0 < 950) {
      const k = Math.min(1, (now - this.t0) / 180);
      this._hero(g, 'GO!', W / 2, H * 0.46, H * 0.16 * (0.82 + k * 0.18), '#4ade80');
    }

    if (this.state === 'race' && this.finishAt) {
      const rem = Math.max(0, Math.ceil((FINISH_WAIT - (now - this.finishAt)) / 1000));
      const txt = `RACE ENDS IN ${rem}s`;
      const fs = Math.min(24, W / 40);
      g.font = `700 ${Math.round(fs)}px "Play", "Segoe UI", system-ui, sans-serif`;
      const tw3 = g.measureText(txt).width;
      const pw3 = tw3 + fs * 1.8, ph3 = fs * 1.9;
      const px3 = W / 2 - pw3 / 2, py3 = Math.max(12, H * 0.08 - ph3 * 0.62);
      g.fillStyle = 'rgba(0,0,0,0.28)';
      this._rr(g, px3 + 3, py3 + 6, pw3, ph3, ph3 / 2); g.fill();
      this._rr(g, px3, py3, pw3, ph3, ph3 / 2);
      const pg = g.createLinearGradient(0, py3, 0, py3 + ph3);
      pg.addColorStop(0, 'rgba(34,48,78,0.92)'); pg.addColorStop(1, 'rgba(6,10,22,0.94)');
      g.fillStyle = pg; g.fill();
      g.strokeStyle = 'rgba(250,204,21,0.75)'; g.lineWidth = Math.max(1.5, fs * 0.08); g.stroke();
      this._txt(g, txt, W / 2, py3 + ph3 * 0.68, fs, '#fde047', 'center', true);
    }
  }

  destroy() {
    super.destroy();
    if (this.turboAudio) this.turboAudio.dispose();
    const R = this.ctx?.renderer;
    if (this.planarRefl) { this.planarRefl.dispose(); this.planarRefl = null; }
    if (this.particles) { this.particles.dispose(); this.particles = null; }
    if (this.gradePass) { this.gradePass.dispose(); this.gradePass = null; }
    if (this.envRT) {
      try { this.envRT.dispose?.(); } catch {}
      if (this.scene) this.scene.environment = null;
      this.envRT = null;
      this.envRenderer = null;
    }
    if (R && this._prevRenderState) {
      const prev = this._prevRenderState;
      if (prev.toneMapping !== undefined) R.toneMapping = prev.toneMapping;
      if (prev.toneMappingExposure !== undefined) R.toneMappingExposure = prev.toneMappingExposure;
      if (prev.outputEncoding !== undefined) R.outputEncoding = prev.outputEncoding;
      if (R.shadowMap && prev.shadowAutoUpdate !== undefined) R.shadowMap.autoUpdate = prev.shadowAutoUpdate;
      R.shadowMap && (R.shadowMap.needsUpdate = true);
      R.setScissorTest?.(false);
      R.setViewport?.(0, 0, this.width, this.height);
      this._prevRenderState = null;
    }
    if (this.scene) {
      for (const c of this.cars) {
        if (c.mesh) {
          this.scene.remove(c.mesh.g);
          MAPS.disposeObject(c.mesh.g);
        }
      }
      if (this.mapGroup) {
        this.scene.remove(this.mapGroup);
        MAPS.disposeObject(this.mapGroup);
      }
      for (const sp of this.smokeParticles) {
        this.scene.remove(sp.mesh);
        sp.mesh.geometry?.dispose?.();
        sp.mesh.material?.dispose?.();
      }
    }
    this.smokeParticles = [];
    this.repairPickups = [];
    this.cars = [];
  }
}
