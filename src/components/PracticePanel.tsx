import { Mic, MicOff, Minus, Plus, RotateCcw, Waves, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { useMicrophone } from '../useMicrophone';
import { midiToNoteName } from '../midi';
import { PositionInput } from './PositionInput';
import { formatTime, MIN_LOOP_BEATS, type LoopRange } from '../practice';
import type { FeedbackSettings } from '../types';
import type { ViewPreferences } from '../viewPreferences';
import { VocalShiftControl } from './VocalShiftControl';
import { Widget, WidgetStack } from './WidgetStack';

interface PracticePanelProps {
  noteInspectorTools?: ReactNode;
  trainingTools?: ReactNode;
  calibrationTools?: ReactNode;
  features: ViewPreferences;
  scoreRevision: number;
  loopRevision?: number;
  loopPreviewing?: boolean;
  microphone: ReturnType<typeof useMicrophone>;
  feedback: FeedbackSettings;
  feedbackHidden: boolean;
  metronomeEnabled: boolean;
  countInBars: 0 | 1 | 2;
  inputLatencyMs: number;
  onFeedbackChange: (settings: FeedbackSettings) => void;
  onMetronomeChange: (enabled: boolean) => void;
  onCountInChange: (bars: 0 | 1 | 2) => void;
  onInputLatencyChange: (ms: number) => void;
  targetMidi?: number;
  playheadBeat: number;
  transpose: number;
  transposeStep: 1 | 12;
  vocalShiftSemitones: number;
  loopStart: number;
  loopEnd: number;
  totalBeats: number;
  beatsPerMeasure: number;
  bpm: number;
  loopEnabled: boolean;
  snapToBeats: boolean;
  onLoopToggle: () => void;
  onSnapToBeatsChange: (enabled: boolean) => void;
  onTransposeChange: (value: number) => void;
  onTransposeStepChange: (value: 1 | 12) => void;
  onVocalShiftChange: (value: number) => void;
  onLoopChange: (start: number, end: number) => void;
  hasLoopSelection: boolean;
  onLoopClear: () => void;
  onLoopPreview: (range: LoopRange | null) => void;
}

export function PracticePanel({
  noteInspectorTools,
  trainingTools,
  calibrationTools,
  features,
  scoreRevision,
  loopRevision = 0,
  loopPreviewing = false,
  microphone,
  feedback,
  feedbackHidden,
  metronomeEnabled,
  countInBars,
  inputLatencyMs,
  onFeedbackChange,
  onMetronomeChange,
  onCountInChange,
  onInputLatencyChange,
  targetMidi,
  playheadBeat,
  transpose,
  transposeStep,
  vocalShiftSemitones,
  loopStart,
  loopEnd,
  totalBeats,
  beatsPerMeasure,
  bpm,
  loopEnabled,
  snapToBeats,
  onLoopToggle,
  onSnapToBeatsChange,
  onTransposeChange,
  onTransposeStepChange,
  onVocalShiftChange,
  onLoopChange,
  hasLoopSelection,
  onLoopClear,
  onLoopPreview,
}: PracticePanelProps) {
  const [loopUnit, setLoopUnit] = useState<'beats' | 'time'>('beats');
  const { listening, pitch, error: micError, sensitivity: micSensitivity, changeSensitivity, start: startListening, stop: stopListening, busy: micBusy } = microphone;

  const targetDifference = pitch && targetMidi !== undefined
    ? (pitch.midi + vocalShiftSemitones - targetMidi) * 100 + pitch.cents
    : null;
  const tuneOffset = pitch ? Math.max(-50, Math.min(50, pitch.cents)) : 0;
  const comparison = targetDifference === null
    ? 'Toista ja laula mukana'
    : Math.abs(targetDifference) <= feedback.pitchToleranceCents
      ? 'Oikea sävel'
      : targetDifference < 0
        ? `${Math.abs(targetDifference)} snt liian matala`
        : `${targetDifference} snt liian korkea`;

  const snapPoint = (value: number) => snapToBeats ? Math.round(value) : value;
  const setStartHere = () => {
    const latest = snapToBeats ? Math.floor(totalBeats - MIN_LOOP_BEATS) : totalBeats - MIN_LOOP_BEATS;
    const start = Math.min(snapPoint(playheadBeat), latest);
    const end = start >= loopEnd ? Math.min(totalBeats, start + beatsPerMeasure) : loopEnd;
    onLoopChange(start, end);
  };
  const setEndHere = () => {
    const end = Math.max(snapToBeats ? 1 : MIN_LOOP_BEATS, Math.min(snapPoint(playheadBeat), totalBeats));
    const start = end <= loopStart ? Math.max(0, end - beatsPerMeasure) : loopStart;
    onLoopChange(start, end);
  };

  return (
    <aside className="practice-panel">
      <WidgetStack panel="right">
      {noteInspectorTools && <Widget id="inspector" title="Nuotin lähitarkastelu">{noteInspectorTools}</Widget>}
      <Widget id="pitch" title="Äänenkorkeus" actions={<span className={`status-pill ${listening ? 'live' : ''}`}>{listening ? 'KUUNTELEE' : 'POIS'}</span>}>
      <section className="practice-section pitch-section">

        {feedbackHidden ? <div className="deferred-feedback"><Waves size={28} /><strong>Keskity laulamiseen</strong><span>Palaute näytetään toiston jälkeen.</span></div> : <>
        <div className={`pitch-orb ${pitch ? 'has-pitch' : ''}`}>
          <span className="orb-ring ring-one" />
          <span className="orb-ring ring-two" />
          {pitch ? (
            <>
              <strong>{midiToNoteName(pitch.midi + vocalShiftSemitones)}</strong>
              <span>
                {pitch.frequency.toFixed(1)} Hz{vocalShiftSemitones === 0 ? '' : ` · mitattu ${pitch.note}`}
              </span>
            </>
          ) : (
            <>
              <Waves size={28} />
              <span>{listening ? 'Laula yksi sävel' : 'Mikrofoni valmiina'}</span>
            </>
          )}
        </div>

        <div className="tuner-scale">
          <div className="tuner-ticks"><span>−50</span><span>0</span><span>+50</span></div>
          <div className="tuner-track"><i style={{ left: `${50 + tuneOffset}%` }} /></div>
          <strong className={targetDifference !== null && Math.abs(targetDifference) <= feedback.pitchToleranceCents ? 'in-tune' : ''}>{comparison}</strong>
        </div>
        </>}

        <button
          type="button"
          className={`mic-button ${listening ? 'stop' : ''}`}
          onClick={listening ? stopListening : startListening}
          disabled={micBusy}
        >
          {listening ? <MicOff size={17} /> : <Mic size={17} />}
          {micBusy ? 'Avataan mikrofonia…' : listening ? 'Lopeta kuuntelu' : 'Käynnistä mikrofoni'}
        </button>
        {features.micSensitivity && <label className="sensitivity-control">
          <span><span>Mikrofonin herkkyys</span><strong>{micSensitivity} %</strong></span>
          <input
            type="range"
            min="0"
            max="100"
            value={micSensitivity}
            onChange={(event) => changeSensitivity(Number(event.target.value))}
            aria-label="Mikrofonin herkkyys"
            title="Sävelentunnistuksen herkkyys. Äänitettyjen ottojen äänenvoimakkuus tasataan kuuntelussa automaattisesti."
          />
        </label>}
        {features.vocalShift && <VocalShiftControl value={vocalShiftSemitones} onChange={onVocalShiftChange} />}
        {micError && <p className="error-text">{micError}</p>}
      </section>
      </Widget>

      {trainingTools && <Widget id="training" title="Harjoitussuunnitelma">{trainingTools}</Widget>}

      {(features.timing || features.feedback) && <Widget id="timing-feedback" title="Harjoittelu ja palaute"><section className="practice-section training-settings">
        {features.timing && <>
        <label className="snap-toggle"><input type="checkbox" checked={metronomeEnabled} onChange={(event) => onMetronomeChange(event.target.checked)} /><span>Metronomi</span></label>
        <label className="setting-row"><span>Alkulaskenta</span><select aria-label="Alkulaskenta" value={countInBars} onChange={(event) => onCountInChange(Number(event.target.value) as 0 | 1 | 2)}><option value="0">Ei laskentaa</option><option value="1">1 tahti</option><option value="2">2 tahtia</option></select></label>
        </>}
        {features.feedback && <>
        <label className="setting-row"><span>Näytä palaute</span><select aria-label="Palautteen ajankohta" value={feedback.mode} onChange={(event) => onFeedbackChange({ ...feedback, mode: event.target.value as 'live' | 'after' })}><option value="live">Reaaliajassa</option><option value="after">Toiston jälkeen</option></select></label>
        <label className="setting-row"><span>Säveltoleranssi</span><select aria-label="Säveltoleranssi" value={feedback.pitchToleranceCents} onChange={(event) => onFeedbackChange({ ...feedback, pitchToleranceCents: Number(event.target.value) })}>{[...new Set([10, 25, 50, 75, 100, feedback.pitchToleranceCents])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>±{value} snt</option>)}</select></label>
        <label className="setting-row"><span>Aloitustoleranssi</span><select aria-label="Aloitustoleranssi" value={feedback.onsetToleranceMs} onChange={(event) => onFeedbackChange({ ...feedback, onsetToleranceMs: Number(event.target.value) })}>{[...new Set([50, 100, 150, 250, 500, feedback.onsetToleranceMs])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>±{value} ms</option>)}</select></label>
        <label className="setting-row"><span>Kestotoleranssi</span><select aria-label="Kestotoleranssi" value={feedback.durationTolerancePercent} onChange={(event) => onFeedbackChange({ ...feedback, durationTolerancePercent: Number(event.target.value) })}>{[...new Set([10, 20, 30, 50, feedback.durationTolerancePercent])].sort((a, b) => a - b).map((value) => <option key={value} value={value}>±{value} %</option>)}</select></label>
        </>}
      </section></Widget>}

      {features.calibration && <Widget id="calibration" title="Viivekorjaus"><section className="practice-section training-settings">
        <label className="setting-row"><span>Mikrofonin viivekorjaus</span><input type="number" min="0" max="1000" step="10" aria-label="Mikrofonin viivekorjaus millisekunteina" value={inputLatencyMs} onChange={(event) => { const value = event.target.valueAsNumber; if (Number.isFinite(value)) onInputLatencyChange(Math.max(0, Math.min(1000, value))); }} /></label>
        <small className="loop-hint">Viivekorjaus (ms) siirtää mitattua sävelviivaa aiemmaksi. Käytä kuulokkeita, jotta säestys ei tallennu mikrofoniin.</small>
        {calibrationTools}
      </section></Widget>}

      {features.transpose && <Widget id="transpose" title="Transponointi"><section className="practice-section">
        <div className="segment-control">
          <button className={transposeStep === 1 ? 'active' : ''} type="button" onClick={() => onTransposeStepChange(1)}>Puolisävel</button>
          <button className={transposeStep === 12 ? 'active' : ''} type="button" onClick={() => onTransposeStepChange(12)}>Oktaavi</button>
        </div>
        <div className="transpose-control">
          <button type="button" onClick={() => onTransposeChange(Math.max(-36, transpose - transposeStep))} aria-label="Transponoi alas">
            <Minus size={18} />
          </button>
          <div>
            <strong>{transpose > 0 ? '+' : ''}{transpose}</strong>
            <span>puolisävelaskelta</span>
          </div>
          <button type="button" onClick={() => onTransposeChange(Math.min(36, transpose + transposeStep))} aria-label="Transponoi ylös">
            <Plus size={18} />
          </button>
        </div>
        <button type="button" className="text-button" onClick={() => onTransposeChange(0)}><RotateCcw size={13} /> Palauta sävellaji</button>
      </section></Widget>}

      {features.loopControls && <Widget id="loop" title="Harjoituslooppi" actions={<button type="button" className={`loop-enabled ${loopEnabled ? 'active' : ''}`} aria-pressed={loopEnabled} onClick={onLoopToggle}>
            {loopEnabled ? 'Päällä' : 'Pois'}
          </button>}><section className="practice-section loop-section">
        <div className="segment-control" aria-label="Loopin aikayksikkö">
          <button type="button" className={loopUnit === 'beats' ? 'active' : ''} aria-pressed={loopUnit === 'beats'} onClick={() => setLoopUnit('beats')}>Biitit</button>
          <button type="button" className={loopUnit === 'time' ? 'active' : ''} aria-pressed={loopUnit === 'time'} onClick={() => setLoopUnit('time')}>Minuutit / sekunnit</button>
        </div>
        <div className="loop-fields" key={scoreRevision}>
          <PositionInput key={`start-${loopUnit}`} label="A · Alku" beat={loopStart} bpm={bpm} unit={loopUnit} min={0} max={loopEnd - MIN_LOOP_BEATS} revision={loopRevision} previewing={loopPreviewing}
            onChange={(beat) => onLoopChange(beat, loopEnd)} onPreview={beat => onLoopPreview(beat === null ? null : { start: beat, end: loopEnd })} />
          <PositionInput key={`end-${loopUnit}`} label="B · Loppu" beat={loopEnd} bpm={bpm} unit={loopUnit} min={loopStart + MIN_LOOP_BEATS} max={totalBeats} revision={loopRevision} previewing={loopPreviewing}
            onChange={(beat) => onLoopChange(loopStart, beat)} onPreview={beat => onLoopPreview(beat === null ? null : { start: loopStart, end: beat })} />
        </div>
        <div className="loop-duration">Kesto: {Number((loopEnd - loopStart).toFixed(3))} biittiä · {formatTime((loopEnd - loopStart) * 60 / bpm)}</div>
        {!hasLoopSelection && !loopPreviewing && <p className="loop-empty-state">Ei valintaa. Käytössä on koko kappale ilman looppausta.</p>}
        <small className="position-drag-hint">Vedä lukua tai ↔-kahvaa. Shift hienosäätää, Esc peruu. Klikkaa lukua kirjoittaaksesi.</small>
        <label className="snap-toggle">
          <input type="checkbox" checked={snapToBeats} onChange={(event) => onSnapToBeatsChange(event.target.checked)} />
          <span>Napsauta biitteihin</span>
        </label>
        <div className="loop-action-row">
          <button type="button" onClick={setStartHere}>Alku tähän</button>
          <button type="button" onClick={setEndHere}>Loppu tähän</button>
        </div>
        <div className="loop-action-row loop-reset-actions">
          <button type="button" onClick={() => onLoopChange(0, totalBeats)} title="Aseta rajat koko kappaleeseen. Looppaustila säilyy."><RotateCcw size={13} /> Koko kappale</button>
          <button type="button" onClick={onLoopClear} disabled={!hasLoopSelection && !loopPreviewing}
            title="Tyhjennä rajaus ja lopeta looppaus. Nimetyt alueet säilyvät. Ctrl+Z palauttaa."><X size={13} /> Tyhjennä valinta</button>
        </div>
        <small className="loop-hint">Maalaa alue vetämällä. Hienosäädä A/B-kahvoista ja siirrä koko looppia niiden välisestä palkista. Enter vahvistaa kentän, Esc peruu.</small>
        <small className="loop-hint">{loopUnit === 'time' ? 'Aika lasketaan nykyisellä BPM:llä. Tempon vaihto säilyttää samat nuotit loopissa.' : 'Biitit lasketaan alusta (0). Tarkat kentät ohittavat napsautuksen.'}</small>
      </section></Widget>}
      </WidgetStack>
    </aside>
  );
}
