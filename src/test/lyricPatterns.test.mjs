import { describe, expect, it } from 'vitest';
import { buildRepetitionHints, findLyricRepeats, findMelodyRepeats } from '../../shared/lyricPatterns.mjs';
import { buildAiPrompt, validateAiResult } from '../../shared/lyricAi.mjs';
import { aiFixture } from '../../scripts/ai-lyrics-fixture.mjs';

const pitches = [60, 62, 64, 62, 65, 64, 62, 60];
const phrase = (beat, transpose = 0, jitter = 0) => pitches.map((midi, index) => ({ id: `${beat}-${index}`,
  midi: midi + transpose, startBeat: beat + index * 0.5 + (index % 2 ? jitter : 0), durationBeats: 0.4 + jitter }));
const tokens = text => text.split('\n').flatMap((row, line) => row.split(/\s+/u).filter(Boolean).map(text => ({ text, line })));

describe('local repeated melody evidence', () => {
  it('finds all repeated phrases with original note indices and beat positions, without editing input', () => {
    const notes = [0, 16, 32].flatMap(beat => phrase(beat));
    const before = JSON.stringify(notes), patterns = findMelodyRepeats(notes, 4);
    expect(patterns).toHaveLength(1);
    expect(patterns[0]).toMatchObject({ noteCount: 8, totalOccurrences: 3, phraseAligned: true, match: 'same-pitches',
      occurrences: [[0, 7, 0, 3.9, 0], [8, 15, 16, 19.9, 0], [16, 23, 32, 35.9, 0]] });
    expect(JSON.stringify(notes)).toBe(before);
  });
  it('recognizes transposed repetitions and small performance timing differences', () => {
    const patterns = findMelodyRepeats([...phrase(0), ...phrase(16, 5, 0.003), ...phrase(32, 12, -0.003)], 4);
    expect(patterns[0]).toMatchObject({ noteCount: 8, totalOccurrences: 3, match: 'includes-transposition' });
    expect(patterns[0].occurrences.map(row => row[4])).toEqual([0, 5, 12]);
  });
  it('distinguishes a same-pitch sequence with a substantially different rhythm', () => {
    const slow = phrase(16).map(note => ({ ...note, startBeat: 16 + (note.startBeat - 16) * 2, durationBeats: 0.8 }));
    expect(findMelodyRepeats([...phrase(0), ...slow], 4)).toEqual([]);
  });
  it('does not create repeats from one short phrase, flat accompaniment or overlapping windows', () => {
    expect(findMelodyRepeats(phrase(0), 4)).toEqual([]);
    expect(findMelodyRepeats(Array.from({ length: 80 }, (_, index) => ({ id: `${index}`, midi: 60, startBeat: index, durationBeats: 0.8 })), 4)).toEqual([]);
    const staircase = Array.from({ length: 10 }, (_, index) => ({ id: `${index}`, midi: 60 + index, startBeat: index, durationBeats: 0.8 }));
    expect(findMelodyRepeats(staircase, 4)).toEqual([]);
  });
  it('uses full phrases of nonstandard length and drops their contained sliding-window duplicates', () => {
    const motif = [...phrase(0), { id: 'last', midi: 59, startBeat: 4, durationBeats: 0.4 }];
    const notes = [0, 16].flatMap(beat => motif.map(note => ({ ...note, id: `${beat}-${note.id}`, startBeat: note.startBeat + beat })));
    expect(findMelodyRepeats(notes, 4)).toMatchObject([{ noteCount: 9, totalOccurrences: 2, phraseAligned: true }]);
    expect(findMelodyRepeats(notes, 4)).toHaveLength(1);
  });
  it('does not join motifs across long rests and preserves late repeats when prompt samples are capped', () => {
    const short = phrase(0).slice(0, 3);
    const scattered = [0, 20, 40, 60].flatMap(beat => short.map(note => ({ ...note, id: `${beat}-${note.id}`, startBeat: note.startBeat + beat })));
    expect(findMelodyRepeats(scattered, 4)).toEqual([]);
    const notes = Array.from({ length: 50 }, (_, index) => phrase(index * 16)).flat();
    const [group] = findMelodyRepeats(notes, 4);
    expect(group.totalOccurrences).toBe(50);
    expect(group.occurrences).toHaveLength(12);
    expect(group.occurrences[0][0]).toBe(0);
    expect(group.occurrences.at(-1)[0]).toBe(49 * 8);
    for (let index = 1; index < group.occurrences.length; index++) expect(group.occurrences[index][0]).toBeGreaterThan(group.occurrences[index - 1][1]);
  });
});

