import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { GripVertical, Search, X } from 'lucide-react';
import { moveRegion, regionBeat, regionSearchText } from '../namedRegions';
import type { PracticeRegion } from '../types';

interface Target { id: string; placement: 'before' | 'after' }
interface Drag { id: string; y: number; startY: number; pointerId: number; element: HTMLButtonElement; moved: boolean }
interface Props {
  regions: PracticeRegion[]; selectedId: string | null;
  onChoose: (region: PracticeRegion) => void;
  onChange: (regions: PracticeRegion[], label: string) => void;
  historyRevision: number;
}

export function RegionList({ regions, selectedId, onChoose, onChange, historyRevision }: Props) {
  const [query, setQuery] = useState('');
  const [preview, setPreview] = useState<{ id: string; target: Target | null } | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const rows = useRef(new Map<string, HTMLLIElement>());
  const gesture = useRef<Drag | null>(null);
  const animation = useRef(0);
  const updatePreviewRef = useRef(() => {});
  const filtered = regions.filter(region => regionSearchText(region.name).includes(regionSearchText(query)));
  const filtering = !!query.trim();

  const cancel = useCallback(() => {
    const drag = gesture.current;
    gesture.current = null;
    cancelAnimationFrame(animation.current);
    setPreview(null);
    if (drag?.element.hasPointerCapture(drag.pointerId)) drag.element.releasePointerCapture(drag.pointerId);
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !gesture.current) return;
      event.preventDefault(); event.stopPropagation(); cancel();
      setAnnouncement('Siirto peruttu.');
    };
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    return () => {
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      cancelAnimationFrame(animation.current);
    };
  }, [cancel]);
  // Cancel capture before the user can drop onto stale region data.
  useLayoutEffect(() => {
    const drag = gesture.current;
    if (drag) cancel();
  }, [regions, historyRevision, query, cancel]);
  const [previousId, setPreviousId] = useState(selectedId);
  if (previousId !== selectedId) {
    setPreviousId(selectedId);
    const selected = regions.find(region => region.id === selectedId);
    if (selected && !regionSearchText(selected.name).includes(regionSearchText(query))) setQuery('');
  }
  useLayoutEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (selectedId) rows.current.get(selectedId)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId]);

  const dropTarget = (id: string, y: number): Target | null => {
    const others = regions.filter(region => region.id !== id);
    for (const region of others) {
      const rect = rows.current.get(region.id)?.getBoundingClientRect();
      if (rect && y < rect.top + rect.height / 2) return { id: region.id, placement: 'before' };
    }
    return others.length ? { id: others.at(-1)!.id, placement: 'after' } : null;
  };
  const updatePreview = () => {
    const drag = gesture.current;
    if (drag?.moved) setPreview({ id: drag.id, target: dropTarget(drag.id, drag.y) });
  };
  useLayoutEffect(() => { updatePreviewRef.current = updatePreview; });
  const autoScroll = () => {
    const drag = gesture.current, container = list.current;
    if (!drag) return;
    if (drag.moved && container) {
      const rect = container.getBoundingClientRect();
      const speed = drag.y < rect.top + 28 ? -Math.min(10, (rect.top + 28 - drag.y) / 4)
        : drag.y > rect.bottom - 28 ? Math.min(10, (drag.y - rect.bottom + 28) / 4) : 0;
      if (speed) { container.scrollTop += speed; updatePreviewRef.current(); }
    }
    animation.current = requestAnimationFrame(autoScroll);
  };
  const begin = (event: PointerEvent<HTMLButtonElement>, id: string) => {
    if (event.button !== 0 || filtering || gesture.current) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id, y: event.clientY, startY: event.clientY, pointerId: event.pointerId, element: event.currentTarget, moved: false };
    animation.current = requestAnimationFrame(autoScroll);
  };
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.y = event.clientY;
    drag.moved ||= Math.abs(drag.y - drag.startY) >= 4;
    updatePreview();
  };
  const reorder = (id: string, target: Target) => {
    const next = moveRegion(regions, id, target.id, target.placement);
    if (next === regions) return;
    onChange(next, 'Alueiden järjestys');
    const index = next.findIndex(region => region.id === id);
    setAnnouncement(`${next[index].name} siirretty kohtaan ${index + 1} / ${next.length}.`);
    requestAnimationFrame(() => rows.current.get(id)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
  };
  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const target = dropTarget(drag.id, event.clientY);
    const moved = drag.moved || Math.abs(event.clientY - drag.startY) >= 4;
    cancel();
    if (moved && target) reorder(drag.id, target);
  };

  return <div className="region-browser">
    {!!regions.length && <>
      <div className="region-search"><Search size={14} aria-hidden="true" />
        <input type="search" aria-label="Etsi nimettyjä alueita" placeholder="Etsi alueen nimellä…" value={query} onChange={event => setQuery(event.target.value)} />
        {query && <button type="button" aria-label="Tyhjennä aluehaku" onClick={() => setQuery('')}><X size={14} aria-hidden="true" /></button>}
      </div>
      {filtering && <small>{filtered.length} / {regions.length} aluetta. Tyhjennä haku järjestääksesi.</small>}
    </>}
    <ul className={`region-list ${preview ? 'is-reordering' : ''}`} aria-label="Nimetyt harjoitusalueet" ref={list}>
      {filtered.map(region => {
        const index = regions.indexOf(region);
        return <li key={region.id} data-region-id={region.id}
          ref={element => { if (element) rows.current.set(region.id, element); else rows.current.delete(region.id); }}
          className={`region-row ${selectedId === region.id ? 'is-selected' : ''} ${preview?.id === region.id ? 'is-dragging' : ''} ${preview?.target?.id === region.id ? `drop-${preview.target.placement}` : ''}`}>
          <button className="region-grip" type="button" aria-label={`Järjestä aluetta ${region.name}`} disabled={filtering || regions.length < 2}
            title="Vedä järjestääksesi. Ylös/alas siirtää, Home/End vie alkuun/loppuun, Esc peruu vedon."
            onPointerDown={event => begin(event, region.id)} onPointerMove={move} onPointerUp={finish}
            onPointerCancel={cancel} onLostPointerCapture={() => { if (gesture.current) cancel(); }}
            onKeyDown={event => {
              if (gesture.current || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
              event.preventDefault(); event.stopPropagation();
              const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? regions.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
              const target = regions[nextIndex];
              if (target) reorder(region.id, { id: target.id, placement: nextIndex < index ? 'before' : 'after' });
            }}><GripVertical size={16} aria-hidden="true" /></button>
          <button className="region-select" type="button" aria-label={`Valitse alue ${region.name}`} aria-pressed={selectedId === region.id}
            title={`${region.name} · biitit ${regionBeat(region.startBeat)}–${regionBeat(region.endBeat)}. Klikkaa ladataksesi alueen.`}
            onClick={() => onChoose(region)}>
            <span className="region-row-name">{region.name}</span>
            <span className="region-row-range">{regionBeat(region.startBeat)}–{regionBeat(region.endBeat)} biittiä{index < 9 && <kbd>Alt {index + 1}</kbd>}</span>
          </button>
        </li>;
      })}
    </ul>
    {!filtered.length && <p>{regions.length ? 'Nimellä ei löytynyt alueita.' : 'Ei vielä nimettyjä alueita. Rajaa looppi ja tallenna sille nimi.'}</p>}
    {!!regions.length && !filtering && <small>Valitse klikkaamalla. Järjestä ⋮⋮-kahvasta vetämällä tai kahvan ylös/alas-nuolilla.</small>}
    <span className="sr-only" role="status">{announcement}</span>
  </div>;
}
