import { useId, useLayoutEffect, useRef, useState } from 'react';
import { CircleAlert, Pencil, Trash2 } from 'lucide-react';
import { regionBeat, validateRegionDraft, type RegionDraft, type RegionErrors } from '../namedRegions';
import { sameRange } from '../training';
import type { MidiTrackData, PracticeRegion } from '../types';
import { RegionList } from './RegionList';

export interface NamedRegionsProps {
  regions: PracticeRegion[]; selectedRegionId: string | null; historyRevision: number;
  voiceTrackId: string; startBeat: number; endBeat: number; totalBeats: number; tracks: MidiTrackData[];
  onSelectionChange: (id: string) => void;
  onRegionsChange: (regions: PracticeRegion[], label: string) => void;
  onChoose: (region: PracticeRegion) => void;
  onUpdate: (region: PracticeRegion) => void;
}

function RegionEditor({ region, startBeat, endBeat, voiceTrackId, totalBeats, tracks, onSave, onCancel }: {
  region: PracticeRegion; startBeat: number; endBeat: number; voiceTrackId: string; totalBeats: number; tracks: MidiTrackData[];
  onSave: (region: PracticeRegion) => void; onCancel: () => void;
}) {
  const [draft, setDraft] = useState<RegionDraft>({ name: region.name, start: String(region.startBeat), end: String(region.endBeat), voiceTrackId: region.voiceTrackId });
  const [errors, setErrors] = useState<RegionErrors>({});
  const [attempt, setAttempt] = useState(0);
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => { form.current?.querySelector('input')?.focus(); }, []);
  useLayoutEffect(() => {
    if (!attempt) return;
    const input = form.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    input?.focus({ preventScroll: true });
    input?.select();
    input?.closest('.region-editor-field')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [attempt]);
  const field = (key: 'name' | 'start' | 'end', label: string) => <div className="region-editor-field">
    <label htmlFor={`${id}-${key}`}>{label}</label>
    <input id={`${id}-${key}`} aria-label={label} type="text" inputMode={key === 'name' ? 'text' : 'decimal'}
      maxLength={key === 'name' ? 80 : undefined} value={draft[key]} aria-required="true" aria-invalid={!!errors[key]}
      aria-describedby={errors[key] ? `${id}-${key}-error` : undefined}
      onChange={event => {
        setDraft(value => ({ ...value, [key]: event.target.value }));
        if (key !== 'name' || event.target.value.trim()) setErrors(value => ({ ...value, [key]: undefined }));
      }} />
    {errors[key] && <p className="region-name-error" id={`${id}-${key}-error`} role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{errors[key]}</span></p>}
  </div>;
  return <form ref={form} className="region-editor" aria-label="Muokkaa valittua aluetta" noValidate
    onSubmit={event => {
      event.preventDefault();
      const result = validateRegionDraft(draft, totalBeats);
      if (!result.value) { setErrors(result.errors); setAttempt(value => value + 1); return; }
      onSave({ ...region, ...result.value });
    }}>
    {field('name', 'Valitun alueen nimi')}
    <div className="region-editor-bounds">{field('start', 'Alueen alku (biitit)')}{field('end', 'Alueen loppu (biitit)')}</div>
    <small>Lauluraita: {tracks.find(track => track.id === draft.voiceTrackId)?.name ?? draft.voiceTrackId}</small>
    <button type="button" onClick={() => {
      setDraft(value => ({ ...value, start: String(startBeat), end: String(endBeat), voiceTrackId }));
      setErrors(value => ({ name: value.name }));
    }}>Ota rajat nykyisestä loopista</button>
    <small>Nykyinen looppi: {regionBeat(startBeat)}–{regionBeat(endBeat)}. Rajojen mukana vaihtuu myös lauluraita.</small>
    <div className="training-actions"><button type="submit" className="region-primary">Tallenna muutokset</button><button type="button" onClick={onCancel}>Peruuta</button></div>
  </form>;
}

