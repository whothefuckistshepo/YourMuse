import * as Tone from 'tone';
import { PIANO_KEYS } from '../types/marionette';

const SHIMMER_NOTES: Readonly<Record<number, string>> = {
  0: 'C5',
  2: 'D5',
  4: 'E5',
  5: 'F5',
  7: 'G5',
  9: 'A5',
  11: 'B5',
};

export class MarionetteAudioEngine {
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private disposed = false;

  private masterLimiter: Tone.Limiter | null = null;
  private harmonicGain: Tone.Gain | null = null;
  private harmonicDelay: Tone.PingPongDelay | null = null;
  private harmonicReverb: Tone.Reverb | null = null;

  private dissonantGain: Tone.Gain | null = null;
  private dissonantDistortion: Tone.Distortion | null = null;
  private dissonantReverb: Tone.Reverb | null = null;

  // Tactile mechanical micro-click (10-15ms dry transient)
  private clickFilter: Tone.Filter | null = null;
  private clickNoise: Tone.NoiseSynth | null = null;
  private clickTap: Tone.MembraneSynth | null = null;

  // 3-layer harmonic white-key synths
  private celestaSynth: Tone.PolySynth<Tone.FMSynth> | null = null;
  private harpSynth: Tone.PolySynth<Tone.Synth> | null = null;
  private glassPadSynth: Tone.PolySynth<Tone.AMSynth> | null = null;

  // 5 distinct dissonant black-key engines
  private crackFilter: Tone.Filter | null = null;
  private crackNoise: Tone.NoiseSynth | null = null;
  private scrapeFm: Tone.PolySynth<Tone.FMSynth> | null = null;

  private bellClashFm: Tone.PolySynth<Tone.FMSynth> | null = null;

  private subThud: Tone.MembraneSynth | null = null;
  private screechFilter: Tone.Filter | null = null;
  private screechSynth: Tone.Synth | null = null;

  private hangJamSynth: Tone.PolySynth<Tone.FMSynth> | null = null;
  private hangBendTimer: number | null = null;

  private raspFilter: Tone.Filter | null = null;
  private raspNoise: Tone.NoiseSynth | null = null;
  private fractureFm: Tone.PolySynth<Tone.FMSynth> | null = null;

  private activeNotes = new Set<number>();

