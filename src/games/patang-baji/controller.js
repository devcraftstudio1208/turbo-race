import { storage } from '../../core/storage/local-storage.js';
import { iconSvg } from '../../core/ui/gaming-icons.js';

export default class PatangBajiController {
  constructor(api) {
    this.api = api;
    this.root = null;
    this.inp = { x: 0, y: 0, pull: false, release: false, cut: false, boost: false };
    this.kiteCfg = Object.assign({ shape: 'diamond', thread: 'glass' }, storage.get('trp_kite_cfg', {}));
    this.ready = Boolean(api.player?.ready);
    this._iv = null;
  }

  mount(container) {
    this.root = container;
    container.innerHTML = `
      <div class="trc-wrap">
        <div class="trc-subbar">
          <span id="pk-status" style="color:#facc15">0 PTS  •  0 CUTS</span>
          <div style="display:flex;gap:4px">
            <button type="button" class="c-pill" id="pk-shape">${this.kiteCfg.shape.toUpperCase()}</button>
            <button type="button" class="c-pill" id="pk-thread">${this.kiteCfg.thread.toUpperCase()}</button>
            <button type="button" class="c-icon-btn" id="pk-help" aria-label="How to Play" title="Help">${iconSvg('help', 'g-ico', 15)}</button>
            <button type="button" class="c-pill ${this.ready ? 'on' : ''}" id="pk-ready">${this.ready ? 'READY' : 'READY?'}</button>
          </div>
        </div>

        <div id="pk-tutorial" class="c-card" style="padding:12px;gap:8px;font-size:12px">
          <div style="font-weight:700;color:#facc15">HOW TO FLY &amp; CUT KITES</div>
          <div>• <b>UP / DOWN / LEFT / RIGHT</b>: Fly your kite toward a rival</div>
          <div>• <b>PULL</b> (hold): Drag the string tight to climb and add power</div>
          <div>• <b>RELEASE</b>: Let the manjha slip to drift with the wind</div>
          <div>• When your status shows <b>CUT READY!</b>, tap <b>CUT!</b> to whip the manjha across the rival's string</div>
          <div>• A clean cut drops their kite — watch the hand &amp; firki on the big screen!</div>
          <button class="c-pill on" id="pk-tut-ok" style="padding:8px">GOT IT — LET'S FLY!</button>
        </div>

        <div id="pk-controls" class="pad-grid hidden">
          <div class="dpad-round-grid">
            <div></div>
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="pk-up" aria-label="Fly Up" title="Up">${iconSvg('arrowUp', 'g-ico', 28)}</button>
            <div></div>
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="pk-left" aria-label="Fly Left" title="Left">${iconSvg('arrowLeft', 'g-ico', 28)}</button>
            <div></div>
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="pk-right" aria-label="Fly Right" title="Right">${iconSvg('arrowRight', 'g-ico', 28)}</button>
            <div></div>
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="pk-down" aria-label="Fly Down" title="Down">${iconSvg('arrowDown', 'g-ico', 28)}</button>
            <div></div>
          </div>
          <div class="act-round-grid">
            <button type="button" class="act-btn act-round act-green" id="pk-pull" aria-label="Pull">${iconSvg('pull', 'g-ico', 24)}<span class="act-lbl">PULL</span></button>
            <button type="button" class="act-btn act-round act-cyan" id="pk-rel" aria-label="Release">${iconSvg('wind', 'g-ico', 24)}<span class="act-lbl">RELEASE</span></button>
            <button type="button" class="act-btn act-round act-red" id="pk-cut" aria-label="Cut">${iconSvg('scissors', 'g-ico', 24)}<span class="act-lbl">CUT</span></button>
            <button type="button" class="act-btn act-round act-orange" id="pk-boost" aria-label="Boost">${iconSvg('bolt', 'g-ico', 24)}<span class="act-lbl">BOOST</span></button>
          </div>
        </div>
      </div>
    `;

    const tut = container.querySelector('#pk-tutorial');
    const ctrls = container.querySelector('#pk-controls');
    container.querySelector('#pk-tut-ok').onclick = () => {
      tut.classList.add('hidden');
      ctrls.classList.remove('hidden');
    };
    container.querySelector('#pk-help').onclick = () => {
      tut.classList.toggle('hidden');
      ctrls.classList.toggle('hidden');
    };

    const shapes = ['diamond', 'fighter', 'delta'];
    const threads = ['cotton', 'glass', 'titanium'];

    const syncCfg = () => {
      storage.set('trp_kite_cfg', this.kiteCfg);
      this.api.sendConfig({ kiteCfg: this.kiteCfg });
    };
    syncCfg();

    container.querySelector('#pk-shape').onclick = e => {
      this.kiteCfg.shape = shapes[(shapes.indexOf(this.kiteCfg.shape) + 1) % shapes.length];
      e.target.textContent = this.kiteCfg.shape.toUpperCase();
      syncCfg();
    };
    container.querySelector('#pk-thread').onclick = e => {
      this.kiteCfg.thread = threads[(threads.indexOf(this.kiteCfg.thread) + 1) % threads.length];
      e.target.textContent = this.kiteCfg.thread.toUpperCase();
      syncCfg();
    };

    const rBtn = container.querySelector('#pk-ready');
    rBtn.onclick = () => {
      this.ready = !this.ready;
      this.api.setReady(this.ready);
      rBtn.classList.toggle('on', this.ready);
      rBtn.textContent = this.ready ? 'READY' : 'READY?';
    };

    const dirs = { up: false, down: false, left: false, right: false };
    const updateDir = () => {
      this.inp.x = (dirs.right ? 1 : 0) - (dirs.left ? 1 : 0);
      this.inp.y = (dirs.up ? 1 : 0) - (dirs.down ? 1 : 0);
      this.api.sendInput(this.inp);
    };

    const bindDir = (id, key) => {
      const b = container.querySelector(id);
      b.onpointerdown = e => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('on'); dirs[key] = true; updateDir(); };
      const rel = () => { b.classList.remove('on'); dirs[key] = false; updateDir(); };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = rel;
    };
    bindDir('#pk-up', 'up');
    bindDir('#pk-down', 'down');
    bindDir('#pk-left', 'left');
    bindDir('#pk-right', 'right');

