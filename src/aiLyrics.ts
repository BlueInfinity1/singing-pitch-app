import type { AiAlignment, AiAnchor, AiLanguage, AiMusicRequest, AiTrack } from '../shared/lyricAi.mjs';
import { AI_LIMITS, resolveAnchors, validateAiResult, validateRequest } from '../shared/lyricAi.mjs';
import { orderedNotes } from './lyrics';
import { aiTextTokens } from './syllabification';
import type { MidiTrackData, SongData, TrackLyrics } from './types';

export const melodyNotes = (track: MidiTrackData) => orderedNotes(track).filter((note, index, notes) => index === 0 || note.startBeat !== notes[index - 1].startBeat);

export function summarizeTracks(song: SongData): AiTrack[] {
  return song.tracks.filter(track => track.notes.length).map(track => {
    const notes = orderedNotes(track), onsets = melodyNotes(track);
    const samples = onsets.filter((_, index) => onsets.length <= 96 || index === Math.round(Math.round(index * 95 / (onsets.length - 1)) * (onsets.length - 1) / 95))
      .slice(0, 96).map(note => [onsets.indexOf(note), +note.startBeat.toFixed(4), note.midi, +note.durationBeats.toFixed(4)]);
    const activity = Array.from({ length: 16 }, () => 0);
    let overlaps = 0, previousEnd = -1;
    for (const note of notes) {
      activity[Math.min(15, Math.floor(note.startBeat / song.totalBeats * 16))]++;
      if (note.startBeat < previousEnd - 0.08) overlaps++;
      previousEnd = Math.max(previousEnd, note.startBeat + note.durationBeats);
    }
    return { id: track.id, name: track.name, instrument: track.instrument, channel: track.channel, noteCount: notes.length,
      samples, activity, pitchRange: [Math.min(...notes.map(note => note.midi)), Math.max(...notes.map(note => note.midi))],
      polyphony: +(overlaps / notes.length).toFixed(3), firstBeat: notes[0].startBeat, lastBeat: previousEnd };
  });
}

export function makeAiRequest(song: SongData, text: string, options: {
  phase: AiMusicRequest['phase']; model: string; scope: AiMusicRequest['scope']; instructions: string; trackId: string; trackIds?: string[]; anchors: AiAnchor[];
  language?: AiLanguage; syllableMode?: AiMusicRequest['syllableMode'];
}): AiMusicRequest {
  if (text.length > AI_LIMITS.text) throw new Error('AI-prototyypin tekstiraja on 20 000 merkkiä.');
  const trackIds = options.trackIds ?? [options.trackId];
  const notes = song.tracks.filter(track => trackIds.includes(track.id)).flatMap((track, trackIndex) => orderedNotes(track).map((note, noteIndex) => ({
    id: trackIds.length > 1 ? `ai-${trackIndex}-${noteIndex}` : note.id, sourceNoteId: note.id, trackId: track.id,
    startBeat: note.startBeat, durationBeats: note.durationBeats, midi: note.midi,
  }))).sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi || a.id.localeCompare(b.id));
  const request: AiMusicRequest = { ...options, songName: song.name, totalBeats: song.totalBeats, beatsPerMeasure: song.beatsPerMeasure,
    tokens: aiTextTokens(text), tracks: summarizeTracks(song),
    notes: options.phase === 'align' ? notes : [] };
  return validateRequest(request);
}

export function materializeAlignment(result: AiAlignment, request: AiMusicRequest): { lyrics: TrackLyrics; uncertainIds: string[] } {
  validateAiResult(result, request);
  const uncertainIds: string[] = [];
  const tokens = result.words.flatMap(word => word.parts.map((part, index) => {
    const id = crypto.randomUUID();
    if (part.uncertain || part.start === null) uncertainIds.push(id);
    return { id, text: part.text + (index < word.parts.length - 1 && !part.text.endsWith('-') ? '-' : ''), line: request.tokens[word.token].line,
      startNoteId: part.start === null ? null : request.notes[part.start].id, endNoteId: part.end === null ? null : request.notes[part.end].id };
  }));
  return { lyrics: { trackId: request.trackId!, tokens, sourceName: `Oma teksti · AI-kohdistus (${request.model})` }, uncertainIds };
}

export function validatePreviewAnchors(lyrics: TrackLyrics, request: AiMusicRequest): void {
  const indices = new Map(request.notes.map((note, index) => [note.id, index]));
  for (const token of lyrics.tokens) {
    if (token.startNoteId === null && token.endNoteId === null) continue;
    const start = request.notes[indices.get(token.startNoteId ?? '') ?? -1], end = request.notes[indices.get(token.endNoteId ?? '') ?? -1];
    if (!start || !end) throw new Error('Tarkista tavun alku- ja loppunuotti.');
    if ((start.trackId ?? request.trackId) !== (end.trackId ?? request.trackId))
      throw new Error('Yhden tavun alku- ja loppunuotin pitää olla samalla raidalla. Klikkaa nuottia ilman Shiftiä siirtääksesi tavun toiselle raidalle.');
  }
  for (const anchor of resolveAnchors(request)) {
    const first = lyrics.tokens.find(token => token.line === anchor.line);
    if (!first || !(anchor.alternatives ?? [anchor.note]).includes(indices.get(first.startNoteId ?? '') ?? -1)) throw new Error(`Tekstirivin ${anchor.line + 1} alku on lukittu. Muuta lukitusta asetuksissa, jos haluat siirtää sitä.`);
    const beat = request.notes[anchor.note].startBeat;
    if (lyrics.tokens.some(token => token.startNoteId && (token.line < anchor.line
      ? request.notes[indices.get(token.endNoteId ?? '')!].startBeat >= beat
      : request.notes[indices.get(token.startNoteId)!].startBeat < beat))) throw new Error(`Muokkaus ylittäisi tekstirivin ${anchor.line + 1} lukituksen.`);
  }
  if (lyrics.tokens.some(token => token.startNoteId && request.notes[indices.get(token.endNoteId!)!].startBeat < request.notes[indices.get(token.startNoteId)!].startBeat))
    throw new Error('Tarkista tavun alku- ja loppunuotti.');
}

export function createAiPreviewTrack(song: SongData, request: AiMusicRequest): MidiTrackData {
  const primary = song.tracks.find(track => track.id === request.trackId)!;
  const sources = new Map(song.tracks.flatMap(track => track.notes.map(note => [JSON.stringify([track.id, note.id]), note] as const)));
  return { ...primary, name: (request.trackIds?.length ?? 1) > 1 ? 'Valitut lauluraidat' : primary.name,
    notes: request.notes.map(note => ({ ...sources.get(JSON.stringify([note.trackId ?? request.trackId, note.sourceNoteId ?? note.id]))!, ...note })) };
}

// Preview IDs are local to one request. Only original per-track note IDs are saved.
export function splitAlignmentByTrack(lyrics: TrackLyrics, request: AiMusicRequest): TrackLyrics[] {
  validatePreviewAnchors(lyrics, request);
  const notes = new Map(request.notes.map(note => [note.id, note]));
  const tracks = new Map<string, TrackLyrics>();
  for (const token of lyrics.tokens) {
    const start = notes.get(token.startNoteId ?? ''), end = notes.get(token.endNoteId ?? '');
    const trackId = start?.trackId ?? request.trackId!;
    const value = tracks.get(trackId) ?? { ...lyrics, trackId, tokens: [] };
    value.tokens.push({ ...token, startNoteId: start ? start.sourceNoteId ?? start.id : null, endNoteId: end ? end.sourceNoteId ?? end.id : null });
    tracks.set(trackId, value);
  }
  return [...tracks.values()];
}
