import { describe, expect, it } from 'vitest';
import {
  describePitch, detectFundamentalFrequency, getPitchFrameSize,
  parseMicSensitivity, PitchTracker, sensitivityToRmsThreshold,
} from '../pitch';

function tone(frequency: number, sampleRate = 48000, harmonics = [1], rms = 0.1, phase = 0) {
  const samples = Float32Array.from({ length: getPitchFrameSize(sampleRate) }, (_, i) =>
    harmonics.reduce((sum, amplitude, k) =>
      sum + amplitude * Math.sin((phase + 2 * Math.PI * frequency * i / sampleRate) * (k + 1)), 0));
  const measuredRms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
  return samples.map((sample) => sample * rms / measuredRms);
}

const cents = (actual: number, expected: number) => Math.abs(1200 * Math.log2(actual / expected));

describe('pitch detection', () => {
  it.each([44100, 48000, 96000])('detects low and high singing pitches at %i Hz', (sampleRate) => {
    for (const frequency of [55, 61.735, 65.406, 82.407, 110, 220, 440, 987.767, 1046.502, 1199, 1200]) {
      for (const phase of [0, 0.7, 2.3]) {
        const result = detectFundamentalFrequency(tone(frequency, sampleRate, [1], 0.1, phase), sampleRate);
        expect(result, `${frequency} Hz, phase ${phase}`).not.toBeNull();
        expect(cents(result!.frequency, frequency)).toBeLessThan(5);
        expect(result!.confidence).toBeGreaterThan(0.9);
      }
    }
  });

  it.each([44100, 48000, 96000])('resists dominant second harmonics at %i Hz', (sampleRate) => {
    for (const frequency of [65.406, 110, 220, 440, 987.767]) {
      for (const phase of [0, 0.7, 2.3]) {
        const result = detectFundamentalFrequency(tone(frequency, sampleRate, [0.1, 1, 0.2, 0.1], 0.1, phase), sampleRate);
        expect(result, `${frequency} Hz, phase ${phase}`).not.toBeNull();
        expect(cents(result!.frequency, frequency)).toBeLessThan(5);
        expect(result!.confidence).toBeGreaterThanOrEqual(0.65);
      }
    }
  });

  it('rejects silence, DC and invalid buffers', () => {
    for (const samples of [new Float32Array(2048), new Float32Array(2048).fill(0.2),
      new Float32Array(2048).fill(NaN), new Float32Array(2048).fill(Infinity), new Float32Array(16)]) {
      expect(detectFundamentalFrequency(samples, 48000)).toBeNull();
    }
    expect(detectFundamentalFrequency(tone(220), NaN)).toBeNull();
    expect(detectFundamentalFrequency(tone(220), 0)).toBeNull();
    expect(detectFundamentalFrequency(tone(220), 48000, NaN)).toBeNull();
    // An undersized high-rate buffer must not fabricate a ~94 Hz bass note.
    expect(detectFundamentalFrequency(new Float32Array(2048), 96000)).toBeNull();
  });

  it('rejects out-of-range tones instead of reporting a different octave', () => {
    for (const frequency of [50, 1250, 1500, 2000]) {
      expect(detectFundamentalFrequency(tone(frequency), 48000), `${frequency} Hz`).toBeNull();
    }
  });

  it('does not report deterministic white noise as a pitch', () => {
    let seed = 17;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (let frame = 0; frame < 16; frame++) {
      const samples = Float32Array.from({ length: 2048 }, () => (random() - 0.5) * 0.3);
      expect(detectFundamentalFrequency(samples, 48000)).toBeNull();
    }
  });

  it('detects harmonic tones in noise without octave substitutions', () => {
    let seed = 31;
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    for (const frequency of [65.406, 110, 220, 440, 987.767]) {
      const samples = tone(frequency, 48000, [1, 0.6, 0.4, 0.25]);
      // Signal RMS .1 and uniform noise RMS .0316: approximately 10 dB SNR.
      for (let i = 0; i < samples.length; i++) samples[i] += (random() * 2 - 1) * Math.sqrt(3) * 0.0316228;
      const result = detectFundamentalFrequency(samples, 48000);
      expect(result).not.toBeNull();
      expect(cents(result!.frequency, frequency)).toBeLessThan(25);
      expect(result!.confidence).toBeGreaterThanOrEqual(0.65);
    }
  });

  it('lowers confidence when a shorter competing period is almost as strong', () => {
    const result = detectFundamentalFrequency(tone(220, 48000, [0.04, 1, 0.08, 0.1]), 48000);
    expect(result).not.toBeNull();
    expect(result!.confidence).toBeLessThan(0.65);
  });

  it('follows vibrato without flattening it or changing octave', () => {
    const sampleRate = 48000;
    for (let frame = 0; frame < 20; frame++) {
      const start = frame * 0.033;
      let phase = 0;
      const samples = Float32Array.from({ length: getPitchFrameSize(sampleRate) }, (_, i) => {
        const frequency = 220 * 2 ** (50 * Math.sin(2 * Math.PI * 5 * (start + i / sampleRate)) / 1200);
        phase += 2 * Math.PI * frequency / sampleRate;
        return Math.sin(phase) * 0.2;
      });
      const centerTime = start + samples.length / (2 * sampleRate);
      const expected = 220 * 2 ** (50 * Math.sin(2 * Math.PI * 5 * centerTime) / 1200);
      const result = detectFundamentalFrequency(samples, sampleRate);
      expect(result).not.toBeNull();
      expect(cents(result!.frequency, expected)).toBeLessThan(25);
    }
  });

  it('describes concert A as a note and cents', () => {
    expect(describePitch(440)).toMatchObject({ midi: 69, note: 'A4', cents: 0 });
  });
});

