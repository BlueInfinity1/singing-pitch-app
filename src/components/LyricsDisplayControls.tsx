import { useEffect, useRef } from 'react';
import { ChevronDown } from 'lucide-react';
import type { LyricsDisplayPreferences } from '../lyricsDisplay';

export function LyricsDisplayControls({ value, onChange, readingLine = true }: {
  value: LyricsDisplayPreferences;
  onChange: (value: LyricsDisplayPreferences) => void;
  readingLine?: boolean;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: PointerEvent) => { if (ref.current && !ref.current.contains(event.target as Node)) ref.current.open = false; };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  return <details className="lyrics-display-control" ref={ref} onKeyDown={event => {
    if (event.key === 'Escape' && ref.current?.open) {
      event.preventDefault(); event.stopPropagation(); ref.current.open = false; ref.current.querySelector('summary')?.focus();
    }
  }}>
    <summary title="Sanoitusten sijainti ja näkyvyys">Näyttötapa <ChevronDown size={12} aria-hidden="true" /></summary>
    <div className="lyrics-display-options" role="group" aria-label="Sanoitusten näyttöasetukset">
      <label>Sanoitusten sijainti<select value={value.placement} onChange={event => onChange({ ...value, placement: event.target.value as LyricsDisplayPreferences['placement'] })}>
        <option value="notes">Nuottien lähellä</option>
        <option value="lane">Erillinen sanoitusrivi</option>
      </select></label>
      {readingLine && <>
        <label className="lyrics-reading-option"><input type="checkbox" checked={value.readingLine}
          onChange={event => onChange({ ...value, readingLine: event.target.checked })} /> Näytä koko sanoitusrivi</label>
        <label className={`lyrics-reading-option ${value.readingLine ? '' : 'is-disabled'}`}
          title="Valittuna sanoitusrivi näkyy piano rollin alapuolella. Ilman valintaa se näkyy yläpuolella.">
          <input type="checkbox" checked={value.readingLinePosition === 'below'} disabled={!value.readingLine}
            onChange={event => onChange({ ...value, readingLinePosition: event.target.checked ? 'below' : 'above' })} />
          Rivi piano rollin alapuolelle
        </label>
      </>}
    </div>
  </details>;
}
