import type { DetectedPitch } from './types';
import { midiToNoteName } from './midi';

export interface PitchEstimate {
  frequency: number;
  // Signal periodicity and candidate separation, not a probability of correctness.
  confidence: number;
}

export const MIN_PITCH_HZ = 55;
export const MAX_PITCH_HZ = 1200;
export const MIN_PITCH_CONFIDENCE = 0.65;
const SEARCH_MIN_HZ = MIN_PITCH_HZ * 0.9;

export function getPitchFrameSize(sampleRate: number): number {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000) {
    throw new RangeError('Unsupported audio sample rate');
  }
  // Two periods at the lower search boundary, plus interpolation neighbours.
  return 2 ** Math.ceil(Math.log2(2 * Math.ceil(sampleRate / SEARCH_MIN_HZ) + 4));
}

export function parseMicSensitivity(saved: string | null): number {
  if (saved === null || saved.trim() === '') return 70;
  const value = Number(saved);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : 70;
}

export function detectFundamentalFrequency(
  samples: Float32Array,
  sampleRate: number,
  minimumRms = 0.012,
): PitchEstimate | null {
  if (!Number.isFinite(sampleRate) || sampleRate < 8000 || sampleRate > 192000
    || !Number.isFinite(minimumRms) || minimumRms < 0) return null;
  const maxTau = Math.ceil(sampleRate / SEARCH_MIN_HZ);
  if (samples.length < 2 * maxTau + 4) return null;

  let mean = 0;
  for (const sample of samples) {
    if (!Number.isFinite(sample)) return null;
    mean += sample;
  }
  mean /= samples.length;
  let energy = 0;
  for (const sample of samples) energy += (sample - mean) ** 2;
  if (energy === 0 || Math.sqrt(energy / samples.length) < minimumRms) return null;

  const difference = new Float64Array(maxTau + 2);
  const normalized = new Float64Array(maxTau + 2);
  const overlap = samples.length - maxTau - 1;
  let runningSum = 0;
  normalized[0] = 1;
  for (let tau = 1; tau <= maxTau + 1; tau++) {
    let sum = 0;
    // The same overlap for every lag avoids favouring longer periods.
    for (let index = 0; index < overlap; index++) {
      const delta = samples[index] - samples[index + tau];
      sum += delta * delta;
    }
    difference[tau] = sum;
    runningSum += sum;
    normalized[tau] = runningSum > 0 ? sum * tau / runningSum : 1;
  }

  const candidates: { frequency: number; error: number }[] = [];
  // Include short periods outside the output range so an out-of-range high
  // tone is rejected instead of silently reported one octave lower.
  for (let tau = 2; tau < maxTau; tau++) {
    if (difference[tau] > difference[tau - 1] || difference[tau] >= difference[tau + 1]) continue;
    const left = difference[tau - 1];
    const center = difference[tau];
    const right = difference[tau + 1];
    const curvature = left - 2 * center + right;
    const offset = curvature > 0 ? (left - right) / (2 * curvature) : 0;
    const refinedTau = tau + Math.max(-0.5, Math.min(0.5, offset));
    // Remove the integer-lag quantization error when comparing candidates.
    const refinedDifference = Math.max(0, center - 0.5 * curvature * offset * offset);
    const error = center > 0 ? normalized[tau] * refinedDifference / center : 0;
    if (error < 0.28) candidates.push({ frequency: sampleRate / refinedTau, error });
  }
  if (candidates.length === 0) return null;

  const bestError = Math.min(...candidates.map((candidate) => candidate.error));
  const tolerance = 0.003 + bestError * 0.08;
  // Prefer the shortest genuinely competitive period, not the first dip that
  // passes a fixed threshold. Multiples of the true period are also minima.
  const selected = candidates.find((candidate) => candidate.error <= bestError + tolerance)!;
  // Allow one cent of interpolation error at the advertised range edges.
  const edgeTolerance = 2 ** (1 / 1200);
  if (selected.frequency < MIN_PITCH_HZ / edgeTolerance
    || selected.frequency > MAX_PITCH_HZ * edgeTolerance) return null;

  let confidence = 1 - selected.error;
  for (const alternative of candidates) {
    if (alternative.frequency > selected.frequency * 1.5) {
      const separation = Math.max(0, alternative.error - selected.error);
      confidence = Math.min(confidence, separation / 0.04);
    }
  }
  return { frequency: selected.frequency, confidence: Math.max(0, Math.min(1, confidence)) };
}

export class PitchTracker {
  private previous: PitchEstimate | null = null;
  private previousAt = -Infinity;
  private pending: PitchEstimate | null = null;
  private pendingAt = -Infinity;

  reset(): void {
    this.previous = null;
    this.previousAt = -Infinity;
    this.pending = null;
    this.pendingAt = -Infinity;
  }

  update(estimate: PitchEstimate | null, timestampMs: number): PitchEstimate | null {
    if (!Number.isFinite(timestampMs)) {
      this.reset();
      return null;
    }
    if (timestampMs < this.previousAt || timestampMs - this.previousAt > 150) this.reset();
    if (!estimate || !Number.isFinite(estimate.frequency) || estimate.frequency <= 0
      || !Number.isFinite(estimate.confidence) || estimate.confidence < MIN_PITCH_CONFIDENCE) {
      this.pending = null;
      return null;
    }
    if (this.previous) {
      const jump = Math.abs(1200 * Math.log2(estimate.frequency / this.previous.frequency));
      if (jump > 700) {
        const confirmed = this.pending && timestampMs - this.pendingAt <= 100
          && Math.abs(1200 * Math.log2(estimate.frequency / this.pending.frequency)) < 80;
        if (!confirmed) {
          this.pending = estimate;
          this.pendingAt = timestampMs;
          // Leave a gap instead of inventing a continuation of the old note.
          return null;
        }
      }
    }
    this.previous = estimate;
    this.previousAt = timestampMs;
    this.pending = null;
    return estimate;
  }
}

export function sensitivityToRmsThreshold(sensitivity: number): number {
  const normalized = Math.max(0, Math.min(100, sensitivity)) / 100;
  return 0.04 * Math.pow(0.0375, normalized);
}

export function describePitch(frequency: number, confidence = 1): DetectedPitch {
  const midiFloat = 69 + 12 * Math.log2(frequency / 440);
  const midi = Math.round(midiFloat);
  return { frequency, midi, note: midiToNoteName(midi),
    cents: Math.round((midiFloat - midi) * 100), confidence };
}
