import { describe, expect, it, vi } from 'vitest';
import { aiFixture } from '../../scripts/ai-lyrics-fixture.mjs';
import { anchorBeat, buildAiPrompt, resolveAnchors, validateAiResult, validateRequest } from '../../shared/lyricAi.mjs';
import { createLyricAiService } from '../../electron/lyricAi.mjs';

describe('AI lyrics contract', () => {
  it('uses app bar numbering, including 2-beat bars, and resolves humanized MIDI onsets', () => {
    expect(anchorBeat({ bar: 80, beatInBar: 1 }, 4)).toBe(316);
    expect(anchorBeat({ bar: 80, beatInBar: 1 }, 2)).toBe(158);
    const { request } = aiFixture(); request.notes[7].startBeat -= 0.0042;
    expect(resolveAnchors(request)).toEqual([{ line: 2, token: 3, note: 7 }]);
    request.anchors[0].beatInBar = 1.5;
    expect(() => resolveAnchors(request)).toThrow('ei ole');
  });
  it('keeps syllables, phrase gaps, instructions and explicit locks in structured requests', () => {
    const { request, result } = aiFixture();
    expect(validateAiResult(result, request)).toBe(result);
    const prompt = buildAiPrompt(request), input = JSON.parse(prompt.input);
    expect(input.lockedNotes[0].note).toBe(7);
    expect(input.tokens[3]).toMatchObject({ text: 'ääni', line: 2 });
    expect(input.userInstructions).toBe(request.instructions);
    expect(prompt.schema.additionalProperties).toBe(false);
  });
  it.each(['words', 'text', 'duplicate', 'note', 'reverse', 'partial', 'overlap', 'anchor'])('rejects invalid %s results before project mutation', kind => {
    const { request, result } = aiFixture();
    if (kind === 'words') result.words.pop();
    if (kind === 'text') result.words[0].parts[0].text = 'Hae netistä';
    if (kind === 'duplicate') result.words[1].token = 0;
    if (kind === 'note') result.words.at(-1).parts.at(-1).end = 999;
    if (kind === 'reverse') result.words[1].parts[0].end = 0;
    if (kind === 'partial') result.words[0].parts[0].start = null;
    if (kind === 'overlap') result.words[1].parts[0].start = 1;
    if (kind === 'anchor') result.words[3].parts[0] = { ...result.words[3].parts[0], start: null, end: null };
    expect(() => validateAiResult(result, request)).toThrow();
  });
  it('accepts unplaced words and melismas without dropping or fabricating text', () => {
    const { request, result } = aiFixture();
    result.words[0].parts = [{ text: 'Laula', start: 0, end: 1, uncertain: true }];
    result.words.at(-1).parts = [{ text: 'kauas.', start: null, end: null, uncertain: true }];
    expect(validateAiResult(result, request)).toBe(result);
  });
  it('rejects excessive text, unordered locks, foreign tracks and missing input', () => {
    for (const kind of ['empty', 'large', 'order', 'foreign']) {
      const { request } = aiFixture();
      if (kind === 'empty') request.tokens = [];
      if (kind === 'large') request.tokens = Array.from({ length: 601 }, () => ({ text: 'a', line: 0 }));
      if (kind === 'order') request.anchors.push({ line: 0, bar: 4, beatInBar: 1 });
      if (kind === 'foreign') request.trackId = 'unknown';
      expect(() => validateRequest(request)).toThrow();
    }
  });
  it('validates candidate identities and suggested anchors', () => {
    const { request } = aiFixture(); request.phase = 'analyze'; request.notes = [];
    const analysis = { summary: 'Laulumelodia', candidates: [{ trackId: 'melody', reason: 'Monofoninen' }], questions: ['Mistä laulu alkaa?'], suggestedAnchors: [{ line: 2, bar: 3, beatInBar: 1 }] };
    expect(validateAiResult(analysis, request)).toBe(analysis);
    analysis.candidates[0].trackId = 'nonexistent'; expect(() => validateAiResult(analysis, request)).toThrow();
  });
});

