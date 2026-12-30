import { describe, expect, it } from 'vitest';
import { findTrackOverlaps } from '../trackOverlaps';
import { createDemoSong } from '../midi';

const track = (ranges: [number, number, number?][]) => ({ ...createDemoSong().tracks[0], notes: ranges.map(([startBeat, durationBeats, midi = 60], index) => ({
  id: `n${index}`, startBeat, durationBeats, midi, name: 'C4', velocity: 0.8,
})) });
describe('vocal-track overlap diagnostics', () => {
  it('ignores touching notes and ordinary short legato tails', () => {
    expect(findTrackOverlaps(track([[0, 1], [1, 1.04], [2, 1.08], [3, 1]]))).toEqual([]);
    expect(findTrackOverlaps(track([]))).toEqual([]);
  });
  it('reports short shared onsets and identical duplicate notes', () => {
    const result = findTrackOverlaps(track([[2, .04, 60], [2, .04, 64], [5, 1], [5, 1]]));
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ startBeat: 2, endBeat: 2.04, simultaneous: true });
    expect(result[1].notes).toHaveLength(2);
  });
  it('finds nested long notes and separated overlap regions, regardless of input order', () => {
    const result = findTrackOverlaps(track([[5, 1, 67], [0, 10], [2, 1, 64]]));
    expect(result.map(value => [value.startBeat, value.endBeat])).toEqual([[2, 3], [5, 6]]);
    expect(result.every(value => value.notes.length === 2)).toBe(true);
  });
  it('merges contiguous polyphonic intervals and retains all notes in the illustration', () => {
    const result = findTrackOverlaps(track([[0, 4], [1, 2], [2, 4], [5, 2]]));
    expect(result.map(value => [value.startBeat, value.endBeat, value.notes.length])).toEqual([[1, 4, 3], [5, 6, 2]]);
  });
});
