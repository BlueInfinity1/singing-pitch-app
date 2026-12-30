import type { MidiNoteData, MidiTrackData } from './types';

export interface TrackOverlap { startBeat: number; endBeat: number; notes: MidiNoteData[]; simultaneous: boolean }

// Sweep note-on/off events. Touching notes are not overlapping; short legato tails
// are ignored, but a chord with a shared onset is reported even when it is short.
export function findTrackOverlaps(track: MidiTrackData): TrackOverlap[] {
  const events = track.notes.flatMap(note => [{ beat: note.startBeat, note, start: true },
    { beat: note.startBeat + note.durationBeats, note, start: false }]).sort((a, b) => a.beat - b.beat);
  const active = new Set<MidiNoteData>(), result: TrackOverlap[] = [];
  let previous = 0;
  let group: { startBeat: number; endBeat: number; notes: Set<MidiNoteData>; simultaneous: boolean } | undefined;
  const finish = () => {
    if (group && (group.simultaneous || group.endBeat - group.startBeat > 0.08 + 1e-7))
      result.push({ ...group, notes: [...group.notes].sort((a, b) => a.startBeat - b.startBeat || b.midi - a.midi) });
    group = undefined;
  };
  for (let index = 0; index < events.length;) {
    const beat = events[index].beat;
    if (beat > previous) {
      if (active.size >= 2) {
        group ??= { startBeat: previous, endBeat: beat, notes: new Set(), simultaneous: false };
        group.endBeat = beat;
        const onsets = [...active].map(note => note.startBeat).sort((a, b) => a - b);
        group.simultaneous ||= onsets.some((onset, i) => i > 0 && onset - onsets[i - 1] <= 0.02);
        active.forEach(note => group!.notes.add(note));
      } else finish();
    }
    // Apply all events at this instant before measuring the next interval.
    while (index < events.length && events[index].beat === beat) {
      const event = events[index++];
      if (event.start) active.add(event.note); else active.delete(event.note);
    }
    previous = beat;
  }
  finish();
  return result;
}