  public async unlock(): Promise<void> {
    if (this.disposed) return;
    if (this.initialized) {
      try {
        const ctx = Tone.getContext().rawContext;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
      } catch {
        // Ignore resume errors in restricted/headless environments
      }
      return;
    }

    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      try {
        await Tone.start();
        const context = Tone.getContext();
        context.lookAhead = 0.01;
        if (context.rawContext.state === 'suspended') {
          await context.rawContext.resume();
        }
      } catch {
        // Continue graph build safely if audio output is blocked
      }

      if (this.disposed) return;
      this.buildGraph();
      this.initialized = true;
    })();

    return this.initPromise;
  }

  private buildGraph(): void {
    try {
      this.masterLimiter = new Tone.Limiter(-2).toDestination();

      // Harmonic bus: spacious dark ballroom shimmer
      this.harmonicReverb = new Tone.Reverb({
        decay: 4.6,
        preDelay: 0.02,
        wet: 0.36,
      }).connect(this.masterLimiter);

      this.harmonicDelay = new Tone.PingPongDelay({
        delayTime: '8n.',
        feedback: 0.16,
        wet: 0.14,
      }).connect(this.harmonicReverb);

      this.harmonicGain = new Tone.Gain(0.84).connect(this.harmonicDelay);

      // Dissonant bus: subtle grit & tight cold chamber
      this.dissonantReverb = new Tone.Reverb({
        decay: 2.1,
        preDelay: 0.01,
        wet: 0.28,
      }).connect(this.masterLimiter);

      this.dissonantDistortion = new Tone.Distortion({
        distortion: 0.28,
        oversample: '2x',
      }).connect(this.dissonantReverb);

      this.dissonantGain = new Tone.Gain(0.76).connect(this.dissonantDistortion);

      // Dry mechanical micro-click (10-15ms)
      this.clickFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 3400,
        Q: 2.4,
      }).connect(this.masterLimiter);

      this.clickNoise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: {
          attack: 0.001,
          decay: 0.012,
          sustain: 0,
          release: 0.003,
        },
        volume: -20,
      }).connect(this.clickFilter);

      this.clickTap = new Tone.MembraneSynth({
        pitchDecay: 0.008,
        octaves: 2.2,
        oscillator: { type: 'triangle' },
        envelope: {
          attack: 0.001,
          decay: 0.011,
          sustain: 0,
          release: 0.003,
        },
        volume: -21,
      }).connect(this.masterLimiter);

      // Harmonic layer 1: glass celesta / music-box chime
      this.celestaSynth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3,
        modulationIndex: 2.4,
        oscillator: { type: 'sine' },
        modulation: { type: 'triangle' },
        envelope: {
          attack: 0.004,
          decay: 1.9,
          sustain: 0.08,
          release: 2.2,
        },
        modulationEnvelope: {
          attack: 0.002,
          decay: 0.45,
          sustain: 0.05,
          release: 0.8,
        },
        volume: -10,
      }).connect(this.harmonicGain);

      // Harmonic layer 2: warm harp pluck
      this.harpSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: {
          attack: 0.008,
          decay: 1.1,
          sustain: 0.14,
          release: 1.8,
        },
        volume: -13,
      }).connect(this.harmonicGain);

      // Harmonic layer 3: bowed glass sustain swell
      this.glassPadSynth = new Tone.PolySynth(Tone.AMSynth, {
        harmonicity: 2,
        oscillator: { type: 'sine' },
        modulation: { type: 'sine' },
        envelope: {
          attack: 0.22,
          decay: 0.6,
          sustain: 0.42,
          release: 1.4,
        },
        modulationEnvelope: {
          attack: 0.3,
          decay: 0.4,
          sustain: 0.35,
          release: 1.2,
        },
        volume: -18,
      }).connect(this.harmonicGain);

      // Dissonant 1 (C#4): brittle wood crack + detuned FM metallic scrape
      this.crackFilter = new Tone.Filter({
        type: 'highpass',
        frequency: 2600,
        Q: 1.8,
      }).connect(this.dissonantGain);

      this.crackNoise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.022, sustain: 0, release: 0.008 },
        volume: -8,
      }).connect(this.crackFilter);

      this.scrapeFm = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 5.17,
        modulationIndex: 32,
        oscillator: { type: 'sawtooth' },
        modulation: { type: 'square' },
        detune: 31,
        envelope: { attack: 0.002, decay: 0.65, sustain: 0.22, release: 0.45 },
        modulationEnvelope: {
          attack: 0.002,
          decay: 0.4,
          sustain: 0.25,
          release: 0.3,
        },
        volume: -15,
      }).connect(this.dissonantGain);

      // Dissonant 3 (D#4): icy tritone / minor-9th bell clash
      this.bellClashFm = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 4.31,
        modulationIndex: 22,
        oscillator: { type: 'sine' },
        modulation: { type: 'sawtooth' },
        detune: 27,
        envelope: { attack: 0.003, decay: 1.4, sustain: 0.16, release: 1.1 },
        modulationEnvelope: {
          attack: 0.001,
          decay: 0.85,
          sustain: 0.1,
          release: 0.6,
        },
        volume: -14,
      }).connect(this.dissonantGain);

      // Dissonant 6 (F#4): clipped sub-thud + high-Q bowed-metal screech
      this.subThud = new Tone.MembraneSynth({
        pitchDecay: 0.09,
        octaves: 3,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.001, decay: 0.34, sustain: 0, release: 0.12 },
        volume: -6,
      }).connect(this.dissonantGain);

      this.screechFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 1850,
        Q: 14,
      }).connect(this.dissonantGain);

      this.screechSynth = new Tone.Synth({
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.025, decay: 0.5, sustain: 0.52, release: 0.55 },
        volume: -11,
      }).connect(this.screechFilter);

      // Dissonant 8 (G#4): broken music-box jam bending sluggishly downward
      this.hangJamSynth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.74,
        modulationIndex: 18,
        oscillator: { type: 'triangle' },
        modulation: { type: 'sawtooth' },
        envelope: { attack: 0.004, decay: 0.9, sustain: 0.34, release: 0.8 },
        volume: -14,
      }).connect(this.dissonantGain);

      // Dissonant 10 (A#4): bowed-cymbal noise rasp + grinding minor-second FM
      this.raspFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 4200,
        Q: 9,
      }).connect(this.dissonantGain);

      this.raspNoise = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.01, decay: 0.42, sustain: 0.14, release: 0.25 },
        volume: -10,
      }).connect(this.raspFilter);

      this.fractureFm = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 6.73,
        modulationIndex: 28,
        oscillator: { type: 'sawtooth' },
        modulation: { type: 'triangle' },
        detune: -23,
        envelope: { attack: 0.002, decay: 0.72, sustain: 0.26, release: 0.5 },
        volume: -16,
      }).connect(this.dissonantGain);
    } catch {
      // Safe no-op if Web Audio graph fails in constrained environments
    }
  }

  private triggerMicroClick(isRelease = false): void {
    if (!this.clickNoise || !this.clickTap) return;
    try {
      const now = Tone.now();
      const gainScale = isRelease ? 0.28 : 1.0;
      this.clickNoise.triggerAttackRelease(
        isRelease ? 0.008 : 0.012,
        now,
        0.55 * gainScale,
      );
      this.clickTap.triggerAttackRelease(
        isRelease ? 'C6' : 'E6',
        0.01,
        now,
        0.48 * gainScale,
      );
    } catch {
      // Ignore scheduling races
    }
  }

  public noteOn(keyIndex: number): void {
    if (this.disposed) return;
    if (keyIndex < 0 || keyIndex >= PIANO_KEYS.length) return;
    if (this.activeNotes.has(keyIndex)) return;
    this.activeNotes.add(keyIndex);

    if (!this.initialized) {
      void this.unlock();
      return;
    }

    const spec = PIANO_KEYS[keyIndex];
    const now = Tone.now();
    this.triggerMicroClick(false);

    try {
      if (spec.kind === 'harmonic') {
        const shimmer = SHIMMER_NOTES[keyIndex] ?? spec.note;
        this.celestaSynth?.triggerAttack(shimmer, now, 0.72);
        this.harpSynth?.triggerAttack(spec.note, now, 0.8);
        this.glassPadSynth?.triggerAttack(spec.note, now, 0.55);
      } else {
        switch (keyIndex) {
          case 1: // C#4 — Snapped Neck
            this.crackNoise?.triggerAttackRelease(0.022, now, 0.9);
            this.scrapeFm?.triggerAttack(['C#4', 'G4'], now, 0.7);
            break;
          case 3: // D#4 — Hyper-Extended Splay
            this.bellClashFm?.triggerAttack(['D#4', 'A4', 'E5'], now, 0.65);
            break;
          case 6: // F#4 — Clawing Crouch
            this.subThud?.triggerAttackRelease(55, 0.34, now, 0.95);
            this.screechFilter?.frequency.setValueAtTime(1650, now);
            this.screechFilter?.frequency.exponentialRampToValueAtTime(
              2320,
              now + 0.45,
            );
            this.screechSynth?.triggerAttack('F#5', now, 0.62);
            break;
          case 8: {
            // G#4 — Suspended Hang (broken music-box pitch bend)
            this.hangJamSynth?.set({ detune: 0 });
            this.hangJamSynth?.triggerAttack(['G#4', 'A4', 'D5'], now, 0.62);
            if (this.hangBendTimer !== null) {
              window.clearInterval(this.hangBendTimer);
            }
            const started = performance.now();
            this.hangBendTimer = window.setInterval(() => {
              const elapsed = performance.now() - started;
              const t = Math.min(1, elapsed / 450);
              try {
                this.hangJamSynth?.set({ detune: -75 * t });
              } catch {
                // ignore
              }
              if (t >= 1 && this.hangBendTimer !== null) {
                window.clearInterval(this.hangBendTimer);
                this.hangBendTimer = null;
              }
            }, 25);
            break;
          }
          case 10: // A#4 — Torsion Fracture
            this.raspNoise?.triggerAttackRelease(0.45, now, 0.8);
            this.fractureFm?.triggerAttack(['A#4', 'B4'], now, 0.68);
            break;
          default:
            break;
        }
      }
    } catch {
      // Prevent synth voice exceptions from breaking UI interaction
    }
  }

  public noteOff(keyIndex: number): void {
    if (this.disposed) return;
    if (!this.activeNotes.has(keyIndex)) return;
    this.activeNotes.delete(keyIndex);

    if (!this.initialized) return;

    const spec = PIANO_KEYS[keyIndex];
    if (!spec) return;

    const now = Tone.now();
    this.triggerMicroClick(true);

    try {
      if (spec.kind === 'harmonic') {
        const shimmer = SHIMMER_NOTES[keyIndex] ?? spec.note;
        this.celestaSynth?.triggerRelease(shimmer, now);
        this.harpSynth?.triggerRelease(spec.note, now);
        this.glassPadSynth?.triggerRelease(spec.note, now);
      } else {
        switch (keyIndex) {
          case 1:
            this.scrapeFm?.triggerRelease(['C#4', 'G4'], now);
            break;
          case 3:
            this.bellClashFm?.triggerRelease(['D#4', 'A4', 'E5'], now);
            break;
          case 6:
            this.screechSynth?.triggerRelease(now);
            break;
          case 8:
            if (this.hangBendTimer !== null) {
              window.clearInterval(this.hangBendTimer);
              this.hangBendTimer = null;
            }
            this.hangJamSynth?.triggerRelease(['G#4', 'A4', 'D5'], now);
            break;
          case 10:
            this.fractureFm?.triggerRelease(['A#4', 'B4'], now);
            break;
          default:
            break;
        }
      }
    } catch {
      // Ignore release errors
    }
  }

  public releaseAll(): void {
    const keys = Array.from(this.activeNotes);
    for (const k of keys) {
      this.noteOff(k);
    }
    this.activeNotes.clear();
  }

  public dispose(): void {
    this.disposed = true;
    this.releaseAll();
    if (this.hangBendTimer !== null) {
      window.clearInterval(this.hangBendTimer);
      this.hangBendTimer = null;
    }

    const nodes: Array<{ dispose: () => void } | null> = [
      this.celestaSynth,
      this.harpSynth,
      this.glassPadSynth,
      this.crackNoise,
      this.crackFilter,
      this.scrapeFm,
      this.bellClashFm,
      this.subThud,
      this.screechSynth,
      this.screechFilter,
      this.hangJamSynth,
      this.raspNoise,
      this.raspFilter,
      this.fractureFm,
      this.clickNoise,
      this.clickFilter,
      this.clickTap,
      this.harmonicGain,
      this.harmonicDelay,
      this.harmonicReverb,
      this.dissonantGain,
      this.dissonantDistortion,
      this.dissonantReverb,
      this.masterLimiter,
    ];
    for (const node of nodes) {
      try {
        node?.dispose();
      } catch {
        // ignore
      }
    }
    this.initialized = false;
  }
}

export const audioEngine = new MarionetteAudioEngine();
