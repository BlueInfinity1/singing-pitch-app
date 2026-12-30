import { describe, expect, it } from 'vitest';
import { collectOverlapIssues, fullMidiReviewSource, overlapContext, overlapReviewId, reviewLocation, reviewTime } from '../overlapReview';
import type { MidiTrackData, SongData } from '../types';

const track: MidiTrackData = { id: 'voice', name: 'Voice', channel: 0, instrument: 'clarinet', isMuted: true, color: '#eee', notes: [
  { id: 'a', startBeat: 10, durationBeats: 1, midi: 60, velocity: .8, name: 'C4' },
  { id: 'b', startBeat: 10, durationBeats: 1, midi: 64, velocity: .8, name: 'E4' },
] };
describe('original MIDI context for overlap review', () => {
  it('collects every selected source chronologically and creates reproducible warning IDs', () => {
    const earlier = { ...track, id: 'other', notes: track.notes.map(note => ({ ...note, startBeat: 4 })) };
    const issues = collectOverlapIssues([track, earlier]);
    expect(issues.map(issue => issue.track.id)).toEqual(['other', 'voice']);
    expect(issues[1].id).toBe(overlapReviewId(track.id, { ...issues[1].overlap, notes: [...issues[1].overlap.notes].reverse() }));
    expect(collectOverlapIssues([track])[0].id).toBe(issues[1].id);
  });
  it('includes two surrounding bars, respects the time signature and clamps at song edges', () => {
    const overlap = collectOverlapIssues([track])[0].overlap;
    expect(overlapContext(overlap, 4, 2, 40)).toEqual({ startBeat: 2, endBeat: 19 });
    expect(overlapContext(overlap, 3, 2, 40)).toEqual({ startBeat: 4, endBeat: 17 });
    expect(overlapContext(overlap, 4, 4, 16)).toEqual({ startBeat: 0, endBeat: 16 });
  });
  it('keeps muted parts and overlapping source IDs without modifying original MIDI data', () => {
    const song: SongData = { name: 'Exercise', ppq: 480, originalBpm: 120, totalBeats: 24, beatsPerMeasure: 4,
      tracks: [track, { ...track, id: 'second', name: 'Piano' }] };
    const before = JSON.stringify(song);
    const source = fullMidiReviewSource(song);
    expect(source.track.notes).toHaveLength(4);
    expect(new Set(source.track.notes.map(note => note.id)).size).toBe(4);
    expect(source.sources.get(source.track.notes[2].id)).toEqual({ track: song.tracks[1], noteId: 'a' });
    expect(source.track.isMuted).toBe(false);
    expect(JSON.stringify(song)).toBe(before);
  });
  it('labels absolute beats with one-based bars and the current playback tempo', () => {
    expect(reviewLocation(10, 4)).toBe('Tahti 3, isku 3');
    expect(reviewTime(10, 120)).toBe('0:05.0');
    expect(reviewTime(123, 60)).toBe('2:03.0');
  });
});
