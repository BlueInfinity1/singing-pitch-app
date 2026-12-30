import { useMemo, useState } from 'react';
import { AlertTriangle, ChevronLeft, ChevronRight } from 'lucide-react';
import { findTrackOverlaps, type TrackOverlap } from '../trackOverlaps';
import type { MidiTrackData } from '../types';

export function TrackOverlapWarning({ track, beatsPerMeasure, onFocus, onInspect }: {
  track: MidiTrackData; beatsPerMeasure: number; onFocus?: (overlap: TrackOverlap) => void; onInspect?: (overlap: TrackOverlap) => void;
}) {
  const overlaps = useMemo(() => findTrackOverlaps(track), [track]);
  const [index, setIndex] = useState(0);
  const [previousNotes, setPreviousNotes] = useState(track.notes);
  if (previousNotes !== track.notes) {
    setPreviousNotes(track.notes);
    setIndex(0);
  }
  if (!overlaps.length) return null;
  const position = Math.min(index, overlaps.length - 1), overlap = overlaps[position];
  const notes = overlap.notes.slice(0, 12);
  const start = Math.max(0, overlap.startBeat - 0.5), end = Math.max(start + 2, overlap.endBeat + 0.5);
  const x = (beat: number) => 43 + (Math.min(end, Math.max(start, beat)) - start) / (end - start) * 256;
  const beatText = (beat: number) => +beat.toFixed(3);
  const bar = Math.floor(overlap.startBeat / beatsPerMeasure) + 1;
  const beatInBar = beatText(overlap.startBeat % beatsPerMeasure + 1);
  return <details className="track-overlap-warning">
    <summary><AlertTriangle size={14} /><span>{overlaps.length === 1 ? '1 päällekkäinen kohta' : `${overlaps.length} päällekkäistä kohtaa`} · Tarkista lauluraita</span></summary>
    <p><strong>{track.name}</strong>: useampi nuotti soi samaan aikaan. Raita voi sisältää sointuja tai säestystä. Tämä ei yksin todista, että lauluraita olisi väärä. Lyhyet, enintään 0,08 biitin limitykset ohitetaan, elleivät nuotit ala lähes yhtä aikaa.</p>
    <div className="overlap-navigation">
      <button type="button" disabled={position === 0} aria-label="Edellinen päällekkäinen kohta" onClick={() => setIndex(position - 1)}><ChevronLeft size={15} /></button>
      <strong>{position + 1}/{overlaps.length} · tahti {bar}, isku {beatInBar}</strong>
      <button type="button" disabled={position === overlaps.length - 1} aria-label="Seuraava päällekkäinen kohta" onClick={() => setIndex(position + 1)}><ChevronRight size={15} /></button>
    </div>
    <small>Biitit {beatText(overlap.startBeat)}–{beatText(overlap.endBeat)} · {overlap.notes.length} nuottia</small>
    {!onInspect && <svg className="overlap-note-preview" viewBox={`0 0 312 ${notes.length * 19 + 30}`} role="img" aria-label={`Päällekkäiset nuotit: ${notes.map(note => note.name).join(', ')}. Biitit ${beatText(overlap.startBeat)}–${beatText(overlap.endBeat)}.`}>
      <rect x={x(overlap.startBeat)} y={0} width={Math.max(2, x(overlap.endBeat) - x(overlap.startBeat))} height={notes.length * 19 + 8} fill="#f7877050" />
      {notes.map((note, i) => <g key={note.id}><title>{note.name}: biitit {beatText(note.startBeat)}–{beatText(note.startBeat + note.durationBeats)}</title>
        <text x={4} y={i * 19 + 15}>{note.name}</text>
        <rect x={x(note.startBeat)} y={i * 19 + 5} width={Math.max(3, x(note.startBeat + note.durationBeats) - x(note.startBeat))} height={10} rx={2} fill={track.color} />
      </g>)}
      <text x={43} y={notes.length * 19 + 24}>{beatText(start)}</text><text x={299} y={notes.length * 19 + 24} textAnchor="end">{beatText(end)} biittiä</text>
    </svg>}
    {!onInspect && overlap.notes.length > notes.length && <small>Kuvassa ensimmäiset {notes.length} nuottia.</small>}
    {onInspect && <button type="button" onClick={() => onInspect(overlap)}>Kuuntele ja näytä kohta</button>}
    {onFocus && <button type="button" onClick={() => onFocus(overlap)}>Näytä kohta piano rollilla</button>}
  </details>;
}
