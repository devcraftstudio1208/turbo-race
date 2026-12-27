export class BaseGame {
  constructor(manifest) {
    this.manifest = manifest;
    this.ctx = null;
    this.settings = {};
    this.players = [];
    this.paused = false;
    this.running = false;
  }

  async initialize(context) {
    this.ctx = context;
  }

  async loadAssets() {}

  configure(settings = {}) {
    this.settings = { ...this.settings, ...settings };
  }

  preparePlayers(players = []) {
    this.players = players;
  }

  start() {
    this.running = true;
    this.paused = false;
  }

  update(_dt) {}

  render(_dt) {}

  handleInput(_playerId, _input) {}

  handleAction(_playerId, _action) {}

  handleKeyDown(_e) {}

  handleKeyUp(_e) {}

  pause() {
    this.paused = true;
  }

  resume() {
    this.paused = false;
  }

  resize(_w, _h) {}

  setQuality(_presetKey) {}

  finish(results = []) {
    this.running = false;
    if (this.ctx && this.ctx.onFinish) {
      this.ctx.onFinish(results);
    }
  }

  destroy() {
    this.running = false;
    this.paused = false;
  }
}
