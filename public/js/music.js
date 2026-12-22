// Original in-browser BGM engine (WebAudio). No audio files, no copied melodies.
// Track vibes are inspired by current Instagram Christmas trends:
//  - "snow"  : soft snowy-night piano + bells (December Magic vibe)
//  - "cocoa" : lively warm swing (Hot Cocoa Swing vibe)
//  - "box"   : hidden music-box track (easter egg)
// All melodies/chord voicings below are written for this page.

const NOTE = (midi) => 440 * Math.pow(2, (midi - 69) / 12);
// midi helpers: C4=60
const N = {
  C3:48,D3:50,E3:52,F3:53,G3:55,A3:57,B3:59,
  C4:60,D4:62,E4:64,F4:65,G4:67,A4:69,B4:71,
  C5:72,D5:74,E5:76,F5:77,G5:79,A5:81,B5:83,
  C6:84,D6:86,E6:88,G6:91,
  Eb4:63,Ab3:56,Bb3:58,Bb4:70,Db5:73,Fs4:66,Fs3:54,
};

export class MusicEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.trackGain = null;
    this.current = 'snow';
    this.playing = false;
    this.muted = false;
    this.ducked = false;
    this.timer = null;
    this.nextBarTime = 0;
    this.bar = 0;
    this.baseVolume = 0.5;
  }

  init() {
    if (this.ctx) return;
    // Reuse the context unlocked inside the entry tap gesture (entry.js);
    // creating a fresh one here, after module load, would stay suspended
    // on iOS Safari / WeChat and the page would be silent.
    if (window.__xtreeAudioCtx) {
      this.ctx = window.__xtreeAudioCtx;
    } else {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      window.__xtreeAudioCtx = this.ctx;
    }
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    // gentle compressor so peaks never startle
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 6;
    this.master.connect(comp); comp.connect(ctx.destination);
    // generated-impulse reverb (snowy hall)
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.4, 2.6);
    this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.33;
    this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.master);
    this.trackGain = ctx.createGain(); this.trackGain.gain.value = 1;
    this.trackGain.connect(this.master);
    this.trackGain.connect(this.reverb);
    // noise buffer for brushes
    const len = ctx.sampleRate * 1;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  _impulse(seconds, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  _targetVolume() {
    if (this.muted || !this.playing) return 0;
    return this.baseVolume * (this.ducked ? 0.32 : 1);
  }
  _rampVolume(sec = 1.2) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(this._targetVolume(), t + sec);
  }

  async start(track = this.current) {
    this.init();
    if (!this.ctx) return false;
    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      // resume() can hang when called outside a gesture; never block on it.
      try {
        await Promise.race([
          this.ctx.resume(),
          new Promise((r) => setTimeout(r, 800)),
        ]);
      } catch {}
    }
    this.current = track;
    if (!this.playing) {
      this.playing = true;
      this.bar = 0;
      this.nextBarTime = this.ctx.currentTime + 0.08;
      this.timer = setInterval(() => this._schedule(), 90);
      this._schedule();
    }
    this._rampVolume(1.6);
    return true;
  }

  switchTrack(track) {
    if (track === this.current && this.playing) return;
    this.current = track;
    this.bar = 0;
    if (this.ctx && this.playing) {
      // quick dip so the change feels intentional
      const t = this.ctx.currentTime;
      this.trackGain.gain.cancelScheduledValues(t);
      this.trackGain.gain.setValueAtTime(this.trackGain.gain.value, t);
      this.trackGain.gain.linearRampToValueAtTime(0.15, t + 0.25);
      this.trackGain.gain.linearRampToValueAtTime(1, t + 0.9);
      this.nextBarTime = Math.max(this.nextBarTime, t + 0.3);
    }
  }

  // True only when sound can actually be heard right now.
  isAudible() {
    return !!(this.ctx && this.ctx.state === 'running' && this.playing && !this.muted);
  }
  // Call from any later user gesture: starts playback if it never got
  // going, or resumes a context iOS/WeChat suspended. Respects an
  // explicit mute (only resumes the clock so unmute is instant).
  async ensurePlaying() {
    if (!this.playing) return this.start(this.current);
    if (this.ctx && this.ctx.state !== 'running') {
      try {
        await Promise.race([
          this.ctx.resume(),
          new Promise((r) => setTimeout(r, 800)),
        ]);
      } catch {}
    }
    this._rampVolume(0.6);
    return this.isAudible();
  }

  setMuted(m) { this.muted = m; this._rampVolume(0.4); }
  setDucked(d) { this.ducked = d; this._rampVolume(0.5); }

  _schedule() {
    if (!this.ctx || !this.playing) return;
    const def = TRACKS[this.current];
    const barDur = (60 / def.bpm) * def.beatsPerBar;
    while (this.nextBarTime < this.ctx.currentTime + 0.45) {
      def.schedule(this, this.bar, this.nextBarTime);
      this.nextBarTime += barDur;
      this.bar++;
    }
  }

  // ---- instruments ----
  piano(midi, t, vel = 0.5, dur = 1.6) {
    const ctx = this.ctx, f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o1 = ctx.createOscillator(); o1.type = 'triangle'; o1.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2;
    const g2 = ctx.createGain(); g2.gain.value = 0.32;
    const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = f * 3.01;
    const g3 = ctx.createGain(); g3.gain.value = 0.1;
    const flt = ctx.createBiquadFilter(); flt.type = 'lowpass'; flt.frequency.value = 2600;
    o1.connect(flt); o2.connect(g2); g2.connect(flt); o3.connect(g3); g3.connect(flt);
    flt.connect(g); g.connect(this.trackGain);
    o1.start(t); o2.start(t); o3.start(t);
    o1.stop(t + dur + 0.05); o2.stop(t + dur + 0.05); o3.stop(t + dur + 0.05);
  }

  bell(midi, t, vel = 0.3, dur = 2.2) {
    const ctx = this.ctx, f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.34, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.trackGain);
    [[1, 1], [2.76, 0.42], [5.4, 0.16], [8.9, 0.05]].forEach(([mult, amp]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mult;
      const og = ctx.createGain(); og.gain.value = amp;
      o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 0.05);
    });
  }

  musicBox(midi, t, vel = 0.4) { this.bell(midi + 12, t, vel * 0.8, 1.5); }

  pad(midis, t, dur, vel = 0.1) {
    const ctx = this.ctx;
    midis.forEach((m) => {
      [-4, 4].forEach((cents) => {
        const o = ctx.createOscillator(); o.type = 'sine';
        o.frequency.value = NOTE(m); o.detune.value = cents;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel, t + dur * 0.35);
        g.gain.linearRampToValueAtTime(0, t + dur);
        o.connect(g); g.connect(this.trackGain);
        o.start(t); o.stop(t + dur + 0.05);
      });
    });
  }

  bass(midi, t, vel = 0.5, dur = 0.42) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = NOTE(midi);
    const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.55, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain(); g2.gain.value = 0.25;
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.trackGain);
    o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }

  brush(t, vel = 0.12, open = false) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 6500;
    const g = ctx.createGain();
    const dur = open ? 0.32 : 0.09;
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp); hp.connect(g); g.connect(this.trackGain);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
  }

  vibes(midi, t, vel = 0.4) {
    const ctx = this.ctx, f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.42, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 4.02;
    const g2 = ctx.createGain(); g2.gain.value = 0.14;
    // tremolo
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    const lfoG = ctx.createGain(); lfoG.gain.value = vel * 0.1;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(this.trackGain);
    o.start(t); o2.start(t); lfo.start(t);
    o.stop(t + 1.25); o2.stop(t + 1.25); lfo.stop(t + 1.25);
  }

  chimeGliss(t) { // sparkle for easter eggs / ornament placed
    if (!this.ctx) return;
    [N.E6, N.G6, N.C6 + 12].forEach((m, i) => this.bell(m, t + i * 0.07, 0.22, 1.4));
  }

  // ---- subtle T11 ambient micro-interaction SFX (respects mute, never interrupts BGM) ----
  playLampSwitch(mode = 0) {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    // soft mechanical lantern click
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 1850; bp.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      src.connect(bp); bp.connect(g); g.connect(this.master);
      src.start(t, Math.random() * 0.4); src.stop(t + 0.06);
    }
    const notes = [N.G5, N.B5, N.D6];
    const base = notes[((mode % 3) + 3) % 3];
    this.bell(base, t + 0.02, 0.16, 1.0);
    this.bell(base + 7, t + 0.09, 0.09, 1.2);
  }

  playCocoaWarm() {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.bell(N.G4, t, 0.14, 1.05);
    this.bell(N.D5, t + 0.08, 0.12, 1.25);
  }

  playRobinChirp() {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const chirp = (offset, f0, f1, f2, dur, amp) => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + offset);
      o.frequency.exponentialRampToValueAtTime(f1, t + offset + dur * 0.48);
      o.frequency.exponentialRampToValueAtTime(f2, t + offset + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + offset);
      g.gain.linearRampToValueAtTime(amp, t + offset + dur * 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + offset + dur);
      o.connect(g); g.connect(this.trackGain);
      o.start(t + offset); o.stop(t + offset + dur + 0.02);
    };
    chirp(0.0, 2150, 3120, 2680, 0.095, 0.065);
    chirp(0.13, 2420, 3420, 2900, 0.115, 0.055);
  }

  playHearthCrackle() {
    if (!this.ctx || this.muted || this.ctx.state !== 'running' || !this.noiseBuf) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [0.0, 0.06, 0.14, 0.24, 0.34].forEach((dt, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 950 + idx * 320 + Math.random() * 400;
      bp.Q.value = 1.6;
      const g = ctx.createGain();
      const peak = 0.075 * (1 - idx * 0.12);
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.linearRampToValueAtTime(peak, t + dt + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.055);
      src.connect(bp); bp.connect(g); g.connect(this.master);
      src.start(t + dt, Math.random() * 0.5); src.stop(t + dt + 0.07);
    });
  }
}

