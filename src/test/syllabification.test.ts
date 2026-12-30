import { describe, expect, it } from 'vitest';
import { aiTextTokens, makeSyllabifyRequest, materializeSyllabification, sameLyricRows } from '../syllabification';
import { makeAiRequest, materializeAlignment } from '../aiLyrics';
import { tokenizeLyrics } from '../lyrics';
import { createDemoSong } from '../midi';
import { buildAiPrompt, validateAiResult, type AiAlignment, type AiSyllabification } from '../../shared/lyricAi.mjs';

const options = { model: 'gpt-5.6-terra', language: 'auto' as const, instructions: '' };
const source = '\r\n  “Morning,”\twe’re singing.\r\n\r\nääni  kan-taa!\r\n';
const result = (): AiSyllabification => ({ summary: 'Tavutus', questions: [], words: [
  ['“Morn', 'ing,”'], ['we’re'], ['sing', 'ing.'], ['ää', 'ni'], ['kan-', 'taa!'],
].map((parts, token) => ({ token, parts, uncertain: token === 1 })) });

describe('editable AI syllabification', () => {
  it('preserves punctuation, contractions, existing hyphens, whitespace and all row numbers', () => {
    const request = makeSyllabifyRequest(source, options);
    expect(request.tokens.map(token => token.line)).toEqual([1, 1, 1, 3, 3]);
    expect(materializeSyllabification(source, result(), request)).toBe('\r\n  “Morn-ing,”\twe’re sing-ing.\r\n\r\nää-ni  kan-taa!\r\n');
    expect(source).toContain('“Morning,”');
  });

  it('sends only text, language and instructions, even if the caller adds song data', () => {
    const request = { ...makeSyllabifyRequest(source, { ...options, language: 'fi', instructions: 'Laula rauhallisesti.' }), songName: 'private-title', notes: [{ id: 'private-note' }] };
    const { input, schema } = buildAiPrompt(request);
    expect(JSON.parse(input)).toMatchObject({ language: 'fi', userInstructions: 'Laula rauhallisesti.' });
    expect(input).not.toMatch(/private-title|private-note|tracks|notes|song/);
    expect(schema).toMatchObject({ additionalProperties: false });
  });

  it.each(['missing-word', 'duplicate-word', 'changed-case', 'added-hyphen', 'empty-part', 'changed-boundary'])('rejects %s without replacing the original draft', kind => {
    const response = result();
    if (kind === 'missing-word') response.words.pop();
    if (kind === 'duplicate-word') response.words[1].token = 0;
    if (kind === 'changed-case') response.words[0].parts[0] = '“morn';
    if (kind === 'added-hyphen') response.words[0].parts[0] += '-';
    if (kind === 'empty-part') response.words[1].parts.push('');
    if (kind === 'changed-boundary') response.words[4].parts = ['kan-taa!'];
    expect(() => materializeSyllabification(source, response, makeSyllabifyRequest(source, options))).toThrow();
  });

  it('rejects a stale result for different text', () => {
    expect(() => materializeSyllabification(source.replace('Morning', 'Evening'), result(), makeSyllabifyRequest(source, options))).toThrow('muuttunut');
  });

  it('keeps line locks for syllable corrections but invalidates them when words or rows change', () => {
    expect(sameLyricRows('Lau-la nyt\n\nää-ni', 'Laula  nyt\n\nääni')).toBe(true);
    expect(sameLyricRows('Laula\n\nääni', 'Laula\nääni')).toBe(false);
    expect(sameLyricRows('Laula\nääni', 'Laulun\nääni')).toBe(false);
    expect(sameLyricRows('Laula', '\nLaula')).toBe(false);
  });

  it('does not count added syllable separators against the AI word allowance', () => {
    const text = Array.from({ length: 400 }, () => 'Laula').join(' ');
    const request = makeSyllabifyRequest(text, options);
    const response = { summary: '', questions: [], words: request.tokens.map((_, token) => ({ token, parts: ['Lau', 'la'], uncertain: false })) };
    const syllables = materializeSyllabification(text, response, request);
    expect(tokenizeLyrics(syllables)).toHaveLength(800);
    expect(makeAiRequest(createDemoSong(), syllables, { phase: 'align', model: options.model, scope: 'song', instructions: '', trackId: 'demo-melody', anchors: [], syllableMode: 'as-written' }).tokens).toHaveLength(400);
    expect(() => makeSyllabifyRequest(Array.from({ length: 601 }, () => 'la').join(' '), options)).toThrow('600 sanaa');
  });

  it('preserves corrected syllables and a merged word as a melisma during alignment', () => {
    const text = 'Laula nyt roh-ke-as-ti,\n\nää-ni kan-taa kau-as.';
    const request = makeAiRequest(createDemoSong(), text, { phase: 'align', model: options.model, scope: 'song', instructions: '', trackId: 'demo-melody', anchors: [{ line: 2, bar: 3, beatInBar: 1 }], syllableMode: 'as-written' });
    let note = 0;
    const response: AiAlignment = { summary: '', questions: [], words: [
      ['Laula'], ['nyt'], ['roh-', 'ke-', 'as-', 'ti,'], ['ää-', 'ni'], ['kan-', 'taa'], ['kau-', 'as.'],
    ].map((parts, token) => ({ token, parts: parts.map(text => {
      const start = note; note += token === 0 ? 2 : 1;
      return { text, start, end: note - 1, uncertain: false };
    }) })) };
    const accepted = materializeAlignment(response, request);
    expect(accepted.lyrics.tokens[0]).toMatchObject({ text: 'Laula', startNoteId: request.notes[0].id, endNoteId: request.notes[1].id });
    expect(accepted.lyrics.tokens[6].startNoteId).toBe(request.notes[7].id);
    response.words[0].parts = [{ text: 'Lau', start: 0, end: 0, uncertain: false }, { text: 'la', start: 1, end: 1, uncertain: false }];
    expect(() => validateAiResult(response, request)).toThrow('tavujakoa');
  });

  it('retains all punctuation in source tokens and validates oversized syllabification results', () => {
    expect(aiTextTokens('— la-la! don’t -')).toEqual([{ text: '—', line: 0 }, { text: 'la-la!', line: 0 }, { text: 'don’t', line: 0 }, { text: '-', line: 0 }]);
    const text = Array.from({ length: 600 }, () => 'abcdefghi').join(' '), request = makeSyllabifyRequest(text, options);
    const response = { summary: '', questions: [], words: request.tokens.map((token, i) => ({ token: i, parts: [...token.text], uncertain: false })) };
    expect(() => validateAiResult(response, request)).toThrow('5 000');
  });
});
