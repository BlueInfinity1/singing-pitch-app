export interface AiAnchor { line: number; bar: number; beatInBar: number; trackId?: string }
export interface AiTrack { id: string; name: string; instrument: string; channel: number; noteCount: number; samples: number[][]; activity: number[]; pitchRange: number[]; polyphony: number; firstBeat: number; lastBeat: number }
export type AiLanguage = 'auto' | 'fi' | 'en' | 'sv';
export interface AiTextRequest { model: string; instructions: string; tokens: { text: string; line: number }[]; language?: AiLanguage }
export interface AiNote { id: string; midi: number; startBeat: number; durationBeats: number; trackId?: string; sourceNoteId?: string }
export interface AiMusicRequest extends AiTextRequest { phase: 'analyze' | 'align'; syllableMode?: 'auto' | 'as-written'; songName: string; totalBeats: number; beatsPerMeasure: number; scope: 'song' | 'excerpt'; tracks: AiTrack[]; anchors: AiAnchor[]; trackId?: string; trackIds?: string[]; notes: AiNote[] }
export interface AiSyllabifyRequest extends AiTextRequest { phase: 'syllabify' }
export type AiRequest = AiMusicRequest | AiSyllabifyRequest;
export interface AiAnalysis { summary: string; questions: string[]; candidates: { trackId: string; reason: string }[]; suggestedAnchors: AiAnchor[] }
export interface AiAlignment { summary: string; questions: string[]; words: { token: number; parts: { text: string; start: number | null; end: number | null; uncertain: boolean }[] }[] }
export interface AiSyllabification { summary: string; questions: string[]; words: { token: number; parts: string[]; uncertain: boolean }[] }
export interface AiSyllableRepair { token: number; unplacedParts: number }
export interface AiReply { result: AiAnalysis | AiAlignment | AiSyllabification; usage: { inputTokens: number; outputTokens: number }; model: string; syllableRepairs?: AiSyllableRepair[] }
export interface AiStatus { configured: boolean; source: 'session' | 'environment' | 'none'; models: string[] }
export const AI_MODELS: string[];
export const AI_LANGUAGES: Record<AiLanguage, string>;
export const AI_LIMITS: { text: number; tokens: number; notes: number; tracks: number; instructions: number; bytes: number };
export const analysisSchema: object;
export const alignmentSchema: object;
export const syllabificationSchema: object;
export function writtenSyllables(text: string): string[];
export function confirmedSyllables(token: { text: string }, request: AiRequest): string[] | null;
export function anchorBeat(anchor: AiAnchor, beatsPerMeasure: number): number;
export function validateAnchor(anchor: AiAnchor, request: AiMusicRequest): AiAnchor;
export function resolveAnchors(request: AiMusicRequest): { line: number; token: number; note: number; alternatives?: number[] }[];
export function validateRequest<T extends AiRequest>(request: T): T;
export function buildAiPrompt(request: AiRequest): { instructions: string; input: string; schema: object };
export function validateAiResult(result: unknown, request: AiRequest): AiAnalysis | AiAlignment | AiSyllabification;
export function prepareAiResult(result: unknown, request: AiRequest): { result: AiAnalysis | AiAlignment | AiSyllabification; syllableRepairs: AiSyllableRepair[] };
