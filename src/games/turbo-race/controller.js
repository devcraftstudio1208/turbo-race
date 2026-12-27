import * as CARS from './cars.js';
import { storage } from '../../core/storage/local-storage.js';
import { ord } from '../../core/utils/helpers.js';
import { iconSvg, steeringWheelSvg } from '../../core/ui/gaming-icons.js';

const DEFAULT_LAYOUT = {
  scale: 1.0,
  opacity: 1.0,
  buttons: {
    g: { x: 80, y: 68, w: 62, h: 104 },
    b: { x: 24, y: 68, w: 58, h: 98 },
    eb: { x: 52, y: 74, w: 56, h: 46 },
    n: { x: 80, y: 22, w: 58, h: 58 },
    d: { x: 24, y: 22, w: 54, h: 54 },
    pwr: { x: 52, y: 24, w: 58, h: 54 }
  }
};

function mergeLayout(raw) {
  const base = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  if (!raw || typeof raw !== 'object') return base;
  if (typeof raw.scale === 'number') base.scale = Math.max(0.7, Math.min(1.4, raw.scale));
  if (typeof raw.opacity === 'number') base.opacity = Math.max(0.35, Math.min(1.0, raw.opacity));
  if (raw.buttons) {
    for (const k of Object.keys(base.buttons)) {
      if (raw.buttons[k]) {
        base.buttons[k] = Object.assign(base.buttons[k], raw.buttons[k]);
      }
    }
  }
  return base;
}

export function wrapAngleDelta(deg) {
  let d = Number(deg) || 0;
  while (d > 180) d -= 360;
  while (d <= -180) d += 360;
  return d;
}

export function getScreenAngle() {
  if (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number') {
    return ((Math.round(screen.orientation.angle / 90) * 90) % 360 + 360) % 360;
  }
  if (typeof window !== 'undefined' && typeof window.orientation === 'number') {
    return ((Math.round(window.orientation / 90) * 90) % 360 + 360) % 360;
  }
  return 0;
}

export function extractTiltAxis(event, screenAngle = getScreenAngle()) {
  if (!event) return null;
  const beta = typeof event.beta === 'number' && Number.isFinite(event.beta) ? event.beta : null;
  const gamma = typeof event.gamma === 'number' && Number.isFinite(event.gamma) ? event.gamma : null;
  const norm = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
  // Portrait (0/180): left-right roll is gamma. Landscape (90/270): steering-wheel roll is beta.
  if (norm === 90) return beta === null ? null : beta;
  if (norm === 270) return beta === null ? null : -beta;
  if (norm === 180) return gamma === null ? null : -gamma;
  return gamma === null ? null : gamma;
}

export function mapTiltToSteer(rawAngle, zeroAngle = 0, opts = {}) {
  const maxAngle = Math.max(10, Math.min(50, Number(opts.maxAngle) || 26));
  const sens = Math.max(0.5, Math.min(2.0, Number(opts.sens) || 1.0));
  const deadzoneDeg = Math.max(0, Math.min(10, opts.deadzoneDeg ?? 2.8));
  const curve = Math.max(0.5, Math.min(3.0, Number(opts.curve) || 1.3));
  const invert = Boolean(opts.invert);
  const delta = wrapAngleDelta((Number(rawAngle) || 0) - (Number(zeroAngle) || 0)) * (invert ? -1 : 1);
  const effMax = Math.max(deadzoneDeg + 4, Math.min(50, maxAngle / sens));
  const absDelta = Math.abs(delta);
  if (absDelta <= deadzoneDeg) return { steer: 0, delta };
  const linear = Math.min(1, (absDelta - deadzoneDeg) / (effMax - deadzoneDeg));
  return { steer: Math.sign(delta) * Math.pow(linear, curve), delta };
}

export default class TurboRaceController {
  constructor(api) {
    this.api = api;
    this.root = null;
    this.tab = 'drive';
    this.isGameRunning = api.screen === 'gameplay' || api.screen === 'pause';
    this.carCfg = CARS.sanitizeConfig(storage.get('tr_car_cfg', null), api.player?.slot || 0);
    this.prefs = Object.assign({ steerMode: 'wheel', sens: 1.0, lefty: false, invertTilt: false }, storage.get('tr_ctrl_prefs', {}));
    this.btnLayout = mergeLayout(storage.get('tr_btn_layout', null));

    this.held = {};
    this.steer = 0;
    this.gear = 'D';
    this.powerup = null;
    this.tel = { spd: 0, rpm: 900, gear: 'D', displayGear: '1', nitro: 100, rank: 1, total: 1, lap: 1, laps: 3, damage: 0 };
    this.telTarget = { spd: 0, rpm: 900, nitro: 100, hull: 100 };
    this.telView = { spd: 0, rpm: 900, nitro: 100, hull: 100 };
    this._telPrevTs = 0;
    this._telLastDrawKey = '';
    this.tiltEnabled = false;
    this.tiltZero = 0;
    this.lastTiltRaw = null;
    this._needsTiltCal = false;
    this._tiltSmoothed = 0;
    this._tiltPrevTs = 0;
    this._tiltWatchTimer = null;
    this._onOrientChange = null;
    this.lastSent = 0;
    this._lastDiscreteKey = '';
    this._lastPayloadKey = '';
    this.pendTimer = null;
    this._onVisBlur = null;
    this.isEditing = false;
    this.ready = Boolean(api.player?.ready);

    this._raf = 0;
    this._gScene = null;
    this._gCam = null;
    this._gRenderer = null;
    this._gMesh = null;
    this._hbIv = null;
    this._onOrient = null;
  }

