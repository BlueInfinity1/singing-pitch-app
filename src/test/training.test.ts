import { describe, expect, it } from 'vitest';
import { DEFAULT_REPETITION, difficultPassages, nextTempo, regionHistory, successfulTake } from '../training';
import { DEFAULT_FEEDBACK, analyzeTake } from '../feedback';
import type { MidiTrackData, PracticeTake } from '../types';

const track: MidiTrackData = { id: 'voice', name: 'Voice', color: '#ffffff', channel: 0, instrument: 'Voice', isMuted: false, notes: [{ id: 'n1', midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: .8 }] };
const take: PracticeTake = { id: 't1', name: 'Otto 1', createdAt: '2026-09-08T12:00:00Z', voiceTrackId: 'voice', bpm: 60, transpose: 0, vocalOctaveShift: 0, startBeat: 0, endBeat: 1, durationSeconds: 1, audioOffsetSeconds: 0, endReason: 'loop', samples: Array.from({ length: 30 }, (_, index) => ({ beat: index / 30, midi: 60, capturedAt: index * 1000 / 30 })) };
describe('guided practice', () => {
  it('compares only takes with the same complete vocal shift', () => {
    const region = { id: 'verse', name: 'Alue', voiceTrackId: 'voice', startBeat: 0, endBeat: 1 };
    const shifted = { ...take, id: 'shifted', vocalSemitoneShift: 1 };
    const equivalent = { ...take, id: 'equivalent', vocalOctaveShift: 1, vocalSemitoneShift: -11 };
    expect(regionHistory([take, shifted, equivalent], region, track, DEFAULT_FEEDBACK, 0, 1).map(row => row.take.id)).toEqual(['shifted', 'equivalent']);
  });
  it('raises tempo only after consecutive successful assessments and caps the target', () => {
    const settings = { ...DEFAULT_REPETITION, adaptiveEnabled: true, maxBpm: 102 };
    const result = analyzeTake(take, track, DEFAULT_FEEDBACK);
    expect(successfulTake(result)).toBe(true);
    expect(nextTempo(settings, 100, 0, true)).toEqual({ bpm: 100, streak: 1, increased: false });
    expect(nextTempo(settings, 100, 2, false).streak).toBe(0);
    expect(nextTempo(settings, 100, 2, true)).toEqual({ bpm: 102, streak: 0, increased: true });
    expect(nextTempo(settings, 105, 2, true).bpm).toBe(105);
  });
  it('rejects silence, partial coverage and missing timing as successful performances', () => {
    const result = analyzeTake(take, track, DEFAULT_FEEDBACK);
    expect(successfulTake({ ...result, coverage: 30 })).toBe(false);
    expect(successfulTake({ ...result, timingNotes: 0 })).toBe(false);
    expect(successfulTake(analyzeTake({ ...take, samples: [] }, track, DEFAULT_FEEDBACK))).toBe(false);
  });
  it('suggests bounded passages with concrete reasons without treating silence as pitch errors', () => {
    const result = analyzeTake({ ...take, samples: take.samples.map(sample => ({ ...sample, midi: 60.4 })) }, track, DEFAULT_FEEDBACK);
    expect(difficultPassages(result, 1)).toMatchObject([{ startBeat: 0, endBeat: 1, reason: 'sävelpuhtaus' }]);
    expect(difficultPassages(analyzeTake({ ...take, samples: [] }, track, DEFAULT_FEEDBACK), 1)).toEqual([]);
  });
  it('compares the same range and transposition across days and recalculates at one tolerance', () => {
    const previous = { ...take, id: 'old', createdAt: '2026-09-07T12:00:00Z', bpm: 80, samples: take.samples.map(sample => ({ ...sample, midi: 60.4 })) };
    const region = { id: 'verse', name: 'Säkeistö', voiceTrackId: 'voice', startBeat: 0, endBeat: 1 };
    const rows = regionHistory([take, previous, { ...take, id: 'partial', startBeat: .5 }, { ...take, id: 'other-key', transpose: 1 }], region, track, DEFAULT_FEEDBACK, 0, 0);
    expect(rows.map(row => row.take.id)).toEqual(['old', 't1']);
    expect(rows[0].result.pitchAccuracy).toBe(0);
    expect(regionHistory([previous], region, track, { ...DEFAULT_FEEDBACK, pitchToleranceCents: 50 }, 0, 0)[0].result.pitchAccuracy).toBe(100);
  });
});
