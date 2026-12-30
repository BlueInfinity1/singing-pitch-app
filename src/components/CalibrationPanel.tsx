import { useEffect, useRef, useState } from 'react';
import { LatencyCalibration, type CalibrationResult } from '../calibration';

export function CalibrationPanel({ value, onApply, onPrepare, onBusyChange }: { value: number; onApply: (ms: number) => void; onPrepare: () => void; onBusyChange: (busy: boolean) => void }) {
  const [calibration] = useState(() => new LatencyCalibration());
  const [busy, setBusy] = useState(false);
  const [remaining, setRemaining] = useState(0);
  const [result, setResult] = useState<CalibrationResult | null>(null);
  const [error, setError] = useState('');
  const [applied, setApplied] = useState(false);
  const attempt = useRef(0);
  useEffect(() => () => { attempt.current++; calibration.cancel(); }, [calibration]);
  const measure = async () => {
    const generation = ++attempt.current;
    onPrepare(); setResult(null); setError(''); setApplied(false); setBusy(true); onBusyChange(true);
    try { const measured = await calibration.measure(setRemaining); if (generation === attempt.current) setResult(measured); }
    catch (caught) { if (generation === attempt.current) setError(caught instanceof Error ? caught.message : 'Mittaus epäonnistui.'); }
    finally { if (generation === attempt.current) { setBusy(false); onBusyChange(false); } }
  };
  return <section className="training-panel calibration-panel" aria-label="Viivekalibrointi"><details><summary>Ohjattu viivekalibrointi</summary>
    <ol><li>Aseta käytössä oleva mikrofoni lähelle kaiutinta tai kuulokkeen kuppia.</li><li>Pidä huone hiljaisena. Älä laula tai taputa: sovellus soittaa seitsemän testiääntä.</li><li>Tarkista mittaus ja ota korjaus käyttöön. Mittaa uudelleen, jos vaihdat äänilaitetta.</li></ol>
    <small>Mittaa äänen ulostulon ja mikrofonitulon yhteistä viivettä. Laulun tunnistuksen lisäviivettä voi hienosäätää käsin. Nykyinen korjaus: {value} ms.</small>
    {busy ? <><p role="status">Mitataan… {remaining > 0 ? `${remaining} s` : 'Avataan mikrofonia'}</p><button type="button" onClick={() => { attempt.current++; calibration.cancel(); setBusy(false); onBusyChange(false); setError('Mittaus peruttu.'); }}>Peru mittaus</button></> : <button type="button" onClick={() => { void measure(); }}>Mittaa viive</button>}
    {error && <p role="alert">{error}</p>}
    {result && <div role="status"><strong>{result.latencyMs} ms</strong><small>{result.matched}/7 testiääntä · vaihtelu {result.spreadMs} ms</small><button type="button" onClick={() => { onApply(result.latencyMs); setApplied(true); }} disabled={applied}>{applied ? 'Korjaus käytössä' : 'Käytä mitattua viivettä'}</button></div>}
  </details></section>;
}
