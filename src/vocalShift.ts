import type { PracticeTake } from './types';

export const MAX_VOCAL_SHIFT = 72;
export const VOCAL_SHIFT_STORAGE_KEY = 'capella-vocal-shift-semitones';

export function vocalShiftInSemitones(value: { vocalOctaveShift: number; vocalSemitoneShift?: number }): number {
  return value.vocalOctaveShift * 12 + (value.vocalSemitoneShift ?? 0);
}

export function readStoredVocalShift(current: string | null, legacyOctaves: string | null): number {
  const value = current === null ? Number(legacyOctaves) * 12 : Number(current);
  return Number.isFinite(value) ? Math.max(-MAX_VOCAL_SHIFT, Math.min(MAX_VOCAL_SHIFT, Math.round(value))) : 0;
}

export function takeDisplaySamples(take: PracticeTake, transpose: number, liveShift: number) {
  const offset = vocalShiftInSemitones(take) - liveShift + transpose - take.transpose;
  return take.samples.map(sample => ({ ...sample, midi: sample.midi === null ? null : sample.midi + offset }));
}
