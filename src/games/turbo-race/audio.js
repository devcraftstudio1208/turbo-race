export class TurboRaceAudio {
  constructor(audioManager) {
    this.am = audioManager;
    this.engineOsc = null;
    this.engineSub = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.nitroOsc = null;
    this.nitroGain = null;
    this.lastCrash = 0;
  }

  _ensureSynth() {
    const c = this.am.ensure();
    if (!c) return null;
    if (!this.engineGain) {
      this.engineFilter = c.createBiquadFilter();
      this.engineFilter.type = 'lowpass';
      this.engineFilter.frequency.value = 260;

      this.engineGain = c.createGain();
      this.engineGain.gain.value = 0;

      this.engineOsc = c.createOscillator();
      this.engineOsc.type = 'sawtooth';
      this.engineOsc.frequency.value = 55;

      this.engineSub = c.createOscillator();
      this.engineSub.type = 'triangle';
      this.engineSub.frequency.value = 28;

      this.engineOsc.connect(this.engineFilter);
      this.engineSub.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.am.masterGain);

      this.engineOsc.start();
      this.engineSub.start();

      this.nitroOsc = c.createOscillator();
      this.nitroOsc.type = 'square';
      this.nitroOsc.frequency.value = 180;
      this.nitroGain = c.createGain();
      this.nitroGain.gain.value = 0;
      const nFilt = c.createBiquadFilter();
      nFilt.type = 'bandpass';
      nFilt.frequency.value = 600;
      this.nitroOsc.connect(nFilt);
      nFilt.connect(this.nitroGain);
      this.nitroGain.connect(this.am.masterGain);
      this.nitroOsc.start();
    }
    return c;
  }

  updateEngine(speedRatio, isNitro, active) {
    const c = this._ensureSynth();
    if (!c || !this.engineGain) return;
    const t = c.currentTime;
    if (!active || this.am.isMuted()) {
      this.engineGain.gain.setTargetAtTime(0, t, 0.05);
      this.nitroGain.gain.setTargetAtTime(0, t, 0.05);
      return;
    }
    const r = Math.max(0, Math.min(1.4, speedRatio));
    this.engineOsc.frequency.setTargetAtTime(52 + r * 115 + (isNitro ? 28 : 0), t, 0.05);
    this.engineSub.frequency.setTargetAtTime(26 + r * 57, t, 0.05);
    this.engineFilter.frequency.setTargetAtTime(240 + r * 620 + (isNitro ? 400 : 0), t, 0.05);
    this.engineGain.gain.setTargetAtTime(0.07 + r * 0.05, t, 0.05);
    this.nitroGain.gain.setTargetAtTime(isNitro ? 0.045 : 0, t, 0.04);
  }

  playHorn() {
    const c = this.am.ensure();
    if (!c || this.am.isMuted()) return;
    const t = c.currentTime;
    for (const freq of [370, 466]) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.12, t + 0.02);
      g.gain.setValueAtTime(0.12, t + 0.14);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
      o.connect(g);
      g.connect(this.am.masterGain);
      o.start(t);
      o.stop(t + 0.25);
    }
  }

  playCrash(intensity = 1) {
    const c = this.am.ensure();
    if (!c || this.am.isMuted()) return;
    const now = performance.now();
    if (now - this.lastCrash < 260) return;
    this.lastCrash = now;

    const t = c.currentTime;
    const dur = 0.22;
    const len = Math.max(1, Math.floor(c.sampleRate * dur));
    const buf = c.createBuffer(1, len, c.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    const filt = c.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(480, t);
    const g = c.createGain();
    g.gain.setValueAtTime(Math.min(0.32, 0.15 * intensity), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.am.masterGain);
    src.start(t);
  }

  playBeep(high = false) { this.am.playBeep(high); }
  playFinish() { this.am.playFinish(); }

  dispose() {
    try {
      if (this.engineOsc) this.engineOsc.stop();
      if (this.engineSub) this.engineSub.stop();
      if (this.nitroOsc) this.nitroOsc.stop();
    } catch {}
    this.engineOsc = null;
    this.engineSub = null;
    this.nitroOsc = null;
    this.engineGain = null;
    this.nitroGain = null;
  }
}
