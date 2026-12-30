import { findTrackOverlaps, type TrackOverlap } from './trackOverlaps';
import type { MidiTrackData, SongData } from './types';

export interface OverlapReviewIssue { id: string; track: MidiTrackData; overlap: TrackOverlap }
export const overlapReviewId = (trackId: string, overlap: TrackOverlap) => JSON.stringify([trackId, overlap.startBeat, overlap.endBeat, overlap.notes.map(note => note.id).sort()]);

export function collectOverlapIssues(tracks: MidiTrackData[]): OverlapReviewIssue[] {
  return tracks.flatMap(track => findTrackOverlaps(track).map(overlap => ({ id: overlapReviewId(track.id, overlap), track, overlap })))
    .sort((a, b) => a.overlap.startBeat - b.overlap.startBeat || a.track.name.localeCompare(b.track.name));
}

export function overlapContext(overlap: TrackOverlap, beatsPerMeasure: number, bars: number, totalBeats: number) {
  const margin = Math.max(1, bars) * Math.max(1, beatsPerMeasure);
  return { startBeat: Math.max(0, overlap.startBeat - margin), endBeat: Math.min(totalBeats, overlap.endBeat + margin) };
}

// Keep all original parts (including currently muted parts) available for review.
// Namespaced IDs let the roll identify the original track even if IDs collide.
export function fullMidiReviewSource(song: SongData): { track: MidiTrackData; sources: Map<string, { track: MidiTrackData; noteId: string }> } {
  const sources = new Map<string, { track: MidiTrackData; noteId: string }>();
  const notes = song.tracks.flatMap(track => track.notes.map(note => {
    const id = JSON.stringify([track.id, note.id]); sources.set(id, { track, noteId: note.id });
    return { ...note, id };
  }));
  return { track: { id: 'overlap-full-midi', name: 'Koko MIDI', instrument: 'MIDI', channel: 0, color: '#75bcae', isMuted: false, notes }, sources };
}

export function reviewTime(beat: number, bpm: number) {
  const tenths = Math.round(beat * 600 / bpm);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
}
export function reviewLocation(beat: number, beatsPerMeasure: number) {
  return `Tahti ${Math.floor(beat / beatsPerMeasure) + 1}, isku ${+(beat % beatsPerMeasure + 1).toFixed(2)}`;
}