export function NamedRegions(props: NamedRegionsProps) {
  const { regions, selectedRegionId, voiceTrackId, startBeat, endBeat, onRegionsChange, historyRevision } = props;
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<{ message: string } | null>(null);
  const nameInputId = useId(), nameErrorId = `${nameInputId}-error`;
  const nameInput = useRef<HTMLInputElement>(null);
  const nameForm = useRef<HTMLFormElement>(null);
  const [message, setMessage] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [removed, setRemoved] = useState<{ region: PracticeRegion; index: number } | null>(null);
  const selected = regions.find(region => region.id === selectedRegionId);
  const current = regions.find(region => region.voiceTrackId === voiceTrackId && sameRange(region, { startBeat, endBeat }));
  const [previous, setPrevious] = useState({ historyRevision, selectedRegionId });
  if (previous.historyRevision !== historyRevision || previous.selectedRegionId !== selectedRegionId) {
    if (previous.historyRevision !== historyRevision) {
      setRemoved(null);
      setMessage('');
      setNameError(null);
    }
    setEditingId(null);
    setPrevious({ historyRevision, selectedRegionId });
  }
  useLayoutEffect(() => {
    if (!nameError) return;
    nameInput.current?.focus({ preventScroll: true }); nameInput.current?.select();
    nameForm.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [nameError]);
  const choose = (region: PracticeRegion) => {
    props.onChoose(region); setEditingId(null); setNameError(null);
    setMessage(`Alue ${region.name} ladattu. Biitit ${regionBeat(region.startBeat)}–${regionBeat(region.endBeat)}.`);
  };
  const saveRegion = () => {
    const nextName = name.trim();
    if (!nextName) { setNameError({ message: 'Anna alueelle nimi.' }); setMessage(''); return; }
    setNameError(null);
    if (current) { setMessage(`Sama rajaus on jo alueella ${current.name}. Valitse alue listasta ja paina Muokkaa.`); return; }
    if (regions.length >= 100) { setMessage('Projektissa voi olla enintään 100 aluetta.'); return; }
    const region = { id: crypto.randomUUID(), name: nextName, voiceTrackId, startBeat, endBeat };
    onRegionsChange([...regions, region], 'Alueen tallennus'); props.onSelectionChange(region.id);
    setName(''); setMessage(`Alue ${nextName} tallennettu.`);
  };
  return <details open className="named-regions"><summary>Nimetyt alueet <span>{regions.length}</span></summary>
    <RegionList regions={regions} selectedId={selectedRegionId} historyRevision={historyRevision} onChoose={choose} onChange={onRegionsChange} />
    {selected && <div className="region-selection" aria-label="Valittu nimetty alue">
      <strong>{selected.name}</strong>
      <small>Tallennettu: {regionBeat(selected.startBeat)}–{regionBeat(selected.endBeat)} biittiä · kesto {regionBeat(selected.endBeat - selected.startBeat)}</small>
      {editingId !== selected.id && <div className="training-actions">
        <button type="button" onClick={() => { setEditingId(selected.id); setNameError(null); setMessage(''); }}><Pencil size={12} aria-hidden="true" /> Muokkaa</button>
        <button type="button" onClick={() => {
          setRemoved({ region: selected, index: regions.indexOf(selected) });
          onRegionsChange(regions.filter(region => region.id !== selected.id), 'Alueen poisto');
          setEditingId(null); setNameError(null); setMessage(`Alue ${selected.name} poistettu. Loopin rajaus säilyy.`);
        }}><Trash2 size={12} aria-hidden="true" /> Poista alue</button>
      </div>}
      {editingId === selected.id && <RegionEditor key={selected.id} region={selected} startBeat={startBeat} endBeat={endBeat}
        voiceTrackId={voiceTrackId} totalBeats={props.totalBeats} tracks={props.tracks}
        onSave={region => { props.onUpdate(region); setEditingId(null); setMessage(`Alue ${region.name} päivitetty.`); }}
        onCancel={() => { setEditingId(null); setMessage('Muokkaus peruttu.'); }} />}
    </div>}
    {(!selected || editingId !== selected.id) && <>
      <form ref={nameForm} onSubmit={event => { event.preventDefault(); saveRegion(); }} className={`region-form ${nameError ? 'has-name-error' : ''}`}>
        <label className="region-name-label" htmlFor={nameInputId}>Tallenna nykyinen looppi uutena alueena</label>
        <input ref={nameInput} id={nameInputId} aria-label="Uuden harjoitusalueen nimi" aria-required="true"
          aria-invalid={!!nameError} aria-describedby={nameError ? nameErrorId : undefined}
          maxLength={80} placeholder="Esim. Kertosäe" value={name}
          onChange={event => { setName(event.target.value); if (event.target.value.trim()) setNameError(null); }} />
        <button>Tallenna alue</button>
        {nameError && <p id={nameErrorId} className="region-name-error" role="alert"><CircleAlert size={16} aria-hidden="true" /><span>{nameError.message}</span></p>}
      </form>
      <small>Nykyinen looppi: {regionBeat(startBeat)}–{regionBeat(endBeat)} biittiä</small>
    </>}
    {removed && <button className="region-restore" type="button" disabled={regions.length >= 100} onClick={() => {
      const restored = [...regions]; restored.splice(removed.index, 0, removed.region);
      onRegionsChange(restored, 'Alueen palautus'); props.onSelectionChange(removed.region.id);
      setRemoved(null); setMessage('Alue palautettu.');
    }}>Peru alueen poisto</button>}
    <small>Alt + 1–9 valitsee listan ensimmäisiä alueita. Ctrl+Z kumoaa myös muokkauksen, järjestämisen ja poiston.</small>
    <span role="status">{message}</span>
  </details>;
}
