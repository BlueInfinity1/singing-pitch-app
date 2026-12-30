import { ChevronDown, ChevronUp, Download, Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { midiToNoteName } from '../midi';
import { formatTime } from '../practice';
import type { PracticeTake, TakeFeedback } from '../types';
import type { TakeAudio } from '../useTakeAudio';

interface SessionPanelProps {
  takes: PracticeTake[];
  selected?: PracticeTake;
  takeAudio: TakeAudio;
  comparison?: PracticeTake;
  result?: TakeFeedback;
  comparisonResult?: TakeFeedback;
  recording: boolean;
  armed: boolean;
  busy: boolean;
  playing: boolean;
  feedbackHidden: boolean;
  pending: number;
  onRecord: () => void;
  onStop: () => void;
  onArmedChange: (armed: boolean) => void;
  onSelect: (id: string) => void;
  onCompare: (id: string) => void;
  onInspectNote: (trackId: string, noteId: string) => void;
  onRemove: () => void;
  onUndoRemove: () => void;
  canUndoRemove: boolean;
}

const percent = (value: number | null | undefined) => value === null || value === undefined ? '—' : `${Math.round(value)} %`;

export function SessionPanel({ takes, selected, takeAudio, comparison, result, comparisonResult, recording, armed, busy, playing, feedbackHidden, pending, onRecord, onStop, onArmedChange, onSelect, onCompare, onInspectNote, onRemove, onUndoRemove, canUndoRemove }: SessionPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => { const audio = player.current; return () => audio?.pause(); }, [selected?.id, expanded, takeAudio.source, feedbackHidden]);
  useEffect(() => { if (playing) player.current?.pause(); }, [playing]);
  return (
    <section className={`session-panel ${recording ? 'recording' : ''}`} aria-label="Harjoitusotot">
      <div className="session-heading">
        <button type="button" className="session-disclosure" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
          {expanded ? <ChevronDown size={15} /> : <ChevronUp size={15} />} Otot <span>{takes.length}</span>
        </button>
        <label className="record-on-play"><input type="checkbox" checked={armed} onChange={(event) => onArmedChange(event.target.checked)} /> Tallenna toistolla</label>
        <span className="session-status" role="status">{recording ? '● Tallennetaan' : busy ? 'Valmistellaan…' : pending ? 'Viimeistellään ottoa…' : ''}</span>
        {canUndoRemove && <button type="button" className="take-text-action" onClick={onUndoRemove} disabled={playing}>Peru poisto</button>}
        <button type="button" className={`record-button ${recording ? 'active' : ''}`} disabled={busy && !playing} onClick={recording ? onStop : onRecord}>
          {recording ? <Square size={13} fill="currentColor" /> : <Mic size={14} />}{recording ? 'Lopeta otto' : 'Äänitä otto'}
        </button>
      </div>
      {expanded && (takes.length === 0 ? <p className="session-empty">Äänitä harjoitus: oma ääni ja sävelviiva tallentuvat. Jokainen loopin kierros muodostaa oman ottonsa.</p> : <div className="session-content">
        <div className="take-picker-row">
          <label>Otto<select aria-label="Tarkasteltava otto" value={selected?.id ?? ''} onChange={(event) => onSelect(event.target.value)} disabled={playing}>
            <option value="">Valitse otto</option>
            {takes.map((take) => <option key={take.id} value={take.id}>{take.name} · {take.bpm} BPM · {formatTime(take.durationSeconds)}</option>)}
          </select></label>
          <label>Vertaa<select aria-label="Vertailuotto" value={comparison?.id ?? ''} onChange={(event) => onCompare(event.target.value)} disabled={playing || !selected}>
            <option value="">Ei vertailua</option>
            {takes.filter((take) => take.id !== selected?.id && take.voiceTrackId === selected?.voiceTrackId).map((take) => <option key={take.id} value={take.id}>{take.name} · {take.bpm} BPM</option>)}
          </select></label>
        </div>
        {feedbackHidden ? <p className="session-empty">Otto tallentuu. Palaute avautuu, kun pysäytät toiston.</p> : selected && result && <>
          <div className="take-metrics">
            <div><span>Sävelpuhtaus</span><strong>{percent(result.pitchAccuracy)}</strong>{comparisonResult && <small>Vertailu {percent(comparisonResult.pitchAccuracy)}</small>}</div>
            <div><span>Laulettu osuus</span><strong>{percent(result.coverage)}</strong>{comparisonResult && <small>Vertailu {percent(comparisonResult.coverage)}</small>}</div>
            <div><span>Aloitukset ajallaan</span><strong>{result.timingNotes ? `${result.notesOnTime} / ${result.timingNotes}` : '—'}</strong>{comparisonResult && <small>Vertailu {comparisonResult.notesOnTime} / {comparisonResult.timingNotes}</small>}</div>
          </div>
          <div className="take-audio-row">
            {selected.audioDataUrl ? takeAudio.source
              ? <audio ref={player} key={selected.id} controls src={takeAudio.source} aria-label={`Kuuntele ${selected.name}`} preload="metadata" />
              : <span role="status">{takeAudio.loading ? 'Valmistellaan otoksen ääntä…' : 'Voit kuunnella ottoa toiston jälkeen.'}</span>
              : <span>Otossa on vain sävelviiva.</span>}
            {selected.audioDataUrl && takeAudio.source && <a className="audio-download" href={takeAudio.source} download={`${selected.name}.${takeAudio.extension}`} title="Vie kuuntelussa käytettävä ääni"><Download size={15} /> Vie ääni</a>}
            <button type="button" className="take-text-action" onClick={onRemove} disabled={playing}>Poista otto</button>
          </div>
          {selected.audioDataUrl && takeAudio.source && <p className={`take-audio-level ${takeAudio.error || takeAudio.silent ? 'has-error' : ''}`} role="status"
            title={takeAudio.gain ? `Äänentason muutos ${20 * Math.log10(takeAudio.gain) >= 0 ? '+' : ''}${(20 * Math.log10(takeAudio.gain)).toFixed(1)} dB` : undefined}>
            {takeAudio.error ?? (takeAudio.silent ? 'Tallenteesta ei löytynyt kuuluvaa ääntä. Tarkista mikrofonin äänitystaso.' : 'Äänenvoimakkuus tasattu automaattisesti. Vie ääni käyttää samaa voimakkuutta.')}
          </p>}
          <div className="note-feedback-list" aria-label="Nuottikohtainen palaute">
            {result.notes.map((note) => <button key={note.noteId} type="button" className={`note-feedback ${note.coverage < 20 ? 'missing' : note.pitchOk ? 'good' : 'needs-work'}`} onClick={() => onInspectNote(selected.voiceTrackId, note.noteId)} disabled={playing}>
              <strong>{midiToNoteName(note.midi)}</strong><span>{percent(note.pitchAccuracy)}</span>
              <small>{note.onsetMs === null ? 'Aloitus —' : `${note.onsetMs > 0 ? '+' : ''}${Math.round(note.onsetMs)} ms`}</small>
              <small>Kesto {percent(note.durationPercent)}</small>
            </button>)}
          </div>
          <small className="take-help">Klikkaa nuottia lähitarkasteluun. Puuttuva mittaus näkyy viivana. Vertailuviiva on violetti; eri alueiden kokonaispisteet eivät ole suoraan vertailukelpoisia.</small>
        </>}
      </div>)}
    </section>
  );
}
