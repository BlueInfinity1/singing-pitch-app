import type { LyricToken, MidiNoteData, MidiTrackData, TrackLyrics } from './types';

export const MAX_LYRIC_TOKENS = 5000;
export const MAX_LYRIC_TEXT = 50000;

export function mergeTrackLyrics(current: TrackLyrics[], incoming: TrackLyrics[]): TrackLyrics[] {
  const replacements = new Map(incoming.map(lyrics => [lyrics.trackId, lyrics]));
  return [...current.map(lyrics => replacements.get(lyrics.trackId) ?? lyrics), ...incoming.filter(lyrics => !current.some(old => old.trackId === lyrics.trackId))];
}

export const orderedNotes = (track: MidiTrackData): MidiNoteData[] => [...track.notes].sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi || a.id.localeCompare(b.id));

export function tokenizeLyrics(text: string): LyricToken[] {
  if (text.length > MAX_LYRIC_TEXT) throw new Error('Sanoitustekstin enimmäispituus on 50 000 merkkiä.');
  const tokens = text.trim().split(/\r?\n/).flatMap((line, index) =>
    (line.match(/[^\s-]+-?/gu) ?? []).map(word => ({ id: crypto.randomUUID(), text: word, line: index, startNoteId: null, endNoteId: null })));
  if (tokens.length > MAX_LYRIC_TOKENS) throw new Error('Sanoituksessa voi olla enintään 5 000 sanaa tai tavua.');
  if (tokens.some(token => token.text.length > 200)) throw new Error('Yhden sanan tai tavun enimmäispituus on 200 merkkiä.');
  return tokens;
}

export function lyricsText(tokens: LyricToken[]): string {
  return tokens.map((token, index) => `${index === 0 ? '' : token.line !== tokens[index - 1].line ? '\n'.repeat(Math.max(1, token.line - tokens[index - 1].line)) : tokens[index - 1].text.endsWith('-') ? '' : ' '}${token.text}`).join('');
}

export function lyricPlacements(lyrics: TrackLyrics | undefined, track: MidiTrackData | undefined) {
  const notes = new Map(track?.notes.map(note => [note.id, note]));
  return (lyrics?.tokens ?? []).flatMap(token => {
    const start = notes.get(token.startNoteId ?? ''), end = notes.get(token.endNoteId ?? '');
    return start && end ? [{ token, startBeat: start.startBeat, endBeat: end.startBeat + end.durationBeats }] : [];
  });
}

export function assignLyric(lyrics: TrackLyrics, id: string, noteId: string, extend: boolean, track: MidiTrackData): TrackLyrics {
  const note = track.notes.find(note => note.id === noteId);
  if (!note) return lyrics;
  return { ...lyrics, tokens: lyrics.tokens.map(token => {
    if (token.id !== id) return token;
    const start = track.notes.find(note => note.id === token.startNoteId);
    return { ...token, startNoteId: extend && start ? (note.startBeat < start.startBeat ? note.id : start.id) : note.id,
      endNoteId: extend && start ? (note.startBeat < start.startBeat ? start.id : note.id) : note.id };
  }) };
}

// Sequential placement is an explicit editing aid, never an automatic claim of alignment.
export function placeLyricsInSequence(lyrics: TrackLyrics, tokenId: string, noteId: string, track: MidiTrackData): TrackLyrics {
  const all = orderedNotes(track);
  const firstNote = all.find(note => note.id === noteId);
  const firstToken = lyrics.tokens.findIndex(token => token.id === tokenId);
  if (!firstNote || firstToken < 0) return lyrics;
  const notes = all.filter(note => note.startBeat >= firstNote.startBeat)
    .filter((note, index, candidates) => index === 0 || note.startBeat !== candidates[index - 1].startBeat);
  notes[0] = firstNote;
  return { ...lyrics, tokens: lyrics.tokens.map((token, index) => {
    if (index < firstToken) return token;
    const note = notes[index - firstToken];
    return { ...token, startNoteId: note?.id ?? null, endNoteId: note?.id ?? null };
  }) };
}

export function moveLyricRange(token: LyricToken, notes: MidiNoteData[], mode: 'move' | 'start' | 'end', targetBeat: number): LyricToken {
  const start = notes.findIndex(note => note.id === token.startNoteId), end = notes.findIndex(note => note.id === token.endNoteId);
  if (start < 0 || end < start || !notes.length) return token;
  const target = notes.reduce((best, note, index) => Math.abs(note.startBeat - targetBeat) < Math.abs(notes[best].startBeat - targetBeat) ? index : best, 0);
  const nextStart = mode === 'end' ? start : mode === 'start' ? Math.min(target, end) : Math.min(target, notes.length - 1 - (end - start));
  const nextEnd = mode === 'start' ? end : mode === 'end' ? Math.max(target, start) : nextStart + end - start;
  return { ...token, startNoteId: notes[nextStart].id, endNoteId: notes[nextEnd].id };
}
