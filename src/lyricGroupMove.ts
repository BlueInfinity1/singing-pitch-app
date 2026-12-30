import { orderedNotes } from './lyrics';
import type { MidiNoteData, MidiTrackData, TrackLyrics } from './types';

type Position = { note: MidiNoteData; onset: number; source: string };
export interface LyricMoveGrid {
  onsets: { beat: number; notes: Position[] }[];
  positions: Map<string, Position>;
}

export interface LyricGroupMove {
  lyrics: TrackLyrics;
  steps: number;
  moved: number;
  unplaced: number;
  changedTracks: number;
  problem?: string;
}

// Chords and doubled voices are alternatives at one onset, never extra steps.
export function createLyricMoveGrid(track: MidiTrackData, sources?: ReadonlyMap<string, MidiTrackData>): LyricMoveGrid {
  const onsets: LyricMoveGrid['onsets'] = [], positions = new Map<string, Position>();
  for (const note of orderedNotes(track)) {
    if (onsets.at(-1)?.beat !== note.startBeat) onsets.push({ beat: note.startBeat, notes: [] });
    const position = { note, onset: onsets.length - 1, source: sources?.get(note.id)?.id ?? track.id };
    onsets.at(-1)!.notes.push(position); positions.set(note.id, position);
  }
  return { onsets, positions };
}

function nearestOnset(grid: LyricMoveGrid, beat: number) {
  let low = 0, high = grid.onsets.length - 1;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (grid.onsets[middle].beat < beat) low = middle + 1; else high = middle;
  }
  return low > 0 && beat - grid.onsets[low - 1].beat <= grid.onsets[low].beat - beat ? low - 1 : low;
}

function closestPitch(notes: Position[], midi: number) {
  return notes.reduce((best, candidate) => Math.abs(candidate.note.midi - midi) < Math.abs(best.note.midi - midi) ? candidate : best);
}

/** Move a suffix in text order by the same number of distinct note onsets.
 * Existing gaps and melismas retain their onset spans. Text is never removed.
 * Unplaceable trailing syllables return to the list instead of being piled up
 * on the last note. The grabbed syllable stays placed so dragging can reverse.
 */
export function moveLyricsFollowing(lyrics: TrackLyrics, tokenId: string, grid: LyricMoveGrid, targetBeat: number, targetNoteId?: string): LyricGroupMove {
  const idle: LyricGroupMove = { lyrics, steps: 0, moved: 0, unplaced: 0, changedTracks: 0 };
  const first = lyrics.tokens.findIndex(token => token.id === tokenId), selected = lyrics.tokens[first];
  const selectedStart = grid.positions.get(selected?.startNoteId ?? ''), selectedEnd = grid.positions.get(selected?.endNoteId ?? '');
  if (!selectedStart || !selectedEnd || selectedEnd.onset < selectedStart.onset)
    return { ...idle, problem: 'Kohdista valittu tavu ensin nuottiin.' };
  if (!Number.isFinite(targetBeat)) return idle;
  const explicitTarget = targetNoteId ? grid.positions.get(targetNoteId) : undefined;
  if (targetNoteId && !explicitTarget) return idle;
  const span = selectedEnd.onset - selectedStart.onset;
  const target = Math.min(grid.onsets.length - 1 - span, explicitTarget?.onset ?? nearestOnset(grid, targetBeat));
  const steps = target - selectedStart.onset;
  if (!steps && (!explicitTarget || explicitTarget.note.id === selectedStart.note.id)) return idle;
  if (explicitTarget && target !== explicitTarget.onset)
    return { ...idle, problem: 'Valittu tavu ei mahdu kokonaisena tähän kohtaan. Lyhennä sen kestoa reunakahvasta.' };
  let problem: string | undefined, moved = 0, unplaced = 0, changedTracks = 0;
  const tokens = lyrics.tokens.map((token, index) => {
    if (index < first || (!steps && index !== first)) return token;
    const start = grid.positions.get(token.startNoteId ?? ''), end = grid.positions.get(token.endNoteId ?? '');
    if (!start || !end || end.onset < start.onset) return token;
    const starts = grid.onsets[start.onset + steps]?.notes ?? [], ends = grid.onsets[end.onset + steps]?.notes ?? [];
    const destinations = starts.filter(candidate => ends.some(last => last.source === candidate.source));
    const clicked = index === first ? explicitTarget : undefined;
    const sameSource = destinations.filter(candidate => candidate.source === (clicked?.source ?? start.source));
    const candidates = clicked ? destinations.filter(candidate => candidate.note.id === clicked.note.id) : sameSource.length ? sameSource : destinations;
    if (!candidates.length) {
      if (index === first) problem = 'Valitun tavun alku ja loppu eivät osu saman raidan nuotteihin. Valitse toinen kohta tai lyhennä tavua.';
      moved++; unplaced++;
      return { ...token, startNoteId: null, endNoteId: null };
    }
    const nextStart = closestPitch(candidates, start.note.midi);
    const nextEnd = start.onset === end.onset ? nextStart : closestPitch(ends.filter(candidate => candidate.source === nextStart.source), end.note.midi);
    if (nextStart.note.id === token.startNoteId && nextEnd.note.id === token.endNoteId) return token;
    moved++; if (nextStart.source !== start.source) changedTracks++;
    return { ...token, startNoteId: nextStart.note.id, endNoteId: nextEnd.note.id };
  });
  if (problem) return { ...idle, problem };
  return { lyrics: moved ? { ...lyrics, tokens } : lyrics, steps, moved, unplaced, changedTracks };
}
