import { storage } from '../storage/local-storage.js';

class AudioManager {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.volume = Number(storage.get('trp_vol', 0.65));
    if (Number.isNaN(this.volume)) this.volume = 0.65;
    this.muted = Boolean(storage.get('trp_mute', false));
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  _applyGain() {
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    storage.set('trp_vol', this.volume);
    this._applyGain();
  }

  setMuted(m) {
    this.muted = Boolean(m);
    storage.set('trp_mute', this.muted);
    this._applyGain();
  }

  getVolume() { return this.volume; }
  isMuted() { return this.muted; }

  playTone(freq = 440, duration = 0.12, type = 'triangle', gainVal = 0.14, delay = 0) {
    const c = this.ensure();
    if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const osc = c.createOscillator();
    const g = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playSfx(file, fallbackFreq = 620) {
    if (this.muted) return;
    try {
      const a = new Audio(`public/audio/${file}`);
      a.volume = this.volume;
      a.play().catch(() => this.playTone(fallbackFreq, 0.08, 'sine', 0.1));
    } catch {
      this.playTone(fallbackFreq, 0.08, 'sine', 0.1);
    }
  }

  playClick() { this.playSfx('click.mp3', 620); }
  playJoin() { this.playSfx('confirm.mp3', 784); }
  playLeave() { this.playSfx('menu-close.mp3', 320); }
  playInvite() { this.playSfx('notification.mp3', 880); }
  playMenuOpen() { this.playSfx('menu-open.mp3', 520); }
  playError() { this.playSfx('error.mp3', 220); }
  playBeep(high = false) { this.playTone(high ? 880 : 440, high ? 0.34 : 0.16, 'square', 0.12); }
  playFinish() { this.playSfx('level-up.mp3', 1046); }
}

export const audioManager = new AudioManager();
