// Fully synthesized WebAudio sound effects (no asset files).

class AudioSys {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.6;
    this.recent = 0; // simple voice limiting
    this.lastReset = 0;
  }
  init() {
    if (this.ctx) { this._wake(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    // Firefox (and Chrome) can leave the context suspended if it was created outside a gesture it
    // counts, or suspend it later (pointer lock, tab switch): resume it on every click / key press.
    const wake = () => this._wake();
    for (const ev of ['pointerdown', 'mousedown', 'keydown', 'touchstart']) window.addEventListener(ev, wake, true);
    document.addEventListener('visibilitychange', wake);
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(this.ctx.destination);
    const len = this.ctx.sampleRate * 2;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    // brown-ish noise for rumble
    this.brown = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const b = this.brown.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    // weather sounds go through their own volume and filter, so they can be muffled indoors
    this.wxBus = this.ctx.createGain();
    this.wxFilter = this.ctx.createBiquadFilter(); this.wxFilter.type = 'lowpass'; this.wxFilter.frequency.value = 18000;
    this.wxBus.connect(this.wxFilter); this.wxFilter.connect(this.master);
    this._loops = {};
    this._loadSamples();
  }

  // ---------- recorded weather sounds (assets/weather) ----------
  // Loaded in the background; anything asked for before a file arrives starts when it does.
  _loadSamples() {
    this.samples = {};
    const files = { rain: 'Weather_Rain_Loop', wind: 'Weather_Wind_Loop', thunder1: 'Weather_Thunder_01', thunder2: 'Weather_Thunder_02', thunder3: 'Weather_Thunder_03' };
    for (const [key, file] of Object.entries(files)) {
      fetch(`assets/weather/${file}.ogg`)
        .then((r) => (r.ok ? r.arrayBuffer() : null))
        .then((data) => (data ? this.ctx.decodeAudioData(data) : null))
        .then((buf) => { if (buf) { this.samples[key] = buf; this._applyWeather(); } })
        .catch(() => {}); // no file, no sound: the game carries on
    }
  }
  // rain and wind loops at these levels (0 = off, 1 = full), fading in and out over a second or two
  weather(rain, wind) { this._wx = { rain, wind }; this._applyWeather(); }
  _applyWeather() {
    if (!this.ctx || !this._wx) return;
    for (const key of ['rain', 'wind']) {
      const want = this._wx[key] || 0;
      let L = this._loops[key];
      if (want > 0 && !L && this.samples[key]) {
        const src = this.ctx.createBufferSource(); src.buffer = this.samples[key]; src.loop = true;
        const g = this.ctx.createGain(); g.gain.value = 0;
        src.connect(g); g.connect(this.wxBus);
        src.start(0, Math.random() * src.buffer.duration); // start somewhere in the loop
        L = this._loops[key] = { src, g };
      }
      if (L) L.g.gain.setTargetAtTime(want, this.ctx.currentTime, 0.8);
    }
  }
  stopWeather() {
    for (const L of Object.values(this._loops || {})) { try { L.src.stop(); } catch (e) {} L.src.disconnect(); }
    this._loops = {}; this._wx = null;
    if (this.ctx) this.setIndoor(false);
  }
  // indoors: the weather is heard through the walls, duller and quieter
  setIndoor(on) {
    if (!this.wxFilter || this._indoor === on) return;
    this._indoor = on;
    const t = this.ctx.currentTime;
    this.wxFilter.frequency.setTargetAtTime(on ? 700 : 18000, t, 0.2);
    this.wxBus.gain.setTargetAtTime(on ? 0.5 : 1, t, 0.2);
  }
  // a thunderclap from a strike `dist` metres away: it arrives at the speed of sound, and distant
  // thunder is quieter and has lost its crack (only the low rumble carries)
  thunder(dist) {
    if (!this.ctx) return;
    const keys = ['thunder1', 'thunder2', 'thunder3'].filter((k) => this.samples[k]);
    if (!keys.length) return;
    const src = this.ctx.createBufferSource(); src.buffer = this.samples[keys[Math.floor(Math.random() * keys.length)]];
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = Math.max(400, 6000 - dist * 1.8);
    const g = this.ctx.createGain(); g.gain.value = Math.max(0.25, Math.min(1, 1.25 - dist / 2600));
    src.connect(f); f.connect(g); g.connect(this.wxBus);
    src.start(this.ctx.currentTime + dist / 343);
  }
  _wake() {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') { try { this.ctx.resume(); } catch (e) {} }
  }
  ok() { return !!(this.ctx && this.ctx.state === 'running'); }
  setVolume(v) { this.volume = v; if (this.master) this.master.gain.value = v; }

  _voice() {
    if (!this.ctx) return false;
    const t = performance.now() / 1000;
    if (t - this.lastReset > 0.05) { this.lastReset = t; this.recent = 0; }
    if (this.recent > 6) return false;
    this.recent++;
    return true;
  }
  _out(vol, pan) {
    const g = this.ctx.createGain();
    g.gain.value = vol;
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan || 0));
      g.connect(p); p.connect(this.master);
    } else g.connect(this.master);
    return g;
  }
  _noiseBurst(out, { dur = 0.2, f = 1000, q = 1, type = 'bandpass', attack = 0.002, decay = 0.15, buf, gain = 1, rate = 1 }) {
    const c = this.ctx, t = c.currentTime;
    const src = c.createBufferSource();
    src.buffer = buf || this.noise;
    src.playbackRate.value = rate;
    const flt = c.createBiquadFilter();
    flt.type = type; flt.frequency.value = f; flt.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(flt); flt.connect(g); g.connect(out);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  }
  _thump(out, f0, f1, dur, gain) {
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator();
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + dur + 0.02);
  }

  // kind: 'rifle'|'smg'|'lmg'|'bolt'; dist in meters; pan -1..1
  gunshot(kind, dist = 0, pan = 0) {
    const near = dist < 2;
    // the player's own shot always plays; only distant gunfire is voice-limited
    if (near ? !this.ctx : !this._voice()) return;
    const vol = near ? 0.9 : Math.min(0.7, 18 / (dist + 12));
    if (vol < 0.02) return;
    const out = this._out(vol, pan);
    const far = Math.min(1, dist / 150);
    const base = { rifle: 1400, bolt: 1100, smg: 2000, lmg: 1600, pistol: 2200 }[kind] || 1500;
    this._noiseBurst(out, { f: base * (1 - far * 0.6), q: 0.7, decay: (kind === 'bolt' ? 0.32 : kind === 'smg' ? 0.11 : 0.2) + far * 0.3, gain: 1 });
    this._noiseBurst(out, { f: 300, type: 'lowpass', q: 0.5, decay: 0.25 + far * 0.4, gain: 0.8, buf: this.brown });
    if (near) this._thump(out, 160, 50, 0.12, 0.6);
  }
  // M1 Garand en-bloc clip ejecting after the last round
  ping() {
    if (!this.ctx) return;
    const out = this._out(0.22, 0.15);
    const c = this.ctx, t = c.currentTime + 0.06;
    [[2650, 1], [4120, 0.5], [6300, 0.25]].forEach(([f, a]) => {
      const o = c.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, c.currentTime); g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.5);
    });
  }
  explosion(dist = 0, pan = 0, big = false) {
    if (!this.ctx) return;
    const vol = Math.min(1, 60 / (dist + 30)) * (big ? 1.2 : 1);
    const out = this._out(vol, pan);
    this._noiseBurst(out, { f: 600 - Math.min(400, dist * 2), type: 'lowpass', q: 0.4, decay: 1.4, gain: 1, attack: 0.005 });
    this._noiseBurst(out, { f: 180, type: 'lowpass', q: 0.4, decay: 2.0, gain: 1, buf: this.brown, attack: 0.01 });
    this._thump(out, 90, 25, 0.8, 1);
  }
  whiz(pan = 0) {
    if (!this._voice()) return;
    const out = this._out(0.25, pan);
    this._noiseBurst(out, { f: 3500 + Math.random() * 2000, type: 'bandpass', q: 6, decay: 0.12, attack: 0.03, gain: 1 });
  }
  impact() {
    if (!this._voice()) return;
    const out = this._out(0.15, (Math.random() - 0.5));
    this._noiseBurst(out, { f: 2500, q: 2, decay: 0.05, gain: 1 });
  }
  hit() {
    if (!this.ctx) return;
    const out = this._out(0.35, 0);
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'square'; o.frequency.value = 1800;
    const g = c.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.07);
  }
  hurt() {
    if (!this.ctx) return;
    const out = this._out(0.5, 0);
    this._thump(out, 120, 40, 0.25, 0.8);
    this._noiseBurst(out, { f: 400, type: 'lowpass', decay: 0.2, gain: 0.6 });
  }
  click() {
    if (!this.ctx) return;
    const out = this._out(0.3, 0);
    this._noiseBurst(out, { f: 4000, q: 3, decay: 0.03, gain: 1 });
  }
  reload() {
    if (!this.ctx) return;
    [0, 0.35, 0.9].forEach((dt) => setTimeout(() => {
      if (!this.ctx) return;
      const out = this._out(0.35, 0);
      this._noiseBurst(out, { f: 3000 - dt * 1000, q: 4, decay: 0.05, gain: 1 });
    }, dt * 1000));
  }
  whistle() {
    if (!this.ctx) return;
    const out = this._out(0.18, 0);
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(1800, t); o.frequency.exponentialRampToValueAtTime(500, t + 1.6);
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 1.8);
  }
  ambient(on) {
    if (!this.ctx) return;
    if (on && !this._amb) {
      const src = this.ctx.createBufferSource(); src.buffer = this.brown; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500;
      const g = this.ctx.createGain(); g.gain.value = 0.08;
      src.connect(f); f.connect(g); g.connect(this.master); src.start();
      this._amb = { src, g };
    } else if (!on && this._amb) {
      try { this._amb.src.stop(); } catch (e) {}
      this._amb = null;
    }
  }
  // Campaign UI blip
  ui() {
    if (!this.ctx) return;
    const out = this._out(0.15, 0);
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(); o.type = 'triangle'; o.frequency.value = 660;
    const g = c.createGain(); g.gain.setValueAtTime(0.3, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
    o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.1);
  }
}

export const audio = new AudioSys();
