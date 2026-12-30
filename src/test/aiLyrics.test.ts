import { describe, expect, it } from 'vitest';
import { makeAiRequest, materializeAlignment, summarizeTracks, validatePreviewAnchors } from '../aiLyrics';
import { createDemoSong } from '../midi';
import { lyricsText } from '../lyrics';
import { PracticeHistory } from '../practiceHistory';
import type { AiAlignment } from '../../shared/lyricAi.mjs';

const request = () => makeAiRequest(createDemoSong(), 'Laula nyt rohkeasti,\n\nääni kantaa kauas.', {
  phase: 'align', model: 'gpt-5.6-terra', scope: 'song', instructions: '', trackId: 'demo-melody', anchors: [{ line: 2, bar: 3, beatInBar: 1 }],
});
const result = (): AiAlignment => {
  let note = 0;
  return { summary: 'Ehdotus', questions: [], words: [['Lau', 'la'], ['nyt'], ['roh', 'ke', 'as', 'ti,'], ['ää', 'ni'], ['kan', 'taa'], ['kau', 'as.']].map((parts, token) => ({ token, parts: parts.map(text => ({ text, start: note, end: note++, uncertain: token === 5 })) })) };
};
describe('AI lyrics integration data', () => {
  it('converts model indices to original MIDI IDs, preserves text and uncertainty, leaving song untouched', () => {
    const song = createDemoSong(), before = JSON.stringify(song);
    const materialized = materializeAlignment(result(), request());
    expect(materialized.lyrics.tokens[7].startNoteId).toBe(song.tracks[0].notes[7].id);
    expect(lyricsText(materialized.lyrics.tokens).replaceAll('-', '')).toBe('Laula nyt rohkeasti,\n\nääni kantaa kauas.');
    expect(materialized.uncertainIds).toHaveLength(2);
    expect(JSON.stringify(song)).toBe(before);
  });
  it('preserves confirmed anchors during manual preview edits', () => {
    const input = request(), lyrics = materializeAlignment(result(), input).lyrics;
    expect(() => validatePreviewAnchors(lyrics, input)).not.toThrow();
    lyrics.tokens[7].startNoteId = input.notes[8].id;
    expect(() => validatePreviewAnchors(lyrics, input)).toThrow('lukittu');
  });
  it('undoes/redo lyrics and vocal-track choice together without changing the loop', () => {
    const history = new PracticeHistory(), song = createDemoSong();
    const before = { loopStart: 5, loopEnd: 12, loopEnabled: true, voiceTrackId: 'demo-harmony', regions: [], lyrics: song.lyrics };
    const lyrics = materializeAlignment(result(), request()).lyrics;
    history.record(before, { ...before, voiceTrackId: lyrics.trackId, lyrics: [lyrics] }, 'AI-sanoitusten tuonti');
    expect(history.undo()?.patch).toEqual({ voiceTrackId: 'demo-harmony', lyrics: song.lyrics });
    expect(history.redo()?.patch).toEqual({ voiceTrackId: 'demo-melody', lyrics: [lyrics] });
  });
  it('samples the entire track rather than losing late vocal sections', () => {
    const song = createDemoSong();
    song.tracks[0].notes = Array.from({ length: 400 }, (_, index) => ({ ...song.tracks[0].notes[0], id: `n${index}`, startBeat: index }));
    song.totalBeats = 400;
    const track = summarizeTracks(song)[0];
    expect(track.samples.length).toBeLessThanOrEqual(96);
    expect(track.samples[0][1]).toBe(0);
    expect(track.samples.at(-1)![1]).toBe(399);
    expect(track.activity.every(value => value > 0)).toBe(true);
  });
});
