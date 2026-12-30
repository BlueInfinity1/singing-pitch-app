import { describe, expect, it } from 'vitest';
import { analyzeTake, DEFAULT_FEEDBACK } from '../feedback';
import { createDemoSong } from '../midi';
import type { PracticeTake, VocalPitchSample } from '../types';

const track = { ...createDemoSong().tracks[0], notes: [{ ...createDemoSong().tracks[0].notes[0], startBeat: 1, durationBeats: 2 }] };
function takeWithPitch(midi: number | null, start = 1, end = 3): PracticeTake {
  const samples: VocalPitchSample[] = [];
  for (let beat = start; beat < end - 0.001; beat += 0.04) samples.push({ beat, midi, capturedAt: beat * 500 });
  samples.push({ beat: end, midi: null, capturedAt: end * 500 });
  return { id: 'test', name: 'Otto 1', createdAt: '2026-09-08T12:00:00Z', voiceTrackId: track.id, bpm: 120, transpose: 0, vocalOctaveShift: 0, startBeat: 0, endBeat: 4, durationSeconds: 2, audioOffsetSeconds: 0, samples, endReason: 'stop' };
}

describe('practice feedback', () => {
  it.each([[59, 0, 1], [61, 0, -1], [47, 1, 1], [73, -1, -1]])('applies the saved semitone shift to pitch and timing (%s, %s octaves, %s semitones)', (midi, octaves, semitones) => {
    const take = { ...takeWithPitch(midi), vocalOctaveShift: octaves, vocalSemitoneShift: semitones };
    const result = analyzeTake(take, track, DEFAULT_FEEDBACK);
    expect(result.pitchAccuracy).toBeCloseTo(100);
    expect(result.notes[0]).toMatchObject({ pitchOk: true, onsetOk: true, durationOk: true });
    expect(take.samples[0].midi).toBe(midi);
  });
  it('recognizes accurate pitch, onset and duration independently', () => {
    const result = analyzeTake(takeWithPitch(60), track, DEFAULT_FEEDBACK);
    expect(result.pitchAccuracy).toBeCloseTo(100);
    expect(result.coverage).toBeCloseTo(100);
    expect(result.notes[0]).toMatchObject({ pitchOk: true, onsetOk: true, durationOk: true });
    expect(result.notes[0].onsetMs).toBeCloseTo(0);
    expect(result.notes[0].durationPercent).toBeCloseTo(100);
  });

  it('separates a late start from correct pitch and full duration', () => {
    const result = analyzeTake(takeWithPitch(60, 1.4, 3.4), track, { ...DEFAULT_FEEDBACK, onsetToleranceMs: 100 });
    expect(result.pitchAccuracy).toBeCloseTo(100);
    expect(result.notes[0].onsetMs).toBeCloseTo(200);
    expect(result.notes[0].onsetOk).toBe(false);
    expect(result.notes[0].durationPercent).toBeCloseTo(100);
    expect(result.notes[0].durationOk).toBe(true);
  });

  it('detects a short note and treats silence as missing data', () => {
    const short = analyzeTake(takeWithPitch(60, 1, 2), track, DEFAULT_FEEDBACK);
    expect(short.notes[0].durationPercent).toBeCloseTo(50);
    expect(short.notes[0].durationOk).toBe(false);
    const silent = analyzeTake(takeWithPitch(null), track, DEFAULT_FEEDBACK);
    expect(silent.pitchAccuracy).toBeNull();
    expect(silent.coverage).toBe(0);
    expect(silent.notesInTune).toBe(0);
  });

  it('applies adjustable tolerance and the take’s saved transposition and octave shift', () => {
    const take = takeWithPitch(60.4);
    expect(analyzeTake(take, track, DEFAULT_FEEDBACK).pitchAccuracy).toBe(0);
    expect(analyzeTake(take, track, { ...DEFAULT_FEEDBACK, pitchToleranceCents: 50 }).pitchAccuracy).toBeCloseTo(100);
    take.transpose = 12;
    take.vocalOctaveShift = 1;
    expect(analyzeTake(take, track, { ...DEFAULT_FEEDBACK, pitchToleranceCents: 50 }).pitchAccuracy).toBeCloseTo(100);
  });

  it('does not rate one isolated accurate frame as a completed note', () => {
    const take = takeWithPitch(60);
    take.samples = [{ beat: 1, midi: 60, capturedAt: 500 }];
    const result = analyzeTake(take, track, DEFAULT_FEEDBACK);
    expect(result.coverage).toBeLessThan(10);
    expect(result.notesInTune).toBe(0);
  });

  it('does not invent timing for a clipped or indistinguishable repeated note', () => {
    const take = takeWithPitch(60);
    take.startBeat = 1.5;
    take.endBeat = 2.5;
    const clipped = analyzeTake(take, track, DEFAULT_FEEDBACK).notes[0];
    expect(clipped.onsetMs).toBeNull();
    expect(clipped.durationPercent).toBeNull();
    const repeatedTrack = { ...track, notes: [...track.notes, { ...track.notes[0], id: 'repeat', startBeat: 3 }] };
    const repeated = takeWithPitch(60, 1, 5);
    repeated.endBeat = 6;
    const result = analyzeTake(repeated, repeatedTrack, DEFAULT_FEEDBACK);
    expect(result.notes[0].durationPercent).toBeNull();
    expect(result.notes[1].onsetMs).toBeNull();
  });
});
