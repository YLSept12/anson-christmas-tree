// Original in-browser BGM engine (WebAudio). No audio files, no copied melodies.
// Migrated 1:1 from v1 public/js/music.js with a master volume bus and dispose().

export type TrackId = 'snow' | 'cocoa' | 'box';

export const TRACK_NAMES: Readonly<Record<TrackId, string>> = {
  snow: '雪夜柔光',
  cocoa: '热可可摇摆',
  box: '八音盒',
};

const NOTE = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

const N = {
  C3: 48,
  D3: 50,
  E3: 52,
  F3: 53,
  G3: 55,
  A3: 57,
  B3: 59,
  C4: 60,
  D4: 62,
  E4: 64,
  F4: 65,
  G4: 67,
  A4: 69,
  B4: 71,
  C5: 72,
  D5: 74,
  E5: 76,
  F5: 77,
  G5: 79,
  A5: 81,
  B5: 83,
  C6: 84,
  D6: 86,
  E6: 88,
  G6: 91,
  Eb4: 63,
  Ab3: 56,
  Bb3: 58,
  Bb4: 70,
  Db5: 73,
  Fs4: 66,
  Fs3: 54,
} as const;

interface TrackDefinition {
  readonly bpm: number;
  readonly beatsPerBar: number;
  schedule(eng: MusicEngine, bar: number, t0: number): void;
}

declare global {
  interface Window {
    __xtreeAudioCtx?: AudioContext | undefined;
    webkitAudioContext?: typeof AudioContext | undefined;
  }
}

const snowChords: readonly (readonly [number, number, number, number, number])[] = [
  [N.C3, N.E4, N.G4, N.B4, N.D5],
  [N.A3 - 12, N.E4, N.G4, N.B4, N.C5],
  [N.F3, N.A3, N.C4 + 12, N.E4 + 12, N.G4 + 12],
  [N.G3, N.B3, N.D4 + 12, N.A4, N.E5],
];

const snowMelody: readonly (readonly (readonly [number, number])[])[] = [
  [
    [0, N.E5],
    [1.5, N.D5],
    [2.5, N.C5],
  ],
  [
    [0, N.B4],
    [2, N.G4],
    [3, N.A4],
  ],
  [
    [0, N.C5],
    [1.5, N.E5],
    [3, N.D5],
  ],
  [
    [0, N.B4],
    [2.5, N.G4],
  ],
  [
    [0, N.A4],
    [1.5, N.C5],
    [2.5, N.E5],
  ],
  [
    [0, N.D5],
    [2, N.B4],
  ],
  [
    [0, N.C5],
    [1, N.A4],
    [2.5, N.G4],
  ],
  [
    [0, N.E4],
    [2, N.G4],
  ],
];

