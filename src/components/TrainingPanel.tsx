import { useMemo, useState } from 'react';
import { difficultPassages, regionHistory, sameRange } from '../training';
import type { FeedbackSettings, MidiTrackData, PracticeRegion, PracticeTake, RepetitionSettings, TakeFeedback } from '../types';
import type { ViewPreferences } from '../viewPreferences';
import { NamedRegions } from './NamedRegions';

interface Props {
  historyRevision?: number;
  selectedRegionId: string | null; onRegionSelectionChange: (id: string) => void;
  onUpdateRegion: (region: PracticeRegion) => void; tracks: MidiTrackData[];
  regions: PracticeRegion[]; voiceTrackId: string; startBeat: number; endBeat: number; totalBeats: number;
  onRegionsChange: (regions: PracticeRegion[], label: string) => void; onChoose: (region: PracticeRegion) => void;
  repetition: RepetitionSettings; onRepetitionChange: (value: RepetitionSettings) => void; streak: number; status: string;
  takes: PracticeTake[]; track?: MidiTrackData; selectedTake?: PracticeTake; result?: TakeFeedback;
  feedback: FeedbackSettings; hidden: boolean; transpose: number; vocalShift: number; onSelectTake: (id: string) => void;
  sections: Pick<ViewPreferences, 'namedRegions' | 'repetition' | 'suggestions' | 'progress'>;
  onSuggest: (start: number, end: number, voiceTrackId: string) => void; playing: boolean;
}