  mount(container) {
    this.root = container;
    container.innerHTML = `
      <div class="trc-wrap" id="trc-wrap">
        <div class="trc-subbar">
          <div class="trc-cluster">
            <canvas id="trc-gauge" width="224" height="104"></canvas>
            <div id="trc-gear-disp" class="trc-gear-badge" title="Current Gear">D</div>
            <div class="trc-tel">
              <div class="trc-tel-row"><span id="trc-pos">--</span><span>•</span><span id="trc-lap">L-/-</span></div>
              <div class="trc-tel-row"><span style="font-size:9px;color:#fb923c">N2O</span><span class="trc-nbar"><i id="trc-nfill"></i></span></div>
              <div class="trc-tel-row"><span style="font-size:9px;color:#4ade80">HULL</span><span class="trc-nbar"><i id="trc-hfill" style="background:linear-gradient(180deg,#86efac,#16a34a)"></i></span></div>
            </div>
          </div>
          <div class="trc-tabs">
            <button class="c-pill on" data-tab="drive">COCKPIT</button>
            <button class="c-pill" data-tab="garage">GARAGE</button>
            <button class="c-pill" data-tab="opts">OPTS</button>
            <button class="c-pill" id="trc-cam">CAM</button>
          </div>
        </div>

        <div id="trc-editbar" class="trc-editbar hidden">
          <span>DRAG CONTROLS</span>
          <div>
            <span>SIZE</span>
            <button class="c-pill" id="trc-sc-dec">-</button>
            <span id="trc-sc-lbl">100%</span>
            <button class="c-pill" id="trc-sc-inc">+</button>
          </div>
          <div>
            <span>OPACITY</span>
            <button class="c-pill" id="trc-op-dec">-</button>
            <span id="trc-op-lbl">100%</span>
            <button class="c-pill" id="trc-op-inc">+</button>
          </div>
          <button class="c-pill" id="trc-reset">RESET</button>
          <button class="c-pill on" id="trc-done">SAVE &amp; DONE</button>
        </div>

        <div id="trc-drive" class="trc-view trc-drive">
          <div id="trc-steer-zone" class="trc-steer-zone">
            <div class="trc-wheel-row">
              <button type="button" class="trc-paddle" id="trc-pad-dn" title="Shift Down" aria-label="Shift Down">${iconSvg('minus', 'g-ico', 16)}</button>
              <div id="trc-stick" class="trc-stick hidden"><div id="trc-knob" class="trc-knob"></div></div>
              <div id="trc-wheel" class="trc-wheel">
                <div id="trc-wring" class="trc-wring-svg">${steeringWheelSvg()}</div>
                <button type="button" class="trc-horn-center" id="trc-b-h" title="Horn" aria-label="Horn">${iconSvg('horn', 'g-ico', 20)}</button>
              </div>
              <div id="trc-steer-btns" class="trc-steer-btns hidden">
                <button type="button" class="trc-sbtn" id="trc-sbtn-l" aria-label="Steer Left">${iconSvg('chevronLeft', 'g-ico', 28)}</button>
                <button type="button" class="trc-sbtn" id="trc-sbtn-r" aria-label="Steer Right">${iconSvg('chevronRight', 'g-ico', 28)}</button>
              </div>
              <div id="trc-tilt" class="trc-tilt hidden">
                <div class="trc-tilt-head">
                  <span>TILT STEER</span>
                  <span id="trc-tilt-status" class="trc-tilt-status">TAP ENABLE</span>
                </div>
                <div id="trc-tilt-wheel" class="trc-tilt-wheel">${steeringWheelSvg('tw')}</div>
                <div class="trc-tbar"><div class="trc-tdz"></div><div id="trc-tdot" class="trc-tdot"></div></div>
                <div class="trc-tilt-btns">
                  <button type="button" class="c-pill on" id="trc-tilt-en">ENABLE TILT</button>
                  <button type="button" class="c-pill" id="trc-tilt-cal">RE-CENTER</button>
                  <button type="button" class="c-pill" id="trc-tilt-inv">INVERT: OFF</button>
                  <button type="button" class="c-pill" id="trc-tilt-fb">BUTTONS</button>
                </div>
              </div>
              <button type="button" class="trc-paddle" id="trc-pad-up" title="Shift Up" aria-label="Shift Up">${iconSvg('plus', 'g-ico', 16)}</button>
            </div>
            <div class="trc-gear-strip" id="trc-gear-strip">
              <button type="button" class="trc-gbtn" data-gear="P">P</button>
              <button type="button" class="trc-gbtn" data-gear="R">R</button>
              <button type="button" class="trc-gbtn" data-gear="N">N</button>
              <button type="button" class="trc-gbtn on" data-gear="D">D</button>
            </div>
          </div>
          <div id="trc-btn-zone" class="trc-btn-zone">
            <button type="button" class="trc-b pedal pedal-gas" id="trc-b-g" data-k="g"><span class="pedal-led"></span><span class="pedal-bars"><i></i><i></i><i></i></span><span class="pedal-lbl">GAS</span></button>
            <button type="button" class="trc-b pedal pedal-brk" id="trc-b-b" data-k="b"><span class="pedal-led"></span><span class="pedal-bars"><i></i><i></i><i></i></span><span class="pedal-lbl">BRAKE</span></button>
            <button type="button" class="trc-b trc-b-rect" id="trc-b-eb" data-k="eb" style="background:linear-gradient(180deg,#b45309,#7c2d12)">${iconSvg('handbrake', 'g-ico', 18)}<span>E-BRAKE</span></button>
            <button type="button" class="trc-b trc-b-nitro" id="trc-b-n" data-k="n">${iconSvg('flame', 'g-ico', 18)}<span>NITRO</span></button>
            <button type="button" class="trc-b trc-b-drift" id="trc-b-d" data-k="d">${iconSvg('drift', 'g-ico', 18)}<span>DRIFT</span></button>
            <button type="button" class="trc-b pwr-empty" id="trc-b-pwr" data-k="pwr">EMPTY</button>
          </div>
        </div>

        <div id="trc-garage" class="trc-view trc-garage hidden">
          <div class="trc-gcard">
            <div class="trc-row-between">
              <button type="button" class="c-icon-btn" id="trc-prev" aria-label="Previous Car">${iconSvg('chevronLeft', 'g-ico', 16)}</button>
              <div style="text-align:center">
                <div id="trc-model" style="font-weight:700;color:#facc15">HATCHBACK</div>
                <div id="trc-desc" style="font-size:11px;color:#94a3b8"></div>
              </div>
              <button type="button" class="c-icon-btn" id="trc-next" aria-label="Next Car">${iconSvg('chevronRight', 'g-ico', 16)}</button>
            </div>
            <div class="trc-canvas-wrap"><canvas id="trc-gl"></canvas></div>
            <div id="trc-stats" class="trc-stats"></div>
          </div>
          <div class="trc-gcard">
            <div id="trc-paints" class="trc-swatches"></div>
            <div class="trc-ogrid">
              <div class="trc-obox"><small>FINISH</small><button class="c-pill" id="trc-finish">GLOSS</button></div>
              <div class="trc-obox"><small>STRIPE</small><button class="c-pill" id="trc-stripe">SINGLE</button></div>
              <div class="trc-obox"><small>WHEELS</small><button class="c-pill" id="trc-wheel-opt">SPORT</button></div>
              <div class="trc-obox"><small>SPOILER</small><button class="c-pill" id="trc-spoiler">NONE</button></div>
              <div class="trc-obox" style="grid-column:span 2"><small>UNDERGLOW</small><button class="c-pill" id="trc-glow">NONE</button></div>
            </div>
            <button class="c-btn-primary" id="trc-ready">TAP WHEN READY</button>
          </div>
        </div>

        <div id="trc-opts" class="trc-view trc-opts hidden">
          <div class="trc-orow">
            <span>STEER MODE</span>
            <div style="display:flex;gap:4px;flex-wrap:wrap">
              <button class="c-pill" data-steer="wheel">WHEEL</button>
              <button class="c-pill" data-steer="stick">STICK</button>
              <button class="c-pill" data-steer="tilt">TILT</button>
              <button class="c-pill" data-steer="buttons">BUTTONS</button>
            </div>
          </div>
          <div class="trc-orow">
            <span>SENSITIVITY (<span id="trc-sens-v">1.0</span>)</span>
            <input type="range" id="trc-sens" min="0.5" max="2.0" step="0.1" value="1.0">
          </div>
          <div class="trc-orow">
            <span>LEFT-HANDED</span>
            <button class="c-pill" id="trc-lefty">OFF</button>
          </div>
          <div class="trc-orow">
            <span>BUTTON LAYOUT</span>
            <button class="c-pill on" id="trc-edit-open">CUSTOMIZE BUTTONS</button>
          </div>
        </div>
      </div>
    `;

    this._bindTabs();
    this._bindInputs();
    this._bindGarage();
    this._bindOpts();
    this._applyButtonLayout();
    this._applyPrefs();
    this._syncGarageVisibility(this.isGameRunning);
    this._drawGauge();
    this._initGarage3D();
    this._renderGarage();

    this.api.sendConfig({ carCfg: this.carCfg, lefty: Boolean(this.prefs.lefty) });
    this._hbIv = setInterval(() => this._sendNow(this._buildPayload(), true), 250);
    this._onVisBlur = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') return;
      this.held = {};
      this.steer = 0;
      this._tiltSmoothed = 0;
      this._qa('.trc-b').forEach(b => b.classList.remove('on'));
      this._sendNow(this._buildPayload(), true);
    };
    if (typeof window !== 'undefined') window.addEventListener('blur', this._onVisBlur);
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this._onVisBlur);
  }

  _q(sel) { return this.root ? this.root.querySelector(sel) : null; }
  _qa(sel) { return this.root ? this.root.querySelectorAll(sel) : []; }

  _syncGarageVisibility(running) {
    this.isGameRunning = Boolean(running);
    const garageTabBtn = this._q('[data-tab="garage"]');
    if (garageTabBtn) garageTabBtn.classList.toggle('hidden', this.isGameRunning);
    if (this.isGameRunning && this.tab === 'garage') {
      this._showTab('drive');
    }
  }

  onScreenChange(screen) {
    this._syncGarageVisibility(screen === 'gameplay' || screen === 'pause');
  }

  _showTab(tab) {
    if (tab === 'garage' && this.isGameRunning) tab = 'drive';
    this.tab = tab;
    this._q('#trc-drive')?.classList.toggle('hidden', tab !== 'drive');
    this._q('#trc-garage')?.classList.toggle('hidden', tab !== 'garage');
    this._q('#trc-opts')?.classList.toggle('hidden', tab !== 'opts');
    this._qa('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'garage') this._resizeGarage3D();
  }

  _bindTabs() {
    this._qa('[data-tab]').forEach(b => {
      b.onclick = () => this._showTab(b.dataset.tab);
    });
    this._q('#trc-cam').onclick = () => this.api.sendAction({ type: 'cam' });
  }

  _buildPayload() {
    const k = Object.values(this.held);
    const scaledSteer = this.prefs.steerMode === 'tilt' ? this.steer : this.steer * this.prefs.sens;
    const s = Math.max(-1, Math.min(1, Math.round(scaledSteer * 100) / 100));
    return {
      s,
      g: k.includes('g') || k.includes('n'),
      b: k.includes('b'),
      n: k.includes('n'),
      d: k.includes('d'),
      eb: k.includes('eb'),
      gear: this.gear
    };
  }

  _sendNow(payload, force = false) {
    const pKey = `${payload.s}|${payload.g ? 1 : 0}${payload.b ? 1 : 0}${payload.n ? 1 : 0}${payload.d ? 1 : 0}${payload.eb ? 1 : 0}|${payload.gear}`;
    const dKey = `${payload.g ? 1 : 0}${payload.b ? 1 : 0}${payload.n ? 1 : 0}${payload.d ? 1 : 0}${payload.eb ? 1 : 0}|${payload.gear}`;
    if (!force && pKey === this._lastPayloadKey) return;
    this._lastPayloadKey = pKey;
    this._lastDiscreteKey = dKey;
    this.lastSent = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.api.sendInput(payload);
  }

  _scheduleSend(forceImmediate = false) {
    const k = Object.values(this.held);
    this._qa('.trc-b').forEach(b => b.classList.toggle('on', k.includes(b.dataset.k)));
    const payload = this._buildPayload();
    const dKey = `${payload.g ? 1 : 0}${payload.b ? 1 : 0}${payload.n ? 1 : 0}${payload.d ? 1 : 0}${payload.eb ? 1 : 0}|${payload.gear}`;
    const discreteChanged = dKey !== this._lastDiscreteKey;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const elapsed = now - this.lastSent;
    if (forceImmediate || discreteChanged || elapsed >= 16) {
      clearTimeout(this.pendTimer);
      this.pendTimer = null;
      this._sendNow(payload, forceImmediate);
    } else if (!this.pendTimer) {
      this.pendTimer = setTimeout(() => {
        this.pendTimer = null;
        this._sendNow(this._buildPayload(), false);
      }, 16 - elapsed);
    }
  }

  _bindInputs() {
    let dragBtn = null;
    this._qa('.trc-b').forEach(b => {
      b.addEventListener('pointerdown', e => {
        if (this.isEditing) {
          dragBtn = { key: b.dataset.k, el: b, id: e.pointerId };
          b.setPointerCapture(e.pointerId);
          e.stopPropagation();
          return;
        }
        const key = b.dataset.k;
        if (key === 'pwr') {
          this.api.vibrate(25);
          this.api.sendAction({ type: 'powerup' });
          b.classList.add('on');
          setTimeout(() => b.classList.remove('on'), 180);
        } else {
          if (key === 'n' || key === 'eb') this.api.vibrate(22);
          this.held[e.pointerId] = key;
          b.setPointerCapture(e.pointerId);
          this._scheduleSend();
        }
      });

      b.addEventListener('pointermove', e => {
        if (!this.isEditing || !dragBtn || dragBtn.id !== e.pointerId) return;
        const zone = this._q('#trc-btn-zone').getBoundingClientRect();
        const xPct = Math.max(10, Math.min(90, ((e.clientX - zone.left) / zone.width) * 100));
        const yPct = Math.max(10, Math.min(90, ((e.clientY - zone.top) / zone.height) * 100));
        this.btnLayout.buttons[dragBtn.key].x = Math.round(xPct);
        this.btnLayout.buttons[dragBtn.key].y = Math.round(yPct);
        dragBtn.el.style.left = xPct + '%';
        dragBtn.el.style.top = yPct + '%';
      });

      const rel = e => {
        if (this.isEditing) {
          if (dragBtn && dragBtn.id === e.pointerId) {
            storage.set('tr_btn_layout', this.btnLayout);
            dragBtn = null;
          }
          return;
        }
        delete this.held[e.pointerId];
        this._scheduleSend();
      };
      b.addEventListener('pointerup', rel);
      b.addEventListener('pointercancel', rel);
      b.addEventListener('lostpointercapture', rel);
    });

    // Analog Stick
    const S = this._q('#trc-stick');
    const kn = this._q('#trc-knob');
    let stickId = null;
    const moveStick = e => {
      const r = S.getBoundingClientRect();
      const m = r.width * 0.3;
      const x = Math.max(-m, Math.min(m, e.clientX - r.left - r.width / 2));
      kn.style.transform = `translateX(${(x / (r.width * 0.44)) * 100}%)`;
      const norm = x / m;
      this.steer = Math.abs(norm) < 0.08 ? 0 : norm;
      this._scheduleSend();
    };
    S.onpointerdown = e => { if (stickId !== null) return; stickId = e.pointerId; S.setPointerCapture(stickId); moveStick(e); };
    S.onpointermove = e => { if (e.pointerId === stickId) moveStick(e); };
    S.onpointerup = S.onpointercancel = S.onlostpointercapture = e => {
      if (e.pointerId !== stickId) return;
      stickId = null; this.steer = 0; kn.style.transform = ''; this._scheduleSend();
    };

    // Steering Wheel
    const W = this._q('#trc-wheel');
    const wring = this._q('#trc-wring');
    let wheelId = null, wheelStart = 0, wheelAngle = 0;
    const ang = e => {
      const r = W.getBoundingClientRect();
      return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
    };
    W.onpointerdown = e => { if (wheelId !== null) return; wheelId = e.pointerId; W.setPointerCapture(wheelId); wheelStart = ang(e) - wheelAngle; };
    W.onpointermove = e => {
      if (e.pointerId !== wheelId) return;
      let a = ang(e) - wheelStart;
      while (a > Math.PI) a -= Math.PI * 2;
      while (a < -Math.PI) a += Math.PI * 2;
      wheelAngle = Math.max(-2.1, Math.min(2.1, a));
      wring.style.transform = `rotate(${wheelAngle}rad)`;
      this.steer = wheelAngle / 2.1;
      this._scheduleSend();
    };
    W.onpointerup = W.onpointercancel = W.onlostpointercapture = e => {
      if (e.pointerId !== wheelId) return;
      wheelId = null; wheelAngle = 0; wring.style.transform = ''; this.steer = 0; this._scheduleSend();
    };

    // Center Horn button
    const hornBtn = this._q('#trc-b-h');
    hornBtn.addEventListener('pointerdown', e => {
      e.stopPropagation();
      this.api.vibrate(15);
      this.api.sendAction({ type: 'horn' });
      hornBtn.classList.add('on');
      setTimeout(() => hornBtn.classList.remove('on'), 180);
    });

    // Gear selector & shift paddles
    const setGear = gVal => {
      this.gear = gVal;
      this.api.vibrate(12);
      this.api.sendAction({ type: 'gear', gear: gVal });
      this._qa('.trc-gbtn').forEach(btn => btn.classList.toggle('on', btn.dataset.gear === gVal));
      const gd = this._q('#trc-gear-disp');
      if (gd) gd.textContent = gVal;
      this._scheduleSend();
    };
    this._qa('.trc-gbtn').forEach(btn => { btn.onclick = () => setGear(btn.dataset.gear); });
    const manualSeq = ['R', 'N', '1', '2', '3', '4', '5', '6'];
    this._q('#trc-pad-up').onclick = () => {
      const cur = this.gear === 'D' ? '1' : this.gear === 'P' ? 'N' : this.gear;
      const idx = manualSeq.indexOf(cur);
      setGear(manualSeq[Math.min(manualSeq.length - 1, idx < 0 ? 2 : idx + 1)]);
    };
    this._q('#trc-pad-dn').onclick = () => {
      const cur = this.gear === 'D' ? '2' : this.gear === 'P' ? 'R' : this.gear;
      const idx = manualSeq.indexOf(cur);
      setGear(manualSeq[Math.max(0, idx < 0 ? 1 : idx - 1)]);
    };

    // Steering Button Fallback
    const sBtnDirs = { l: false, r: false };
    const syncSteerBtns = () => {
      this.steer = (sBtnDirs.r ? 1 : 0) - (sBtnDirs.l ? 1 : 0);
      this._scheduleSend();
    };
    for (const [id, dir] of [['#trc-sbtn-l', 'l'], ['#trc-sbtn-r', 'r']]) {
      const sb = this._q(id);
      sb.onpointerdown = e => { e.preventDefault(); sb.setPointerCapture(e.pointerId); sb.classList.add('on'); sBtnDirs[dir] = true; syncSteerBtns(); };
      const relSb = () => { sb.classList.remove('on'); sBtnDirs[dir] = false; syncSteerBtns(); };
      sb.onpointerup = sb.onpointercancel = sb.onlostpointercapture = relSb;
    }

    // Tilt Steering (orientation-aware, auto-calibrated, deadzone + curve + EMA smoothing)
    const setTiltStatus = (text, mode = '') => {
      const st = this._q('#trc-tilt-status');
      if (!st) return;
      st.textContent = text;
      st.classList.toggle('active', mode === 'active');
      st.classList.toggle('err', mode === 'err');
    };
    const updateTiltVisual = (steerVal, deltaDeg = 0) => {
      const dot = this._q('#trc-tdot');
      if (dot) dot.style.left = `${50 + steerVal * 42}%`;
      const tw = this._q('#trc-tilt-wheel');
      if (tw) tw.style.transform = `rotate(${Math.round(steerVal * 68)}deg)`;
      const absDeg = Math.round(Math.abs(deltaDeg));
      if (!this.tiltEnabled) setTiltStatus('TAP ENABLE');
      else if (Math.abs(steerVal) < 0.02) setTiltStatus('CENTER', 'active');
      else setTiltStatus(`${steerVal < 0 ? 'L' : 'R'} ${absDeg}°`, 'active');
    };
    const resetTilt = (recalibrate = false) => {
      this._tiltSmoothed = 0;
      this._tiltPrevTs = 0;
      if (recalibrate) this._needsTiltCal = true;
      if (this.prefs.steerMode === 'tilt') {
        this.steer = 0;
        updateTiltVisual(0, 0);
        this._scheduleSend();
      }
    };

    this._onOrient = e => {
      if (!this.tiltEnabled || this.prefs.steerMode !== 'tilt') return;
      const raw = extractTiltAxis(e);
      if (raw === null) return;
      clearTimeout(this._tiltWatchTimer);
      this._tiltWatchTimer = null;
      this.lastTiltRaw = raw;
      if (this._needsTiltCal) {
        this.tiltZero = raw;
        this._needsTiltCal = false;
        this._tiltSmoothed = 0;
        this._tiltPrevTs = performance.now();
      }
      const { steer: target, delta } = mapTiltToSteer(raw, this.tiltZero, {
        maxAngle: 26,
        sens: this.prefs.sens,
        deadzoneDeg: 2.8,
        curve: 1.3,
        invert: this.prefs.invertTilt
      });
      const now = performance.now();
      const dt = this._tiltPrevTs ? Math.min(0.1, Math.max(0.004, (now - this._tiltPrevTs) / 1000)) : 0.016;
      this._tiltPrevTs = now;
      const alpha = 1 - Math.exp(-18 * dt);
      const next = this._tiltSmoothed + (target - this._tiltSmoothed) * alpha;
      this._tiltSmoothed = target === 0 && Math.abs(next) < 0.015 ? 0 : next;
      this.steer = Math.max(-1, Math.min(1, this._tiltSmoothed));
      updateTiltVisual(this.steer, delta);
      this._scheduleSend();
    };
    window.addEventListener('deviceorientation', this._onOrient);

    this._onOrientChange = () => {
      if (this.tiltEnabled) {
        resetTilt(true);
        setTiltStatus('RE-CENTERED', 'active');
      }
    };
    window.addEventListener('orientationchange', this._onOrientChange);
    try { screen.orientation?.addEventListener?.('change', this._onOrientChange); } catch {}

    this._q('#trc-tilt-en').onclick = async e => {
      if (!this.tiltEnabled && typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        try {
          const res = await DeviceOrientationEvent.requestPermission();
          if (res !== 'granted') {
            e.target.textContent = 'DENIED';
            setTiltStatus('PERMISSION DENIED', 'err');
            return;
          }
        } catch {
          e.target.textContent = 'DENIED';
          setTiltStatus('SENSOR BLOCKED', 'err');
          return;
        }
      }
      this.tiltEnabled = !this.tiltEnabled;
      e.target.textContent = this.tiltEnabled ? 'TILT ACTIVE' : 'ENABLE TILT';
      e.target.classList.toggle('on', this.tiltEnabled);
      clearTimeout(this._tiltWatchTimer);
      if (this.tiltEnabled) {
        this._needsTiltCal = true;
        this._tiltSmoothed = 0;
        this._tiltPrevTs = 0;
        setTiltStatus('CALIBRATING...', 'active');
        this._tiltWatchTimer = setTimeout(() => {
          if (this.tiltEnabled && this.lastTiltRaw === null) {
            setTiltStatus('NO SENSOR', 'err');
          }
        }, 1600);
      } else {
        this._needsTiltCal = false;
        this.steer = 0;
        this._tiltSmoothed = 0;
        updateTiltVisual(0, 0);
        this._scheduleSend();
      }
    };
    this._q('#trc-tilt-cal').onclick = () => {
      if (this.lastTiltRaw !== null) this.tiltZero = this.lastTiltRaw;
      else this._needsTiltCal = true;
      resetTilt(false);
      this.api.vibrate(14);
      setTiltStatus(this.tiltEnabled ? 'CENTER' : 'TAP ENABLE', this.tiltEnabled ? 'active' : '');
    };
    this._q('#trc-tilt-inv').onclick = () => {
      this.prefs.invertTilt = !this.prefs.invertTilt;
      storage.set('tr_ctrl_prefs', this.prefs);
      this._applyPrefs();
      resetTilt(false);
    };
    this._q('#trc-tilt-fb').onclick = () => {
      this.tiltEnabled = false;
      clearTimeout(this._tiltWatchTimer);
      this.prefs.steerMode = 'buttons';
      this.steer = 0;
      this._tiltSmoothed = 0;
      storage.set('tr_ctrl_prefs', this.prefs);
      this._applyPrefs();
      this._scheduleSend();
    };

    // Layout editor controls
    const setEdit = v => {
      this.isEditing = v;
      this._q('#trc-editbar').classList.toggle('hidden', !v);
      this._qa('.trc-b').forEach(b => b.classList.toggle('editing', v));
      if (v) this._showTab('drive');
    };
    this._q('#trc-edit-open').onclick = () => setEdit(true);
    this._q('#trc-done').onclick = () => { storage.set('tr_btn_layout', this.btnLayout); setEdit(false); };
    this._q('#trc-reset').onclick = () => {
      this.btnLayout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
      storage.set('tr_btn_layout', this.btnLayout);
      this._applyButtonLayout();
    };
    this._q('#trc-sc-inc').onclick = () => {
      this.btnLayout.scale = Math.min(1.4, Math.round((this.btnLayout.scale + 0.1) * 10) / 10);
      this._applyButtonLayout();
    };
    this._q('#trc-sc-dec').onclick = () => {
      this.btnLayout.scale = Math.max(0.7, Math.round((this.btnLayout.scale - 0.1) * 10) / 10);
      this._applyButtonLayout();
    };
    this._q('#trc-op-inc').onclick = () => {
      this.btnLayout.opacity = Math.min(1.0, Math.round((this.btnLayout.opacity + 0.1) * 10) / 10);
      this._applyButtonLayout();
    };
    this._q('#trc-op-dec').onclick = () => {
      this.btnLayout.opacity = Math.max(0.35, Math.round((this.btnLayout.opacity - 0.1) * 10) / 10);
      this._applyButtonLayout();
    };
  }

  _applyButtonLayout() {
    const sc = this.btnLayout.scale || 1.0;
    const op = this.btnLayout.opacity ?? 1.0;
    this._q('#trc-sc-lbl').textContent = Math.round(sc * 100) + '%';
    this._q('#trc-op-lbl').textContent = Math.round(op * 100) + '%';
    this._q('#trc-wrap')?.style.setProperty('--ctrl-op', String(op));
    for (const [k, pos] of Object.entries(this.btnLayout.buttons)) {
      const el = this._q('#trc-b-' + k);
      if (!el) continue;
      el.style.left = pos.x + '%';
      el.style.top = pos.y + '%';
      el.style.width = Math.round((pos.w || pos.size || 58) * sc) + 'px';
      el.style.height = Math.round((pos.h || pos.size || 58) * sc) + 'px';
    }
  }

  _bindGarage() {
    const sync = () => {
      storage.set('tr_car_cfg', this.carCfg);
      this._renderGarage();
      this.api.sendConfig({ carCfg: this.carCfg });
    };
    const cycleModel = dir => {
      const idx = (CARS.MODELS.findIndex(m => m.id === this.carCfg.model) + dir + CARS.MODELS.length) % CARS.MODELS.length;
      this.carCfg.model = CARS.MODELS[idx].id;
      sync();
    };
    const cycleOpt = (list, key) => {
      this.carCfg[key] = list[(list.indexOf(this.carCfg[key]) + 1) % list.length];
      sync();
    };
    this._q('#trc-prev').onclick = () => cycleModel(-1);
    this._q('#trc-next').onclick = () => cycleModel(1);
    this._q('#trc-finish').onclick = () => cycleOpt(CARS.FINISHES, 'finish');
    this._q('#trc-stripe').onclick = () => cycleOpt(CARS.STRIPES, 'stripe');
    this._q('#trc-wheel-opt').onclick = () => cycleOpt(CARS.WHEELS, 'wheel');
    this._q('#trc-spoiler').onclick = () => cycleOpt(CARS.SPOILERS, 'spoiler');
    this._q('#trc-glow').onclick = () => cycleOpt(CARS.GLOWS, 'glow');
    this._q('#trc-ready').onclick = () => {
      this.ready = !this.ready;
      this.api.vibrate(20);
      this.api.setReady(this.ready);
      this._renderGarage();
    };
  }

  _renderGarage() {
    const m = CARS.getModel(this.carCfg.model);
    this._q('#trc-model').textContent = m.name;
    this._q('#trc-desc').textContent = m.desc;
    this._q('#trc-stats').innerHTML = [
      ['SPEED', m.stats.speed], ['ACCEL', m.stats.accel], ['HANDLING', m.stats.handling],
      ['NITRO', m.stats.nitro], ['OFF-ROAD', m.stats.offroad]
    ].map(([l, v]) => `<div class="trc-srow"><span>${l}</span><div class="trc-bar"><i style="width:${v * 10}%"></i></div></div>`).join('');

    const paints = this._q('#trc-paints');
    paints.innerHTML = CARS.PAINTS.map(c =>
      `<div class="trc-sw ${this.carCfg.paint === c ? 'on' : ''}" data-c="${c}" style="background:${c}"></div>`
    ).join('');
    paints.querySelectorAll('.trc-sw').forEach(el => {
      el.onclick = () => {
        this.carCfg.paint = el.dataset.c;
        storage.set('tr_car_cfg', this.carCfg);
        this._renderGarage();
        this.api.sendConfig({ carCfg: this.carCfg });
      };
    });

    this._q('#trc-finish').textContent = this.carCfg.finish.toUpperCase();
    this._q('#trc-stripe').textContent = this.carCfg.stripe.toUpperCase();
    this._q('#trc-wheel-opt').textContent = this.carCfg.wheel.toUpperCase();
    this._q('#trc-spoiler').textContent = this.carCfg.spoiler.toUpperCase();
    this._q('#trc-glow').textContent = this.carCfg.glow === 'none' ? 'NONE' : 'ON';
    this._q('#trc-glow').style.color = this.carCfg.glow === 'none' ? '#fff' : this.carCfg.glow;

    const rBtn = this._q('#trc-ready');
    rBtn.classList.toggle('ready', this.ready);
    rBtn.textContent = this.ready ? 'READY! (TAP TO EDIT)' : 'TAP WHEN READY';
    this._updateGarage3DCar();
  }

  _bindOpts() {
    this._qa('[data-steer]').forEach(b => {
      b.onclick = () => {
        const nextMode = b.dataset.steer;
        this.prefs.steerMode = nextMode;
        this.steer = 0;
        this._tiltSmoothed = 0;
        if (nextMode === 'tilt' && this.tiltEnabled) this._needsTiltCal = true;
        storage.set('tr_ctrl_prefs', this.prefs);
        this._applyPrefs();
        this._scheduleSend();
      };
    });
    this._q('#trc-sens').oninput = e => {
      this.prefs.sens = parseFloat(e.target.value);
      storage.set('tr_ctrl_prefs', this.prefs);
      this._applyPrefs();
    };
    this._q('#trc-lefty').onclick = () => {
      this.prefs.lefty = !this.prefs.lefty;
      storage.set('tr_ctrl_prefs', this.prefs);
      this._applyPrefs();
      this.api.sendConfig({ lefty: Boolean(this.prefs.lefty) });
    };
  }

  _applyPrefs() {
    this._q('#trc-stick').classList.toggle('hidden', this.prefs.steerMode !== 'stick');
    this._q('#trc-wheel').classList.toggle('hidden', this.prefs.steerMode !== 'wheel');
    this._q('#trc-tilt').classList.toggle('hidden', this.prefs.steerMode !== 'tilt');
    this._q('#trc-steer-btns').classList.toggle('hidden', this.prefs.steerMode !== 'buttons');
    this._qa('[data-steer]').forEach(b => b.classList.toggle('on', b.dataset.steer === this.prefs.steerMode));
    this._q('#trc-sens').value = this.prefs.sens;
    this._q('#trc-sens-v').textContent = this.prefs.sens.toFixed(1);
    this._q('#trc-lefty').textContent = this.prefs.lefty ? 'ON' : 'OFF';
    this._q('#trc-lefty').classList.toggle('on', this.prefs.lefty);
    this._q('#trc-drive').classList.toggle('lefty', this.prefs.lefty);
    const invBtn = this._q('#trc-tilt-inv');
    if (invBtn) {
      invBtn.textContent = this.prefs.invertTilt ? 'INVERT: ON' : 'INVERT: OFF';
      invBtn.classList.toggle('on', Boolean(this.prefs.invertTilt));
    }
  }

  _drawGauge() {
    const c = this._q('#trc-gauge');
    if (!c) return;
    const g = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    g.clearRect(0, 0, w, h);

    const cx = 56;
    const cy = 78;
    const r = 42;
    const startA = Math.PI * 0.85;
    const spanA = Math.PI * 1.3;
    const rpmNorm = Math.max(0, Math.min(1, ((this.telView.rpm || 900) - 900) / 7100));

    g.lineWidth = 10;
    g.lineCap = 'round';
    g.strokeStyle = '#1e293b';
    g.beginPath();
    g.arc(cx, cy, r, startA, startA + spanA);
    g.stroke();

    g.strokeStyle = rpmNorm > 0.82 ? '#ef4444' : rpmNorm > 0.55 ? '#facc15' : '#22d3ee';
    g.beginPath();
    g.arc(cx, cy, r, startA, startA + spanA * rpmNorm);
    g.stroke();

    g.fillStyle = '#94a3b8';
    g.font = '700 13px "Rajdhani", "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'center';
    g.fillText('RPM', cx, cy + 10);

    g.fillStyle = '#f8fafc';
    g.font = '700 34px "Rajdhani", "Segoe UI", system-ui, sans-serif';
    g.textAlign = 'left';
    g.fillText(String(Math.round(this.telView.spd || 0)), 112, 56);
    g.fillStyle = '#22d3ee';
    g.font = '700 14px "Rajdhani", "Segoe UI", system-ui, sans-serif';
    g.fillText('KMH', 114, 78);
  }

  _initGarage3D() {
    const THREE = this.api.THREE;
    const canvas = this._q('#trc-gl');
    if (!THREE || !canvas) return;
    this._gRenderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this._gRenderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this._gScene = new THREE.Scene();
    this._gScene.add(new THREE.HemisphereLight(0xffffff, 0x1e293b, 1.6));
    const sun = new THREE.DirectionalLight(0xfff7ed, 1.8);
    sun.position.set(10, 15, 12);
    this._gScene.add(sun);

    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(5.2, 5.5, 0.4, 24),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 })
    );
    floor.position.y = -0.2;
    this._gScene.add(floor);

    this._gCam = new THREE.PerspectiveCamera(44, 1.6, 0.5, 50);
    this._gCam.position.set(7.5, 3.4, 7.5);
    this._gCam.lookAt(0, 0.7, 0);
    this._updateGarage3DCar();
    this._resizeGarage3D();
    CARS.preloadCarModel('hatchback').then(scene => {
      if (scene && this._gScene) this._updateGarage3DCar();
    });

    const loop = (nowTs) => {
      this._raf = requestAnimationFrame(loop);
      const dt = this._telPrevTs ? Math.min(0.08, Math.max(0.001, (nowTs - this._telPrevTs) / 1000)) : 0.016;
      this._telPrevTs = nowTs;
      const k = 1 - Math.exp(-14 * dt);
      this.telView.spd += (this.telTarget.spd - this.telView.spd) * k;
      this.telView.rpm += (this.telTarget.rpm - this.telView.rpm) * k;
      this.telView.nitro += (this.telTarget.nitro - this.telView.nitro) * k;
      this.telView.hull += (this.telTarget.hull - this.telView.hull) * k;
      if (Math.abs(this.telView.spd) < 0.35 && this.telTarget.spd === 0) this.telView.spd = 0;
      const drawKey = `${Math.round(this.telView.spd)}_${Math.round(this.telView.rpm / 25)}_${Math.round(this.telView.nitro)}_${Math.round(this.telView.hull)}`;
      if (drawKey !== this._telLastDrawKey) {
        this._telLastDrawKey = drawKey;
        this._drawGauge();
        const nf = this._q('#trc-nfill');
        if (nf) nf.style.width = `${Math.max(0, Math.min(100, Math.round(this.telView.nitro)))}%`;
        const hf = this._q('#trc-hfill');
        if (hf) {
          const hull = Math.max(0, Math.min(100, Math.round(this.telView.hull)));
          hf.style.width = `${hull}%`;
          hf.style.background = hull > 55
            ? 'linear-gradient(180deg,#86efac,#16a34a)'
            : hull > 25
              ? 'linear-gradient(180deg,#fde047,#d97706)'
              : 'linear-gradient(180deg,#fca5a5,#dc2626)';
        }
      }
      if (this._gMesh && !this._q('#trc-garage').classList.contains('hidden')) {
        this._gMesh.g.rotation.y += 0.015;
        this._gRenderer.render(this._gScene, this._gCam);
      }
    };
    this._raf = requestAnimationFrame(loop);
  }

  _resizeGarage3D() {
    if (!this._gRenderer || !this._gCam) return;
    const wrap = this._q('.trc-canvas-wrap');
    if (!wrap) return;
    const w = wrap.clientWidth || 240;
    const h = wrap.clientHeight || 110;
    this._gRenderer.setSize(w, h, false);
    this._gCam.aspect = w / h;
    this._gCam.updateProjectionMatrix();
  }

  _updateGarage3DCar() {
    if (!this._gScene || !this.api.THREE) return;
    if (this._gMesh) this._gScene.remove(this._gMesh.g);
    this._gMesh = CARS.buildCarMesh(this.api.THREE, this.carCfg, this.api.player?.color || '#22d3ee', false);
    this._gScene.add(this._gMesh.g);
  }

  onServerMessage(msg) {
    if (msg.type === 'game_fx') {
      if (msg.fx === 'crash') this.api.vibrate([40, 20, 40]);
      if (msg.fx === 'wreck') this.api.vibrate([120, 40, 120]);
      if (msg.fx === 'finish') this.api.vibrate([60, 40, 100]);
      if (msg.fx === 'powerup' || msg.fx === 'repair') this.api.vibrate([30, 20, 50]);
    } else if (msg.type === 'game_tel' && msg.tel) {
      const t = msg.tel;
      this.tel = t;
      this.telTarget.spd = Number(t.spd) || 0;
      this.telTarget.rpm = Number(t.rpm) || 900;
      this.telTarget.nitro = Math.max(0, Math.min(100, Number(t.nitro) || 0));
      this.telTarget.hull = Math.max(0, Math.min(100, 100 - Math.round(t.damage || 0)));
      const gd = this._q('#trc-gear-disp');
      if (gd) gd.textContent = t.displayGear || t.gear || 'D';
      const pos = this._q('#trc-pos');
      if (pos) pos.textContent = `${t.rank}${ord(t.rank)}/${t.total}`;
      const lap = this._q('#trc-lap');
      if (lap) lap.textContent = `L${t.lap}/${t.laps}`;
      const pwr = this._q('#trc-b-pwr');
      if (pwr) {
        pwr.textContent = t.powerup ? String(t.powerup).toUpperCase() : 'EMPTY';
        pwr.classList.toggle('pwr-ready', Boolean(t.powerup));
        pwr.classList.toggle('pwr-empty', !t.powerup);
      }
      if (t.state === 'race' || t.state === 'count') {
        this._syncGarageVisibility(true);
      }
    }
  }

  destroy() {
    clearInterval(this._hbIv);
    if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(this._raf);
    clearTimeout(this.pendTimer);
    clearTimeout(this._tiltWatchTimer);
    if (this._onOrient && typeof window !== 'undefined') window.removeEventListener('deviceorientation', this._onOrient);
    if (this._onVisBlur) {
      if (typeof window !== 'undefined') window.removeEventListener('blur', this._onVisBlur);
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this._onVisBlur);
    }
    if (this._onOrientChange && typeof window !== 'undefined') {
      window.removeEventListener('orientationchange', this._onOrientChange);
      try { screen.orientation?.removeEventListener?.('change', this._onOrientChange); } catch {}
    }
    if (this._gRenderer) {
      try { this._gRenderer.dispose(); } catch {}
    }
    if (this.root) this.root.innerHTML = '';
  }
}
