import { useRef, useState } from 'react';
import { ArrowRight, FileText, Sparkles, X } from 'lucide-react';
import type { MidiTrackData, TrackLyrics } from '../types';
import { lyricPlacements, lyricsText, MAX_LYRIC_TEXT, placeLyricsInSequence, tokenizeLyrics } from '../lyrics';
import { downloadFile } from '../project';
import type { LyricGroupEditing } from '../useLyricGroupMove';
import { LyricGroupMoveControls } from './LyricGroupMoveControls';

interface Props {
  track: MidiTrackData;
  lyrics: TrackLyrics | undefined;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (lyrics: TrackLyrics, label: string) => void | boolean;
  groupEditing?: LyricGroupEditing;
  onFocus: (start: number, end: number) => void;
  onClose: () => void;
  onAiImport?: (text: string, excerpt: boolean) => void;
}

export function LyricsEditor({ track, lyrics, selectedId, onSelect, onChange, onFocus, onClose, onAiImport, groupEditing }: Props) {
  const [importing, setImporting] = useState(!lyrics?.tokens.length);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const selected = lyrics?.tokens.find(token => token.id === selectedId);
  const selectedIndex = lyrics?.tokens.findIndex(token => token.id === selectedId) ?? -1;
  const placed = lyricPlacements(lyrics, track);
  const focusLyrics = () => {
    if (!placed.length) return;
    onFocus(Math.max(0, Math.min(...placed.map(cue => cue.startBeat)) - 1), Math.max(...placed.map(cue => cue.endBeat)) + 1);
  };
  const applyText = () => {
    try {
      const tokens = tokenizeLyrics(draft);
      if (!tokens.length) throw new Error('Liitä tai kirjoita sanoitusteksti ensin.');
      onChange({ trackId: track.id, tokens }, 'Sanoitustekstin lisäys');
      onSelect(tokens[0].id); setImporting(false); setDraft(''); setError('');
    } catch (caught) { setError((caught as Error).message); input.current?.focus(); }
  };
  return <section className="lyrics-editor" aria-label="Sanoitusten muokkaus" onKeyDown={event => {
    if (event.key === 'Escape') { event.stopPropagation(); if (importing) { setImporting(false); setError(''); } else onSelect(null); }
  }}>
    <div className="lyrics-editor-heading">
      <strong>Sanoitukset · {track.name}</strong>
      <span>{placed.length}/{lyrics?.tokens.length ?? 0} kohdistettu{lyrics?.isExcerpt ? ' · lyhyt näyte' : ''}</span>
      <button type="button" onClick={focusLyrics} disabled={!placed.length}>Näytä sanoituskohta</button>
      <button type="button" aria-label="Sulje sanoitusten muokkaus" onClick={onClose}><X size={15} /></button>
    </div>
    <div className="lyrics-editor-body">
      <p className="lyrics-instruction">Valitse sana tai tavu ja klikkaa lauluraidan nuottia. Shift+klikkaus jatkaa tavua nuottiin asti. Aikajanalla voit vetää tekstiä ja sen reunoja.</p>
      <div className="lyrics-text-actions">
        {onAiImport && <button type="button" title="Tavuta tavallinen teksti automaattisesti ja kohdista se lauluraitaan." onClick={() => onAiImport(importing ? draft : lyricsText(lyrics?.tokens ?? []), !importing && !!lyrics?.isExcerpt)}><Sparkles size={13} /> AI-kohdistus</button>}
        <button type="button" onClick={() => { setImporting(value => !value); setDraft(''); setError(''); }}><FileText size={13} /> {lyrics?.tokens.length ? 'Liitä uusi teksti' : 'Lisää teksti'}</button>
        <label className="lyrics-file-button">Tuo TXT<input type="file" accept=".txt,text/plain" aria-label="Tuo sanoitusteksti TXT-tiedostosta" onChange={async event => {
          const file = event.target.files?.[0]; event.target.value = '';
          if (!file) return;
          try {
            if (file.size > MAX_LYRIC_TEXT * 4) throw new Error('Tekstitiedosto on liian suuri.');
            const text = await file.text(); tokenizeLyrics(text);
            setDraft(text); setImporting(true); setError('');
          } catch (caught) { setError((caught as Error).message); }
        }} /></label>
        <button type="button" disabled={!lyrics?.tokens.length} onClick={() => lyrics && downloadFile(new Blob([lyricsText(lyrics.tokens)], { type: 'text/plain;charset=utf-8' }), `${track.name}-sanoitukset.txt`)}>Vie TXT</button>
        {lyrics?.sourceName && <span className="lyrics-source" title={lyrics.sourceUrl}>Lähde: {lyrics.sourceName}</span>}
      </div>
      {importing && <div className="lyrics-import">
        <label htmlFor="lyrics-text">Sanoitusteksti <span>{onAiImport ? 'Voit liittää tavalliset sanat ja tavuttaa ne AI-kohdistuksessa. Käsin tavuttaessa yhdysmerkki erottaa tavut; rivinvaihto säkeet.' : 'Välilyönti erottaa sanat, yhdysmerkki tavut ja rivinvaihto säkeet. Voit liittää tekstin tai tuoda TXT-tiedoston.'}</span></label>
        <textarea id="lyrics-text" ref={input} value={draft} maxLength={MAX_LYRIC_TEXT} aria-invalid={!!error} aria-describedby={error ? 'lyrics-error' : undefined}
          placeholder={'Kirjoita tai liitä sanat tähän.\nEsimerkiksi: au-rin-ko'} onChange={event => { setDraft(event.target.value); setError(''); }} />
        <button type="button" onClick={applyText}>{lyrics?.tokens.length ? 'Korvaa teksti ja kohdistukset' : 'Lisää sanat'}</button>
        <button type="button" onClick={() => { setImporting(false); setError(''); }}>Peruuta</button>
      </div>}
      {error && <p className="lyrics-error" id="lyrics-error" role="alert">{error}</p>}
      {!importing && <>
        {groupEditing && <LyricGroupMoveControls editor={groupEditing} lyrics={lyrics} selectedId={selectedId} onChange={onChange} />}
        <div className="lyrics-token-list" aria-label="Sanoitusten sanat ja tavut">
          {lyrics?.tokens.map((token, index) => <span className={index > 0 && token.line !== lyrics.tokens[index - 1].line ? 'lyric-new-line' : undefined} key={token.id}>
            <button type="button" aria-pressed={token.id === selectedId} className={`${token.startNoteId ? 'is-placed' : ''} ${groupEditing?.enabled && selectedIndex >= 0 && index >= selectedIndex ? 'is-grouped' : ''}`}
              onClick={() => onSelect(token.id)} title={token.startNoteId ? 'Kohdistettu · valitse muokattavaksi' : 'Kohdistamatta · valitse ja klikkaa nuottia'}>{token.text}</button>
          </span>)}
        </div>
        {selected && lyrics && <div className="lyric-edit-row">
          <TokenText key={`${selected.id}-${selected.text}`} text={selected.text} onSave={text => onChange({ ...lyrics, tokens: lyrics.tokens.map(token => token.id === selected.id ? { ...token, text } : token) }, 'Sanoituksen muokkaus')} />
          <button type="button" disabled={!selected.startNoteId} onClick={() => onChange({ ...lyrics, tokens: lyrics.tokens.map(token => token.id === selected.id ? { ...token, startNoteId: null, endNoteId: null } : token) }, 'Sanan kohdistuksen poisto')}>Irrota nuotista</button>
          <button type="button" onClick={() => { onChange({ ...lyrics, tokens: lyrics.tokens.filter(token => token.id !== selected.id) }, 'Sanoituksen sanan poisto'); onSelect(null); }}>Poista sana</button>
          <button type="button" disabled={!selected.startNoteId} title="Aseta valittu ja sen jälkeiset sanat yksi kerrallaan seuraaville nuoteille. Soinnusta käytetään yhtä nuottia. Tarkista tulos."
            onClick={() => selected.startNoteId && onChange(placeLyricsInSequence(lyrics, selected.id, selected.startNoteId, track), 'Sanojen peräkkäinen asettelu')}>Aseta tästä peräkkäin</button>
          <button type="button" aria-label="Valitse seuraava sana" disabled={lyrics.tokens.at(-1)?.id === selected.id} onClick={() => onSelect(lyrics.tokens[lyrics.tokens.findIndex(token => token.id === selected.id) + 1]?.id ?? null)}><ArrowRight size={14} /></button>
        </div>}
      </>}
    </div>
  </section>;
}

function TokenText({ text, onSave }: { text: string; onSave: (text: string) => void }) {
  const [draft, setDraft] = useState(text);
  return <label className="lyric-word-field">Sana / tavu<input aria-label="Valitun sanan tai tavun teksti" value={draft} maxLength={200}
    onChange={event => setDraft(event.target.value)} onBlur={() => { if (draft.trim() && draft.trim() !== text) onSave(draft.trim()); else setDraft(text); }}
    onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur(); }
      if (event.key === 'Escape') { event.stopPropagation(); setDraft(text); }
    }} /></label>;
}
