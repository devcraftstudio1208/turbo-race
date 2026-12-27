import { iconSvg } from '../../core/ui/gaming-icons.js';

export default class TaajController {
  constructor(api) {
    this.api = api;
    this.root = null;
    this.inp = { left: false, right: false, jump: false, shoot: false };
    this.ready = Boolean(api.player?.ready);
    this._iv = null;
  }

  mount(container) {
    this.root = container;
    container.innerHTML = `
      <div class="trc-wrap">
        <div class="trc-subbar">
          <span id="t-status" class="hud-num" style="color:#facc15">0/3 CROWNS  •  RETURN HOME</span>
          <button type="button" class="c-pill ${this.ready ? 'on' : ''}" id="t-ready">${this.ready ? 'READY' : 'TAP READY'}</button>
        </div>
        <div class="pad-grid">
          <div class="act-round-pair">
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="t-left" aria-label="Move Left" title="Left">${iconSvg('arrowLeft', 'g-ico', 34)}</button>
            <button type="button" class="act-btn act-round act-icon-only act-slate" id="t-right" aria-label="Move Right" title="Right">${iconSvg('arrowRight', 'g-ico', 34)}</button>
          </div>
          <div class="act-round-pair">
            <button type="button" class="act-btn act-round act-icon-only act-green" id="t-jump" aria-label="Jump" title="Jump">${iconSvg('arrowUp', 'g-ico', 34)}</button>
            <button type="button" class="act-btn act-round act-icon-only act-red" id="t-shoot" aria-label="Shoot" title="Shoot">${iconSvg('crosshair', 'g-ico', 32)}</button>
          </div>
        </div>
      </div>
    `;

    const rBtn = container.querySelector('#t-ready');
    rBtn.onclick = () => {
      this.ready = !this.ready;
      this.api.setReady(this.ready);
      rBtn.classList.toggle('on', this.ready);
      rBtn.textContent = this.ready ? 'READY' : 'TAP READY';
    };

    const bindBtn = (id, key) => {
      const b = container.querySelector(id);
      b.onpointerdown = e => {
        e.preventDefault();
        b.setPointerCapture(e.pointerId);
        b.classList.add('on');
        this.inp[key] = true;
        this.api.vibrate(12);
        this.api.sendInput(this.inp);
      };
      const rel = () => {
        b.classList.remove('on');
        this.inp[key] = false;
        this.api.sendInput(this.inp);
      };
      b.onpointerup = b.onpointercancel = b.onlostpointercapture = rel;
    };

    bindBtn('#t-left', 'left');
    bindBtn('#t-right', 'right');
    bindBtn('#t-jump', 'jump');
    bindBtn('#t-shoot', 'shoot');

    this._iv = setInterval(() => this.api.sendInput(this.inp), 180);
  }

  onServerMessage(msg) {
    if (msg.type === 'game_tel') {
      const el = this.root?.querySelector('#t-status');
      if (el) {
        const target = msg.winningScore || 3;
        el.textContent = `${msg.score}/${target} CROWNS${msg.hasCrown ? '  •  RETURN HOME!' : ''}`;
      }
    }
  }

  destroy() {
    clearInterval(this._iv);
    if (this.root) this.root.innerHTML = '';
  }
}
