import { Play, Repeat2, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { midiToNoteName } from '../midi';
import type { MidiNoteData, NoteFeedback, PracticeTake } from '../types';
import type { TakeAudio } from '../useTakeAudio';

interface NoteInspectorProps {
  note: MidiNoteData;
  midi: number;
  trackName: string;
  result?: NoteFeedback;
  take?: PracticeTake;
  takeAudio?: TakeAudio;
  playing: boolean;
  onClose: () => void;
  onAudition: () => void;
  onLoop: () => void;
}

export function NoteInspector({ note, midi, trackName, result, take, takeAudio, playing, onClose, onAudition, onLoop }: NoteInspectorProps) {
  const audio = useRef<HTMLAudioElement>(null);
  const stopAt = useRef(0);
  useEffect(() => { if (playing) audio.current?.pause(); }, [playing]);
  useEffect(() => {
    const player = audio.current;
    return () => player?.pause();
  }, [note.id, take?.id, takeAudio?.source]);
  return <section className="note-inspector" aria-label="Nuotin lähitarkastelu">
    <div className="inspector-heading"><div><strong>{midiToNoteName(midi)}</strong><span>{trackName} · biitti {Number(note.startBeat.toFixed(3))}</span></div><button type="button" aria-label="Sulje nuotin tarkastelu" onClick={onClose}><X size={15} /></button></div>
    <div className="inspector-actions">
      <button type="button" disabled={playing} onClick={onAudition}><Play size={13} /> Tavoitesävel</button>
      <button type="button" onClick={onLoop}><Repeat2 size={13} /> Harjoittele nuottia</button>
      {take?.audioDataUrl && <button type="button" disabled={playing || !takeAudio?.source} onClick={() => {
        if (!audio.current) return;
        audio.current.currentTime = Math.max(0, take.audioOffsetSeconds + (note.startBeat - take.startBeat) * 60 / take.bpm - 0.1);
        stopAt.current = Math.min(take.durationSeconds, take.audioOffsetSeconds + (note.startBeat + note.durationBeats - take.startBeat) * 60 / take.bpm + 0.15);
        void audio.current.play().catch(() => {});
      }}><Play size={13} /> {takeAudio?.loading ? 'Valmistellaan ääntä…' : 'Oma ääni'}</button>}
    </div>
    {take?.audioDataUrl && takeAudio?.source && <audio ref={audio} src={takeAudio.source} preload="metadata" onTimeUpdate={() => { if (audio.current && audio.current.currentTime >= stopAt.current) audio.current.pause(); }} />}
    {takeAudio?.error && <p role="status">{takeAudio.error}</p>}
    {takeAudio?.silent && <p role="status">Tallenteesta ei löytynyt kuuluvaa ääntä.</p>}
    {result ? <div className="inspector-results">
      <span className={result.pitchOk ? 'good' : ''}>Sävel: {result.meanCents === null ? 'ei mittausta' : `${result.meanCents > 0 ? '+' : ''}${Math.round(result.meanCents)} snt`}</span>
      <span className={result.onsetOk ? 'good' : ''}>Alku: {result.onsetMs === null ? 'ei erotettavissa' : `${Math.abs(Math.round(result.onsetMs))} ms ${result.onsetMs < 0 ? 'etuajassa' : 'myöhässä'}`}</span>
      <span className={result.durationOk ? 'good' : ''}>Kesto: {result.durationPercent === null ? 'ei erotettavissa' : `${Math.round(result.durationPercent)} % tavoitekestosta`}</span>
    </div> : <p>Kuuntele tavoite tai rajaa lyhyt harjoitusalue. Äänitä otto saadaksesi palautteen tästä nuotista.</p>}
  </section>;
}