const pct = (value: number | null) => value === null ? '—' : `${Math.round(value)} %`;
export function TrainingPanel(props: Props) {
  const { regions, voiceTrackId, startBeat, endBeat, repetition, onRepetitionChange, takes } = props;
  const [historyOpen, setHistoryOpen] = useState(false);
  const current = regions.find(region => region.voiceTrackId === voiceTrackId && sameRange(region, { startBeat, endBeat }));
  const scope = useMemo(() => current ?? { id: 'current', name: 'Nykyinen alue', voiceTrackId, startBeat, endBeat }, [current, voiceTrackId, startBeat, endBeat]);
  const history = useMemo(() => props.sections.progress && historyOpen && !props.hidden ? regionHistory(takes, scope, props.track, props.feedback, props.transpose, props.vocalShift) : [], [historyOpen, takes, scope, props.track, props.feedback, props.transpose, props.vocalShift, props.hidden, props.sections.progress]);
  const [tempoFilter, setTempoFilter] = useState('all');
  const activeTempo = history.some(row => row.take.bpm === Number(tempoFilter)) ? tempoFilter : 'all';
  const rows = history.filter(row => activeTempo === 'all' || row.take.bpm === Number(activeTempo));
  const suggestions = props.sections.suggestions && props.result ? difficultPassages(props.result, props.totalBeats) : [];
  const setNumber = (key: keyof RepetitionSettings, value: number, min: number, max: number) => {
    if (Number.isFinite(value)) onRepetitionChange({ ...repetition, [key]: Math.max(min, Math.min(max, value)) });
  };
  return <section className="training-panel" aria-label="Harjoitussuunnitelma">
    <h3>HARJOITUSSUUNNITELMA</h3>
    {props.sections.namedRegions && <NamedRegions regions={regions} selectedRegionId={props.selectedRegionId}
      historyRevision={props.historyRevision ?? 0} voiceTrackId={voiceTrackId} startBeat={startBeat} endBeat={endBeat}
      totalBeats={props.totalBeats} tracks={props.tracks} onSelectionChange={props.onRegionSelectionChange}
      onRegionsChange={props.onRegionsChange} onChoose={props.onChoose} onUpdate={props.onUpdateRegion} />}
    {props.sections.repetition && <details><summary>Kierrokset ja nopeutus</summary>
      <label>Tauko kierrosten välissä (s)<input aria-label="Kierrostauko sekunteina" type="number" min={0} max={30} step={1} value={repetition.restSeconds} onChange={event => setNumber('restSeconds', event.target.valueAsNumber, 0, 30)} /></label>
      <label className="training-check"><input type="checkbox" checked={repetition.countInEachLoop} onChange={event => onRepetitionChange({ ...repetition, countInEachLoop: event.target.checked })} />Alkulaskenta joka kierroksella</label>
      <label className="training-check"><input type="checkbox" checked={repetition.adaptiveEnabled} onChange={event => onRepetitionChange({ ...repetition, adaptiveEnabled: event.target.checked })} />Nopeuta onnistumisten jälkeen</label>
      <label>Onnistumisia peräkkäin<input aria-label="Onnistumisia ennen nopeutusta" type="number" min={1} max={10} value={repetition.successesRequired} onChange={event => setNumber('successesRequired', Math.round(event.target.valueAsNumber), 1, 10)} /></label>
      <label>Nopeutus (BPM)<input aria-label="Nopeutuksen BPM-askel" type="number" min={1} max={20} value={repetition.bpmStep} onChange={event => setNumber('bpmStep', event.target.valueAsNumber, 1, 20)} /></label>
      <label>Tavoitenopeus (BPM)<input aria-label="Nopeutuksen enimmäis-BPM" type="number" min={40} max={1000} value={repetition.maxBpm} onChange={event => setNumber('maxBpm', event.target.valueAsNumber, 40, 1000)} /></label>
      <small>Nopeutus tarvitsee tallennuksen ja kokonaisen loopin: sävelpuhtaus ≥90 %, laulettu osuus ≥80 % sekä aloitus ja kesto toleranssissa vähintään 80 % arvioiduista nuoteista. Keskeytys nollaa sarjan.</small>
      <p role="status">{props.status || `Onnistumissarja ${props.streak} / ${repetition.successesRequired}`}</p>
    </details>}
    {props.sections.suggestions && <details><summary>Vaikeat kohdat</summary>
      {props.hidden ? <p>Palaute näytetään toiston jälkeen.</p> : suggestions.length ? suggestions.map((suggestion, index) => <button className="suggestion" key={suggestion.noteId} type="button" disabled={props.playing} onClick={() => props.onSuggest(suggestion.startBeat, suggestion.endBeat, props.selectedTake!.voiceTrackId)}><strong>Harjoittele kohtaa {index + 1}</strong><span>Biitit {suggestion.startBeat.toFixed(1)}–{suggestion.endBeat.toFixed(1)} · {suggestion.reason}</span></button>) : <p>{props.result ? 'Ei selvästi erottuvia ongelmakohtia mitatuissa nuoteissa. Puuttuva mittaus ei ole onnistuminen.' : 'Valitse äänitetty otto saadaksesi harjoitusehdotuksia.'}</p>}
    </details>}
    {props.sections.progress && <details onToggle={event => setHistoryOpen(event.currentTarget.open)}><summary>Edistyminen</summary>
      {props.hidden ? <p>Palaute näytetään toiston jälkeen.</p> : <>
        <strong>{scope.name}</strong><small>Sama lauluraita, alue, sävellaji ja lauluviivan siirto. Kaikki tulokset lasketaan nykyisillä toleransseilla. Otot säilyvät tallennetussa projektissa.</small>
        <label>Tempo<select aria-label="Edistymisen tempo" value={activeTempo} onChange={event => setTempoFilter(event.target.value)}><option value="all">Kaikki tempot</option>{[...new Set(history.map(row => row.take.bpm))].sort((a,b) => a-b).map(bpm => <option key={bpm} value={bpm}>{bpm} BPM</option>)}</select></label>
        {rows.length ? <>
          <svg viewBox="0 0 240 94" className="progress-chart" role="img" aria-label="Sävelpuhtaus otoksittain, 0–100 prosenttia">
            <path d="M20 5V75H230 M20 40H230" stroke="#475265" fill="none" /><text x="0" y="10">100</text><text x="7" y="76">0</text>
            {rows.map((row, index) => row.result.pitchAccuracy === null ? null : <circle key={row.take.id} cx={25 + index * 200 / Math.max(1, rows.length - 1)} cy={75 - row.result.pitchAccuracy * .7} r={3} fill="#83dcbc"><title>{new Date(row.take.createdAt).toLocaleString('fi-FI')} · {row.take.bpm} BPM · {pct(row.result.pitchAccuracy)}</title></circle>)}
          </svg>
          <div className="progress-table"><table><thead><tr><th>Otto / päivä</th><th>BPM</th><th>Sävel</th><th>Laulettu</th></tr></thead><tbody>{rows.slice().reverse().map(row => <tr key={row.take.id}><td><button type="button" disabled={props.playing} onClick={() => props.onSelectTake(row.take.id)}>{row.take.name}<small>{new Date(row.take.createdAt).toLocaleString('fi-FI', { dateStyle: 'short', timeStyle: 'short' })}</small></button></td><td>{row.take.bpm}</td><td>{pct(row.result.pitchAccuracy)}</td><td>{pct(row.result.coverage)}</td></tr>)}</tbody></table></div>
        </> : <p>Ei vielä kokonaisia otoksia tästä alueesta valituilla asetuksilla.</p>}
      </>}
    </details>}
  </section>;
}
