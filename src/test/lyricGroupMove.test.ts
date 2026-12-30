import { describe, expect, it } from 'vitest';
import { createLyricMoveGrid, moveLyricsFollowing } from '../lyricGroupMove';
import { lyricsText } from '../lyrics';
import { createDemoSong } from '../midi';
import { createAiPreviewTrack, makeAiRequest, splitAlignmentByTrack, validatePreviewAnchors } from '../aiLyrics';
import { PracticeHistory } from '../practiceHistory';
import type { LyricToken, TrackLyrics } from '../types';

const token = (id: string, start: string | null, end = start): LyricToken => ({ id, text: `${id}-`, line: 0, startNoteId: start, endNoteId: end });
function fixture() {
  const track = { ...createDemoSong().tracks[0], notes: [0, 1, 1.5, 3, 4, 6, 7, 9].map((startBeat, i) => ({
    id: `n${i}`, startBeat, durationBeats: .4, midi: 60 + i, velocity: .8, name: 'C4',
  })) };
  const lyrics: TrackLyrics = { trackId: track.id, sourceName: 'Oma teksti', tokens: [token('A', 'n0'), token('B', 'n1', 'n2'), token('C', 'n4'), token('D', 'n5')] };
  return { track, lyrics, grid: createLyricMoveGrid(track) };
}

