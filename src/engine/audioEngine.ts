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

// Tiny valid silent PCM WAV to switch iOS Safari / WebKit into the playback audio session
// so Web Audio sounds even when the hardware Ring/Silent switch is muted.
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

export function needsContextResume(state: string | undefined): boolean {
  return state !== 'running';
}

export function createMonotonicTime(
  lastTime: number,
  candidate: number,
  minStep = 0.002,
): number {
  return candidate > lastTime ? candidate : lastTime + minStep;
}

/**
 * Deterministic exponential-decay impulse response channel generator.
 * Runs synchronously without OfflineAudioContext so iOS Safari never stalls or fails.
 */
export function fillImpulseChannel(
  target: Float32Array,
  decaySeconds: number,
  sampleRate: number,
  seed: number,
): void {
  const len = target.length;
  if (len === 0) return;
  const safeDecay = Math.max(0.05, decaySeconds);
  const safeRate = Math.max(1000, sampleRate);
  const preDelaySamples = Math.min(len, Math.floor(safeRate * 0.014));
  let s = seed >>> 0 || 1;

  for (let i = 0; i < len; i++) {
    // Fast xorshift32 PRNG in [-1, 1]
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const white = ((s >>> 0) / 4294967295) * 2 - 1;

    if (i < preDelaySamples) {
      target[i] = 0;
      continue;
    }

    const t = (i - preDelaySamples) / safeRate;
    // Soft fade-in over first 8ms avoids a sharp pre-delay click
    const attack = t < 0.008 ? t / 0.008 : 1;
    const env = Math.exp((-4.6 * t) / safeDecay) * attack;
    target[i] = white * env * 0.65;
  }
}

export type AudioStateListener = (running: boolean) => void;

export class MarionetteAudioEngine {
  private graphBuilt = false;
  private disposed = false;
  private stateListenerBound = false;
  private iosSessionPrimed = false;
  private webkitBufferPrimed = false;
  private silentAudioEl: HTMLAudioElement | null = null;
  private stateListeners = new Set<AudioStateListener>();

  // Per-node monotonic timestamps to prevent Tone.js RangeErrors on multi-touch chords
  private lastClickNoiseTime = -1;
  private lastClickTapTime = -1;
  private lastCrackNoiseTime = -1;
  private lastSubThudTime = -1;
  private lastScreechTime = -1;
  private lastRaspNoiseTime = -1;

  private masterLimiter: Tone.Limiter | null = null;
  private harmonicGain: Tone.Gain | null = null;
  private harmonicWetGain: Tone.Gain | null = null;
  private harmonicDelay: Tone.PingPongDelay | null = null;
  private harmonicConvolver: ConvolverNode | null = null;

  private dissonantGain: Tone.Gain | null = null;
  private dissonantWetGain: Tone.Gain | null = null;
  private dissonantDistortion: Tone.Distortion | null = null;
  private dissonantConvolver: ConvolverNode | null = null;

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

  public getContextState(): string {
    try {
      return Tone.getContext().rawContext.state;
    } catch {
      return 'suspended';
    }
  }

  public isRunning(): boolean {
    return this.getContextState() === 'running';
  }

  public subscribeState(listener: AudioStateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.isRunning());
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private emitState(): void {
    const running = this.isRunning();
    this.stateListeners.forEach((cb) => {
      try {
        cb(running);
      } catch {
        // ignore listener errors
      }
    });
  }

  private bindStateListener(): void {
    if (this.stateListenerBound) return;
    try {
      const rawCtx = Tone.getContext().rawContext;
      if (rawCtx && typeof rawCtx.addEventListener === 'function') {
        rawCtx.addEventListener('statechange', () => {
          this.emitState();
        });
        this.stateListenerBound = true;
      }
    } catch {
      // ignore
    }
  }

