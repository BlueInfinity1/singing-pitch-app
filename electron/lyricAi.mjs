import { AI_MODELS, buildAiPrompt, prepareAiResult } from '../shared/lyricAi.mjs';
import { redactAiDebug } from '../shared/lyricAiDebug.mjs';

export function createLyricAiService({ environmentKey = () => process.env.OPENAI_API_KEY, fetchImpl = fetch, timeoutMs = 120000 } = {}) {
  let sessionKey = '';
  const redact = value => redactAiDebug(value, [sessionKey, environmentKey()]);
  return {
    redactDebug: redact,
    status: () => ({ configured: !!(sessionKey || environmentKey()), source: sessionKey ? 'session' : environmentKey() ? 'environment' : 'none', models: AI_MODELS }),
    setKey: key => {
      if (typeof key !== 'string' || key.length > 4096 || /[\r\n]/.test(key)) throw new Error('API-avain on virheellinen.');
      sessionKey = key.trim();
    },
    async run(request, signal, onDebug) {
      const started = Date.now();
      const debug = { startedAt: new Date(started).toISOString(), status: 'running', stage: 'request-validation', request: structuredClone(request) };
      const publish = () => { try { onDebug?.(redact(debug)); } catch { /* Diagnostics must not change the AI operation. */ } };
      const timeout = new AbortController();
      let timer;
      try {
        publish();
        const { instructions, input, schema } = buildAiPrompt(request);
        const payload = { model: request.model, instructions, input, store: false,
          reasoning: { effort: 'low' }, max_output_tokens: request.phase === 'analyze' ? 3500 : 18000,
          text: { format: { type: 'json_schema', name: `lyrics_${request.phase}`, strict: true, schema } } };
        debug.apiRequest = { endpoint: 'https://api.openai.com/v1/responses', method: 'POST', body: payload };
        debug.stage = 'configuration'; publish();
        const key = sessionKey || environmentKey();
        if (!key) throw new Error('Lisää OpenAI API-avain yhteysasetuksiin.');
        timer = setTimeout(() => timeout.abort(), timeoutMs);
        debug.stage = 'network'; debug.sentAt = new Date().toISOString(); publish();
        const response = await fetchImpl(debug.apiRequest.endpoint, {
          method: 'POST', redirect: 'error', signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
          body: JSON.stringify(payload),
        });
        debug.stage = 'response-json';
        debug.http = { status: response.status, requestId: response.headers.get('x-request-id') };
        publish();
        const responseText = await response.text();
        let body;
        try { body = JSON.parse(responseText); } catch {
          debug.response = { rawText: responseText.slice(0, 32768), truncated: responseText.length > 32768 };
          if (response.ok) throw new Error('OpenAI-palvelun vastausta ei voitu lukea. Mitään ei muutettu.');
        }
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
          debug.response = { rawText: responseText.slice(0, 32768), truncated: responseText.length > 32768 };
          if (response.ok) throw new Error('OpenAI-palvelun vastausta ei voitu lukea. Mitään ei muutettu.');
        } else debug.response = { id: body.id, model: body.model, status: body.status, usage: body.usage,
          incompleteDetails: body.incomplete_details, error: body.error,
          // Reasoning internals and transport headers are not needed to reproduce alignment.
          messages: (Array.isArray(body.output) ? body.output : []).filter(item => item?.type === 'message')
            .map(item => ({ role: item.role, content: (Array.isArray(item.content) ? item.content : []).filter(part => ['output_text', 'refusal'].includes(part?.type)) })) };
        debug.stage = 'response-status'; publish();
        if (!response.ok) {
          // Keep the on-screen error generic; the explicit export contains a scrubbed diagnostic.
          if (response.status === 401 || response.status === 403) throw new Error('OpenAI ei hyväksynyt API-avainta tai mallin käyttöoikeutta. Tarkista yhteysasetukset.');
          if (response.status === 429) throw new Error('OpenAI:n käyttöraja tai API-saldo tuli vastaan. Tarkista API-tili ja kokeile myöhemmin.');
          throw new Error(`OpenAI-pyyntö epäonnistui (HTTP ${response.status}). Mitään ei muutettu.`);
        }
        if (body.status !== 'completed') throw new Error('AI-vastaus jäi kesken. Lyhennä tekstiä tai valitse lyhyempi kappaleen osa.');
        const content = (body.output ?? []).filter(item => item.type === 'message').flatMap(item => item.content ?? []);
        if (content.some(item => item.type === 'refusal')) throw new Error('AI ei pystynyt käsittelemään pyyntöä. Voit kohdistaa tekstin käsin.');
        const output = content.filter(item => item.type === 'output_text').map(item => item.text).join('');
        debug.rawOutput = output; debug.stage = 'model-json'; publish();
        let parsed;
        try { parsed = JSON.parse(output); } catch { throw new Error('AI-vastausta ei voitu lukea. Mitään ei muutettu.'); }
        debug.parsedOutput = structuredClone(parsed); debug.stage = 'result-validation'; publish();
        const reply = { ...prepareAiResult(parsed, request), model: request.model,
          usage: { inputTokens: body.usage?.input_tokens ?? 0, outputTokens: body.usage?.output_tokens ?? 0 } };
        debug.reply = reply; debug.stage = 'complete'; debug.status = 'succeeded';
        return reply;
      } catch (error) {
        const failure = signal?.aborted ? new Error('AI-pyyntö peruttiin.')
          : timeout.signal.aborted ? new Error('AI-pyynnön aikaraja (2 min) ylittyi. Kokeile lyhyempää tekstiä.')
            : error instanceof TypeError ? new Error('OpenAI-yhteys ei onnistunut. Tarkista verkkoyhteys.') : error;
        debug.status = signal?.aborted ? 'cancelled' : 'failed';
        debug.error = { message: failure.message, name: error.name, detail: error.message, stack: error.stack };
        throw failure;
      } finally {
        clearTimeout(timer); debug.finishedAt = new Date().toISOString(); debug.durationMs = Date.now() - started; publish();
      }
    },
  };
}
