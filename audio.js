(function (global) {
    'use strict';

    let ctx = null;
    let masterGain = null;
    let engineOsc = null;
    let engineSub = null;
    let engineGain = null;
    let engineFilter = null;
    let nitroGain = null;
    let lastCrash = 0;

    let volume = parseFloat(localStorage.getItem('tr_vol') || '0.6');
    if (Number.isNaN(volume)) volume = 0.6;
    let muted = localStorage.getItem('tr_mute') === '1';

    function ensure() {
        if (!ctx) {
            const AC = global.AudioContext || global.webkitAudioContext;
            if (!AC) return null;
            ctx = new AC();
            masterGain = ctx.createGain();
            masterGain.gain.value = muted ? 0 : volume;
            masterGain.connect(ctx.destination);

            // Engine synth
            engineFilter = ctx.createBiquadFilter();
            engineFilter.type = 'lowpass';
            engineFilter.frequency.value = 260;

            engineGain = ctx.createGain();
            engineGain.gain.value = 0;

            engineOsc = ctx.createOscillator();
            engineOsc.type = 'sawtooth';
            engineOsc.frequency.value = 55;

            engineSub = ctx.createOscillator();
            engineSub.type = 'triangle';
            engineSub.frequency.value = 28;

            engineOsc.connect(engineFilter);
            engineSub.connect(engineFilter);
            engineFilter.connect(engineGain);
            engineGain.connect(masterGain);

            engineOsc.start();
            engineSub.start();

            // Nitro high whine
            const nitroOsc = ctx.createOscillator();
            nitroOsc.type = 'square';
            nitroOsc.frequency.value = 180;
            nitroGain = ctx.createGain();
            nitroGain.gain.value = 0;
            const nFilt = ctx.createBiquadFilter();
            nFilt.type = 'bandpass';
            nFilt.frequency.value = 600;
            nitroOsc.connect(nFilt);
            nFilt.connect(nitroGain);
            nitroGain.connect(masterGain);
            nitroOsc.start();
        }
        if (ctx.state === 'suspended') ctx.resume();
        return ctx;
    }

    function applyGain() {
        if (masterGain && ctx) {
            masterGain.gain.setTargetAtTime(muted ? 0 : volume, ctx.currentTime, 0.03);
        }
    }

    function setVolume(v) {
        volume = Math.max(0, Math.min(1, v));
        localStorage.setItem('tr_vol', String(volume));
        applyGain();
    }

    function setMuted(m) {
        muted = !!m;
        localStorage.setItem('tr_mute', muted ? '1' : '0');
        applyGain();
    }

    function updateEngine(speedRatio, isNitro, active) {
        if (!ctx || !engineGain) return;
        const t = ctx.currentTime;
        if (!active || muted) {
            engineGain.gain.setTargetAtTime(0, t, 0.05);
            nitroGain.gain.setTargetAtTime(0, t, 0.05);
            return;
        }
        const r = Math.max(0, Math.min(1.4, speedRatio));
        engineOsc.frequency.setTargetAtTime(52 + r * 115 + (isNitro ? 28 : 0), t, 0.05);
        engineSub.frequency.setTargetAtTime(26 + r * 57, t, 0.05);
        engineFilter.frequency.setTargetAtTime(240 + r * 620 + (isNitro ? 400 : 0), t, 0.05);
        engineGain.gain.setTargetAtTime(0.08 + r * 0.06, t, 0.05);
        nitroGain.gain.setTargetAtTime(isNitro ? 0.05 : 0, t, 0.04);
    }

    function playHorn() {
        const c = ensure();
        if (!c || muted) return;
        const t = c.currentTime;
        for (const freq of [370, 466]) {
            const o = c.createOscillator();
            const g = c.createGain();
            o.type = 'sawtooth';
            o.frequency.setValueAtTime(freq, t);
            g.gain.setValueAtTime(0.001, t);
            g.gain.linearRampToValueAtTime(0.14, t + 0.02);
            g.gain.setValueAtTime(0.14, t + 0.14);
            g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
            o.connect(g);
            g.connect(masterGain);
            o.start(t);
            o.stop(t + 0.25);
        }
    }

    function playCrash(intensity = 1) {
        const c = ensure();
        if (!c || muted) return;
        const now = performance.now();
        if (now - lastCrash < 260) return;
        lastCrash = now;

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
        g.gain.setValueAtTime(Math.min(0.35, 0.16 * intensity), t);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur);
        src.connect(filt);
        filt.connect(g);
        g.connect(masterGain);
        src.start(t);
    }

    function playBeep(high = false) {
        const c = ensure();
        if (!c || muted) return;
        const t = c.currentTime;
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(high ? 880 : 440, t);
        g.gain.setValueAtTime(0.12, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + (high ? 0.35 : 0.16));
        o.connect(g);
        g.connect(masterGain);
        o.start(t);
        o.stop(t + (high ? 0.36 : 0.17));
    }

    function playFinish() {
        const c = ensure();
        if (!c || muted) return;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, idx) => {
            const t = c.currentTime + idx * 0.11;
            const o = c.createOscillator();
            const g = c.createGain();
            o.type = 'square';
            o.frequency.setValueAtTime(f, t);
            g.gain.setValueAtTime(0.12, t);
            g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
            o.connect(g);
            g.connect(masterGain);
            o.start(t);
            o.stop(t + 0.26);
        });
    }

    global.TurboAudio = {
        ensure,
        setVolume,
        setMuted,
        getVolume: () => volume,
        isMuted: () => muted,
        updateEngine,
        playHorn,
        playCrash,
        playBeep,
        playFinish
    };
})(window);