describe('repeated lyric evidence and prompt integration', () => {
  it('finds repeated multiline blocks through capitalization, punctuation and written syllables', () => {
    const source = tokens('Shine brightly,\nSing together!\n\nNew words here\n\nSHINE bright-ly\nsing together.');
    const before = JSON.stringify(source), groups = findLyricRepeats(source);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ lineCount: 2, totalOccurrences: 2, occurrences: [[0, 1, 0, 3], [5, 6, 7, 10]] });
    expect(JSON.stringify(source)).toBe(before);
  });
  it('keeps different lyrics separate even when music repeats, and does not merge across blank rows', () => {
    const source = tokens('Shine brightly\n\nSing together\n\nShine brightly\n\nSing together');
    expect(findLyricRepeats(source)).toHaveLength(2);
    expect(findLyricRepeats(source).every(group => group.lineCount === 1)).toBe(true);
    expect(findLyricRepeats(tokens('These are first words\nThese are second words'))).toEqual([]);
    expect(findLyricRepeats(tokens('we\nwe\nwe'))).toEqual([]);
  });
  it('adds bounded, explicitly provisional evidence only to the full selected-track alignment', () => {
    const { request } = aiFixture();
    request.notes = [...phrase(0), ...phrase(16, 2)]; request.totalBeats = 24; request.anchors = [];
    request.tokens = tokens('Shine brightly\n\nShine brightly');
    const prompt = buildAiPrompt(request), input = JSON.parse(prompt.input);
    expect(input.repetitionHints.kind).toBe('candidate-evidence-not-confirmed-anchors');
    expect(input.repetitionHints.melodicPatterns[0].noteCount).toBe(8);
    expect(input.repetitionHints.lyricBlocks[0].totalOccurrences).toBe(2);
    expect(input.notes).toHaveLength(16);
    expect(input.confirmedAnchors).toEqual([]);
    expect(input.lockedNotes).toEqual([]);
    expect(JSON.stringify(input.repetitionHints).length).toBeLessThan(25000);
    expect(JSON.parse(buildAiPrompt({ ...request, phase: 'analyze', notes: [] }).input)).not.toHaveProperty('repetitionHints');
    expect(JSON.parse(buildAiPrompt({ phase: 'syllabify', model: request.model, tokens: request.tokens, instructions: '' }).input)).not.toHaveProperty('repetitionHints');
    expect(prompt.instructions).toContain('Confirmed anchors and user constraints take precedence');
    expect(prompt.instructions).toContain('Repetition alone does not identify a chorus');
  });
  it('keeps existing anchor enforcement after adding repetition evidence', () => {
    const { request, result } = aiFixture();
    const input = JSON.parse(buildAiPrompt(request).input);
    expect(input.lockedNotes).toEqual([{ line: 2, token: 3, note: 7 }]);
    result.words[3].parts[0].start = 8;
    expect(() => validateAiResult(result, request)).toThrow('lukitusta');
  });
  it('detects repeats within each track and maps their bounds back to the complete shared note table', () => {
    const { request } = aiFixture(); request.totalBeats = 40; request.anchors = [];
    const other = { ...request.tracks[0], id: 'oboe', name: 'Oboe' };
    request.tracks.push(other); request.trackIds = [request.trackId, other.id];
    request.notes = request.trackIds.flatMap((trackId, trackIndex) => [0, 16].flatMap(beat => phrase(beat + trackIndex * .25, trackIndex * 5))
      .map(note => ({ ...note, id: `${trackId}:${note.id}`, trackId }))).sort((a, b) => a.startBeat - b.startBeat);
    const hints = JSON.parse(buildAiPrompt(request).input).repetitionHints;
    expect(new Set(hints.melodicPatterns.map(pattern => pattern.trackId))).toEqual(new Set(request.trackIds));
    for (const pattern of hints.melodicPatterns) for (const [start, end, firstBeat] of pattern.occurrences) {
      expect(request.notes[start].trackId).toBe(pattern.trackId);
      expect(request.notes[end].trackId).toBe(pattern.trackId);
      expect(request.notes[start].startBeat).toBe(firstBeat);
      expect(end - start).toBeGreaterThan(pattern.noteCount - 1);
    }
  });
  it('handles a maximum-size selected track without unbounded prompt growth', () => {
    const notes = Array.from({ length: 750 }, (_, index) => phrase(index * 16)).flat();
    const source = tokens(Array.from({ length: 150 }, () => 'Shine brightly\nSing together').join('\n\n'));
    const hints = buildRepetitionHints(notes, source, 4);
    expect(hints.melodicPatterns.length).toBeLessThanOrEqual(8);
    expect(hints.lyricBlocks.length).toBeLessThanOrEqual(8);
    expect(hints.melodicPatterns[0].totalOccurrences).toBe(750);
    expect(hints.melodicPatterns.every(group => group.occurrences.length <= 12)).toBe(true);
    expect(hints.lyricBlocks.every(group => group.occurrences.length <= 12)).toBe(true);
    expect(JSON.stringify(hints).length).toBeLessThan(25000);
  });
});