    const bindBtn = (id, key) => {
      const b = container.querySelector(id);
      b.onpointerdown = e => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        b.classList.add('on');
        this.inp[key] = true;
        this.api.vibrate(15);
        this.api.sendInput(this.inp);
      };
      const rel = () => {
        b.classList.remove('on');
        this.inp[key] = false;
        this.api.sendInput(this.inp);
      };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = rel;
    };
    bindBtn('#pk-pull', 'pull');
    bindBtn('#pk-rel', 'release');
    bindBtn('#pk-cut', 'cut');
    bindBtn('#pk-boost', 'boost');

    this._iv = setInterval(() => this.api.sendInput(this.inp), 180);
  }

  onServerMessage(msg) {
    if (msg.type === 'game_fx' && msg.fx === 'cut') {
      this.api.vibrate([80, 40, 80]);
    } else if (msg.type === 'game_tel') {
      const el = this.root?.querySelector('#pk-status');
      if (el) {
        const flag = msg.cutState ? '  •  KITE CUT!' : msg.cutReady ? '  •  CUT READY!' : '';
        el.textContent = `${msg.score} PTS  •  ${msg.cuts} CUTS  •  ${msg.tension}%${flag}`;
        el.style.color = msg.cutReady && !msg.cutState ? '#4ade80' : '#facc15';
      }
      const cutBtn = this.root?.querySelector('#pk-cut');
      if (cutBtn) {
        const hot = Boolean(msg.cutReady) && !msg.cutState;
        cutBtn.style.boxShadow = hot ? '0 0 0 3px #fde047, 0 0 18px rgba(253,224,71,0.8)' : '';
      }
      if (msg.cutReady && !this._wasReady && !msg.cutState) this.api.vibrate(30);
      this._wasReady = Boolean(msg.cutReady) && !msg.cutState;
    }
  }

  destroy() {
    clearInterval(this._iv);
    if (this.root) this.root.innerHTML = '';
  }
}
