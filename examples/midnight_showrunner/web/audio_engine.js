/**
 * Midnight Showrunner 2027 — Concert-Hall Web Audio Engine & Public-Domain New Year Orchestra
 *
 * Features:
 * 1. Studio Mastering Chain: DynamicsCompressor + 2.6s outdoor harbor stereo ConvolverNode reverb
 *    (with skyline slap-echo reflections) + binaural StereoPanner spatial fireworks positioning.
 * 2. Authentic Multi-Layer Pyrotechnic Foley: mortar cannon lift + black-powder propellant whoosh,
 *    concussive sub-bass detonation + air-absorption roar + delayed stereo Kamuro brocade crackles,
 *    and resonant bronze clocktower midnight bell partials.
 * 3. Expressive Concert Orchestra Instrument Synthesis (zero external audio files):
 *    - 5-harmonic Concert Grand Piano with felt-hammer transient & natural partial decay
 *    - Crystal Celesta / Glockenspiel shimmer doubling on climaxes
 *    - Vibrato-warmed Stereo Bowed String Ensemble + Warm French Horn swells
 *    - Sweeping Concert Harp chord arpeggios & resonant Timpani
 * 4. Recognizable 100% Public-Domain New Year Arrangements scheduled on a jitter-free lookahead clock:
 *    - `happy_new_year`: 《新年好 · Happy New Year》 (Traditional New Year waltz, lush 2-verse symphonic arrangement)
 *    - `auld_lang_syne`: 《友谊地久天长 · Auld Lang Syne》 (1788 Scottish traditional midnight anthem)
 *    - `new_year_carol`: 《祝你新年快乐 · Happy New Year Carol》 (16th-century traditional festive waltz)
 *    - `harbor_nocturne`: 《江畔星海 · Harbor Nocturne》 (Original poetic waterfront suite)
 */

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// Each bar has: { chord: [bassMidi, ...stringPadMidis], harp: [...], melody: [[midi, beats], ...] }
const SONGS = {
  happy_new_year: {
    name: "新年好 · Happy New Year",
    bpm: 112,
    beatsPerBar: 3,
    bars: [
      // Verse 1: Warm Concert Grand Piano + Soft Strings (F Major)
      { chord: [41, 53, 57, 60, 65], harp: [53, 57, 60, 65, 69], melody: [[65, 0.5], [65, 0.5], [65, 1.0], [60, 1.0]], energy: 0.55 },
      { chord: [41, 53, 57, 60, 65], harp: [53, 57, 60, 65, 69], melody: [[69, 0.5], [69, 0.5], [69, 1.0], [65, 1.0]], energy: 0.60 },
      { chord: [41, 53, 57, 60, 64], harp: [53, 57, 60, 65, 72], melody: [[65, 0.5], [69, 0.5], [72, 1.0], [72, 1.0]], energy: 0.72 },
      { chord: [36, 48, 55, 58, 64], harp: [48, 55, 58, 64, 67], melody: [[70, 0.5], [69, 0.5], [67, 2.0]], energy: 0.62 },
      { chord: [34, 46, 53, 58, 62], harp: [46, 53, 58, 62, 65], melody: [[67, 0.5], [69, 0.5], [70, 1.0], [70, 1.0]], energy: 0.70 },
      { chord: [41, 53, 57, 60, 65], harp: [53, 57, 60, 65, 69], melody: [[69, 0.5], [67, 0.5], [69, 1.0], [65, 1.0]], energy: 0.68 },
      { chord: [36, 48, 55, 58, 64], harp: [48, 55, 58, 64, 67], melody: [[65, 0.5], [69, 0.5], [67, 1.0], [60, 1.0]], energy: 0.74 },
      { chord: [41, 53, 57, 60, 65], harp: [53, 57, 60, 65, 69, 72], melody: [[64, 0.5], [67, 0.5], [65, 2.0]], energy: 0.76 },

      // Verse 2: Soaring Symphonic Climax (Octave-up Celesta + Full Strings + French Horn + Timpani!)
      { chord: [41, 53, 57, 60, 65, 69], harp: [53, 57, 60, 65, 69, 72], melody: [[77, 0.5], [77, 0.5], [77, 1.0], [72, 1.0]], energy: 0.88, celesta: true, horn: 60 },
      { chord: [41, 53, 57, 60, 65, 69], harp: [53, 57, 60, 65, 69, 72], melody: [[81, 0.5], [81, 0.5], [81, 1.0], [77, 1.0]], energy: 0.92, celesta: true, horn: 65 },
      { chord: [38, 50, 57, 60, 65, 69], harp: [50, 57, 60, 65, 69, 72], melody: [[77, 0.5], [81, 0.5], [84, 1.0], [84, 1.0]], energy: 0.98, celesta: true, horn: 69 },
      { chord: [36, 48, 55, 58, 64, 67], harp: [48, 55, 58, 64, 67, 72], melody: [[82, 0.5], [81, 0.5], [79, 2.0]], energy: 0.85, celesta: true, horn: 67 },
      { chord: [34, 46, 53, 58, 62, 65], harp: [46, 53, 58, 62, 65, 70], melody: [[79, 0.5], [81, 0.5], [82, 1.0], [82, 1.0]], energy: 0.94, celesta: true, horn: 70 },
      { chord: [41, 53, 57, 60, 65, 69], harp: [53, 57, 60, 65, 69, 72], melody: [[81, 0.5], [79, 0.5], [81, 1.0], [77, 1.0]], energy: 0.92, celesta: true, horn: 69 },
      { chord: [36, 48, 55, 58, 64, 67], harp: [48, 55, 58, 64, 67, 70], melody: [[77, 0.5], [81, 0.5], [79, 1.0], [72, 1.0]], energy: 0.96, celesta: true, horn: 67 },
      { chord: [41, 53, 57, 60, 65, 69], harp: [53, 57, 60, 65, 69, 72, 77], melody: [[76, 0.5], [79, 0.5], [77, 2.0]], energy: 1.0, celesta: true, horn: 65 },
    ],
  },

  auld_lang_syne: {
    name: "友谊地久天长 · Auld Lang Syne",
    bpm: 84,
    beatsPerBar: 4,
    bars: [
      { chord: [43, 55, 59, 62, 67], harp: [55, 59, 62, 67, 71], melody: [[67, 1.5], [66, 0.5], [67, 1.0], [71, 1.0]], energy: 0.64, horn: 59 },
      { chord: [38, 50, 57, 60, 66], harp: [50, 57, 60, 66, 69], melody: [[69, 1.5], [67, 0.5], [69, 1.0], [71, 1.0]], energy: 0.68 },
      { chord: [40, 52, 55, 59, 64], harp: [52, 55, 59, 64, 67], melody: [[67, 1.5], [67, 0.5], [71, 1.0], [74, 1.0]], energy: 0.74 },
      { chord: [36, 48, 55, 60, 64], harp: [48, 55, 60, 64, 67, 72], melody: [[76, 3.0], [76, 1.0]], energy: 0.82, celesta: true, horn: 64 },
      { chord: [43, 55, 59, 62, 67], harp: [55, 59, 62, 67, 71], melody: [[74, 1.5], [71, 0.5], [71, 1.0], [67, 1.0]], energy: 0.80, celesta: true },
      { chord: [38, 50, 57, 60, 66], harp: [50, 57, 60, 66, 69], melody: [[69, 1.5], [67, 0.5], [69, 1.0], [71, 1.0]], energy: 0.76 },
      { chord: [40, 52, 55, 60, 64], harp: [52, 55, 59, 64, 67], melody: [[67, 1.5], [64, 0.5], [64, 1.0], [62, 1.0]], energy: 0.76 },
      { chord: [43, 55, 59, 62, 67], harp: [55, 59, 62, 67, 71, 74], melody: [[67, 3.0], [76, 1.0]], energy: 0.86, celesta: true, horn: 59 },
      // Soaring Chorus ("For auld lang syne, my dear...")
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74], melody: [[74, 1.5], [71, 0.5], [71, 1.0], [67, 1.0]], energy: 0.92, celesta: true, horn: 67 },
      { chord: [38, 50, 57, 60, 66, 69], harp: [50, 57, 60, 66, 69, 74], melody: [[69, 1.5], [67, 0.5], [69, 1.0], [76, 1.0]], energy: 0.90, celesta: true, horn: 66 },
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74], melody: [[74, 1.5], [71, 0.5], [71, 1.0], [74, 1.0]], energy: 0.95, celesta: true, horn: 67 },
      { chord: [36, 48, 55, 60, 64, 67], harp: [48, 55, 60, 64, 67, 72, 76], melody: [[76, 3.0], [79, 1.0]], energy: 1.0, celesta: true, horn: 64 },
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74], melody: [[74, 1.5], [71, 0.5], [71, 1.0], [67, 1.0]], energy: 0.96, celesta: true, horn: 67 },
      { chord: [38, 50, 57, 60, 66, 69], harp: [50, 57, 60, 66, 69, 74], melody: [[69, 1.5], [67, 0.5], [69, 1.0], [71, 1.0]], energy: 0.90, celesta: true, horn: 66 },
      { chord: [36, 48, 55, 60, 64, 67], harp: [48, 55, 60, 64, 67], melody: [[67, 1.5], [64, 0.5], [64, 1.0], [62, 1.0]], energy: 0.88, celesta: true },
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74, 79], melody: [[67, 3.0], [62, 1.0]], energy: 0.95, celesta: true, horn: 67 },
    ],
  },

  new_year_carol: {
    name: "欢庆新年 · Festive Carol",
    bpm: 122,
    beatsPerBar: 3,
    bars: [
      { chord: [43, 55, 59, 62, 67], harp: [55, 59, 62, 67, 71], melody: [[67, 1.0], [67, 0.5], [69, 0.5], [67, 0.5], [66, 0.5]], energy: 0.72, celesta: true },
      { chord: [36, 48, 55, 60, 64], harp: [48, 55, 60, 64, 67], melody: [[64, 1.0], [64, 1.0], [64, 1.0]], energy: 0.70 },
      { chord: [45, 57, 61, 64, 69], harp: [57, 61, 64, 69, 73], melody: [[69, 1.0], [69, 0.5], [71, 0.5], [69, 0.5], [67, 0.5]], energy: 0.78, celesta: true },
      { chord: [38, 50, 57, 62, 66], harp: [50, 57, 62, 66, 69], melody: [[66, 1.0], [62, 1.0], [62, 1.0]], energy: 0.76 },
      { chord: [47, 54, 59, 63, 66], harp: [54, 59, 63, 66, 71], melody: [[71, 1.0], [71, 0.5], [72, 0.5], [71, 0.5], [69, 0.5]], energy: 0.86, celesta: true, horn: 63 },
      { chord: [40, 52, 55, 59, 64], harp: [52, 55, 59, 64, 67], melody: [[67, 1.0], [64, 1.0], [62, 0.5], [62, 0.5]], energy: 0.82 },
      { chord: [36, 48, 55, 60, 64], harp: [48, 55, 60, 64, 69], melody: [[64, 1.0], [69, 1.0], [66, 1.0]], energy: 0.88, celesta: true },
      { chord: [43, 55, 59, 62, 67], harp: [55, 59, 62, 67, 71, 74], melody: [[67, 2.0], [62, 1.0]], energy: 0.92, celesta: true, horn: 67 },
      // Festive Refrain ("Good tidings we bring... and a Happy New Year!")
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74], melody: [[67, 1.0], [67, 1.0], [67, 1.0]], energy: 0.90, celesta: true },
      { chord: [38, 50, 57, 62, 66, 69], harp: [50, 57, 62, 66, 69], melody: [[66, 2.0], [66, 1.0]], energy: 0.86, horn: 66 },
      { chord: [40, 52, 55, 59, 64, 67], harp: [52, 55, 59, 64, 67], melody: [[67, 1.0], [66, 1.0], [64, 1.0]], energy: 0.88 },
      { chord: [38, 50, 57, 62, 66, 69], harp: [50, 57, 62, 66, 69, 74], melody: [[62, 2.0], [69, 1.0]], energy: 0.84 },
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74], melody: [[71, 1.0], [69, 1.0], [67, 1.0]], energy: 0.94, celesta: true, horn: 67 },
      { chord: [38, 50, 57, 60, 66, 69], harp: [50, 57, 60, 66, 69], melody: [[74, 1.0], [62, 1.0], [62, 0.5], [62, 0.5]], energy: 0.92, celesta: true },
      { chord: [36, 48, 55, 60, 64, 69], harp: [48, 55, 60, 64, 69, 72], melody: [[64, 1.0], [69, 1.0], [66, 1.0]], energy: 0.96, celesta: true },
      { chord: [43, 55, 59, 62, 67, 71], harp: [55, 59, 62, 67, 71, 74, 79], melody: [[67, 2.0], [62, 1.0]], energy: 1.0, celesta: true, horn: 67 },
    ],
  },

  harbor_nocturne: {
    name: "江畔星海 · Harbor Nocturne",
    bpm: 80,
    beatsPerBar: 4,
    bars: [
      { chord: [38, 50, 57, 61, 64, 66], harp: [50, 57, 61, 64, 66, 73], melody: [[69, 1.0], [73, 1.0], [74, 1.5], [78, 0.5]], energy: 0.62, celesta: true },
      { chord: [37, 49, 57, 61, 64, 69], harp: [49, 57, 61, 64, 69, 73], melody: [[76, 2.0], [73, 1.0], [69, 1.0]], energy: 0.68 },
      { chord: [35, 47, 54, 57, 61, 66], harp: [47, 54, 57, 61, 66, 71], melody: [[69, 1.0], [71, 1.0], [73, 1.5], [74, 0.5]], energy: 0.75, celesta: true, horn: 61 },
      { chord: [31, 43, 50, 54, 57, 62], harp: [43, 50, 54, 57, 62, 66, 71], melody: [[71, 2.5], [69, 1.5]], energy: 0.80, horn: 59 },
    ],
  },
};