const TRACKS: Record<TrackId, TrackDefinition> = {
  snow: {
    bpm: 66,
    beatsPerBar: 4,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const chord = snowChords[bar % snowChords.length];
      if (!chord) return;
      eng.pad(chord.slice(1), t0, beat * 4.2, 0.045);
      eng.bass(chord[0], t0, 0.34, beat * 1.8);
      eng.bass(chord[0] + 7, t0 + beat * 2.5, 0.2, beat * 1.2);
      const arp: readonly number[] = [chord[2], chord[3], chord[4], chord[3]];
      arp.forEach((m, i) => eng.piano(m, t0 + beat * (0.5 + i), 0.2, 1.9));
      const mel = snowMelody[bar % snowMelody.length] ?? [];
      for (const [b, m] of mel) {
        eng.piano(m, t0 + beat * b, 0.42, 2.4);
        eng.bell(m + 12, t0 + beat * b, 0.1, 2.6);
      }
      if (bar % 4 === 3) {
        for (let i = 0; i < 4; i++) eng.bell(N.G6, t0 + beat * (3 + i * 0.25), 0.05, 0.7);
      }
    },
  },

  cocoa: {
    bpm: 138,
    beatsPerBar: 4,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const sw = (b: number): number => {
        const whole = Math.floor(b);
        const frac = b - whole;
        return t0 + beat * (whole + (frac === 0.5 ? 0.67 : frac));
      };
      const prog: readonly {
        readonly bass: readonly number[];
        readonly comp: readonly number[];
      }[] = [
        {
          bass: [N.G3 - 12, N.B3 - 12, N.D4 - 12, N.F4 - 12],
          comp: [N.Bb3 + 12, N.D4 + 12, N.F4 + 12, N.A4],
        },
        {
          bass: [N.C3, N.E3, N.G3, N.Bb3],
          comp: [N.E4, N.Bb3 + 12, N.D4 + 12, N.G4],
        },
        {
          bass: [N.F3 - 12, N.A3 - 12, N.C4 - 12, N.E4 - 12],
          comp: [N.A3 + 12, N.C4 + 12, N.E4 + 12, N.G4],
        },
        {
          bass: [N.D3, N.Fs3, N.A3, N.C4],
          comp: [N.Fs4, N.C4 + 12, N.E4 + 12, N.A4],
        },
      ];
      const ch = prog[bar % prog.length];
      if (!ch) return;
      ch.bass.forEach((m, i) => eng.bass(m, t0 + beat * i, 0.5, beat * 0.92));
      for (let i = 0; i < 4; i++) {
        eng.brush(t0 + beat * i, i % 2 ? 0.16 : 0.1);
        eng.brush(sw(i + 0.5), 0.07);
      }
      const stabs = bar % 2 === 0 ? [0, 1.5, 3] : [0.5, 2, 3.5];
      for (const b of stabs) {
        for (const m of ch.comp) eng.piano(m, sw(b), 0.17, 0.7);
      }
      const melodies: readonly (readonly (readonly [number, number])[])[] = [
        [
          [0, N.F4 + 12],
          [0.5, N.A4],
          [1, N.C5],
          [2, N.A4],
          [3, N.G4],
        ],
        [
          [0, N.E4 + 12],
          [1, N.G4],
          [1.5, N.Bb4],
          [2.5, N.A4],
          [3.5, N.G4],
        ],
        [
          [0, N.F4 + 12],
          [1, N.E4 + 12],
          [2, N.C5],
          [3, N.A4],
        ],
        [
          [0, N.D5],
          [0.5, N.C5],
          [1, N.A4],
          [2, N.Fs4],
          [3, N.A4],
        ],
      ];
      const mel = melodies[bar % melodies.length] ?? [];
      for (const [b, m] of mel) eng.vibes(m, sw(b), 0.4);
      if (bar % 4 === 3) eng.bell(N.C6, sw(3.5), 0.12, 1.2);
    },
  },

  box: {
    bpm: 92,
    beatsPerBar: 3,
    schedule(eng, bar, t0) {
      const beat = 60 / this.bpm;
      const chords: readonly (readonly [number, number, number])[] = [
        [N.C4, N.E4, N.G4],
        [N.A3, N.C4, N.E4],
        [N.F3 + 12, N.A3 + 12, N.C4 + 12],
        [N.G3, N.B3, N.D4 + 12],
      ];
      const ch = chords[bar % chords.length];
      if (!ch) return;
      eng.musicBox(ch[0] - 12, t0, 0.34);
      eng.musicBox(ch[1], t0 + beat, 0.2);
      eng.musicBox(ch[2], t0 + beat * 2, 0.2);
      const melodies: readonly (readonly (readonly [number, number])[])[] = [
        [
          [0, N.G4],
          [1, N.E4],
          [2, N.C4 + 12],
        ],
        [
          [0, N.B4],
          [1.5, N.A4],
          [2, N.G4],
        ],
        [
          [0, N.A4],
          [1, N.C5],
          [2, N.F4 + 12],
        ],
        [
          [0, N.E5],
          [1.5, N.D5],
          [2, N.B4],
        ],
      ];
      const mel = melodies[bar % melodies.length] ?? [];
      for (const [b, m] of mel) eng.musicBox(m, t0 + beat * b, 0.42);
    },
  },
};

export class MusicEngine {
  ctx: AudioContext | null = null;
  master: GainNode | null = null;
  masterBus: GainNode | null = null;
  trackGain: GainNode | null = null;
  reverb: ConvolverNode | null = null;
  reverbGain: GainNode | null = null;
  noiseBuf: AudioBuffer | null = null;
  current: TrackId = 'snow';
  playing = false;
  muted = false;
  ducked = false;
  timer: ReturnType<typeof setInterval> | null = null;
  nextBarTime = 0;
  bar = 0;
  baseVolume = 0.5;
  ambientMultiplier = 1;
  private disposed = false;
  private hiddenPaused = false;
  private visibilityBound = false;
  private ctxAbort: AbortController | null = null;
  private crackleTimer: ReturnType<typeof setTimeout> | null = null;
  private stateListeners = new Set<() => void>();
  private readonly onVisibilityChange = (): void => {
    this._handleVisibilityChange();
  };

  constructor() {
    this._bindVisibility();
  }

  onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private _notifyState(): void {
    for (const listener of this.stateListeners) {
      listener();
    }
  }

  private _bindVisibility(): void {
    if (this.visibilityBound || typeof document === 'undefined') return;
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    this.visibilityBound = true;
  }