  private primeIosPlaybackSession(): void {
    if (this.iosSessionPrimed) return;
    // iOS 17+ WebKit AudioSession API — lets Web Audio bypass the hardware mute switch
    try {
      const nav = navigator as unknown as {
        audioSession?: { type: string };
      };
      if (nav.audioSession && 'type' in nav.audioSession) {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // unsupported browser
    }

    // iOS 14-16 fallback: play a tiny inline silent WAV on an <audio playsinline> element
    // strictly inside the user gesture to promote the OS audio route to playback mode.
    try {
      if (typeof Audio !== 'undefined') {
        if (!this.silentAudioEl) {
          const el = new Audio(SILENT_WAV_DATA_URI);
          el.setAttribute('playsinline', '');
          el.setAttribute('webkit-playsinline', '');
          el.preload = 'auto';
          el.volume = 0.01;
          this.silentAudioEl = el;
        }
        const playResult = this.silentAudioEl.play();
        if (playResult && typeof playResult.then === 'function') {
          playResult
            .then(() => {
              this.iosSessionPrimed = true;
            })
            .catch(() => {
              // Retry on next user gesture if rejected
            });
        }
      } else {
        this.iosSessionPrimed = true;
      }
    } catch {
      // ignore
    }
  }

  private primeWebKitBuffer(): void {
    if (this.webkitBufferPrimed) return;
    try {
      const rawCtx = Tone.getContext().rawContext;
      if (!rawCtx || typeof rawCtx.createBuffer !== 'function') return;
      const buffer = rawCtx.createBuffer(1, 1, rawCtx.sampleRate || 44100);
      const source = rawCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(rawCtx.destination);
      source.start(0);
      this.webkitBufferPrimed = true;
    } catch {
      // ignore
    }
  }

  /**
   * Synchronous gesture-safe unlock for iOS Safari / Android Chrome.
   * Safe to call directly inside touchstart, touchend, pointerdown, click, and keydown.
   */
  public unlockSync(): void {
    if (this.disposed) return;
    this.primeIosPlaybackSession();

    try {
      const context = Tone.getContext();
      context.lookAhead = 0.01;
      const rawCtx = context.rawContext;
      this.bindStateListener();

      if (needsContextResume(rawCtx.state)) {
        try {
          void rawCtx.resume();
        } catch {
          // ignore
        }
        try {
          void Tone.start();
        } catch {
          // ignore
        }
      }
      this.primeWebKitBuffer();
    } catch (err) {
      console.warn('[YourMuse] Web Audio unlock warning:', err);
    }

    this.ensureGraphBuilt();
    this.emitState();
  }

  public async unlock(): Promise<void> {
    if (this.disposed) return;
    this.unlockSync();

    try {
      const context = Tone.getContext();
      const rawCtx = context.rawContext;
      if (needsContextResume(rawCtx.state)) {
        await Promise.allSettled([Tone.start(), rawCtx.resume()]);
      }
    } catch (err) {
      console.warn('[YourMuse] Async Web Audio resume warning:', err);
    }

    this.emitState();
  }

  private createSyncReverb(
    decaySeconds: number,
    seed: number,
  ): ConvolverNode | null {
    try {
      const context = Tone.getContext();
      const sampleRate = context.sampleRate || 44100;
      const length = Math.max(256, Math.floor(sampleRate * decaySeconds));
      const buffer = context.createBuffer(2, length, sampleRate);
      fillImpulseChannel(buffer.getChannelData(0), decaySeconds, sampleRate, seed);
      fillImpulseChannel(
        buffer.getChannelData(1),
        decaySeconds,
        sampleRate,
        seed + 1337,
      );
      const convolver = context.createConvolver();
      convolver.buffer = buffer;
      return convolver;
    } catch (err) {
      console.warn('[YourMuse] Sync reverb unavailable; continuing dry:', err);
      return null;
    }
  }

  private ensureGraphBuilt(): void {
    if (this.graphBuilt || this.disposed) return;

    try {
      this.masterLimiter = new Tone.Limiter(-1).toDestination();
    } catch (err) {
      console.warn('[YourMuse] Failed to create master limiter:', err);
      return;
    }

    // Harmonic bus: parallel DRY path straight to masterLimiter + parallel WET FX send
    try {
      this.harmonicGain = new Tone.Gain(0.9).connect(this.masterLimiter);
    } catch (err) {
      console.warn('[YourMuse] Failed to create harmonic bus:', err);
      return;
    }

    try {
      this.harmonicWetGain = new Tone.Gain(0.34).connect(this.masterLimiter);
      this.harmonicConvolver = this.createSyncReverb(2.9, 19417);
      if (this.harmonicConvolver) {
        this.harmonicConvolver.connect(
          this.harmonicWetGain.input as unknown as AudioNode,
        );
        Tone.connect(this.harmonicGain, this.harmonicConvolver);
      }
      this.harmonicDelay = new Tone.PingPongDelay({
        delayTime: '8n.',
        feedback: 0.16,
        wet: 1,
      }).connect(this.harmonicWetGain);
      const delaySend = new Tone.Gain(0.14).connect(this.harmonicDelay);
      this.harmonicGain.connect(delaySend);
    } catch (err) {
      console.warn('[YourMuse] Harmonic FX send bypassed (dry stays live):', err);
    }

    // Dissonant bus: parallel DRY path straight to masterLimiter + parallel WET grit/reverb
    try {
      this.dissonantGain = new Tone.Gain(0.84).connect(this.masterLimiter);
    } catch (err) {
      console.warn('[YourMuse] Failed to create dissonant bus:', err);
      return;
    }

    try {
      this.dissonantWetGain = new Tone.Gain(0.24).connect(this.masterLimiter);
      this.dissonantConvolver = this.createSyncReverb(1.5, 81253);
      if (this.dissonantConvolver) {
        this.dissonantConvolver.connect(
          this.dissonantWetGain.input as unknown as AudioNode,
        );
        this.dissonantDistortion = new Tone.Distortion({
          distortion: 0.28,
          oversample: '2x',
        });
        Tone.connect(this.dissonantDistortion, this.dissonantConvolver);
        this.dissonantGain.connect(this.dissonantDistortion);
      }
    } catch (err) {
      console.warn('[YourMuse] Dissonant FX send bypassed (dry stays live):', err);
    }

    // Dry mechanical micro-click (10-15ms)
    try {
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
        volume: -12,
      }).connect(this.clickFilter);
    } catch (err) {
      console.warn('[YourMuse] clickNoise init skipped:', err);
    }