export class CinemaAudioEngine {
  constructor() {
    this.enabled = true;
    this.musicEnabled = true;
    this.sfxVolume = 0.85;
    this.musicVolume = 0.68;
    this.ctx = null;

    this.masterGain = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.reverbSend = null;
    this.noiseBuffer = null;

    // Default to beloved 《新年好 · Happy New Year》!
    this.songId = "happy_new_year";
    this.scoreIntensity = 0.55;
    this._barIndex = 0;
    this._nextBarTime = 0;
    this._schedulerTimer = null;
  }

  _ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this._buildStudioGraph();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    if (this.musicEnabled && !this._schedulerTimer) {
      this._startLookaheadScheduler();
    }
    return this.ctx;
  }

  unlockFromGesture() {
    this._ensureCtx();
  }

  _buildStudioGraph() {
    const ctx = this.ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -11;
    comp.knee.value = 20;
    comp.ratio.value = 5.5;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? 0.94 : 0.0;

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.sfxVolume;

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = this.musicEnabled ? this.musicVolume : 0.0;

    // Lush 2.6s outdoor waterfront stereo convolution reverb
    const convolver = ctx.createConvolver();
    convolver.buffer = this._createHarborImpulseResponse(ctx, 2.6);

    const reverbFilter = ctx.createBiquadFilter();
    reverbFilter.type = "lowpass";
    reverbFilter.frequency.value = 3200;

    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.48;

    this.reverbSend = ctx.createGain();
    this.reverbSend.gain.value = 0.72;

    this.sfxBus.connect(comp);
    this.musicBus.connect(comp);
    this.sfxBus.connect(this.reverbSend);
    this.musicBus.connect(this.reverbSend);
    this.reverbSend.connect(convolver);
    convolver.connect(reverbFilter);
    reverbFilter.connect(reverbReturn);
    reverbReturn.connect(comp);
    comp.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Pre-generate 2s warm pink/white stereo noise buffer
    const len = Math.floor(ctx.sampleRate * 2.0);
    this.noiseBuffer = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = this.noiseBuffer.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.45) * 0.9));
      }
    }
  }

  _createHarborImpulseResponse(ctx, durationSec) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * durationSec);
    const ir = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        let env = Math.pow(1 - t, 2.55);
        const sec = i / rate;
        if (Math.abs(sec - 0.115 - ch * 0.014) < 0.009) env += 0.32;
        if (Math.abs(sec - 0.24 - ch * 0.018) < 0.010) env += 0.20;
        const n = (Math.random() * 2 - 1) * env;
        lp = lp * 0.68 + n * 0.32;
        d[i] = lp;
      }
    }
    return ir;
  }

  setEnabled(on) {
    this.enabled = Boolean(on);
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.94 : 0.0, this.ctx.currentTime, 0.05);
    }
  }

  setMusicEnabled(on) {
    this.musicEnabled = Boolean(on);
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.musicEnabled ? this.musicVolume : 0.0, this.ctx.currentTime, 0.12);
    }
    if (this.musicEnabled && this.ctx && !this._schedulerTimer) {
      this._startLookaheadScheduler();
    }
  }

  setVolumes({ sfx, music } = {}) {
    if (typeof sfx === "number") {
      this.sfxVolume = Math.max(0, Math.min(1, sfx));
      if (this.sfxBus && this.ctx) {
        this.sfxBus.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.05);
      }
    }
    if (typeof music === "number") {
      this.musicVolume = Math.max(0, Math.min(1, music));
      if (this.musicBus && this.ctx) {
        this.musicBus.gain.setTargetAtTime(this.musicEnabled ? this.musicVolume : 0.0, this.ctx.currentTime, 0.08);
      }
    }
  }

  setSong(songId) {
    if (!SONGS[songId]) return;
    if (this.songId !== songId) {
      this.songId = songId;
      this._barIndex = 0;
      if (this.ctx) {
        this._nextBarTime = this.ctx.currentTime + 0.08;
      }
    }
  }

  // Called by Gala movements: smoothly scales orchestral richness without overwriting user's chosen song!
  setScoreTheme(_theme, intensity = null) {
    if (typeof intensity === "number") {
      this.scoreIntensity = Math.max(0.3, Math.min(1.0, intensity));
    }
  }

  setScoreIntensity(intensity) {
    this.scoreIntensity = Math.max(0.3, Math.min(1.0, Number(intensity) || 0.55));
  }

  _makePanner(ctx, xNorm = 0.5, bus = this.sfxBus) {
    if (typeof ctx.createStereoPanner === "function") {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-0.82, Math.min(0.82, (xNorm - 0.5) * 1.55));
      p.connect(bus);
      return p;
    }
    return bus;
  }

  // --- Pyrotechnic Foley ---
  playLaunch(xNorm = 0.5) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this._makePanner(ctx, xNorm);

    const kick = ctx.createOscillator();
    const kGain = ctx.createGain();
    kick.type = "sine";
    kick.frequency.setValueAtTime(116 + Math.random() * 18, now);
    kick.frequency.exponentialRampToValueAtTime(34, now + 0.12);
    kGain.gain.setValueAtTime(0.16, now);
    kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    kick.connect(kGain);
    kGain.connect(out);
    kick.start(now);
    kick.stop(now + 0.15);

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(2200, now + 0.22);
    filter.frequency.exponentialRampToValueAtTime(920, now + 0.45);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.068, now + 0.045);
    nGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.47);

    src.connect(filter);
    filter.connect(nGain);
    nGain.connect(out);
    src.start(now, Math.random() * 0.6, 0.5);
  }

  playBurst(intensity = 1.0, { xNorm = 0.5, shape = "chrysanthemum" } = {}) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const power = Math.max(0.45, Math.min(1.5, intensity));
    const out = this._makePanner(ctx, xNorm);

    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = "sine";
    sub.frequency.setValueAtTime(84 + Math.random() * 14, now);
    sub.frequency.exponentialRampToValueAtTime(22, now + 0.36);
    subGain.gain.setValueAtTime(0.26 * power, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.44);

    const roar = ctx.createBufferSource();
    roar.buffer = this.noiseBuffer;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(1900, now);
    lp.frequency.exponentialRampToValueAtTime(185, now + 0.82);

    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.001, now);
    rGain.gain.linearRampToValueAtTime(0.28 * power, now + 0.008);
    rGain.gain.exponentialRampToValueAtTime(0.001, now + 0.90);

    roar.connect(lp);
    lp.connect(rGain);
    rGain.connect(out);
    roar.start(now, Math.random() * 0.5, 0.95);

    const crackleShapes = new Set(["willow", "crossette", "palm", "chrysanthemum", "text"]);
    if (crackleShapes.has(shape)) {
      const grainCount = shape === "willow" || shape === "crossette" ? 18 : 10;
      const baseDelay = shape === "crossette" ? 0.42 : 0.24;
      for (let i = 0; i < grainCount; i++) {
        const t = now + baseDelay + Math.random() * 0.66;
        const pop = ctx.createBufferSource();
        pop.buffer = this.noiseBuffer;
        const hp = ctx.createBiquadFilter();
        hp.type = "bandpass";
        hp.frequency.value = 2600 + Math.random() * 3600;
        hp.Q.value = 2.4;

        const pGain = ctx.createGain();
        const amp = (0.042 + Math.random() * 0.05) * power;
        pGain.gain.setValueAtTime(0.0005, t);
        pGain.gain.linearRampToValueAtTime(amp, t + 0.003);
        pGain.gain.exponentialRampToValueAtTime(0.0005, t + 0.03 + Math.random() * 0.024);

        const spreadPan = this._makePanner(ctx, xNorm + (Math.random() - 0.5) * 0.28);
        pop.connect(hp);
        hp.connect(pGain);
        pGain.connect(spreadPan);
        pop.start(t, Math.random() * 1.4, 0.062);
      }
    }
  }

  playMidnightBell() {
    this.playCountdownBell(12, 12);
  }

  // Ceremonial bronze harbor clocktower bell for the 12 midnight chimes (1..12)
  playCountdownBell(chimeIndex = 12, total = 12) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const isFinal = chimeIndex >= total;
    const baseFreq = isFinal ? 220.0 : 196.0; // G3 solemn strikes -> A3 triumphant 12th toll
    const partials = [
      [0.5, isFinal ? 0.22 : 0.16, isFinal ? 5.2 : 2.6],
      [1.0, isFinal ? 0.28 : 0.21, isFinal ? 4.4 : 2.2],
      [1.183, 0.11, isFinal ? 3.2 : 1.7],
      [1.506, 0.10, isFinal ? 2.8 : 1.5],
      [2.0, isFinal ? 0.16 : 0.11, isFinal ? 2.4 : 1.2],
      [2.756, 0.055, isFinal ? 1.6 : 0.85],
      [3.01, 0.045, isFinal ? 1.3 : 0.7],
    ];
    for (const [ratio, amp, decay] of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq * ratio, now);
      gain.gain.setValueAtTime(0.0005, now);
      gain.gain.linearRampToValueAtTime(amp, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0005, now + decay);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(now);
      osc.stop(now + decay + 0.05);
    }
  }

  // Triumphant 00:00:00 New Year 2027 Orchestral Arrival Fanfare!
  playNewYearFanfare() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    // Soaring F major radiant concert chord + upward harp glissando + timpani roll
    this._playLushStrings([53, 57, 60, 65, 69, 72], 4.8, 1.0, now);
    this._playContrabass(41, 4.6, 1.0, now);
    this._playFrenchHorn(65, 3.8, 0.95, now);
    this._playFrenchHorn(69, 3.8, 0.75, now + 0.05);
    this._playTimpani(41, 0.95, now);
    const gliss = [53, 57, 60, 65, 69, 72, 77, 81, 84];
    gliss.forEach((m, i) => {
      this._playHarpNote(m, 0.65, 2.4, now + i * 0.055, 0.2 + (i / gliss.length) * 0.6);
      this._playCelesta(m + 12, 0.55, 2.0, now + 0.18 + i * 0.06, 0.25 + (i / gliss.length) * 0.5);
    });
  }

  playStamp() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.055);
    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playAlarm() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let k = 0; k < 2; k++) {
      const t = now + k * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(k === 0 ? 587.33 : 440.0, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
      osc.connect(gain);
      gain.connect(this.sfxBus);
      osc.start(t);
      osc.stop(t + 0.13);
    }
  }

  playSonar() {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(987.77, now);
    osc.frequency.exponentialRampToValueAtTime(1318.5, now + 0.22);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.55);
    osc.connect(gain);
    gain.connect(this.sfxBus);
    osc.start(now);
    osc.stop(now + 0.56);
  }

  // --- Jitter-Free Lookahead Concert Orchestra Scheduler ---
  _startLookaheadScheduler() {
    if (this._schedulerTimer) clearInterval(this._schedulerTimer);
    this._nextBarTime = this.ctx.currentTime + 0.08;
    this._schedulerTimer = setInterval(() => {
      if (!this.ctx || !this.enabled || !this.musicEnabled || this.ctx.state !== "running") return;
      const now = this.ctx.currentTime;
      if (this._nextBarTime < now - 0.5) {
        this._nextBarTime = now + 0.06;
      }
      while (this._nextBarTime < now + 0.24) {
        this._scheduleBar(this._nextBarTime);
      }
    }, 35);
  }

  _scheduleBar(barStart) {
    const song = SONGS[this.songId] || SONGS.happy_new_year;
    const bar = song.bars[this._barIndex % song.bars.length];
    const beatSec = 60 / song.bpm;
    const barDur = beatSec * song.beatsPerBar;
    const dyn = Math.max(0.35, Math.min(1.0, (bar.energy || 0.7) * (0.65 + this.scoreIntensity * 0.45)));

    // 1. Lush Stereo Bowed Strings + Warm Contrabass Root
    const [bassMidi, ...padMidis] = bar.chord;
    this._playLushStrings(padMidis, barDur + 0.35, dyn, barStart);
    this._playContrabass(bassMidi, barDur + 0.15, dyn, barStart);

    // 2. Expressive Waltz / Concert Piano Accompaniment + Sparkling Harp Sweep
    if (song.beatsPerBar === 3) {
      // Classic Viennese/New Year 3/4 waltz bass + gentle chord pulse on beats 2 & 3
      this._playGrandPiano(bassMidi + 12, 0.55 * dyn, beatSec * 1.4, barStart, 0.42);
      for (const beat of [1, 2]) {
        const t = barStart + beat * beatSec;
        for (let k = 0; k < Math.min(3, padMidis.length); k++) {
          this._playGrandPiano(padMidis[k], 0.30 * dyn, beatSec * 1.05, t + k * 0.012, 0.38 + k * 0.08);
        }
      }
    } else {
      // Graceful 4/4 sweeping concert harp arpeggio across the bar
      const harp = bar.harp || padMidis;
      for (let i = 0; i < harp.length; i++) {
        this._playHarpNote(harp[i], 0.36 * dyn, beatSec * 2.2, barStart + i * (beatSec * 0.42), 0.3 + (i / harp.length) * 0.4);
      }
    }

    // Upward concert harp glissando flourish on climax downbeats!
    if (bar.harp && (this._barIndex % 2 === 0 || dyn > 0.8)) {
      for (let i = 0; i < bar.harp.length; i++) {
        this._playHarpNote(bar.harp[i], 0.28 * dyn, beatSec * 1.8, barStart + i * 0.048, 0.28 + (i / bar.harp.length) * 0.44);
      }
    }

    // 3. Expressive Concert Grand Piano Melody (+ Crystal Celesta Doubling on Climax!)
    let cursor = barStart;
    for (const [midi, beats] of bar.melody) {
      const dur = beats * beatSec;
      const accent = cursor === barStart ? 1.0 : 0.88;
      this._playGrandPiano(midi, 0.92 * dyn * accent, Math.max(0.45, dur * 1.45), cursor, 0.54);
      if (bar.celesta || this.scoreIntensity > 0.78) {
        const celMidi = midi >= 76 ? midi : midi + 12;
        this._playCelesta(celMidi, 0.44 * dyn * accent, Math.max(0.6, dur * 1.7), cursor + 0.008, 0.62);
      }
      cursor += dur;
    }

    // 4. Warm French Horn Counter-Voice & Resonant Timpani Swell on Climax Bars
    if (bar.horn && dyn > 0.65) {
      this._playFrenchHorn(bar.horn, barDur * 0.92, dyn * 0.72, barStart);
    }
    if (dyn > 0.82 && this._barIndex % 2 === 0) {
      this._playTimpani(bassMidi, dyn * 0.68, barStart);
    }

    this._barIndex = (this._barIndex + 1) % song.bars.length;
    this._nextBarTime += barDur;
  }

  // --- Expressive Multi-Harmonic Instrument Voices ---
  _playGrandPiano(midi, velocity, duration, startTime, xNorm = 0.5) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const out = this._makePanner(ctx, xNorm, this.musicBus);

    // Subtle soft felt-hammer strike transient (gives authentic acoustic piano realism!)
    const hammer = ctx.createBufferSource();
    hammer.buffer = this.noiseBuffer;
    const hFilter = ctx.createBiquadFilter();
    hFilter.type = "bandpass";
    hFilter.frequency.value = Math.min(4200, freq * 3.5);
    hFilter.Q.value = 1.8;
    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(0.018 * velocity, startTime);
    hGain.gain.exponentialRampToValueAtTime(0.0004, startTime + 0.028);
    hammer.connect(hFilter);
    hFilter.connect(hGain);
    hGain.connect(out);
    hammer.start(startTime, Math.random() * 0.5, 0.035);

    // 4-partial additive concert piano body (higher harmonics decay naturally faster)
    const partials = [
      [1.0, 0.115, 1.0],
      [2.0, 0.048, 0.62],
      [3.0, 0.020, 0.38],
      [4.0, 0.009, 0.22],
    ];
    for (const [ratio, weight, decayMul] of partials) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * ratio, startTime);
      const peak = weight * velocity;
      const d = Math.max(0.18, duration * decayMul);
      gain.gain.setValueAtTime(0.0005, startTime);
      gain.gain.linearRampToValueAtTime(peak, startTime + 0.008);
      gain.gain.exponentialRampToValueAtTime(peak * 0.36, startTime + Math.min(0.28, d * 0.35));
      gain.gain.exponentialRampToValueAtTime(0.0004, startTime + d);
      osc.connect(gain);
      gain.connect(out);
      osc.start(startTime);
      osc.stop(startTime + d + 0.03);
    }
  }

  _playCelesta(midi, velocity, duration, startTime, xNorm = 0.58) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const out = this._makePanner(ctx, xNorm, this.musicBus);
    for (const [ratio, amp, decayMul] of [[1.0, 0.055, 1.0], [2.756, 0.022, 0.42], [4.0, 0.008, 0.28]]) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq * ratio, startTime);
      const d = Math.max(0.25, duration * decayMul);
      gain.gain.setValueAtTime(0.0004, startTime);
      gain.gain.linearRampToValueAtTime(amp * velocity, startTime + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0003, startTime + d);
      osc.connect(gain);
      gain.connect(out);
      osc.start(startTime);
      osc.stop(startTime + d + 0.03);
    }
  }

  _playHarpNote(midi, velocity, duration, startTime, xNorm = 0.5) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const out = this._makePanner(ctx, xNorm, this.musicBus);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(Math.min(4800, freq * 6), startTime);
    lp.frequency.exponentialRampToValueAtTime(Math.max(480, freq * 1.6), startTime + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0004, startTime);
    gain.gain.linearRampToValueAtTime(0.058 * velocity, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0004, startTime + duration);

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, startTime);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  _playLushStrings(midiNotes, duration, dyn, startTime) {
    const ctx = this.ctx;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(520 + dyn * 1100, startTime);
    lp.Q.value = 0.6;

    const env = ctx.createGain();
    const peak = 0.022 + dyn * 0.038;
    env.gain.setValueAtTime(0.0005, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + Math.min(0.75, duration * 0.35));
    env.gain.setValueAtTime(peak * 0.9, startTime + duration * 0.72);
    env.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    lp.connect(env);
    env.connect(this.musicBus);

    // Gentle shared string vibrato LFO for authentic bowed-string warmth
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 5.1;
    lfoGain.gain.value = 4.5; // +/- 4.5 cents vibrato
    lfo.connect(lfoGain);
    lfo.start(startTime);
    lfo.stop(startTime + duration + 0.06);

    for (const m of midiNotes) {
      const f = midiToHz(m);
      for (const detune of [-6.5, 6.5]) {
        const osc = ctx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(f, startTime);
        osc.detune.setValueAtTime(detune, startTime);
        lfoGain.connect(osc.detune);
        osc.connect(lp);
        osc.start(startTime);
        osc.stop(startTime + duration + 0.05);
      }
    }
  }

  _playFrenchHorn(midi, duration, dyn, startTime) {
    const ctx = this.ctx;
    const freq = midiToHz(midi);
    const out = this._makePanner(ctx, 0.38, this.musicBus);

    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.setValueAtTime(320, startTime);
    lp.frequency.exponentialRampToValueAtTime(1150, startTime + 0.28);
    lp.frequency.exponentialRampToValueAtTime(620, startTime + duration);

    const env = ctx.createGain();
    const peak = 0.045 * dyn;
    env.gain.setValueAtTime(0.0005, startTime);
    env.gain.linearRampToValueAtTime(peak, startTime + 0.24);
    env.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(freq, startTime);
    osc.connect(lp);
    lp.connect(env);
    env.connect(out);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.04);
  }

  _playContrabass(midi, duration, dyn, startTime) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(midiToHz(midi), startTime);
    lp.type = "lowpass";
    lp.frequency.value = 240;

    const peak = 0.075 + dyn * 0.075;
    gain.gain.setValueAtTime(0.0005, startTime);
    gain.gain.linearRampToValueAtTime(peak, startTime + 0.14);
    gain.gain.exponentialRampToValueAtTime(0.0005, startTime + duration);

    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.musicBus);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.05);
  }

  _playTimpani(midi, intensity, startTime) {
    const ctx = this.ctx;
    const freq = midiToHz(midi + 12);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * 1.28, startTime);
    osc.frequency.exponentialRampToValueAtTime(freq, startTime + 0.09);
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.14 * intensity, startTime + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.68);
    osc.connect(gain);
    gain.connect(this.musicBus);
    osc.start(startTime);
    osc.stop(startTime + 0.72);
  }
}
