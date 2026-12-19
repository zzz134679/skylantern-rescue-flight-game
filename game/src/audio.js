// audio.js — every sound is synthesized with WebAudio: a piston engine whose
// pitch follows throttle and airspeed, wind that rises with speed, the chime
// of a ring, the whoosh of a wind current, warnings and fanfares. No files.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.engineOsc = null;
    this.engineGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.propOsc = null;
  }

  // Browsers only allow audio after a gesture; game.js calls this on the
  // first key press, click or touch.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a low-pass, plus a sub thump.
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;
    this.propOsc = ctx.createOscillator();
    this.propOsc.type = 'square';
    this.propOsc.frequency.value = 31;
    const propGain = ctx.createGain();
    propGain.gain.value = 0.5;
    this.engineOsc.connect(engineFilter);
    this.propOsc.connect(propGain).connect(engineFilter);
    engineFilter.connect(this.engineGain).connect(this.master);
    this.engineOsc.start();
    this.propOsc.start();
    this.engineFilter = engineFilter;

    // Wind: looping filtered noise, gain follows airspeed.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.82 + white * 0.18; // soften into a rushing hiss
      data[i] = last * 2.4;
    }
    const windSource = ctx.createBufferSource();
    windSource.buffer = noise;
    windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.0;
    windSource.connect(this.windFilter).connect(this.windGain).connect(this.master);
    windSource.start();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.9;
  }

  // Called every frame with the flight state.
  updateFlight(throttle, speedMs, inCurrent, jet) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = jet ? 90 + throttle * 260 + speedMs * 0.9 : 52 + throttle * 74 + speedMs * 0.35;
    this.engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
    this.propOsc.frequency.setTargetAtTime(rpm / 2, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(300 + throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(0.035 + throttle * 0.075, t, 0.12);
    const wind = Math.min(0.34, Math.max(0, (speedMs - 18) / 260)) + (inCurrent ? 0.09 : 0);
    this.windGain.gain.setTargetAtTime(wind, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(520 + speedMs * 9, t, 0.2);
  }

  tone(freq, start, length, type = 'sine', volume = 0.16, slideTo = null) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t0 = ctx.currentTime + start;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + length);
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + length);
    osc.connect(gain).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + length + 0.05);
  }

  ringChime(chain = 1) {
    const base = 660 * Math.pow(1.059, Math.min(chain, 8));
    this.tone(base, 0, 0.34, 'sine', 0.18);
    this.tone(base * 1.5, 0.07, 0.4, 'sine', 0.14);
    this.tone(base * 2, 0.14, 0.46, 'triangle', 0.1);
  }

  currentWhoosh() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windFilter.frequency.cancelScheduledValues(t);
    this.windFilter.frequency.setValueAtTime(480, t);
    this.windFilter.frequency.exponentialRampToValueAtTime(1900, t + 0.45);
    this.tone(392, 0, 0.5, 'triangle', 0.1, 784);
    this.tone(587, 0.1, 0.55, 'sine', 0.09, 1175);
  }

  pickupCall() {
    this.tone(523, 0, 0.22, 'triangle', 0.16);
    this.tone(659, 0.16, 0.22, 'triangle', 0.16);
    this.tone(784, 0.32, 0.4, 'triangle', 0.18);
  }

  stallWarning() {
    this.tone(880, 0, 0.13, 'square', 0.05);
    this.tone(880, 0.18, 0.13, 'square', 0.05);
  }

  thud(hard = false) {
    this.tone(hard ? 58 : 84, 0, hard ? 0.7 : 0.4, 'sine', 0.34, 34);
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.windGain.gain.cancelScheduledValues(t);
      this.windGain.gain.setValueAtTime(0.3, t);
      this.windGain.gain.exponentialRampToValueAtTime(0.01, t + 0.6);
    }
  }

  fanfare() {
    const notes = [523, 659, 784, 1047, 784, 1047];
    notes.forEach((freq, i) => this.tone(freq, i * 0.14, 0.55, 'triangle', 0.16));
    this.tone(1319, 0.86, 0.9, 'sine', 0.14);
  }

  click() {
    this.tone(740, 0, 0.07, 'triangle', 0.07);
  }
}