describe('OpenAI desktop adapter', () => {
  const successful = result => new Response(JSON.stringify({ status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(result) }] }], usage: { input_tokens: 123, output_tokens: 456 } }));
  it('calls the real Responses contract once, keeps keys out of payload/results and disables response storage', async () => {
    const { request, result } = aiFixture();
    const fetchImpl = vi.fn(async () => successful(result));
    const service = createLyricAiService({ environmentKey: () => 'test-secret', fetchImpl });
    const reply = await service.run(request);
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, options] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/responses');
    expect(options.headers.Authorization).toBe('Bearer test-secret');
    expect(options.redirect).toBe('error');
    expect(JSON.parse(options.body)).toMatchObject({ store: false, model: request.model, max_output_tokens: 18000, text: { format: { type: 'json_schema', strict: true } } });
    expect(options.body).not.toContain('test-secret');
    expect(JSON.stringify(service.status())).not.toContain('test-secret');
    expect(reply.usage).toEqual({ inputTokens: 123, outputTokens: 456 });
  });
  it.each(['Clarinet', 'Flute', 'French Horn', 'Acoustic Grand Piano'])('aligns a user-selected %s melody without a vocal patch or confirmed timing', async instrument => {
    const { request, result } = aiFixture();
    Object.assign(request.tracks[0], { name: instrument, instrument });
    result.words.flatMap(word => word.parts).forEach(part => { part.uncertain = true; });
    // A missing final phrase may remain unplaced; the feasible, uncertain proposal survives.
    result.words.at(-1).parts.forEach(part => { part.start = null; part.end = null; });
    const fetchImpl = vi.fn(async () => successful(result));
    const service = createLyricAiService({ environmentKey: () => 'test-secret', fetchImpl });
    const reply = await service.run(request);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(reply.result).toEqual(result);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body), input = JSON.parse(body.input);
    expect(input).toMatchObject({ selectedTrack: 'melody', selectedTrackRole: 'user-designated melody for alignment', lockedNotes: [{ line: 2, token: 3, note: 7 }] });
    expect(input.tracks[0]).toMatchObject({ name: instrument, instrument });
    expect(input.notes).toHaveLength(request.notes.length);
    expect(body.instructions).toContain('Ordinary uncertainty belongs in uncertain=true on a provisional placement.');
    expect(body.instructions).not.toContain('Leave BOTH indices null if uncertain');
    // Provisional placement does not relax the lock validation.
    result.words[3].parts[0].start = null; result.words[3].parts[0].end = null;
    expect(() => validateAiResult(result, request)).toThrow('lukitusta');
  });
  it('requires a key and uses a session override without persisting it', async () => {
    const fetchImpl = vi.fn(); const service = createLyricAiService({ environmentKey: () => '', fetchImpl });
    await expect(service.run(aiFixture().request)).rejects.toThrow('API-avain');
    expect(fetchImpl).not.toHaveBeenCalled();
    service.setKey('session-secret'); expect(service.status()).toMatchObject({ configured: true, source: 'session' });
    service.setKey(''); expect(service.status()).toMatchObject({ configured: false });
    expect(() => service.setKey('invalid\nheader')).toThrow();
  });
  it('repairs confirmed syllables with one request and preserves usage and the remaining alignment', async () => {
    const { request, result } = aiFixture();
    request.tokens[0].text = 'Lau-la';
    result.words[0].parts = [{ text: 'Lau-la', start: 0, end: 1, uncertain: false }];
    const fetchImpl = vi.fn(async () => successful(result));
    const service = createLyricAiService({ environmentKey: () => 'test-secret', fetchImpl });
    const reply = await service.run(request);
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(reply.syllableRepairs).toEqual([{ token: 0, unplacedParts: 2 }]);
    expect(reply.result.words[0].parts.map(part => part.text)).toEqual(['Lau-', 'la']);
    expect(reply.result.words.slice(1)).toEqual(result.words.slice(1));
    expect(reply.usage).toEqual({ inputTokens: 123, outputTokens: 456 });
  });
  it('uses the text-only syllabification schema through the same authenticated adapter', async () => {
    const request = { phase: 'syllabify', model: 'gpt-5.6-terra', language: 'en', instructions: '', tokens: [{ text: 'Morning', line: 0 }] };
    const result = { summary: 'Tavutus', questions: [], words: [{ token: 0, parts: ['Morn', 'ing'], uncertain: false }] };
    const fetchImpl = vi.fn(async () => successful(result));
    const service = createLyricAiService({ environmentKey: () => 'test-secret', fetchImpl });
    expect((await service.run(request)).result).toEqual(result);
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.text.format.name).toBe('lyrics_syllabify');
    expect(JSON.parse(body.input)).toEqual({ language: 'en', userInstructions: '', tokens: [{ token: 0, text: 'Morning', line: 0 }] });
    await expect(service.run({ ...request, language: 'unknown' })).rejects.toThrow('kieli');
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it.each([401, 403, 429, 500])('handles HTTP %i without retries or upstream data leakage', async status => {
    const fetchImpl = vi.fn(async () => new Response('test-secret and private lyrics', { status }));
    const service = createLyricAiService({ environmentKey: () => 'test-secret', fetchImpl });
    const error = await service.run(aiFixture().request).catch(error => error);
    expect(error).toBeInstanceOf(Error); expect(error.message).not.toMatch(/test-secret|private lyrics/); expect(fetchImpl).toHaveBeenCalledOnce();
  });
  it('aborts promptly on cancel and times out without a second request', async () => {
    const fetchImpl = vi.fn((_url, options) => new Promise((_resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Abort', 'AbortError')))));
    const service = createLyricAiService({ environmentKey: () => 'test', fetchImpl, timeoutMs: 20 });
    const controller = new AbortController();
    const pending = service.run(aiFixture().request, controller.signal); controller.abort();
    await expect(pending).rejects.toThrow('peruttiin');
    await expect(service.run(aiFixture().request)).rejects.toThrow('aikaraja');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
  it.each(['incomplete', 'refusal', 'invalid-json'])('handles %s output without an alignment', async kind => {
    const body = kind === 'incomplete' ? { status: 'incomplete' } : { status: 'completed', output: [{ type: 'message', content: kind === 'refusal' ? [{ type: 'refusal' }] : [{ type: 'output_text', text: 'not JSON' }] }] };
    const service = createLyricAiService({ environmentKey: () => 'test', fetchImpl: async () => new Response(JSON.stringify(body)) });
    await expect(service.run(aiFixture().request)).rejects.toThrow();
  });
});
