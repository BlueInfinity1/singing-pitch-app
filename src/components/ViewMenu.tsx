import { ChevronRight, Search, Settings2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ALL_VIEW_PREFERENCES, DEFAULT_VIEW_PREFERENCES, searchViewFeatures, VIEW_CATEGORIES, VIEW_FEATURES, type ViewCategory, type ViewFeature, type ViewPreferences } from '../viewPreferences';

interface Props {
  value: ViewPreferences;
  onChange: (value: ViewPreferences) => void;
  locked?: Partial<Record<ViewFeature, string>>;
}

export function ViewMenu({ value, onChange, locked = {} }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const optionsList = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expandedCategories, setExpandedCategories] = useState<ViewCategory[]>([]);
  const [collapsedSearchCategories, setCollapsedSearchCategories] = useState<ViewCategory[]>([]);
  const searching = query.trim().length > 0;
  const features = searchViewFeatures(query);
  useEffect(() => {
    if (open && !dialog.current?.open) {
      dialog.current?.showModal();
      searchInput.current?.focus();
    }
  }, [open]);
  useEffect(() => { if (optionsList.current) optionsList.current.scrollTop = 0; }, [query]);
  const changeQuery = (next: string) => { setQuery(next); setCollapsedSearchCategories([]); };
  const toggleCategory = (id: ViewCategory) => {
    const toggle = (current: ViewCategory[]) => current.includes(id) ? current.filter(item => item !== id) : [...current, id];
    if (searching) setCollapsedSearchCategories(toggle);
    else setExpandedCategories(toggle);
  };
  const apply = (next: ViewPreferences) => {
    const safe = { ...next };
    for (const { id } of VIEW_FEATURES) if (locked[id]) safe[id] = value[id];
    onChange(safe);
  };
  return <>
    <button className="view-menu-trigger" type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls="view-options" onClick={() => setOpen(true)}>
      <Settings2 size={15} /> Näkymä
    </button>
    <dialog id="view-options" className="view-menu" ref={dialog} aria-labelledby="view-options-title" onClose={() => { setOpen(false); changeQuery(''); }} onClick={event => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
      <div className="view-menu-content">
        <div className="view-menu-heading"><h2 id="view-options-title">Näkyvät työkalut</h2><button type="button" aria-label="Sulje näkymävalikko" onClick={() => dialog.current?.close()}><X size={18} /></button></div>
        <p>Valitse, mitä tarvitset harjoitteluun. Piilottaminen säilyttää asetukset ja otot.</p>
        <div className="view-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" ref={searchInput} aria-label="Etsi työkaluja" aria-describedby="view-search-hint" placeholder="Etsi nimeä tai kuvausta…" value={query} onChange={event => changeQuery(event.target.value)} />
          {query && <button type="button" aria-label="Tyhjennä haku" onClick={() => { changeQuery(''); searchInput.current?.focus(); }}><X size={15} /></button>}
        </div>
        <span id="view-search-hint" className="sr-only">Haku etsii työkalujen nimistä ja kuvauksista kaikista kategorioista.</span>
        <small className="view-search-status" role="status">{searching ? `${features.length} ${features.length === 1 ? 'hakutulos' : 'hakutulosta'}` : `${VIEW_FEATURES.length} työkalua`}</small>
        <div className="view-options-list" ref={optionsList}>
          {VIEW_CATEGORIES.map(category => {
            const matches = features.filter(feature => feature.category === category.id);
            if (!matches.length) return null;
            const all = VIEW_FEATURES.filter(feature => feature.category === category.id);
            const expanded = searching ? !collapsedSearchCategories.includes(category.id) : expandedCategories.includes(category.id);
            return <section key={category.id} className="view-category" aria-labelledby={`view-category-heading-${category.id}`}>
              <h3 id={`view-category-heading-${category.id}`}><button type="button" className="view-category-toggle" aria-expanded={expanded} aria-controls={`view-category-options-${category.id}`} onClick={() => toggleCategory(category.id)}>
                <ChevronRight size={15} aria-hidden="true" className={expanded ? 'expanded' : ''} />
                <span>{category.label}</span><small>{all.filter(feature => value[feature.id]).length} / {all.length} näkyvissä</small>
              </button></h3>
              <div id={`view-category-options-${category.id}`} className="view-category-options" hidden={!expanded}>
                {matches.map(feature => <label key={feature.id} className="view-option">
                  <input type="checkbox" aria-label={feature.label} aria-describedby={`view-description-${feature.id}`} checked={value[feature.id]} disabled={!!locked[feature.id]} onChange={event => apply({ ...value, [feature.id]: event.target.checked })} />
                  <span><strong>{feature.label}</strong><small id={`view-description-${feature.id}`}>{locked[feature.id] ?? feature.description}</small></span>
                </label>)}
              </div>
            </section>;
          })}
          {!features.length && <p className="view-options-empty">Ei löytynyt työkaluja. Kokeile toista hakusanaa.</p>}
        </div>
        <div className="view-menu-footer"><button type="button" title="Palauta kaikkien työkalujen oletusnäkyvyys hausta riippumatta" onClick={() => apply(DEFAULT_VIEW_PREFERENCES)}>Perusnäkymä</button><button type="button" title="Näytä kaikki sovelluksen työkalut hausta riippumatta" onClick={() => apply(ALL_VIEW_PREFERENCES)}>Näytä kaikki</button></div>
        <small className="view-menu-note">Valinnat muistetaan tällä laitteella.</small>
      </div>
    </dialog>
  </>;
}
