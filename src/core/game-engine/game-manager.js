import { getGameManifest } from '../../games/registry/games.js';
import { EventEmitter } from '../utils/helpers.js';

export class GameManager extends EventEmitter {
  constructor(contextProvider) {
    super();
    this.contextProvider = contextProvider;
    this.activeGame = null;
    this.activeManifest = null;
    this.gameSettings = {};
  }

  async loadGame(gameId, initialSettings = null) {
    this.unloadCurrent();
    const manifest = getGameManifest(gameId);
    if (!manifest) throw new Error(`Unknown game: ${gameId}`);

    const mod = await import(manifest.entryPoint);
    const GameClass = mod.default;
    if (!GameClass) throw new Error(`Game module ${gameId} has no default export`);

    this.activeManifest = manifest;
    this.gameSettings = { ...manifest.defaultSettings, ...(initialSettings || {}) };
    this.activeGame = new GameClass(manifest);

    await this.activeGame.initialize(this.contextProvider());
    await this.activeGame.loadAssets();
    this.activeGame.configure(this.gameSettings);
    this.emit('loaded', { manifest, settings: this.gameSettings });
    return this.activeGame;
  }

  configure(settings) {
    this.gameSettings = { ...this.gameSettings, ...settings };
    if (this.activeGame) {
      this.activeGame.configure(this.gameSettings);
    }
    this.emit('configured', this.gameSettings);
  }

  preparePlayers(players) {
    if (this.activeGame) {
      this.activeGame.preparePlayers(players);
    }
  }

  start() {
    if (this.activeGame) {
      this.activeGame.start();
      this.emit('started', this.activeManifest);
    }
  }

  update(dt) {
    if (this.activeGame && this.activeGame.running && !this.activeGame.paused) {
      this.activeGame.update(dt);
    }
  }

  render(dt) {
    if (this.activeGame) {
      this.activeGame.render(dt);
    }
  }

  pause() {
    if (this.activeGame && !this.activeGame.paused) {
      this.activeGame.pause();
      this.emit('paused');
    }
  }

  resume() {
    if (this.activeGame && this.activeGame.paused) {
      this.activeGame.resume();
      this.emit('resumed');
    }
  }

  handleInput(playerId, input) {
    if (this.activeGame) this.activeGame.handleInput(playerId, input);
  }

  handleAction(playerId, action) {
    if (this.activeGame) this.activeGame.handleAction(playerId, action);
  }

  handleKeyDown(e) {
    if (this.activeGame) this.activeGame.handleKeyDown(e);
  }

  handleKeyUp(e) {
    if (this.activeGame) this.activeGame.handleKeyUp(e);
  }

  resize(w, h) {
    if (this.activeGame) this.activeGame.resize(w, h);
  }

  setQuality(presetKey) {
    if (this.activeGame) this.activeGame.setQuality(presetKey);
  }

  unloadCurrent() {
    if (this.activeGame) {
      try {
        this.activeGame.destroy();
      } catch (err) {
        console.error('[GameManager.unloadCurrent]', err);
      }
      this.activeGame = null;
      this.activeManifest = null;
    }
  }
}
