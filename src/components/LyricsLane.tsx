import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { LyricToken, MidiTrackData, TrackLyrics } from '../types';
import { lyricPlacements, moveLyricRange, orderedNotes } from '../lyrics';
import { layoutLyricsNearNotes, type LyricBounds, type NearLyricsGeometry } from '../lyricLayout';
import { createLyricMoveGrid, moveLyricsFollowing, type LyricGroupMove, type LyricMoveGrid } from '../lyricGroupMove';

interface Props {
  lyrics: TrackLyrics | undefined;
  track: MidiTrackData | undefined;
  pixelsPerBeat: number;
  playheadBeat: number;
  editing: boolean;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onSeek: (beat: number) => void;
  onChange: (lyrics: TrackLyrics, label: string) => void | boolean;
  moveFollowing?: boolean;
  moveGrid?: LyricMoveGrid;
  onGroupMove?: (result: LyricGroupMove | null) => void;
  nearNotes?: NearLyricsGeometry;
  onBoundsChange?: (bounds: LyricBounds) => void;
}

export function LyricsLane({ lyrics, track, pixelsPerBeat, playheadBeat, editing, selectedId, onSelect, onSeek, onChange, nearNotes, onBoundsChange, moveFollowing = false, moveGrid, onGroupMove }: Props) {
  const notes = useMemo(() => track ? orderedNotes(track) : [], [track]);
  const grid = useMemo(() => moveGrid ?? (track ? createLyricMoveGrid(track) : { onsets: [], positions: new Map() }), [moveGrid, track]);
  const drag = useRef<{ token: LyricToken; lyrics: TrackLyrics; following: boolean; mode: 'move' | 'start' | 'end'; x: number; anchor: number; moved: boolean } | null>(null);
  const [preview, setPreview] = useState<TrackLyrics | null>(null);
  const [fontFamily, setFontFamily] = useState('sans-serif');
  const measureText = useMemo(() => {
    const context = document.createElement('canvas').getContext('2d');
    if (context) context.font = '12px ' + fontFamily;
    return (text: string) => context?.measureText(text).width ?? text.length * 8;
  }, [fontFamily]);
  useEffect(() => {
    let active = true;
    void document.fonts.ready.then(() => { if (active) setFontFamily('Manrope'); });
    return () => { active = false; };
  }, []);
  const cancel = () => { if (drag.current) onGroupMove?.(null); drag.current = null; setPreview(null); };
  const [basis, setBasis] = useState({ lyrics, editing, moveFollowing, track });
  if (basis.lyrics !== lyrics || basis.editing !== editing || basis.moveFollowing !== moveFollowing || basis.track !== track) {
    setBasis({ lyrics, editing, moveFollowing, track });
    setPreview(null);
  }
  useLayoutEffect(() => { drag.current = null; }, [lyrics, editing, moveFollowing, track]);
  const placements = useMemo(() => lyricPlacements(preview ?? lyrics, track), [lyrics, preview, track]);
  const grouped = useMemo(() => {
    const index = lyrics?.tokens.findIndex(token => token.id === selectedId) ?? -1;
    return new Set(editing && moveFollowing && index >= 0 ? lyrics?.tokens.slice(index).map(token => token.id) : []);
  }, [lyrics, selectedId, moveFollowing, editing]);
  const layout = useMemo(() => {
    if (!nearNotes) return null;
    return layoutLyricsNearNotes(placements.map(cue => cue.token), nearNotes, measureText);
  }, [placements, nearNotes, measureText]);
  const boxes = useMemo(() => new Map(layout?.boxes.map(box => [box.token.id, box])), [layout]);
  useLayoutEffect(() => { if (layout) onBoundsChange?.(layout.bounds); }, [layout, onBoundsChange]);
  const update = (x: number): { lyrics: TrackLyrics; group?: LyricGroupMove } | null => {
    const gesture = drag.current;
    if (!gesture) return null;
    gesture.moved ||= Math.abs(x - gesture.x) >= 4;
    if (!gesture.moved) return null;
    const beat = gesture.anchor + (x - gesture.x) / pixelsPerBeat;
    if (gesture.following && gesture.mode === 'move') {
      const group = moveLyricsFollowing(gesture.lyrics, gesture.token.id, grid, beat);
      return { lyrics: group.lyrics, group };
    }
    const moved = moveLyricRange(gesture.token, notes, gesture.mode, beat);
    return { lyrics: { ...gesture.lyrics, tokens: gesture.lyrics.tokens.map(token => token.id === moved.id ? moved : token) } };
  };
  const commitGroup = (group: LyricGroupMove) => {
    if (group.problem || group.lyrics === lyrics) { onGroupMove?.(group); return; }
    const accepted = onChange(group.lyrics, 'Sanoitusten loppuosan siirto');
    onGroupMove?.(accepted === false ? null : group);
  };
  const startDrag = (event: PointerEvent<HTMLButtonElement>, token: LyricToken, mode: 'move' | 'start' | 'end') => {
    event.stopPropagation();
    if (!editing || !lyrics || event.button !== 0) return;
    const anchor = notes.find(note => note.id === (mode === 'end' ? token.endNoteId : token.startNoteId))?.startBeat;
    if (anchor === undefined) return;
    onSelect(token.id);
    event.currentTarget.setPointerCapture(event.pointerId);
    onGroupMove?.(null);
    drag.current = { token, lyrics, following: moveFollowing, mode, x: event.clientX, anchor, moved: false };
  };
  const handlers = (token: LyricToken, mode: 'move' | 'start' | 'end') => ({
    onPointerDown: (event: PointerEvent<HTMLButtonElement>) => startDrag(event, token, mode),
    onPointerMove: (event: PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        const next = update(event.clientX); setPreview(next?.lyrics ?? null); if (next?.group) onGroupMove?.(next.group);
      }
    },
    onPointerUp: (event: PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      const next = update(event.clientX);
      if (next?.group) commitGroup(next.group);
      else if (next) onChange(next.lyrics, 'Sanoituksen siirto');
      drag.current = null; setPreview(null);
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onKeyDown: (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (drag.current && (event.key === 'Escape' || ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z'))) {
        event.preventDefault(); event.stopPropagation(); cancel(); return;
      }
      if (event.key === 'Escape') return;
      if (!editing || !lyrics || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      if (moveFollowing && mode === 'move') {
        const onset = grid.positions.get(token.startNoteId ?? '')?.onset;
        if (onset !== undefined) {
          const target = grid.onsets[Math.max(0, Math.min(grid.onsets.length - 1, onset + (event.key === 'ArrowLeft' ? -1 : 1)))];
          commitGroup(moveLyricsFollowing(lyrics, token.id, grid, target.beat));
        }
        return;
      }
      const index = notes.findIndex(note => note.id === (mode === 'end' ? token.endNoteId : token.startNoteId));
      const target = notes[Math.max(0, Math.min(notes.length - 1, index + (event.key === 'ArrowLeft' ? -1 : 1)))];
      if (target) onChange({ ...lyrics, tokens: lyrics.tokens.map(item => item.id === token.id ? moveLyricRange(token, notes, mode, target.startBeat) : item) }, 'Sanoituksen siirto');
    },
  });
  return <div className={`${nearNotes ? 'lyrics-near' : 'lyrics-lane'} ${editing ? 'is-editing' : ''}`}
    style={nearNotes ? { top: nearNotes.top, height: layout?.bounds.bottom } : undefined}
    aria-label={nearNotes ? 'Sanoitukset nuottien alla' : 'Sanoitukset aikajanalla'} onPointerDown={event => event.stopPropagation()} onDoubleClick={event => event.stopPropagation()}>
    {!placements.length && <span className="lyrics-lane-empty">{editing ? 'Valitse sana ja klikkaa lauluraidan nuottia' : 'Sanoituksia ei ole vielä kohdistettu'}</span>}
    {layout && <svg className="lyric-connectors" width="100%" height={layout.bounds.bottom} aria-hidden="true">
      {layout.boxes.filter(box => box.top - box.anchorY > 9).map(box => <line key={box.token.id}
        x1={box.anchorX} x2={box.anchorX} y1={box.anchorY + 2} y2={box.top - 2} />)}
    </svg>}
    {placements.map(({ token, startBeat, endBeat }) => {
      const box = boxes.get(token.id);
      if (nearNotes && !box) return null;
      return <div key={token.id}
      className={`lyric-placement ${selectedId === token.id && editing ? 'is-selected' : ''} ${grouped.has(token.id) ? 'is-grouped' : ''} ${playheadBeat >= startBeat && playheadBeat < endBeat ? 'is-current' : ''}`}
      style={box ? { left: box.left, top: box.top, width: box.width, height: box.height } : { left: startBeat * pixelsPerBeat, width: Math.max(8, (endBeat - startBeat) * pixelsPerBeat - 1) }} data-lyric-id={token.id} data-start-beat={startBeat} data-end-beat={endBeat}>
      <button type="button" className="lyric-chip" title={`${token.text} · ${startBeat.toFixed(2)}–${endBeat.toFixed(2)} biittiä`}
        style={box ? { width: box.textWidth } : undefined}
        aria-label={`Sanoitus ${token.text}`} aria-pressed={editing && selectedId === token.id} {...handlers(token, 'move')}
        onClick={() => { if (editing) onSelect(token.id); else onSeek(startBeat); }}>{token.text}</button>
      {box?.melisma && box.rangeWidth > box.textWidth + 5 && <span className="lyric-extension" aria-hidden="true"
        style={{ left: box.textWidth + 3, width: box.rangeWidth - box.textWidth - 3 }} />}
      {editing && selectedId === token.id && <>
        <button type="button" className="lyric-edge start" aria-label="Siirrä sanoituksen alkua" {...handlers(token, 'start')} />
        <button type="button" className="lyric-edge end" aria-label="Siirrä sanoituksen loppua"
          style={box ? { left: box.rangeWidth - 4, right: 'auto' } : undefined} {...handlers(token, 'end')} />
      </>}
    </div>; })}
  </div>;
}