describe('microphone settings', () => {
  it.each([null, '', ' ', 'NaN', 'Infinity', '-1', '101'])('uses sensitivity 70 for %s', (saved) => {
    expect(parseMicSensitivity(saved)).toBe(70);
  });
  it.each(['0', '25', '70', '100'])('preserves the user setting %s', (saved) => {
    expect(parseMicSensitivity(saved)).toBe(Number(saved));
  });
  it('detects a quiet voice with fresh-profile settings and respects an explicit zero', () => {
    const samples = tone(220, 48000, [1], 0.02);
    expect(detectFundamentalFrequency(samples, 48000, sensitivityToRmsThreshold(parseMicSensitivity(null)))).not.toBeNull();
    expect(detectFundamentalFrequency(samples, 48000, sensitivityToRmsThreshold(parseMicSensitivity('0')))).toBeNull();
    expect(sensitivityToRmsThreshold(100)).toBeLessThan(sensitivityToRmsThreshold(50));
    expect(sensitivityToRmsThreshold(50)).toBeLessThan(sensitivityToRmsThreshold(0));
  });
});

describe('pitch continuity', () => {
  const estimate = (frequency: number, confidence = 0.99) => ({ frequency, confidence });
  it('suppresses an isolated octave jump without displaying a fabricated old note', () => {
    const tracker = new PitchTracker();
    expect(tracker.update(estimate(220), 0)?.frequency).toBe(220);
    expect(tracker.update(estimate(440), 33)).toBeNull();
    expect(tracker.update(estimate(221), 66)?.frequency).toBe(221);
  });
  it('allows real octave changes after one confirmation, in both directions', () => {
    const tracker = new PitchTracker();
    tracker.update(estimate(220), 0);
    expect(tracker.update(estimate(440), 33)).toBeNull();
    expect(tracker.update(estimate(441), 66)?.frequency).toBe(441);
    expect(tracker.update(estimate(220), 99)).toBeNull();
    expect(tracker.update(estimate(219), 132)?.frequency).toBe(219);
  });
  it('passes small note changes and vibrato without extra smoothing', () => {
    const tracker = new PitchTracker();
    for (const [index, frequency] of [220, 224, 218, 247, 262].entries()) {
      expect(tracker.update(estimate(frequency), index * 33)?.frequency).toBe(frequency);
    }
  });
  it('clears stale history after silence or a microphone restart', () => {
    const tracker = new PitchTracker();
    tracker.update(estimate(220), 0);
    expect(tracker.update(null, 33)).toBeNull();
    expect(tracker.update(estimate(440), 200)?.frequency).toBe(440);
    tracker.reset();
    expect(tracker.update(estimate(110), 233)?.frequency).toBe(110);
  });
  it('does not promote uncertain detections by repeating them', () => {
    const tracker = new PitchTracker();
    for (let frame = 0; frame < 6; frame++) {
      expect(tracker.update(estimate(440, 0.5), frame * 33)).toBeNull();
    }
  });
  it('tracks a real octave change through overlapping audio windows', () => {
    const tracker = new PitchTracker();
    const sampleRate = 48000;
    const changeTime = 0.15;
    const outputs: (number | null)[] = [];
    for (let frame = 0; frame < 12; frame++) {
      const endTime = 0.05 + frame * 0.033;
      const length = getPitchFrameSize(sampleRate);
      const samples = Float32Array.from({ length }, (_, i) => {
        const time = endTime - (length - i) / sampleRate;
        const cycles = 220 * Math.min(time, changeTime) + 440 * Math.max(0, time - changeTime);
        return Math.sin(2 * Math.PI * cycles) * 0.2;
      });
      const result = tracker.update(detectFundamentalFrequency(samples, sampleRate), endTime * 1000);
      outputs.push(result?.frequency ?? null);
    }
    expect(outputs[0]).not.toBeNull();
    expect(cents(outputs[0]!, 220)).toBeLessThan(5);
    // Allow the mixed window and one confirmation, then require the new octave.
    for (const frequency of outputs.slice(6)) {
      expect(frequency).not.toBeNull();
      expect(cents(frequency!, 440)).toBeLessThan(5);
    }
  });
});
