import { describe, expect, it } from 'vitest';
import { createAiPreviewTrack, makeAiRequest, materializeAlignment, splitAlignmentByTrack, validatePreviewAnchors } from '../aiLyrics';
import { mergeTrackLyrics } from '../lyrics';
import { buildAiPrompt, resolveAnchors, validateAiResult, validateRequest, type AiAlignment } from '../../shared/lyricAi.mjs';
import { createDemoSong } from '../midi';
import { PracticeHistory } from '../practiceHistory';
import type { SongData } from '../types';

const fixture = () => {
  const demo = createDemoSong();
  const song: SongData = { ...demo, totalBeats: 20, tracks: [
    { ...demo.tracks[0], id: 'clarinet', name: 'Clarinet', notes: [
      { ...demo.tracks[0].notes[0], id: 'same-id', startBeat: 0, midi: 72, name: 'C5' },
      { ...demo.tracks[0].notes[0], id: 'lower', startBeat: 0, midi: 60, name: 'C4' },
      { ...demo.tracks[0].notes[1], id: 'c-next', startBeat: 1 },
    ] },
    { ...demo.tracks[1], id: 'oboe', name: 'Oboe', notes: [
      { ...demo.tracks[1].notes[0], id: 'same-id', startBeat: 0, midi: 65, name: 'F4' },
      { ...demo.tracks[1].notes[1], id: 'o-next', startBeat: 4 },
      { ...demo.tracks[1].notes[2], id: 'o-last', startBeat: 5 },
    ] },
  ] };
  const request = makeAiRequest(song, 'Laula\nnyt', { phase: 'align', model: 'gpt-5.6-terra', scope: 'excerpt', instructions: '',
    trackId: 'clarinet', trackIds: ['clarinet', 'oboe'], syllableMode: 'as-written', anchors: [{ line: 0, bar: 1, beatInBar: 1 }, { line: 1, bar: 2, beatInBar: 1, trackId: 'oboe' }] });
  const position = (trackId: string, sourceNoteId: string) => request.notes.findIndex(note => note.trackId === trackId && note.sourceNoteId === sourceNoteId);
  const result: AiAlignment = { summary: 'Laulajat vuorottelevat.', questions: [], words: [
    { token: 0, parts: [{ text: 'Laula', start: position('clarinet', 'lower'), end: position('clarinet', 'c-next'), uncertain: true }] },
    { token: 1, parts: [{ text: 'nyt', start: position('oboe', 'o-next'), end: position('oboe', 'o-last'), uncertain: false }] },
  ] };
  return { song, request, result, position };
};

describe('multiple candidate vocal tracks', () => {
  it('sends every chord alternative with its source track and stable unambiguous indices', () => {
    const { request, song } = fixture();
    expect(request.notes).toHaveLength(6);
    expect(new Set(request.notes.map(note => note.id)).size).toBe(6);
    expect(request.notes.filter(note => note.startBeat === 0)).toHaveLength(3);
    const input = JSON.parse(buildAiPrompt(request).input);
    expect(input.selectedTracks).toEqual(['clarinet', 'oboe']);
    expect(input.noteColumns).toEqual(['index', 'startBeat', 'durationBeats', 'midiPitch', 'trackId']);
    expect(input.notes[0].at(-1)).toBe('clarinet');
    const preview = createAiPreviewTrack(song, request);
    expect(preview.notes.find(note => note.id === request.notes[0].id)?.name).toBe('C5');
    expect(song.tracks[0].notes[0].id).toBe('same-id');
  });
  it('accepts lower chord notes and track-specific locks, then restores original per-track IDs', () => {
    const { request, result, position } = fixture();
    expect(resolveAnchors(request)[0].alternatives).toContain(position('clarinet', 'lower'));
    expect(resolveAnchors(request)[1].note).toBe(position('oboe', 'o-next'));
    expect(validateAiResult(result, request)).toBe(result);
    const preview = materializeAlignment(result, request);
    const values = splitAlignmentByTrack(preview.lyrics, request);
    expect(values.map(value => [value.trackId, value.tokens[0].startNoteId, value.tokens[0].endNoteId])).toEqual([
      ['clarinet', 'lower', 'c-next'], ['oboe', 'o-next', 'o-last'],
    ]);
    expect(values.flatMap(value => value.tokens)).toHaveLength(2);
    expect(preview.uncertainIds).toHaveLength(1);
  });
  it('rejects a syllable spanning two tracks, including a manually edited preview', () => {
    const { request, result, position } = fixture();
    const preview = materializeAlignment(result, request);
    result.words[0].parts[0].end = position('oboe', 'o-next');
    expect(() => validateAiResult(result, request)).toThrow('virheellinen');
    preview.lyrics.tokens[0].endNoteId = request.notes[position('oboe', 'o-next')].id;
    expect(() => validatePreviewAnchors(preview.lyrics, request)).toThrow('samalla raidalla');
  });
  it('does not treat simultaneous notes on different tracks as successive syllable positions', () => {
    const { request, result, position } = fixture();
    request.anchors = [];
    Object.assign(result.words[0].parts[0], { start: 0, end: 0 });
    Object.assign(result.words[1].parts[0], { start: position('oboe', 'same-id'), end: position('oboe', 'same-id') });
    expect(() => validateAiResult(result, request)).toThrow('päällekkäin');
  });
  it('rejects unselected tracks, duplicate selection and source IDs, and an empty selection', () => {
    for (const kind of ['foreign', 'duplicate', 'source', 'empty']) {
      const { request } = fixture();
      if (kind === 'foreign') request.notes[0].trackId = 'other';
      if (kind === 'duplicate') request.trackIds!.push('clarinet');
      if (kind === 'source') { request.notes[1].sourceNoteId = request.notes[0].sourceNoteId; request.notes[1].trackId = request.notes[0].trackId; }
      if (kind === 'empty') request.trackIds = [];
      expect(() => validateRequest(request)).toThrow();
    }
  });
  it('keeps unmatched text on the primary track and changes all affected lyrics in one undo step', () => {
    const { request, result } = fixture(); request.anchors = [];
    result.words[0].parts[0].start = null; result.words[0].parts[0].end = null;
    const values = splitAlignmentByTrack(materializeAlignment(result, request).lyrics, request);
    expect(values[0].trackId).toBe('clarinet'); expect(values[0].tokens[0].startNoteId).toBeNull();
    const current = [{ trackId: 'untouched', tokens: [] }, { trackId: 'oboe', tokens: [] }];
    const merged = mergeTrackLyrics(current, values);
    expect(merged[0]).toBe(current[0]); expect(merged).toHaveLength(3);
    const before = { loopStart: 5, loopEnd: 12, loopEnabled: true, voiceTrackId: 'untouched', regions: [], lyrics: current };
    const history = new PracticeHistory();
    history.record(before, { ...before, voiceTrackId: 'clarinet', lyrics: merged }, 'AI-sanoitusten tuonti');
    expect(history.undo()?.patch).toEqual({ voiceTrackId: 'untouched', lyrics: current });
    expect(history.redo()?.patch).toEqual({ voiceTrackId: 'clarinet', lyrics: merged });
  });
});
