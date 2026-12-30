import { ArrowLeft, ArrowRight } from 'lucide-react';
import { moveLyricsFollowing } from '../lyricGroupMove';
import type { LyricGroupEditing } from '../useLyricGroupMove';
import type { TrackLyrics } from '../types';

export function LyricGroupMoveControls({ editor, lyrics, selectedId, onChange }: {
  editor: LyricGroupEditing; lyrics: TrackLyrics | undefined; selectedId: string | null;
  onChange: (lyrics: TrackLyrics, label: string) => void | boolean;
}) {
  const { enabled, setEnabled, grid, status, setStatus } = editor;
  const selectedIndex = lyrics?.tokens.findIndex(token => token.id === selectedId) ?? -1;
  const selected = lyrics?.tokens[selectedIndex];
  const start = grid.positions.get(selected?.startNoteId ?? ''), end = grid.positions.get(selected?.endNoteId ?? '');
  const count = selectedIndex < 0 ? 0 : lyrics?.tokens.slice(selectedIndex).filter(token => token.startNoteId && token.endNoteId).length;
  const nudge = (direction: -1 | 1) => {
    const target = start && grid.onsets[start.onset + direction];
    if (!lyrics || !selectedId || !target) return;
    const result = moveLyricsFollowing(lyrics, selectedId, grid, target.beat);
    if (result.problem || result.lyrics === lyrics) { setStatus(result); return; }
    const accepted = onChange(result.lyrics, 'Sanoitusten loppuosan siirto');
    setStatus(accepted === false ? null : result);
  };
  return <div className={`lyric-group-controls ${enabled ? 'is-active' : ''}`} role="group" aria-label="Tavujen yhteissiirto">
    <label><input type="checkbox" checked={enabled} onChange={event => setEnabled(event.target.checked)} /> Siirrä myös seuraavat tavut</label>
    {enabled && <>
      <span>{count} kohdistettua tavua mukana</span>
      <button type="button" aria-label="Siirrä tavuja yksi nuotti vasemmalle" disabled={!start || start.onset === 0} onClick={() => nudge(-1)}><ArrowLeft size={14} /> Nuotti</button>
      <button type="button" aria-label="Siirrä tavuja yksi nuotti oikealle" disabled={!start || !end || end.onset >= grid.onsets.length - 1} onClick={() => nudge(1)}>Nuotti <ArrowRight size={14} /></button>
      <small>Valitse tavu ja vedä sen tekstiä tai klikkaa uutta aloitusnuottia. Kaikki seuraavat tavut siirtyvät nuottiaskelittain. Nuoteille mahtumattomat tavut jäävät kohdistamatta.</small>
      <p className={`lyric-group-status ${status?.problem || status?.unplaced ? 'needs-attention' : ''}`} role="status">
        {status?.problem ?? (status && status.moved > 0 ? `Siirto ${status.steps > 0 ? '+' : ''}${status.steps} ${Math.abs(status.steps) === 1 ? 'nuotti' : 'nuottia'} · ${status.moved} tavua${status.unplaced ? ` · ${status.unplaced} jäi kohdistamatta` : ''}${status.changedTracks ? ` · ${status.changedTracks} vaihtoi raitaa` : ''}`
          : !start ? 'Valitse kohdistettu tavu, josta siirto alkaa.' : 'Vedä tavun tekstistä tai käytä nuolipainikkeita. Ctrl+Z kumoaa koko siirron.')}
      </p>
    </>}
  </div>;
}