  private _unbindVisibility(): void {
    if (!this.visibilityBound || typeof document === 'undefined') return;
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    this.visibilityBound = false;
  }

  private _startScheduler(): void {
    if (!this.ctx || !this.playing || this.muted || this.hiddenPaused || this.timer !== null) {
      return;
    }
    this.nextBarTime = Math.max(this.nextBarTime, this.ctx.currentTime + 0.08);
    this.timer = setInterval(() => this._schedule(), 90);
    this._schedule();
    this._startCrackleLoop();
  }

  private _stopScheduler(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this._stopCrackleLoop();
  }

  private _startCrackleLoop(): void {
    if (this.disposed || this.crackleTimer !== null) return;
    const delayMs = 7000 + Math.floor(Math.random() * 6000);
    this.crackleTimer = setTimeout(() => {
      this.crackleTimer = null;
      if (this.disposed || this.muted || this.hiddenPaused || !this.playing) return;
      this.playCampfireCrackle(true);
      this._startCrackleLoop();
    }, delayMs);
  }

  private _stopCrackleLoop(): void {
    if (this.crackleTimer !== null) {
      clearTimeout(this.crackleTimer);
      this.crackleTimer = null;
    }
  }

  private _handleVisibilityChange(): void {
    if (this.disposed || typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      if (this.playing) this.hiddenPaused = true;
      this._stopScheduler();
      if (this.ctx && this.ctx.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
      this._notifyState();
      return;
    }
    if (document.visibilityState === 'visible' && this.hiddenPaused) {
      this.hiddenPaused = false;
      if (this.playing && !this.muted && this.ctx) {
        void this.ensurePlaying();
      } else {
        this._notifyState();
      }
    }
  }

  init(): void {
    if (this.disposed || this.ctx) return;
    this._bindVisibility();
    if (window.__xtreeAudioCtx) {
      this.ctx = window.__xtreeAudioCtx;
    } else {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      window.__xtreeAudioCtx = this.ctx;
    }
    const ctx = this.ctx;
    this.ctxAbort?.abort();
    this.ctxAbort = new AbortController();
    ctx.addEventListener('statechange', () => this._notifyState(), {
      signal: this.ctxAbort.signal,
    });
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.masterBus = this.master;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 6;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this._impulse(2.4, 2.6);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.33;
    this.reverb.connect(this.reverbGain);
    this.reverbGain.connect(this.master);

    this.trackGain = ctx.createGain();
    this.trackGain.gain.value = 1;
    this.trackGain.connect(this.master);
    this.trackGain.connect(this.reverb);

    const len = ctx.sampleRate * 1;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      d[i] = Math.random() * 2 - 1;
    }
  }

