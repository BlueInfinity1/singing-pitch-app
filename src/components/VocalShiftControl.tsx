import { Minus, Plus, RotateCcw } from 'lucide-react';
import { useRef, useState } from 'react';
import { MAX_VOCAL_SHIFT } from '../vocalShift';

export function VocalShiftControl({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [step, setStep] = useState<1 | 12>(1);
  const [draft, setDraft] = useState(String(value));
  const cancelBlur = useRef(false);
  const [previousValue, setPreviousValue] = useState(value);
  if (value !== previousValue) {
    setPreviousValue(value);
    setDraft(String(value));
  }
  const commit = (raw: string) => {
    const parsed = Number(raw);
    if (!raw.trim() || !Number.isInteger(parsed)) { setDraft(String(value)); return; }
    const next = Math.max(-MAX_VOCAL_SHIFT, Math.min(MAX_VOCAL_SHIFT, parsed));
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  const move = (direction: number) => {
    const next = Math.max(-MAX_VOCAL_SHIFT, Math.min(MAX_VOCAL_SHIFT, value + step * direction));
    if (next !== value) onChange(next);
  };
  return <section className="vocal-shift-control" aria-label="Lauluviivan siirto">
    <div className="vocal-shift-heading"><strong>Lauluviivan siirto</strong><span>{value > 0 ? '+' : ''}{value} st</span></div>
    <div className="segment-control" aria-label="Lauluviivan siirron askel">
      <button type="button" aria-pressed={step === 1} className={step === 1 ? 'active' : ''} onClick={() => setStep(1)}>Puolisävelaskel</button>
      <button type="button" aria-pressed={step === 12} className={step === 12 ? 'active' : ''} onClick={() => setStep(12)}>Oktaavi</button>
    </div>
    <div className="vocal-shift-stepper">
      <button type="button" disabled={value <= -MAX_VOCAL_SHIFT} aria-label={`Siirrä lauluviivaa ${step === 1 ? 'puolisävelaskel' : 'oktaavi'} alas`} onClick={() => move(-1)}><Minus size={16} /></button>
      <label><input type="number" step={1} min={-MAX_VOCAL_SHIFT} max={MAX_VOCAL_SHIFT} aria-label="Lauluviivan siirto puolisävelaskelina" value={draft}
        onChange={event => setDraft(event.target.value)} onBlur={event => { if (cancelBlur.current) cancelBlur.current = false; else commit(event.target.value); }}
        onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancelBlur.current = true; setDraft(String(value)); event.currentTarget.blur(); }
        }} /><span>puolisävelaskelta</span></label>
      <button type="button" disabled={value >= MAX_VOCAL_SHIFT} aria-label={`Siirrä lauluviivaa ${step === 1 ? 'puolisävelaskel' : 'oktaavi'} ylös`} onClick={() => move(1)}><Plus size={16} /></button>
    </div>
    <button type="button" className="text-button" disabled={value === 0} onClick={() => onChange(0)}><RotateCcw size={13} /> Nollaa lauluviivan siirto</button>
    <small>12 puolisävelaskelta = 1 oktaavi. Siirto vaikuttaa liveviivaan ja uusien ottojen sävelvertailuun. Vanhat otot käyttävät tallennushetken siirtoa. Ääni säilyy alkuperäisenä.</small>
  </section>;
}
