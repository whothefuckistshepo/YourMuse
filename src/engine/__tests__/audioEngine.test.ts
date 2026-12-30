import { describe, expect, it } from 'vitest';
import {
  createMonotonicTime,
  fillImpulseChannel,
  needsContextResume,
} from '../audioEngine';

describe('audioEngine helpers', () => {
  it('flags any non-running AudioContext state for resume', () => {
    expect(needsContextResume('suspended')).toBe(true);
    expect(needsContextResume('interrupted')).toBe(true);
    expect(needsContextResume('closed')).toBe(true);
    expect(needsContextResume(undefined)).toBe(true);
    expect(needsContextResume('running')).toBe(false);
  });

  it('guarantees strictly increasing monotonic trigger timestamps', () => {
    expect(createMonotonicTime(-1, 0)).toBe(0);
    expect(createMonotonicTime(1.5, 1.5)).toBeCloseTo(1.502, 6);
    expect(createMonotonicTime(1.5, 1.2)).toBeCloseTo(1.502, 6);
    expect(createMonotonicTime(1.5, 1.8)).toBe(1.8);
    expect(createMonotonicTime(1.5, 1.5, 0.005)).toBeCloseTo(1.505, 6);
  });

  it('generates finite decaying ballroom impulse buffers without OfflineAudioContext', () => {
    const sampleRate = 48_000;
    const decaySeconds = 2.0;
    const channel = new Float32Array(sampleRate * decaySeconds);
    fillImpulseChannel(channel, decaySeconds, sampleRate, 19417);

    let nonFinite = 0;
    for (let i = 0; i < channel.length; i++) {
      if (!Number.isFinite(channel[i])) nonFinite += 1;
    }
    expect(nonFinite).toBe(0);

    // Pre-delay starts silent, early reflection body has clear energy, tail decays near zero
    const rms = (start: number, end: number) => {
      let sum = 0;
      for (let i = start; i < end; i++) {
        sum += channel[i] * channel[i];
      }
      return Math.sqrt(sum / Math.max(1, end - start));
    };

    const preRms = rms(0, Math.floor(sampleRate * 0.01));
    const earlyRms = rms(
      Math.floor(sampleRate * 0.05),
      Math.floor(sampleRate * 0.25),
    );
    const tailRms = rms(
      Math.floor(sampleRate * 1.8),
      channel.length,
    );

    expect(preRms).toBe(0);
    expect(earlyRms).toBeGreaterThan(0.1);
    expect(tailRms).toBeLessThan(earlyRms * 0.08);
  });
});
