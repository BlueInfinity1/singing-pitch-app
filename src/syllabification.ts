import { AI_LIMITS, validateAiResult, validateRequest, type AiLanguage, type AiSyllabification, type AiSyllabifyRequest } from '../shared/lyricAi.mjs';

// Keep words together even after syllabification, so adding hyphens does not use up
// the AI word allowance. Original row numbers include leading and internal blanks.
export const aiTextTokens = (text: string) => text.split(/\r?\n/).flatMap((row, line) =>
  (row.match(/\S+/gu) ?? []).map(text => ({ text, line })));

export function sameLyricRows(before: string, after: string): boolean {
  const content = (text: string) => aiTextTokens(text).map(token => ({ ...token, text: token.text.replaceAll('-', '') }));
  return JSON.stringify(content(before)) === JSON.stringify(content(after));
}

export function makeSyllabifyRequest(text: string, options: { model: string; language: AiLanguage; instructions: string }): AiSyllabifyRequest {
  if (text.length > AI_LIMITS.text) throw new Error('AI-prototyypin tekstiraja on 20 000 merkkiä.');
  return validateRequest({ phase: 'syllabify', ...options, tokens: aiTextTokens(text) });
}

export function materializeSyllabification(source: string, result: AiSyllabification, request: AiSyllabifyRequest): string {
  validateAiResult(result, request);
  if (JSON.stringify(aiTextTokens(source)) !== JSON.stringify(request.tokens)) throw new Error('Teksti on muuttunut tavutuspyynnön jälkeen. Pyydä tavutus uudelleen.');
  let index = 0;
  // Replace only words; retain all original whitespace, blank rows, CRLF and tabs.
  const text = source.replace(/\S+/gu, () => result.words[index++].parts.map((part, i, parts) =>
    part + (i < parts.length - 1 && !part.endsWith('-') ? '-' : '')).join(''));
  if (text.length > AI_LIMITS.text) throw new Error('Tavutettu teksti ylittää 20 000 merkin rajan. Tuo lyhyempi osa kerrallaan.');
  validateRequest({ ...request, tokens: aiTextTokens(text) });
  return text;
}
