import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { buildAiPrompt, prepareAiResult, validateAiResult, type AiAlignment } from '../../shared/lyricAi.mjs';
import { makeAiRequest, materializeAlignment } from '../aiLyrics';
import { createDemoSong, parseMidiFile } from '../midi';
import { findTrackOverlaps } from '../trackOverlaps';
import { makeSyllabifyRequest, materializeSyllabification } from '../syllabification';

function fixture(text: string, parts: string[][], mode: 'auto' | 'as-written' = 'auto') {
  const request = makeAiRequest(createDemoSong(), text, { phase: 'align', model: 'gpt-5.6-terra', scope: 'song', instructions: '', trackId: 'demo-melody', anchors: [], syllableMode: mode });
  let note = 0;
  const result: AiAlignment = { summary: 'Ehdotus', questions: [], words: parts.map((parts, token) => ({ token,
    parts: parts.map(text => ({ text, start: note, end: note++, uncertain: false })) })) };
  return { request, result };
}
const alignment = (result: ReturnType<typeof prepareAiResult>) => result.result as AiAlignment;

describe('confirmed syllables survive model segmentation mistakes', () => {
  it('sends exact confirmed parts for hyphenated words and for every word in as-written mode', () => {
    const { request } = fixture('Sun-rise Glow', [['Sun-', 'rise'], ['Glow']]);
    expect(JSON.parse(buildAiPrompt(request).input).tokens).toEqual([
      { token: 0, text: 'Sun-rise', line: 0, confirmedParts: ['Sun-', 'rise'] }, { token: 1, text: 'Glow', line: 0 },
    ]);
    const prompt = buildAiPrompt({ ...request, syllableMode: 'as-written' });
    expect(JSON.parse(prompt.input).tokens[1].confirmedParts).toEqual(['Glow']);
    expect(prompt.instructions).toContain('overlapping notes');
    expect(prompt.instructions).toContain('must NEVER change confirmedParts');
  });
  it('moves only the existing hyphen to the correct part while preserving note anchors', () => {
    const { request, result } = fixture('Lau-la!', [['Lau', '-la!']]);
    expect(() => validateAiResult(result, request)).toThrow('tekstirivi 1, sana ”Lau-la!”');
    const prepared = prepareAiResult(result, request);
    expect(alignment(prepared).words[0].parts).toEqual([
      { text: 'Lau-', start: 0, end: 0, uncertain: true }, { text: 'la!', start: 1, end: 1, uncertain: true },
    ]);
    expect(prepared.syllableRepairs).toEqual([{ token: 0, unplacedParts: 0 }]);
    expect(() => materializeAlignment(alignment(prepared), request)).not.toThrow();
  });
  it('merges model subdivisions of one confirmed syllable into its known melisma', () => {
    const { request, result } = fixture('Laula nyt', [['Lau', 'la'], ['nyt']], 'as-written');
    const prepared = prepareAiResult(result, request);
    expect(alignment(prepared).words[0].parts).toEqual([{ text: 'Laula', start: 0, end: 1, uncertain: true }]);
    expect(alignment(prepared).words[1]).toBe(result.words[1]);
  });
  it('keeps ambiguous merged syllables unplaced without dropping the rest of the proposal or modifying inputs', () => {
    const { request, result } = fixture('Lau-la nyt', [['Lau-la'], ['nyt']]);
    const before = JSON.stringify({ request, result });
    const prepared = prepareAiResult(result, request);
    expect(alignment(prepared).words[0].parts).toEqual([
      { text: 'Lau-', start: null, end: null, uncertain: true }, { text: 'la', start: null, end: null, uncertain: true },
    ]);
    expect(alignment(prepared).words[1]).toBe(result.words[1]);
    expect(prepared.syllableRepairs).toEqual([{ token: 0, unplacedParts: 2 }]);
    expect(JSON.stringify({ request, result })).toBe(before);
  });
  it('preserves unambiguous syllables even within a word with a merged beginning', () => {
    const { request, result } = fixture('roh-ke-as-ti', [['roh-ke-', 'as-', 'ti']]);
    const prepared = prepareAiResult(result, request);
    expect(alignment(prepared).words[0].parts.map(part => [part.text, part.start, part.end])).toEqual([
      ['roh-', null, null], ['ke-', null, null], ['as-', 1, 1], ['ti', 2, 2],
    ]);
  });
  it('does not manufacture a complete span out of partly missing syllables', () => {
    const { request, result } = fixture('Laula nyt', [['Lau', 'la'], ['nyt']], 'as-written');
    Object.assign(result.words[0].parts[0], { start: null, end: null });
    expect(alignment(prepareAiResult(result, request)).words[0].parts[0]).toMatchObject({ text: 'Laula', start: null, end: null, uncertain: true });
  });
  it('never merges a confirmed syllable across source tracks', () => {
    const { request, result } = fixture('Laula nyt', [['Lau', 'la'], ['nyt']], 'as-written');
    request.trackIds = ['demo-melody', 'demo-harmony']; request.notes[1].trackId = 'demo-harmony';
    expect(alignment(prepareAiResult(result, request)).words[0].parts[0]).toMatchObject({ start: null, end: null });
  });
  it('retains a user-locked first onset without guessing the remaining syllable timings', () => {
    const { request, result } = fixture('Lau-la nyt', [['Lau-la'], ['nyt']]);
    request.anchors = [{ line: 0, bar: 1, beatInBar: 1 }];
    const prepared = prepareAiResult(result, request);
    expect(alignment(prepared).words[0].parts).toEqual([
      { text: 'Lau-', start: 0, end: 0, uncertain: true }, { text: 'la', start: null, end: null, uncertain: true },
    ]);
    expect(() => validateAiResult(prepared.result, request)).not.toThrow();
  });
  it.each(['text', 'missing-word', 'note', 'order', 'anchor'])('does not hide invalid %s behind a syllable repair', kind => {
    const { request, result } = fixture('Lau-la nyt', [['Lau-la'], ['nyt']]);
    if (kind === 'text') result.words[0].parts[0].text = 'Laula';
    if (kind === 'missing-word') result.words.pop();
    if (kind === 'note') result.words[0].parts[0].end = 999;
    if (kind === 'order') result.words[1].parts[0].start = 0;
    if (kind === 'anchor') request.anchors = [{ line: 0, bar: 2, beatInBar: 1 }];
    expect(() => prepareAiResult(result, request)).toThrow();
  });
  it('restores confirmed boundaries during text-only syllabification too', () => {
    const request = makeSyllabifyRequest('Lau-la nyt rohkeasti', { model: 'gpt-5.6-terra', language: 'fi', instructions: '' });
    const result = { summary: '', questions: [], words: [['Lau-la'], ['nyt'], ['roh', 'ke', 'as', 'ti']].map((parts, token) => ({ token, parts, uncertain: false })) };
    const prepared = prepareAiResult(result, request);
    expect(materializeSyllabification('Lau-la nyt rohkeasti', prepared.result as typeof result, request)).toBe('Lau-la nyt roh-ke-as-ti');
    expect(prepared.syllableRepairs).toEqual([{ token: 0, unplacedParts: 0 }]);
  });
  it('accepts automatic syllabification unchanged when no boundaries are confirmed', () => {
    const { request, result } = fixture('Laula nyt', [['Lau', 'la'], ['nyt']]);
    const prepared = prepareAiResult(result, request);
    expect(prepared.result).toBe(result); expect(prepared.syllableRepairs).toEqual([]);
  });
  it('accepts confirmed syllables on overlapping notes in an imported MIDI', () => {
    const exercise = new Midi();
    const guide = exercise.addTrack();
    const beat = exercise.header.ppq;
    // A legato tail overlaps the next note by a quarter beat.
    [60, 62, 64].forEach((midi, i) => guide.addNote({ midi, ticks: i * beat, durationTicks: beat * 1.25 }));
    const song = parseMidiFile(exercise.toArray().buffer as ArrayBuffer, 'legato.mid');
    const track = song.tracks[0];
    expect(findTrackOverlaps(track)).toHaveLength(2);
    const request = makeAiRequest(song, 'Sun-rise Glow', { phase: 'align', model: 'gpt-5.6-terra', scope: 'excerpt', instructions: '', trackId: track.id, anchors: [] });
    const onsets = request.notes.flatMap((note, i, notes) => i === 0 || note.startBeat > notes[i - 1].startBeat ? [i] : []);
    const result: AiAlignment = { summary: '', questions: [], words: [
      { token: 0, parts: [{ text: 'Sun', start: onsets[0], end: onsets[0], uncertain: false }, { text: '-rise', start: onsets[1], end: onsets[1], uncertain: false }] },
      { token: 1, parts: [{ text: 'Glow', start: onsets[2], end: onsets[2], uncertain: false }] },
    ] };
    expect(() => validateAiResult(result, request)).toThrow('tavujakoa');
    const prepared = prepareAiResult(result, request);
    expect(() => materializeAlignment(alignment(prepared), request)).not.toThrow();
    expect(alignment(prepared).words[0].parts.map(part => part.text)).toEqual(['Sun-', 'rise']);
  });
});