// ---------------- tracks (original compositions) ----------------
// 雪夜柔光 — slow, sparse piano + bells over warm major-9 chords.
const snowChords = [
  [N.C3, N.E4, N.G4, N.B4, N.D5],   // Cmaj9
  [N.A3 - 12, N.E4, N.G4, N.B4, N.C5], // Am9-ish
  [N.F3, N.A3, N.C4 + 12, N.E4 + 12, N.G4 + 12], // Fmaj9 (voiced up)
  [N.G3, N.B3, N.D4 + 12, N.A4, N.E5], // Gadd9
];
// original sparse melody, [beat, midi] per bar (4 bars loop, 2 phrases)
const snowMelody = [
  [[0, N.E5], [1.5, N.D5], [2.5, N.C5]],
  [[0, N.B4], [2, N.G4], [3, N.A4]],
  [[0, N.C5], [1.5, N.E5], [3, N.D5]],
  [[0, N.B4], [2.5, N.G4]],
  [[0, N.A4], [1.5, N.C5], [2.5, N.E5]],
  [[0, N.D5], [2, N.B4]],
  [[0, N.C5], [1, N.A4], [2.5, N.G4]],
  [[0, N.E4], [2, N.G4]],
];

const TRACKS = {
  snow: {
    bpm: 66, beatsPerBar: 4,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const chord = snowChords[bar % 4];
      eng.pad(chord.slice(1), t0, beat * 4.2, 0.045);
      eng.bass(chord[0], t0, 0.34, beat * 1.8);
      eng.bass(chord[0] + 7, t0 + beat * 2.5, 0.2, beat * 1.2);
      // gentle arpeggio
      const arp = [chord[2], chord[3], chord[4], chord[3]];
      arp.forEach((m, i) => eng.piano(m, t0 + beat * (0.5 + i), 0.2, 1.9));
      const mel = snowMelody[bar % snowMelody.length];
      mel.forEach(([b, m]) => {
        eng.piano(m, t0 + beat * b, 0.42, 2.4);
        eng.bell(m + 12, t0 + beat * b, 0.1, 2.6);
      });
      // occasional sleigh-bell sparkle on bar 4
      if (bar % 4 === 3) {
        for (let i = 0; i < 4; i++) eng.bell(N.G6, t0 + beat * (3 + i * 0.25), 0.05, 0.7);
      }
    },
  },

  // 热可可摇摆 — swing trio: walking bass, brushes, piano comping, vibes melody.
  cocoa: {
    bpm: 138, beatsPerBar: 4,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const sw = (b) => { // swing: offbeat 8ths delayed
        const whole = Math.floor(b), frac = b - whole;
        return t0 + beat * (whole + (frac === 0.5 ? 0.67 : frac));
      };
      // ii–V–I–VI in F, original voicings
      const prog = [
        { bass: [N.G3 - 12, N.B3 - 12, N.D4 - 12, N.F4 - 12], comp: [N.Bb3 + 12, N.D4 + 12, N.F4 + 12, N.A4] },
        { bass: [N.C3, N.E3, N.G3, N.Bb3], comp: [N.E4, N.Bb3 + 12, N.D4 + 12, N.G4] },
        { bass: [N.F3 - 12, N.A3 - 12, N.C4 - 12, N.E4 - 12], comp: [N.A3 + 12, N.C4 + 12, N.E4 + 12, N.G4] },
        { bass: [N.D3, N.Fs3, N.A3, N.C4], comp: [N.Fs4, N.C4 + 12, N.E4 + 12, N.A4] },
      ];
      const ch = prog[bar % 4];
      ch.bass.forEach((m, i) => eng.bass(m, t0 + beat * i, 0.5, beat * 0.92));
      // brushes: swing ride pattern
      for (let i = 0; i < 4; i++) {
        eng.brush(t0 + beat * i, i % 2 ? 0.16 : 0.1);
        eng.brush(sw(i + 0.5), 0.07);
      }
      // piano comping stabs (Charleston-ish, varied by bar)
      const stabs = bar % 2 === 0 ? [0, 1.5, 3] : [0.5, 2, 3.5];
      stabs.forEach((b) => ch.comp.forEach((m) => eng.piano(m, sw(b), 0.17, 0.7)));
      // original vibes melody (2-bar phrases, pentatonic over the changes)
      const mel = [
        [[0, N.F4 + 12], [0.5, N.A4], [1, N.C5], [2, N.A4], [3, N.G4]],
        [[0, N.E4 + 12], [1, N.G4], [1.5, N.Bb4], [2.5, N.A4], [3.5, N.G4]],
        [[0, N.F4 + 12], [1, N.E4 + 12], [2, N.C5], [3, N.A4]],
        [[0, N.D5], [0.5, N.C5], [1, N.A4], [2, N.Fs4], [3, N.A4]],
      ][bar % 4];
      mel.forEach(([b, m]) => eng.vibes(m, sw(b), 0.4));
      if (bar % 4 === 3) eng.bell(N.C6, sw(3.5), 0.12, 1.2); // sleigh wink
    },
  },

  // 八音盒 — hidden track, simple original music-box waltz.
  box: {
    bpm: 92, beatsPerBar: 3,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const chords = [
        [N.C4, N.E4, N.G4], [N.A3, N.C4, N.E4],
        [N.F3 + 12, N.A3 + 12, N.C4 + 12], [N.G3, N.B3, N.D4 + 12],
      ];
      const ch = chords[bar % 4];
      eng.musicBox(ch[0] - 12, t0, 0.34);
      eng.musicBox(ch[1], t0 + beat, 0.2);
      eng.musicBox(ch[2], t0 + beat * 2, 0.2);
      const mel = [
        [[0, N.G4], [1, N.E4], [2, N.C4 + 12]],
        [[0, N.B4], [1.5, N.A4], [2, N.G4]],
        [[0, N.A4], [1, N.C5], [2, N.F4 + 12]],
        [[0, N.E5], [1.5, N.D5], [2, N.B4]],
      ][bar % 4];
      mel.forEach(([b, m]) => eng.musicBox(m, t0 + beat * b, 0.42));
    },
  },
};

export const TRACK_NAMES = { snow: '雪夜柔光', cocoa: '热可可摇摆', box: '八音盒' };
