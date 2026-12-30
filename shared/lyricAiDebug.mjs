const REDACTED = '[REDACTED]';
const secretField = /^(?:authorization|proxy-authorization|api[-_]?key|access[-_]?token|refresh[-_]?token|password|secret|cookie|set-cookie)$/i;

// Explicitly exported diagnostics may contain lyrics, but never credentials.
// Also scrub known keys echoed inside a provider error or user-entered text.
export function redactAiDebug(value, secrets = []) {
  const keys = [...new Set(secrets.filter(key => typeof key === 'string' && key))].sort((a, b) => b.length - a.length);
  return JSON.parse(JSON.stringify(value, (name, item) => {
    if (secretField.test(name)) return REDACTED;
    if (typeof item !== 'string') return item;
    for (const key of keys) item = item.split(key).join(REDACTED);
    return item.replace(/\bsk-[a-zA-Z0-9_-]{8,}/g, REDACTED).replace(/\bBearer\s+[^\s"<>]+/gi, `Bearer ${REDACTED}`);
  }));
}

export function formatAiDebugBundle({ app, context, diagnostic = null }, secrets = []) {
  return JSON.stringify(redactAiDebug({
    format: 'feathersing-ai-debug', version: 1, exportedAt: new Date().toISOString(), app,
    note: 'Contains lyrics and MIDI note data. diagnostic records the actual request/response; context.currentDraft may include later edits. No API keys or authorization headers are included. Nothing is sent automatically.',
    diagnostic,
    diagnosticNote: diagnostic ? null : 'No captured desktop request matches this attempt. See context.lastAttempt and currentDraft for local validation errors or an attempt made before diagnostics were available.',
    context,
  }, secrets), null, 2);
}