describe('move selected syllable and following lyrics', () => {
  it('moves a text suffix across irregular rhythm, preserving skipped onsets and multi-note spans', () => {
    const { lyrics, grid } = fixture(), before = JSON.stringify(lyrics);
    const result = moveLyricsFollowing(lyrics, 'B', grid, 1.5);
    expect(result).toMatchObject({ steps: 1, moved: 3, unplaced: 0 });
    expect(result.lyrics.tokens.map(t => [t.startNoteId, t.endNoteId])).toEqual([['n0', 'n0'], ['n2', 'n3'], ['n5', 'n5'], ['n6', 'n6']]);
    expect(result.lyrics.tokens[0]).toBe(lyrics.tokens[0]);
    expect(JSON.stringify(lyrics)).toBe(before);
    expect(lyricsText(result.lyrics.tokens)).toBe(lyricsText(lyrics.tokens));
    expect(result.lyrics.sourceName).toBe('Oma teksti');
    expect(moveLyricsFollowing(result.lyrics, 'B', grid, 1).lyrics).toEqual(lyrics);
  });
  it('uses text order rather than current time and leaves already unplaced syllables untouched', () => {
    const { lyrics, grid } = fixture();
    lyrics.tokens = [token('A', 'n5'), token('B', 'n2'), token('C', null), token('D', 'n1')];
    const result = moveLyricsFollowing(lyrics, 'B', grid, 3);
    expect(result.lyrics.tokens.map(t => t.startNoteId)).toEqual(['n5', 'n3', null, 'n2']);
    expect(result.unplaced).toBe(0);
  });
  it('counts a chord as one step and chooses the closest pitch instead of introducing an extra syllable slot', () => {
    const { track, lyrics } = fixture();
    track.notes.push({ ...track.notes[2], id: 'chord-high', midi: 84 });
    const grid = createLyricMoveGrid(track), result = moveLyricsFollowing(lyrics, 'B', grid, 1.5);
    expect(grid.onsets).toHaveLength(8);
    expect(result.lyrics.tokens[1].startNoteId).toBe('n2');
    expect(result.lyrics.tokens[2].startNoteId).toBe('n5');
    expect(moveLyricsFollowing(lyrics, 'B', grid, 1.5, 'chord-high').lyrics.tokens[1].startNoteId).toBe('chord-high');
  });
  it('keeps overflow text visible and unplaced instead of collapsing it onto the final note', () => {
    const { lyrics, grid } = fixture();
    const result = moveLyricsFollowing(lyrics, 'B', grid, 999);
    expect(result).toMatchObject({ steps: 5, moved: 3, unplaced: 2 });
    expect(result.lyrics.tokens.map(t => [t.startNoteId, t.endNoteId])).toEqual([['n0', 'n0'], ['n6', 'n7'], [null, null], [null, null]]);
    expect(result.lyrics.tokens.map(t => t.text)).toEqual(lyrics.tokens.map(t => t.text));
    // Each frame is calculated from the gesture's initial snapshot.
    expect(moveLyricsFollowing(lyrics, 'B', grid, 1.5).unplaced).toBe(0);
  });
  it('clamps the grabbed syllable at the beginning and keeps no-op/invalid gestures unchanged', () => {
    const { lyrics, grid } = fixture();
    expect(moveLyricsFollowing(lyrics, 'B', grid, -50)).toMatchObject({ steps: -1, unplaced: 0 });
    expect(moveLyricsFollowing(lyrics, 'B', grid, 1).lyrics).toBe(lyrics);
    expect(moveLyricsFollowing(lyrics, 'B', grid, NaN).lyrics).toBe(lyrics);
    expect(moveLyricsFollowing(lyrics, 'missing', grid, 2).lyrics).toBe(lyrics);
    expect(moveLyricsFollowing(lyrics, 'B', grid, 2, 'foreign').lyrics).toBe(lyrics);
    expect(moveLyricsFollowing({ ...lyrics, tokens: [token('B', null)] }, 'B', grid, 2).problem).toMatch('Kohdista');
  });
  it('respects chosen voices where possible and saves valid original IDs across a singer change', () => {
    const { track } = fixture(), song = createDemoSong();
    song.tracks = [{ ...track, id: 'first', notes: track.notes.slice(0, 3) }, { ...track, id: 'second', notes: track.notes.slice(2) }];
    const request = makeAiRequest(song, 'A B C', { phase: 'align', model: 'gpt-5.6-terra', scope: 'excerpt', instructions: '', trackId: 'first', trackIds: ['first', 'second'], anchors: [] });
    const source = (trackId: string, note: string) => request.notes.find(n => n.trackId === trackId && n.sourceNoteId === note)!.id;
    const lyrics: TrackLyrics = { trackId: 'first', tokens: [token('A', source('first', 'n0')), token('B', source('first', 'n2')), token('C', source('second', 'n4'))] };
    const grid = createLyricMoveGrid(createAiPreviewTrack(song, request), new Map(request.notes.map(n => [n.id, song.tracks.find(t => t.id === n.trackId)!])));
    const result = moveLyricsFollowing(lyrics, 'B', grid, 3);
    expect(result).toMatchObject({ steps: 1, changedTracks: 1, unplaced: 0 });
    expect(() => validatePreviewAnchors(result.lyrics, request)).not.toThrow();
    expect(splitAlignmentByTrack(result.lyrics, request).map(t => [t.trackId, t.tokens.map(token => token.startNoteId)])).toEqual([['first', ['n0']], ['second', ['n3', 'n5']]]);
  });
  it('never creates a melisma spanning different source tracks', () => {
    const { track, lyrics } = fixture();
    const sources = new Map(track.notes.map((note, i) => [note.id, { ...track, id: i < 3 ? 'first' : 'second' }]));
    const result = moveLyricsFollowing(lyrics, 'B', createLyricMoveGrid(track, sources), 1.5);
    expect(result.problem).toMatch('saman raidan');
    expect(result.lyrics).toBe(lyrics);
  });
  it('preserves AI start locks and rejects a whole edit that crosses one', () => {
    const { track, lyrics } = fixture(), song = { ...createDemoSong(), tracks: [track] };
    const request = makeAiRequest(song, 'A\nB', { phase: 'align', model: 'gpt-5.6-terra', scope: 'excerpt', instructions: '', trackId: track.id, anchors: [{ line: 1, bar: 2, beatInBar: 1 }] });
    lyrics.tokens = [token('A', 'n0'), { ...token('B', 'n4'), line: 1 }];
    expect(() => validatePreviewAnchors(lyrics, request)).not.toThrow();
    const result = moveLyricsFollowing(lyrics, 'A', createLyricMoveGrid(track), 1);
    expect(() => validatePreviewAnchors(result.lyrics, request)).toThrow('lukittu');
    expect(lyrics.tokens[1].startNoteId).toBe('n4');
  });
  it('undoes and redoes the whole suffix as one edit without changing practice settings', () => {
    const { lyrics, grid } = fixture(), history = new PracticeHistory();
    const before = { loopStart: 2, loopEnd: 10, loopEnabled: true, voiceTrackId: lyrics.trackId, regions: [], lyrics: [lyrics] };
    const result = moveLyricsFollowing(lyrics, 'B', grid, 3);
    history.record(before, { ...before, lyrics: [result.lyrics] }, 'Sanoitusten loppuosan siirto');
    expect(history.undo()?.patch).toEqual({ lyrics: [lyrics] });
    expect(history.undo()).toBeNull();
    expect(history.redo()?.patch).toEqual({ lyrics: [result.lyrics] });
  });
});
