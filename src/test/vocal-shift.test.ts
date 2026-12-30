import { describe, expect, it } from 'vitest';
import { readStoredVocalShift, takeDisplaySamples, vocalShiftInSemitones } from '../vocalShift';
import { DEFAULT_VIEW_PREFERENCES, parseViewPreferences } from '../viewPreferences';
import type { PracticeTake } from '../types';

describe('vocal shift and saved display settings', () => {
  it('migrates whole-octave preferences and gives new semitone preferences priority', () => {
    expect(readStoredVocalShift(null, '-2')).toBe(-24);
    expect(readStoredVocalShift('1', '-2')).toBe(1);
    expect(readStoredVocalShift(null, null)).toBe(0);
    expect(readStoredVocalShift('bad', '1')).toBe(0);
    expect(readStoredVocalShift('999', null)).toBe(72);
  });
  it('aligns saved takes independently of the current live shift without changing raw pitch or silence', () => {
    const take: PracticeTake = { id: 'take', name: 'Testi', createdAt: '2026-09-09T00:00:00Z', voiceTrackId: 'voice', bpm: 120,
      vocalOctaveShift: 1, vocalSemitoneShift: 1, transpose: 2, startBeat: 0, endBeat: 1, durationSeconds: .5, audioOffsetSeconds: 0, endReason: 'stop',
      samples: [{ beat: 0, midi: 49, capturedAt: 0 }, { beat: .5, midi: null, capturedAt: 250 }] };
    for (const liveShift of [-13, 0, 5]) {
      const displayed = takeDisplaySamples(take, 0, liveShift);
      expect(displayed[0].midi! + liveShift).toBe(60);
      expect(displayed[1].midi).toBeNull();
      expect(take.samples[0].midi).toBe(49);
    }
    expect(vocalShiftInSemitones({ vocalOctaveShift: -1 })).toBe(-12);
  });
  it('keeps stored visibility choices while defaulting new or invalid fields to the basic view', () => {
    expect(parseViewPreferences(null)).toEqual(DEFAULT_VIEW_PREFERENCES);
    for (const bad of ['{', '[]', 'null', 'true']) expect(parseViewPreferences(bad)).toEqual(DEFAULT_VIEW_PREFERENCES);
    const choices = parseViewPreferences('{"vocalShift":true,"loopControls":false,"feedback":"false","unknown":true}');
    expect(choices).toEqual({ ...DEFAULT_VIEW_PREFERENCES, vocalShift: true, loopControls: false });
    expect(parseViewPreferences(JSON.stringify(choices))).toEqual(choices);
  });
});
