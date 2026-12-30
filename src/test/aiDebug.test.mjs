import { describe, expect, it, vi } from 'vitest';
import { aiFixture } from '../../scripts/ai-lyrics-fixture.mjs';
import { createLyricAiService } from '../../electron/lyricAi.mjs';
import { formatAiDebugBundle, redactAiDebug } from '../../shared/lyricAiDebug.mjs';

const response = (text, extra = {}) => new Response(JSON.stringify({
  id: 'response-test-1', status: 'completed', model: 'test-model', usage: { input_tokens: 123, output_tokens: 45 },
  output: [{ type: 'reasoning', summary: [{ text: 'Not alignment data' }] }, { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }], ...extra,
}), { headers: { 'x-request-id': 'provider-request-1' } });

describe('AI debug capture', () => {
  it('keeps the exact sent prompt, schema, raw invalid alignment and validation error without credentials', async () => {
    const { request, result } = aiFixture();
    result.words[0].parts[0].text = 'Different';
    const fetchImpl = vi.fn(async () => response(JSON.stringify(result)));
    const service = createLyricAiService({ environmentKey: () => 'private-api-key', fetchImpl });
    let trace;
    await expect(service.run(request, undefined, value => { trace = value; })).rejects.toThrow();
    expect(trace).toMatchObject({ status: 'failed', stage: 'result-validation', http: { status: 200, requestId: 'provider-request-1' } });
    expect(trace.apiRequest.body).toEqual(JSON.parse(fetchImpl.mock.calls[0][1].body));
    expect(JSON.parse(trace.apiRequest.body.input).userInstructions).toBe(request.instructions);
    expect(trace.parsedOutput).toEqual(result);
    expect(JSON.parse(trace.rawOutput)).toEqual(result);
    expect(trace.response.usage.output_tokens).toBe(45);
    expect(trace.error.message).toBeTruthy();
    expect(trace.error.stack).toContain('lyricAi.mjs');
    expect(trace.request.notes).toEqual(request.notes);
    request.instructions = 'Edited after failure';
    expect(trace.request.instructions).not.toBe(request.instructions);
    expect(JSON.stringify(trace)).not.toMatch(/private-api-key|Authorization|Not alignment data/);
    expect(trace.durationMs).toBeGreaterThanOrEqual(0);
    expect(fetchImpl).toHaveBeenCalledOnce();
  });

  it('keeps the original model output separate from locally repaired syllables', async () => {
    const { request, result } = aiFixture(); request.tokens[0].text = 'Lau-la';
    result.words[0].parts = [{ text: 'Lau-la', start: 0, end: 1, uncertain: false }];
    const service = createLyricAiService({ environmentKey: () => 'private-api-key', fetchImpl: async () => response(JSON.stringify(result)) });
    let trace;
    const reply = await service.run(request, undefined, value => { trace = value; });
    expect(trace.status).toBe('succeeded');
    expect(trace.parsedOutput.words[0].parts).toHaveLength(1);
    expect(trace.reply.result.words[0].parts).toHaveLength(2);
    expect(trace.reply).toEqual(reply);
  });

  it.each(['invalid-json', 'incomplete', 'refusal'])('captures %s responses before their early failure', async kind => {
    const reply = kind === 'invalid-json' ? response('not JSON')
      : kind === 'incomplete' ? response('partial alignment', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } })
        : response('', { output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'Test refusal' }] }] });
    const service = createLyricAiService({ environmentKey: () => 'private-api-key', fetchImpl: async () => reply });
    let trace;
    await expect(service.run(aiFixture().request, undefined, value => { trace = value; })).rejects.toThrow();
    expect(trace.status).toBe('failed');
    if (kind === 'invalid-json') expect(trace).toMatchObject({ stage: 'model-json', rawOutput: 'not JSON' });
    if (kind === 'incomplete') expect(trace.response).toMatchObject({ status: 'incomplete', incompleteDetails: { reason: 'max_output_tokens' }, usage: { output_tokens: 45 } });
    if (kind === 'refusal') expect(trace.response.messages[0].content[0].refusal).toBe('Test refusal');
  });

  it('redacts provider errors while preserving HTTP diagnostics, even after the session key is removed', async () => {
    const service = createLyricAiService({ environmentKey: () => 'environment-secret-value', fetchImpl: async () => new Response(JSON.stringify({
      error: { type: 'invalid_request_error', code: 'bad_request', message: 'Echo: session-secret-value environment-secret-value sk-fakeKey123456789 Bearer other-secret' },
    }), { status: 400, headers: { 'x-request-id': 'request-failed' } }) });
    service.setKey('session-secret-value');
    let trace;
    await expect(service.run(aiFixture().request, undefined, value => { trace = value; })).rejects.toThrow('HTTP 400');
    service.setKey('');
    const bundle = formatAiDebugBundle({ app: {}, context: {}, diagnostic: trace });
    expect(bundle).not.toMatch(/session-secret-value|environment-secret-value|sk-fakeKey123456789|other-secret/);
    expect(trace.response.error.code).toBe('bad_request');
    expect(trace.http).toEqual({ status: 400, requestId: 'request-failed' });
  });

  it.each(['null', '<html>upstream unavailable</html>'])('retains an unreadable API envelope: %s', async body => {
    const service = createLyricAiService({ environmentKey: () => 'private-api-key', fetchImpl: async () => new Response(body) });
    let trace;
    await expect(service.run(aiFixture().request, undefined, value => { trace = value; })).rejects.toThrow('vastausta ei voitu lukea');
    expect(trace).toMatchObject({ stage: 'response-json', status: 'failed', response: { rawText: body, truncated: false } });
  });

  it.each(['request-validation', 'configuration'])('records a %s failure without sending an API request', async stage => {
    const { request } = aiFixture(); if (stage === 'request-validation') request.tokens = [];
    const fetchImpl = vi.fn(); const service = createLyricAiService({ environmentKey: () => '', fetchImpl });
    let trace;
    await expect(service.run(request, undefined, value => { trace = value; })).rejects.toThrow();
    expect(trace).toMatchObject({ stage, status: 'failed' });
    expect(trace.sentAt).toBeUndefined(); expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('records cancellation without retaining a running status', async () => {
    const service = createLyricAiService({ environmentKey: () => 'private-api-key', fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }) });
    const controller = new AbortController(); let trace;
    const pending = service.run(aiFixture().request, controller.signal, value => { trace = value; });
    controller.abort(); await expect(pending).rejects.toThrow('peruttiin');
    expect(trace).toMatchObject({ status: 'cancelled', stage: 'network' });
    expect(trace.finishedAt).toBeTruthy();
  });

  it('exports current edits separately from the attempt and scrubs nested credentials without mutating them', () => {
    const context = { lastAttempt: { draft: { instructions: 'Original' } }, currentDraft: { instructions: 'Edited', lyricsText: 'Laula nyt' },
      apiKey: 'hidden', nested: [{ authorization: 'hidden too', text: 'sk-example123456789 Bearer another-secret' }] };
    const bundle = JSON.parse(formatAiDebugBundle({ app: { version: 'test' }, context }));
    expect(bundle.format).toBe('feathersing-ai-debug');
    expect(bundle.context.lastAttempt.draft.instructions).toBe('Original');
    expect(bundle.context.currentDraft.instructions).toBe('Edited');
    expect(bundle.context.currentDraft.lyricsText).toBe('Laula nyt');
    expect(bundle.context.apiKey).toBe('[REDACTED]');
    expect(bundle.context.nested[0].authorization).toBe('[REDACTED]');
    expect(bundle.diagnostic).toBeNull(); expect(bundle.diagnosticNote).toContain('No captured');
    expect(context.apiKey).toBe('hidden');
    expect(redactAiDebug({ inputTokens: 34, tokens: ['a'], keyText: 'custom-secret' }, ['custom-secret'])).toEqual({ inputTokens: 34, tokens: ['a'], keyText: '[REDACTED]' });
  });
});