    try {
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
        volume: -13,
      }).connect(this.masterLimiter);
    } catch (err) {
      console.warn('[YourMuse] clickTap init skipped:', err);
    }

    // Harmonic layer 1: glass celesta / music-box chime
    try {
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
        volume: -4,
      }).connect(this.harmonicGain);
    } catch (err) {
      console.warn('[YourMuse] celestaSynth init skipped:', err);
    }

    // Harmonic layer 2: warm harp pluck
    try {
      this.harpSynth = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: 'triangle' },
        envelope: {
          attack: 0.008,
          decay: 1.1,
          sustain: 0.14,
          release: 1.8,
        },
        volume: -6,
      }).connect(this.harmonicGain);
    } catch (err) {
      console.warn('[YourMuse] harpSynth init skipped:', err);
    }

    // Harmonic layer 3: bowed glass sustain swell
    try {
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
        volume: -12,
      }).connect(this.harmonicGain);
    } catch (err) {
      console.warn('[YourMuse] glassPadSynth init skipped:', err);
    }

    // Dissonant 1 (C#4): brittle wood crack + detuned FM metallic scrape
    try {
      this.crackFilter = new Tone.Filter({
        type: 'highpass',
        frequency: 2600,
        Q: 1.8,
      }).connect(this.dissonantGain);
      this.crackNoise = new Tone.NoiseSynth({
        noise: { type: 'white' },
        envelope: { attack: 0.001, decay: 0.022, sustain: 0, release: 0.008 },
        volume: -4,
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
        volume: -8,
      }).connect(this.dissonantGain);
    } catch (err) {
      console.warn('[YourMuse] C#4 synth init skipped:', err);
    }

    // Dissonant 3 (D#4): icy tritone / minor-9th bell clash
    try {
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
        volume: -8,
      }).connect(this.dissonantGain);
    } catch (err) {
      console.warn('[YourMuse] D#4 synth init skipped:', err);
    }

    // Dissonant 6 (F#4): clipped sub-thud + high-Q bowed-metal screech
    try {
      this.subThud = new Tone.MembraneSynth({
        pitchDecay: 0.09,
        octaves: 3,
        oscillator: { type: 'sine' },
        envelope: { attack: 0.001, decay: 0.34, sustain: 0, release: 0.12 },
        volume: -3,
      }).connect(this.dissonantGain);
      this.screechFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 1850,
        Q: 14,
      }).connect(this.dissonantGain);
      this.screechSynth = new Tone.Synth({
        oscillator: { type: 'sawtooth' },
        envelope: { attack: 0.025, decay: 0.5, sustain: 0.52, release: 0.55 },
        volume: -7,
      }).connect(this.screechFilter);
    } catch (err) {
      console.warn('[YourMuse] F#4 synth init skipped:', err);
    }

    // Dissonant 8 (G#4): broken music-box jam bending sluggishly downward
    try {
      this.hangJamSynth = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 3.74,
        modulationIndex: 18,
        oscillator: { type: 'triangle' },
        modulation: { type: 'sawtooth' },
        envelope: { attack: 0.004, decay: 0.9, sustain: 0.34, release: 0.8 },
        volume: -8,
      }).connect(this.dissonantGain);
    } catch (err) {
      console.warn('[YourMuse] G#4 synth init skipped:', err);
    }

    // Dissonant 10 (A#4): bowed-cymbal noise rasp + grinding minor-second FM
    try {
      this.raspFilter = new Tone.Filter({
        type: 'bandpass',
        frequency: 4200,
        Q: 9,
      }).connect(this.dissonantGain);
      this.raspNoise = new Tone.NoiseSynth({
        noise: { type: 'pink' },
        envelope: { attack: 0.01, decay: 0.42, sustain: 0.14, release: 0.25 },
        volume: -6,
      }).connect(this.raspFilter);
      this.fractureFm = new Tone.PolySynth(Tone.FMSynth, {
        harmonicity: 6.73,
        modulationIndex: 28,
        oscillator: { type: 'sawtooth' },
        modulation: { type: 'triangle' },
        detune: -23,
        envelope: { attack: 0.002, decay: 0.72, sustain: 0.26, release: 0.5 },
        volume: -9,
      }).connect(this.dissonantGain);
    } catch (err) {
      console.warn('[YourMuse] A#4 synth init skipped:', err);
    }

    this.graphBuilt = Boolean(this.celestaSynth || this.harpSynth || this.scrapeFm);
  }

  private triggerMicroClick(isRelease = false): void {
    const now = Tone.now();
    const gainScale = isRelease ? 0.32 : 1.0;
    if (this.clickNoise) {
      try {
        const t = createMonotonicTime(this.lastClickNoiseTime, now);
        this.lastClickNoiseTime = t;
        this.clickNoise.triggerAttackRelease(
          isRelease ? 0.008 : 0.012,
          t,
          0.62 * gainScale,
        );
      } catch {
        // Ignore rapid trigger scheduling races
      }
    }
    if (this.clickTap) {
      try {
        const t = createMonotonicTime(this.lastClickTapTime, now);
        this.lastClickTapTime = t;
        this.clickTap.triggerAttackRelease(
          isRelease ? 'C6' : 'E6',
          0.01,
          t,
          0.54 * gainScale,
        );
      } catch {
        // Ignore rapid trigger scheduling races
      }
    }
  }

  public noteOn(keyIndex: number): void {
    if (this.disposed) return;
    if (keyIndex < 0 || keyIndex >= PIANO_KEYS.length) return;
    if (this.activeNotes.has(keyIndex)) return;
    this.activeNotes.add(keyIndex);

    // Always wake Web Audio synchronously inside the user gesture if missing/suspended/interrupted
    if (!this.graphBuilt || needsContextResume(this.getContextState())) {
      this.unlockSync();
    }
    if (!this.graphBuilt) return;

    const spec = PIANO_KEYS[keyIndex];
    const now = Tone.now();
    this.triggerMicroClick(false);

    try {
      if (spec.kind === 'harmonic') {
        const shimmer = SHIMMER_NOTES[keyIndex] ?? spec.note;
        this.celestaSynth?.triggerAttack(shimmer, now, 0.78);
        this.harpSynth?.triggerAttack(spec.note, now, 0.85);
        this.glassPadSynth?.triggerAttack(spec.note, now, 0.62);
      } else {
        switch (keyIndex) {
          case 1: {
            // C#4 — Snapped Neck
            const ct = createMonotonicTime(this.lastCrackNoiseTime, now);
            this.lastCrackNoiseTime = ct;
            this.crackNoise?.triggerAttackRelease(0.022, ct, 0.9);
            this.scrapeFm?.triggerAttack(['C#4', 'G4'], now, 0.72);
            break;
          }
          case 3: // D#4 — Hyper-Extended Splay
            this.bellClashFm?.triggerAttack(['D#4', 'A4', 'E5'], now, 0.68);
            break;
          case 6: {
            // F#4 — Clawing Crouch
            const tt = createMonotonicTime(this.lastSubThudTime, now);
            this.lastSubThudTime = tt;
            this.subThud?.triggerAttackRelease(55, 0.34, tt, 0.95);
            const st = createMonotonicTime(this.lastScreechTime, now);
            this.lastScreechTime = st;
            this.screechFilter?.frequency.setValueAtTime(1650, st);
            this.screechFilter?.frequency.exponentialRampToValueAtTime(
              2320,
              st + 0.45,
            );
            this.screechSynth?.triggerAttack('F#5', st, 0.66);
            break;
          }
          case 8: {
            // G#4 — Suspended Hang (broken music-box pitch bend)
            this.hangJamSynth?.set({ detune: 0 });
            this.hangJamSynth?.triggerAttack(['G#4', 'A4', 'D5'], now, 0.66);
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
          case 10: {
            // A#4 — Torsion Fracture
            const rt = createMonotonicTime(this.lastRaspNoiseTime, now);
            this.lastRaspNoiseTime = rt;
            this.raspNoise?.triggerAttackRelease(0.45, rt, 0.82);
            this.fractureFm?.triggerAttack(['A#4', 'B4'], now, 0.72);
            break;
          }
          default:
            break;
        }
      }
    } catch (err) {
      console.warn('[YourMuse] noteOn failed:', err);
    }
  }

  public noteOff(keyIndex: number): void {
    if (this.disposed) return;
    if (!this.activeNotes.has(keyIndex)) return;
    this.activeNotes.delete(keyIndex);

    if (!this.graphBuilt) return;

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
          case 6: {
            const st = createMonotonicTime(this.lastScreechTime, now);
            this.lastScreechTime = st;
            this.screechSynth?.triggerRelease(st);
            break;
          }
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

    try {
      this.harmonicConvolver?.disconnect();
    } catch {
      // ignore
    }
    try {
      this.dissonantConvolver?.disconnect();
    } catch {
      // ignore
    }
    if (this.silentAudioEl) {
      try {
        this.silentAudioEl.pause();
        this.silentAudioEl.src = '';
      } catch {
        // ignore
      }
      this.silentAudioEl = null;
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
      this.harmonicWetGain,
      this.harmonicDelay,
      this.dissonantGain,
      this.dissonantWetGain,
      this.dissonantDistortion,
      this.masterLimiter,
    ];
    for (const node of nodes) {
      try {
        node?.dispose();
      } catch {
        // ignore
      }
    }
    this.stateListeners.clear();
    this.graphBuilt = false;
  }
}

export const audioEngine = new MarionetteAudioEngine();