  private _impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx;
    if (!ctx) {
      throw new Error('AudioContext not initialized');
    }
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay;
      }
    }
    return buf;
  }

  private _targetVolume(): number {
    if (this.muted || !this.playing) return 0;
    return this.baseVolume * this.ambientMultiplier * (this.ducked ? 0.32 : 1);
  }

  setAmbientMultiplier(multiplier: number, rampSeconds = 0.8): void {
    const clamped = Math.max(0.2, Math.min(1, Number.isFinite(multiplier) ? multiplier : 1));
    if (Math.abs(clamped - this.ambientMultiplier) < 0.001) return;
    this.ambientMultiplier = clamped;
    this._rampVolume(rampSeconds);
  }

  private _rampVolume(sec = 1.2): void {
    if (!this.ctx || !this.master) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setValueAtTime(this.master.gain.value, t);
    this.master.gain.linearRampToValueAtTime(this._targetVolume(), t + sec);
  }

  setMasterVolume(volume: number, rampSeconds = 0.25): void {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(volume) ? volume : 0.5));
    this.baseVolume = clamped;
    this._rampVolume(rampSeconds);
  }

  async start(track: TrackId = this.current): Promise<boolean> {
    if (this.disposed) return false;
    this.init();
    if (!this.ctx) return false;
    this.hiddenPaused = false;
    const state = this.ctx.state as string;
    if (!this.muted && (state === 'suspended' || state === 'interrupted')) {
      try {
        await Promise.race([this.ctx.resume(), new Promise<void>((r) => setTimeout(r, 800))]);
      } catch {
        // Ignore gesture-locked resume failures
      }
    }
    this.current = track;
    if (!this.playing) {
      this.playing = true;
      this.bar = 0;
      this.nextBarTime = this.ctx.currentTime + 0.08;
    }
    if (!this.muted && this.ctx.state === 'running') {
      this._startScheduler();
    }
    this._rampVolume(1.6);
    this._notifyState();
    return true;
  }

  switchTrack(track: TrackId): void {
    if (track === this.current) return;
    this.current = track;
    this.bar = 0;
    if (
      !this.muted &&
      !this.hiddenPaused &&
      this.ctx &&
      this.trackGain &&
      this.playing &&
      this.ctx.state === 'running'
    ) {
      const t = this.ctx.currentTime;
      this.trackGain.gain.cancelScheduledValues(t);
      this.trackGain.gain.setValueAtTime(this.trackGain.gain.value, t);
      this.trackGain.gain.linearRampToValueAtTime(0.15, t + 0.25);
      this.trackGain.gain.linearRampToValueAtTime(1, t + 0.9);
      this.nextBarTime = Math.max(this.nextBarTime, t + 0.3);
    }
    this._notifyState();
  }

  isAudible(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running' && this.playing && !this.muted);
  }

  async ensurePlaying(): Promise<boolean> {
    if (this.disposed) return false;
    if (this.muted) {
      this._notifyState();
      return false;
    }
    if (!this.playing) return this.start(this.current);
    if (this.ctx && this.ctx.state !== 'running') {
      try {
        await Promise.race([this.ctx.resume(), new Promise<void>((r) => setTimeout(r, 800))]);
      } catch {
        // Ignore blocked resume
      }
    }
    if (this.ctx && this.ctx.state === 'running' && !this.hiddenPaused && !this.muted) {
      this._startScheduler();
    }
    this._rampVolume(0.6);
    this._notifyState();
    return this.isAudible();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this._stopScheduler();
    } else if (this.playing && !this.hiddenPaused && this.ctx && this.ctx.state === 'running') {
      this._startScheduler();
    }
    this._rampVolume(0.4);
    this._notifyState();
  }

  setDucked(ducked: boolean): void {
    this.ducked = ducked;
    this._rampVolume(0.5);
    this._notifyState();
  }

  duck(ducked: boolean): void {
    this.setDucked(ducked);
  }

  stop(): void {
    this.playing = false;
    this.hiddenPaused = false;
    this._stopScheduler();
    this._rampVolume(0.2);
    this._notifyState();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.hiddenPaused = false;
    this._unbindVisibility();
    this.ctxAbort?.abort();
    this.ctxAbort = null;
    this.stateListeners.clear();
    this._stopScheduler();
    const ctx = this.ctx;
    this.master?.disconnect();
    this.trackGain?.disconnect();
    this.reverb?.disconnect();
    this.reverbGain?.disconnect();
    this.master = null;
    this.masterBus = null;
    this.trackGain = null;
    this.reverb = null;
    this.reverbGain = null;
    this.noiseBuf = null;
    this.ctx = null;
    if (ctx) {
      if (window.__xtreeAudioCtx === ctx) {
        Reflect.deleteProperty(window, '__xtreeAudioCtx');
      }
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {});
      }
    }
  }

  private _schedule(): void {
    if (!this.ctx || !this.playing) return;
    const def = TRACKS[this.current];
    const barDur = (60 / def.bpm) * def.beatsPerBar;
    if (this.nextBarTime < this.ctx.currentTime - barDur) {
      this.nextBarTime = this.ctx.currentTime + 0.05;
    }
    while (this.nextBarTime < this.ctx.currentTime + 0.45) {
      def.schedule(this, this.bar, this.nextBarTime);
      this.nextBarTime += barDur;
      this.bar++;
    }
  }

  piano(midi: number, t: number, vel = 0.5, dur = 1.6): void {
    if (!this.ctx || !this.trackGain) return;
    const ctx = this.ctx;
    const f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.5, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const o1 = ctx.createOscillator();
    o1.type = 'triangle';
    o1.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.32;
    const o3 = ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.value = f * 3.01;
    const g3 = ctx.createGain();
    g3.gain.value = 0.1;
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = 2600;
    o1.connect(flt);
    o2.connect(g2);
    g2.connect(flt);
    o3.connect(g3);
    g3.connect(flt);
    flt.connect(g);
    g.connect(this.trackGain);
    o1.start(t);
    o2.start(t);
    o3.start(t);
    o1.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
    o3.stop(t + dur + 0.05);
  }

  bell(midi: number, t: number, vel = 0.3, dur = 2.2): void {
    if (!this.ctx || !this.trackGain) return;
    const ctx = this.ctx;
    const f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel * 0.34, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.trackGain);
    for (const [mult, amp] of [
      [1, 1],
      [2.76, 0.42],
      [5.4, 0.16],
      [8.9, 0.05],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * mult;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
  }

  musicBox(midi: number, t: number, vel = 0.4): void {
    this.bell(midi + 12, t, vel * 0.8, 1.5);
  }

  pad(midis: readonly number[], t: number, dur: number, vel = 0.1): void {
    if (!this.ctx || !this.trackGain) return;
    const ctx = this.ctx;
    for (const m of midis) {
      for (const cents of [-4, 4]) {
        const o = ctx.createOscillator();
        o.type = 'sine';
        o.frequency.value = NOTE(m);
        o.detune.value = cents;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(vel, t + dur * 0.35);
        g.gain.linearRampToValueAtTime(0, t + dur);
        o.connect(g);
        g.connect(this.trackGain);
        o.start(t);
        o.stop(t + dur + 0.05);
      }
    }
  }

  bass(midi: number, t: number, vel = 0.5, dur = 0.42): void {
    if (!this.ctx || !this.trackGain) return;
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = NOTE(midi);
    const o2 = ctx.createOscillator();
    o2.type = 'triangle';
    o2.frequency.value = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.55, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(this.trackGain);
    o.start(t);
    o2.start(t);
    o.stop(t + dur + 0.05);
    o2.stop(t + dur + 0.05);
  }

  brush(t: number, vel = 0.12, open = false): void {
    if (!this.ctx || !this.trackGain || !this.noiseBuf) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const g = ctx.createGain();
    const dur = open ? 0.32 : 0.09;
    g.gain.setValueAtTime(vel, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(hp);
    hp.connect(g);
    g.connect(this.trackGain);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  vibes(midi: number, t: number, vel = 0.4): void {
    if (!this.ctx || !this.trackGain) return;
    const ctx = this.ctx;
    const f = NOTE(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vel * 0.42, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = f * 4.02;
    const g2 = ctx.createGain();
    g2.gain.value = 0.14;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.2;
    const lfoG = ctx.createGain();
    lfoG.gain.value = vel * 0.1;
    lfo.connect(lfoG);
    lfoG.connect(g.gain);
    o.connect(g);
    o2.connect(g2);
    g2.connect(g);
    g.connect(this.trackGain);
    o.start(t);
    o2.start(t);
    lfo.start(t);
    o.stop(t + 1.25);
    o2.stop(t + 1.25);
    lfo.stop(t + 1.25);
  }

  chimeGliss(t: number): void {
    if (!this.ctx) return;
    [N.E6, N.G6, N.C6 + 12].forEach((m, i) => this.bell(m, t + i * 0.07, 0.22, 1.4));
  }

  playEggChime(fresh: boolean): void {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    if (fresh) {
      [72, 76, 79, 84].forEach((n, i) => this.bell(n, t + i * 0.09, 0.22, 1.6));
    } else {
      this.bell(84, t, 0.12, 1.0);
    }
  }

  playGiftChime(): void {
    if (this.disposed || !this.ctx || this.muted || this.ctx.state !== 'running') return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    const t = this.ctx.currentTime;
    [N.C5, N.E5, N.G5, N.B5, N.C6].forEach((n, i) => this.bell(n, t + i * 0.085, 0.18, 1.55));
  }

  playLampSwitch(mode = 0): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (this.noiseBuf) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1850;
      bp.Q.value = 2.4;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.08, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.045);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t, Math.random() * 0.4);
      src.stop(t + 0.06);
    }
    const notes: readonly [number, number, number] = [N.G5, N.B5, N.D6];
    const base = notes[((mode % 3) + 3) % 3] ?? N.G5;
    this.bell(base, t + 0.02, 0.16, 1.0);
    this.bell(base + 7, t + 0.09, 0.09, 1.2);
  }

  playCocoaWarm(): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.bell(N.G4, t, 0.14, 1.05);
    this.bell(N.D5, t + 0.08, 0.12, 1.25);
  }

  playRobinChirp(): void {
    if (!this.ctx || !this.trackGain || this.muted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const chirp = (
      offset: number,
      f0: number,
      f1: number,
      f2: number,
      dur: number,
      amp: number,
    ): void => {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, t + offset);
      o.frequency.exponentialRampToValueAtTime(f1, t + offset + dur * 0.48);
      o.frequency.exponentialRampToValueAtTime(f2, t + offset + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + offset);
      g.gain.linearRampToValueAtTime(amp, t + offset + dur * 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, t + offset + dur);
      o.connect(g);
      if (this.trackGain) g.connect(this.trackGain);
      o.start(t + offset);
      o.stop(t + offset + dur + 0.02);
    };
    chirp(0.0, 2150, 3120, 2680, 0.095, 0.065);
    chirp(0.13, 2420, 3420, 2900, 0.115, 0.055);
  }

  playOwlHoot(): void {
    if (
      this.disposed ||
      !this.ctx ||
      !this.trackGain ||
      this.muted ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const dest = this.trackGain;
    const now = ctx.currentTime;

    const hootNote = (
      offset: number,
      fStart: number,
      fPeak: number,
      fEnd: number,
      dur: number,
      amp: number,
    ): void => {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(fStart, t0);
      osc.frequency.exponentialRampToValueAtTime(fPeak, t0 + dur * 0.25);
      osc.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

      const sub = ctx.createOscillator();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(fStart * 0.5, t0);
      sub.frequency.exponentialRampToValueAtTime(fEnd * 0.5, t0 + dur);

      const subGain = ctx.createGain();
      subGain.gain.value = 0.22;

      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = 820;

      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(amp, t0 + Math.min(0.065, dur * 0.28));
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      osc.connect(lpf);
      sub.connect(subGain);
      subGain.connect(lpf);
      lpf.connect(env);
      env.connect(dest);

      let remaining = 2;
      const cleanup = (): void => {
        remaining -= 1;
        if (remaining <= 0) {
          try {
            osc.disconnect();
            sub.disconnect();
            subGain.disconnect();
            lpf.disconnect();
            env.disconnect();
          } catch {
            // ignore already-disconnected nodes
          }
        }
      };
      osc.onended = cleanup;
      sub.onended = cleanup;

      osc.start(t0);
      sub.start(t0);
      osc.stop(t0 + dur + 0.03);
      sub.stop(t0 + dur + 0.03);
    };

    // Soft two-syllable winter owl "hoo — hooo"
    hootNote(0.0, 418, 446, 392, 0.21, 0.075);
    hootNote(0.29, 405, 428, 344, 0.48, 0.088);
  }

  playTrainWhistle(variant: 'near' | 'distant' = 'near'): void {
    if (
      this.disposed ||
      !this.ctx ||
      !this.trackGain ||
      this.muted ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const dest = this.trackGain;
    const now = ctx.currentTime;
    const isDistant = variant === 'distant';
    const volScale = isDistant ? 0.42 : 0.88;
    const cutoff = isDistant ? 1150 : 2200;

    // Gentle wooden/brass dual-tone miniature steam whistle ("toot — toooot")
    const notes: readonly (readonly [number, number, number])[] = isDistant
      ? [
          [0.0, 0.24, 0.85],
          [0.32, 0.44, 0.72],
        ]
      : [
          [0.0, 0.22, 0.92],
          [0.28, 0.48, 1.0],
        ];
    // Warm major-third vintage toy whistle chord (F5 + A5)
    const freqs = [698.46, 880.0] as const;

    for (const [offset, dur, weight] of notes) {
      const t0 = now + offset;
      const lpf = ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.value = cutoff;

      const env = ctx.createGain();
      const peak = 0.052 * volScale * weight;
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + 0.04);
      env.gain.setValueAtTime(peak * 0.9, t0 + dur * 0.72);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      lpf.connect(env);
      env.connect(dest);

      let remaining = freqs.length + (this.noiseBuf ? 1 : 0);
      const release = (): void => {
        remaining -= 1;
        if (remaining <= 0) {
          try {
            lpf.disconnect();
            env.disconnect();
          } catch {
            // ignore already-disconnected nodes
          }
        }
      };

      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f * 0.985, t0);
        osc.frequency.exponentialRampToValueAtTime(f, t0 + 0.045);
        osc.frequency.setValueAtTime(f, t0 + dur * 0.8);
        osc.frequency.exponentialRampToValueAtTime(f * 0.992, t0 + dur);
        og.gain.value = idx === 0 ? 0.58 : 0.42;
        osc.connect(og);
        og.connect(lpf);
        osc.onended = () => {
          try {
            osc.disconnect();
            og.disconnect();
          } catch {
            // ignore
          }
          release();
        };
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      });

      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = isDistant ? 1800 : 2800;
        bp.Q.value = 1.6;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.linearRampToValueAtTime(0.18, t0 + 0.025);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(0.18, dur * 0.6));
        src.connect(bp);
        bp.connect(ng);
        ng.connect(lpf);
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            ng.disconnect();
          } catch {
            // ignore
          }
          release();
        };
        src.start(t0, Math.random() * 0.4);
        src.stop(t0 + Math.min(0.22, dur));
      }
    }
  }

  playTrainCarClack(): void {
    if (this.disposed || !this.ctx || !this.master || this.muted || this.ctx.state !== 'running') {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const dest = this.master;
    const now = ctx.currentTime;
    // Soft wooden toy-car clack + gentle brass chime
    [0.0, 0.09].forEach((dt, idx) => {
      const t0 = now + dt;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(idx === 0 ? 290 : 340, t0);
      osc.frequency.exponentialRampToValueAtTime(140, t0 + 0.045);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.075 : 0.055, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.06);
      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(t0);
      osc.stop(t0 + 0.075);
    });
    this.bell(N.G5, now + 0.04, 0.08, 0.75);
  }

  playCampfireCrackle(subtle = true): void {
    if (
      this.disposed ||
      !this.ctx ||
      !this.master ||
      this.muted ||
      this.ctx.state !== 'running' ||
      !this.noiseBuf
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const dest = this.master;
    const now = ctx.currentTime;
    const pops = subtle ? [0.0, 0.09, 0.21] : [0.0, 0.055, 0.13, 0.22];
    const baseGain = subtle ? 0.022 : 0.046;
    for (let idx = 0; idx < pops.length; idx++) {
      const dt = pops[idx] ?? 0;
      const t0 = now + dt;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1150 + idx * 420 + Math.random() * 520;
      bp.Q.value = 2.2;
      const g = ctx.createGain();
      const peak = baseGain * (1 - idx * 0.14);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(peak, t0 + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.042);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.onended = () => {
        try {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore already-disconnected nodes
        }
      };
      src.start(t0, Math.random() * 0.55);
      src.stop(t0 + 0.055);
    }
  }

  playMarshmallowEat(): void {
    if (this.disposed || !this.ctx || !this.master || this.muted || this.ctx.state !== 'running') {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const dest = this.master;
    const now = ctx.currentTime;

    // Gentle caramelized exterior crisp bite
    if (this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2400;
      bp.Q.value = 1.9;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(0.055, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      src.connect(bp);
      bp.connect(g);
      g.connect(dest);
      src.onended = () => {
        try {
          src.disconnect();
          bp.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      src.start(now, Math.random() * 0.4);
      src.stop(now + 0.09);
    }

    // Warm cozy two-note sweet chime (G5 -> C6)
    const notes: readonly (readonly [number, number, number])[] = [
      [0.02, N.G5, 0.42],
      [0.11, N.C6, 0.58],
    ];
    for (const [offset, midi, dur] of notes) {
      const t0 = now + offset;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = NOTE(midi);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(0.068, t0 + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        try {
          osc.disconnect();
          g.disconnect();
        } catch {
          // ignore
        }
      };
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }
  }

  playHearthCrackle(): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running' || !this.noiseBuf) {
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [0.0, 0.06, 0.14, 0.24, 0.34].forEach((dt, idx) => {
      if (!this.noiseBuf || !this.master) return;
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
      src.connect(bp);
      bp.connect(g);
      g.connect(this.master);
      src.start(t + dt, Math.random() * 0.5);
      src.stop(t + dt + 0.07);
    });
  }

  playDoorKnock(): void {
    if (!this.ctx || !this.master || this.muted || this.ctx.state !== 'running') return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    [0.0, 0.13].forEach((dt, idx) => {
      if (!this.master) return;
      const o = ctx.createOscillator();
      o.type = 'triangle';
      const base = idx === 0 ? 175 : 152;
      o.frequency.setValueAtTime(base, t + dt);
      o.frequency.exponentialRampToValueAtTime(84, t + dt + 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t + dt);
      g.gain.linearRampToValueAtTime(idx === 0 ? 0.14 : 0.11, t + dt + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.075);
      o.connect(g);
      g.connect(this.master);
      o.start(t + dt);
      o.stop(t + dt + 0.085);

      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 520;
        bp.Q.value = 1.8;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t + dt);
        ng.gain.linearRampToValueAtTime(0.05, t + dt + 0.003);
        ng.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.032);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(this.master);
        src.start(t + dt, Math.random() * 0.4);
        src.stop(t + dt + 0.045);
      }
    });
  }

  playWindowChime(): void {
    if (!this.ctx || this.muted || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    this.bell(N.D5, t, 0.09, 0.85);
    this.bell(N.A5, t + 0.065, 0.07, 1.05);
  }

  playGingerbreadChime(): void {
    if (this.disposed || !this.ctx || !this.master || this.muted || this.ctx.state !== 'running') {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const notes: readonly (readonly [number, number, number, number])[] = [
      [0.0, N.E5, 0.14, 0.24],
      [0.085, N.A5, 0.12, 0.34],
    ];
    for (const [offset, midi, peak, dur] of notes) {
      const t0 = now + offset;
      const freq = NOTE(midi);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.linearRampToValueAtTime(peak, t0 + 0.007);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      gain.connect(this.master);

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, t0);

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(freq * 2.0, t0);
      const g2 = ctx.createGain();
      g2.gain.value = 0.26;

      osc1.connect(gain);
      osc2.connect(g2);
      g2.connect(gain);

      let remaining = 2;
      const release = (): void => {
        remaining -= 1;
        if (remaining <= 0) {
          try {
            osc1.disconnect();
            osc2.disconnect();
            g2.disconnect();
            gain.disconnect();
          } catch {
            // Ignore already-disconnected nodes
          }
        }
      };
      osc1.onended = release;
      osc2.onended = release;

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + dur + 0.03);
      osc2.stop(t0 + dur + 0.03);
    }
  }

  playPageTurn(direction: 'next' | 'prev' = 'next'): void {
    if (
      this.disposed ||
      !this.ctx ||
      !this.master ||
      this.muted ||
      this.ctx.state !== 'running' ||
      !this.noiseBuf
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const dur = 0.135;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(direction === 'next' ? 920 : 780, t);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.65;
    bp.frequency.setValueAtTime(direction === 'next' ? 1650 : 2150, t);
    bp.frequency.exponentialRampToValueAtTime(direction === 'next' ? 2750 : 1450, t + dur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.065, t + 0.028);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

    src.connect(hp);
    hp.connect(bp);
    bp.connect(gain);
    gain.connect(this.master);

    src.onended = () => {
      try {
        src.disconnect();
        hp.disconnect();
        bp.disconnect();
        gain.disconnect();
      } catch {
        // Ignore already-disconnected audio nodes
      }
    };

    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  playSleighBells(volumeScale = 1, variant: 'herald' | 'pass' | 'depart' = 'herald'): void {
    if (
      this.disposed ||
      !this.ctx ||
      !this.trackGain ||
      this.muted ||
      this.ctx.state !== 'running'
    ) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return;
    }
    const scale = Math.max(0.05, Math.min(1.5, Number.isFinite(volumeScale) ? volumeScale : 1));
    const ctx = this.ctx;
    const dest = this.trackGain;
    const now = ctx.currentTime;

    const pattern: readonly (readonly [number, number, number])[] =
      variant === 'herald'
        ? [
            [0.0, 0.45, 0.36],
            [0.18, 0.62, 0.42],
            [0.36, 0.55, 0.4],
            [0.56, 0.72, 0.52],
          ]
        : variant === 'depart'
          ? [
              [0.0, 0.65, 0.46],
              [0.2, 0.44, 0.42],
              [0.42, 0.28, 0.48],
            ]
          : [
              [0.0, 0.72, 0.36],
              [0.14, 0.92, 0.42],
              [0.28, 0.82, 0.38],
              [0.44, 1.0, 0.48],
              [0.62, 0.76, 0.44],
            ];

    const baseFreqs =
      variant === 'herald'
        ? [2637, 3136, 3951]
        : variant === 'depart'
          ? [2349, 2793, 3520]
          : [2637, 3322, 4186];

    for (const [offset, weight, dur] of pattern) {
      const t0 = now + offset;
      const hitGain = ctx.createGain();
      const peak = 0.042 * scale * weight;
      hitGain.gain.setValueAtTime(0.0001, t0);
      hitGain.gain.linearRampToValueAtTime(peak, t0 + 0.012);
      hitGain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      hitGain.connect(dest);

      let remainingNodes = baseFreqs.length + (this.noiseBuf ? 1 : 0);
      const releaseHit = (): void => {
        remainingNodes -= 1;
        if (remainingNodes <= 0) {
          try {
            hitGain.disconnect();
          } catch {
            // ignore already-disconnected nodes
          }
        }
      };

      baseFreqs.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * (1 + (idx === 1 ? 0.004 : idx === 2 ? -0.003 : 0));
        og.gain.value = idx === 0 ? 0.55 : idx === 1 ? 0.32 : 0.18;
        osc.connect(og);
        og.connect(hitGain);
        osc.onended = () => {
          try {
            osc.disconnect();
            og.disconnect();
          } catch {
            // ignore
          }
          releaseHit();
        };
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
      });

      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = variant === 'depart' ? 6200 : 7400;
        bp.Q.value = 4.2;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.linearRampToValueAtTime(0.24, t0 + 0.008);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.min(0.14, dur * 0.4));
        src.connect(bp);
        bp.connect(ng);
        ng.connect(hitGain);
        src.onended = () => {
          try {
            src.disconnect();
            bp.disconnect();
            ng.disconnect();
          } catch {
            // ignore
          }
          releaseHit();
        };
        src.start(t0, Math.random() * 0.45);
        src.stop(t0 + 0.16);
      }
    }
  }
}
