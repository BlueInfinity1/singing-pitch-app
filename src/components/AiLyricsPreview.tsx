import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import { assignLyric, lyricPlacements, orderedNotes } from '../lyrics';
import type { MidiNoteData, MidiTrackData, TrackLyrics } from '../types';
import { LyricsLane } from './LyricsLane';
import { LyricsDisplayControls } from './LyricsDisplayControls';
import type { LyricsDisplayPreferences } from '../lyricsDisplay';
import type { LyricBounds } from '../lyricLayout';
import type { LyricAuditionControls } from '../useLyricAudition';
import { moveLyricsFollowing, type LyricGroupMove } from '../lyricGroupMove';
import { useLyricGroupMove } from '../useLyricGroupMove';
import { LyricGroupMoveControls } from './LyricGroupMoveControls';

const INITIAL_SCALE = 42;

const clockText = (beat: number, bpm: number) => {
  const centiseconds = Math.round(beat * 6000 / bpm);
  return `${Math.floor(centiseconds / 6000)}:${String(Math.floor(centiseconds / 100) % 60).padStart(2, '0')}.${String(centiseconds % 100).padStart(2, '0')}`;
};

export function AiLyricsPreview({ track, noteSources, lyrics, uncertainIds, onChange, audition, bpm, onAudioError, lyricsDisplay, onLyricsDisplayChange }: {
  track: MidiTrackData; lyrics: TrackLyrics; uncertainIds: string[]; onChange: (value: TrackLyrics) => void | boolean;
  audition: LyricAuditionControls; bpm: number; onAudioError: (error: unknown) => void;
  noteSources?: Map<string, MidiTrackData>;
  lyricsDisplay: LyricsDisplayPreferences; onLyricsDisplayChange: (value: LyricsDisplayPreferences) => void;
}) {
  const melodyTrack = useMemo(() => ({ ...track, notes: orderedNotes(track) }), [track]);
  const notes = melodyTrack.notes;
  const [selectedId, setSelectedId] = useState(lyrics.tokens[0]?.id ?? null);
  const [scale, setScale] = useState(INITIAL_SCALE);
  const [follow, setFollow] = useState(true);
  const groupEditing = useLyricGroupMove(track, lyrics, selectedId, noteSources);
  const { enabled: moveFollowing, grid: moveGrid, setStatus: setGroupMove } = groupEditing;
  const [noteChoice, setNoteChoice] = useState<{ notes: MidiNoteData[]; extend: boolean } | null>(null);
  const [lyricBounds, setLyricBounds] = useState<LyricBounds>({ right: 0, bottom: 0 });
  const nearNotes = lyricsDisplay.placement === 'notes';
  const scroll = useRef<HTMLDivElement>(null);
  const roll = useRef<HTMLDivElement>(null);
  const rulerDrag = useRef<{ pointerId: number; clientX: number } | null>(null);
  const rangeDrag = useRef(false);
  const dragFrame = useRef(0);
  const lastRequestedBeat = useRef(-1);
  const zoomCenter = useRef<number | null>(null);
  const placements = useMemo(() => lyricPlacements(lyrics, track), [lyrics, track]);
  const selected = lyrics.tokens.find(token => token.id === selectedId);
  const selectedIndex = lyrics.tokens.findIndex(token => token.id === selectedId);
  const selectedStart = moveGrid.positions.get(selected?.startNoteId ?? '');
  const low = Math.min(...notes.map(note => note.midi)) - 1, high = Math.max(...notes.map(note => note.midi)) + 1;
  const end = notes.reduce((end, note) => Math.max(end, note.startBeat + note.durationBeats), 1);
  const noteTop = nearNotes ? 40 : 83;
  const geometry = useMemo(() => {
    const rects = notes.map(note => ({ id: note.id, left: note.startBeat * scale,
      top: (high - note.midi) / (high - low) * 94, width: Math.max(6, note.durationBeats * scale - 1), height: 7 }));
    return { notes: rects, obstacles: rects, top: noteTop, rowHeight: 94 / (high - low), editing: true };
  }, [notes, scale, high, low, noteTop]);
  const firstBeat = placements[0]?.startBeat ?? notes[0]?.startBeat ?? 0;
  const [initialBeat] = useState(firstBeat);
  const active = audition.source === track;
  const [rememberedBeat, setRememberedBeat] = useState(initialBeat);
  if (active && audition.beat !== rememberedBeat) setRememberedBeat(audition.beat);
  const playhead = active ? audition.beat : rememberedBeat;
  const playing = active && (audition.playing || audition.preparing);
  const { load, scrubTo, endScrub } = audition;
  useEffect(() => {
    load(track, initialBeat);
    if (scroll.current) scroll.current.scrollLeft = Math.max(0, initialBeat - 1) * INITIAL_SCALE;
  }, [load, track, initialBeat]);
  useEffect(() => () => cancelAnimationFrame(dragFrame.current), []);
  useEffect(() => {
    const viewport = scroll.current;
    if (!viewport || !follow || !playing || audition.scrubbing || rulerDrag.current) return;
    const x = playhead * scale;
    if (x < viewport.scrollLeft + 20 || x > viewport.scrollLeft + viewport.clientWidth - 60)
      viewport.scrollLeft = Math.max(0, x - viewport.clientWidth * .25);
  }, [playhead, playing, follow, scale, audition.scrubbing]);
  useLayoutEffect(() => {
    if (zoomCenter.current !== null && scroll.current) scroll.current.scrollLeft = Math.max(0, zoomCenter.current * scale - scroll.current.clientWidth / 2);
    zoomCenter.current = null;
  }, [scale]);
  const selectedPlacement = placements.find(cue => cue.token.id === selectedId);
  const revealBeat = (beat: number) => {
    const viewport = scroll.current;
    if (!viewport) return;
    const x = Math.max(0, Math.min(end, beat)) * scale;
    if (x < viewport.scrollLeft + 20 || x > viewport.scrollLeft + viewport.clientWidth - 60)
      viewport.scrollLeft = Math.max(0, x - viewport.clientWidth * .25);
  };
  const ensureSource = () => { if (!active) load(track, rememberedBeat); };
  const toggle = () => { if (playing) audition.pause(); else { ensureSource(); void audition.play().catch(onAudioError); } };
  const seek = (beat: number) => { ensureSource(); revealBeat(beat); void audition.seek(beat, true).catch(onAudioError); };
  const finishScrub = (cancelled = false) => {
    rulerDrag.current = null; rangeDrag.current = false; cancelAnimationFrame(dragFrame.current);
    void endScrub(cancelled).catch(onAudioError);
  };
  const seekFromPointer = (clientX: number) => {
    if (!roll.current) return;
    const beat = Math.max(0, Math.min(end, (clientX - roll.current.getBoundingClientRect().left) / scale));
    if (Math.abs(beat - lastRequestedBeat.current) < .002) return;
    lastRequestedBeat.current = beat; void scrubTo(beat).catch(onAudioError);
  };
  const panWhileScrubbing = () => {
    const gesture = rulerDrag.current, viewport = scroll.current;
    if (!gesture || !viewport) return;
    const rect = viewport.getBoundingClientRect();
    const speed = gesture.clientX < rect.left + 25 ? -Math.min(18, (rect.left + 25 - gesture.clientX) / 3)
      : gesture.clientX > rect.right - 25 ? Math.min(18, (gesture.clientX - rect.right + 25) / 3) : 0;
    if (speed) { viewport.scrollLeft += speed; seekFromPointer(gesture.clientX); }
    dragFrame.current = requestAnimationFrame(panWhileScrubbing);
  };
  const startRulerScrub = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
    ensureSource(); audition.beginScrub(); lastRequestedBeat.current = -1;
    rulerDrag.current = { pointerId: event.pointerId, clientX: event.clientX };
    seekFromPointer(event.clientX); dragFrame.current = requestAnimationFrame(panWhileScrubbing);
  };
  const transportKeys = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape' && (rulerDrag.current || rangeDrag.current)) {
      event.preventDefault(); event.stopPropagation(); finishScrub(true); return;
    }
    const editing = event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLSelectElement;
    if (event.code === 'Space' && !editing && !(event.target instanceof HTMLButtonElement)) { event.preventDefault(); event.stopPropagation(); toggle(); }
  };
  const seekKeys = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? .05 : .25;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? end : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? playhead - step
      : event.key === 'ArrowRight' || event.key === 'ArrowUp' ? playhead + step : event.key === 'PageDown' ? playhead - 4 : event.key === 'PageUp' ? playhead + 4 : undefined;
    if (target !== undefined) { event.preventDefault(); event.stopPropagation(); seek(target); }
    if (event.code === 'Space') { event.preventDefault(); event.stopPropagation(); toggle(); }
  };
  const select = (id: string) => {
    setSelectedId(id); setNoteChoice(null); setGroupMove(null);
    const beat = placements.find(cue => cue.token.id === id)?.startBeat;
    if (beat !== undefined && scroll.current) scroll.current.scrollLeft = Math.max(0, beat - 1) * scale;
  };
  const sources = useMemo(() => [...new Map([...noteSources?.values() ?? []].map(track => [track.id, track])).values()], [noteSources]);
  const trackCounts = useMemo(() => new Map(sources.map(source => [source.id, lyrics.tokens.filter(token => noteSources?.get(token.startNoteId ?? '')?.id === source.id).length])), [lyrics, noteSources, sources]);
  const currentTokens = new Set(placements.filter(cue => playhead >= cue.startBeat && playhead < cue.endBeat).map(cue => cue.token.id));
  const applyGroupMove = (result: LyricGroupMove) => {
    if (result.problem || result.lyrics === lyrics) { setGroupMove(result); return; }
    const accepted = onChange(result.lyrics); setGroupMove(accepted === false ? null : result);
  };
  const assign = (note: MidiNoteData, extend: boolean) => {
    if (selectedId) {
      if (moveFollowing && !extend && selectedStart) applyGroupMove(moveLyricsFollowing(lyrics, selectedId, moveGrid, note.startBeat, note.id));
      else { onChange(assignLyric(lyrics, selectedId, note.id, extend, track)); setGroupMove(null); }
    }
    setNoteChoice(null);
  };
  return <section className="ai-preview" aria-label="Kohdistuksen esikatselu" onKeyDown={transportKeys}>
    <div className="ai-preview-heading"><strong>{placements.length}/{lyrics.tokens.length} tavua kohdistettu</strong>
      <label>Zoom <input type="range" aria-label="Esikatselun zoom" min="12" max="90" value={scale} onChange={event => {
        if (scroll.current) zoomCenter.current = (scroll.current.scrollLeft + scroll.current.clientWidth / 2) / scale;
        setScale(+event.target.value);
      }} /></label>
      <LyricsDisplayControls value={lyricsDisplay} onChange={onLyricsDisplayChange} readingLine={false} />
    </div>
    <div className="ai-preview-transport" role="group" aria-label="Esikatselun toisto">
      <div className="ai-preview-transport-row">
        <button type="button" className="ai-preview-play" aria-label={playing ? 'Tauota esikatselu' : 'Toista esikatselu'} onClick={toggle} disabled={!notes.length}>{playing ? <Pause size={16} /> : <Play size={16} />}{playing ? 'Tauko' : 'Toista'}</button>
        <button type="button" aria-label="Pysäytä esikatselu ja palaa alkuun" title="Pysäytä ja palaa kohdistuksen alkuun" onClick={() => {
          load(track, initialBeat);
          if (scroll.current) scroll.current.scrollLeft = Math.max(0, initialBeat - 1) * scale;
        }}><RotateCcw size={15} /></button>
        <output className="ai-preview-position" aria-label="Esikatselun sijainti">{clockText(playhead, bpm)} <span>/ {clockText(end, bpm)} · biitti {playhead.toFixed(2)} · {bpm} BPM</span></output>
        <label className="ai-preview-volume"><Volume2 size={14} /><input type="range" aria-label="Esikatselun äänenvoimakkuus" min="0" max="100" value={audition.volume} onChange={event => audition.setVolume(+event.target.value)} /><span>{audition.volume} %</span></label>
      </div>
      <input className="ai-preview-seek" type="range" aria-label="Esikatselun toistokohta" min="0" max={end} step="0.01" value={playhead}
        aria-valuetext={`Biitti ${playhead.toFixed(2)}, ${clockText(playhead, bpm)}`} onKeyDown={seekKeys}
        onPointerDown={event => { if (event.button === 0) { ensureSource(); rangeDrag.current = true; audition.beginScrub(); } }}
        onChange={event => { if (rangeDrag.current) { revealBeat(+event.target.value); void scrubTo(+event.target.value).catch(onAudioError); } else seek(+event.target.value); }}
        onPointerUp={() => { if (rangeDrag.current) finishScrub(); }} onPointerCancel={() => finishScrub(true)} onLostPointerCapture={() => { if (rangeDrag.current) finishScrub(); }} />
      <div className="ai-preview-transport-row"><button type="button" onClick={() => { ensureSource(); const beat = selectedPlacement?.startBeat ?? firstBeat; revealBeat(beat); void audition.play(undefined, beat).catch(onAudioError); }}>Kuuntele valitusta tavusta</button>
        <label className="ai-preview-follow"><input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} /> Seuraa toistoa</label>
        <small>Aikajanaa tai liukusäädintä vetämällä kuuntelet kohtaa. Välilyönti: toisto/tauko. Nuolet: siirry.</small>
      </div>
    </div>
    <LyricGroupMoveControls editor={groupEditing} lyrics={lyrics} selectedId={selectedId} onChange={onChange} />
    <p>Valitse tavu ja klikkaa nuottia. Shift+klikkaus jatkaa tavua. Voit myös vetää tekstiä ja sen reunoja. Keltainen merkitsee AI:n epävarmaa ehdotusta; katkoviiva kohdistamatonta tavua.</p>
    {sources.length > 1 && <div className="ai-track-legend" aria-label="Esikatselun raidat">{sources.map(source => <span key={source.id}><i style={{ background: source.color }} />{source.name} · {trackCounts.get(source.id)} tavua</span>)}</div>}
    <div className="ai-preview-tokens" aria-label="Esikatselun sanat">
      {lyrics.tokens.map((token, index) => <span key={token.id} className={index > 0 && token.line !== lyrics.tokens[index - 1].line ? 'lyric-new-line' : ''}>
        <button type="button" aria-pressed={token.id === selectedId} className={`${uncertainIds.includes(token.id) ? 'uncertain' : ''} ${token.startNoteId ? '' : 'unplaced'} ${moveFollowing && selectedIndex >= 0 && index >= selectedIndex ? 'is-grouped' : ''} ${currentTokens.has(token.id) ? 'is-current' : ''}`}
          title={token.startNoteId ? `${noteSources?.get(token.startNoteId)?.name ?? track.name} · ${uncertainIds.includes(token.id) ? 'Tarkista kohdistus' : 'Kohdistettu'}` : 'Kohdistamatta'} onClick={() => select(token.id)}>{token.text}</button>
      </span>)}
    </div>
    <div className="ai-preview-scroll" ref={scroll}>
      <div className="ai-preview-roll" ref={roll} style={{ width: Math.max(600, end * scale + 24, nearNotes ? lyricBounds.right : 0),
        height: Math.max(196, nearNotes ? lyricBounds.bottom + noteTop : 0) }}>
        <div className="ai-preview-ruler" role="slider" tabIndex={0} aria-label="Esikatselun aikajanan toistokohta" aria-valuemin={0} aria-valuemax={end} aria-valuenow={+playhead.toFixed(2)}
          aria-valuetext={`Biitti ${playhead.toFixed(2)}, ${clockText(playhead, bpm)}`} title="Klikkaa tai vedä kuunnellaksesi tästä kohdasta. Nuolet hienosäätävät; Shift + nuoli: 0,05 biittiä."
          onKeyDown={seekKeys} onPointerDown={startRulerScrub}
          onPointerMove={event => { if (rulerDrag.current) { rulerDrag.current.clientX = event.clientX; seekFromPointer(event.clientX); } }}
          onPointerUp={event => { if (rulerDrag.current) { seekFromPointer(event.clientX); finishScrub(); } if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
          onPointerCancel={() => finishScrub(true)} onLostPointerCapture={() => { if (rulerDrag.current) finishScrub(); }}>
          <i className="ai-preview-playhead-handle" aria-hidden="true" style={{ left: playhead * scale }} />
          {Array.from({ length: Math.ceil(end / Math.max(1, Math.ceil(36 / scale))) }, (_, index) => {
          const beat = index * Math.max(1, Math.ceil(36 / scale));
          return <span key={beat} style={{ left: beat * scale }}>{beat}</span>;
        })}</div>
        <div className={`ai-preview-playhead ${active && audition.scrubbing ? 'is-scrubbing' : ''}`} aria-hidden="true" style={{ left: playhead * scale }} />
        <LyricsLane lyrics={lyrics} track={melodyTrack} pixelsPerBeat={scale} playheadBeat={playhead} editing selectedId={selectedId} onSelect={setSelectedId}
          moveFollowing={moveFollowing} moveGrid={moveGrid} onGroupMove={setGroupMove}
          onSeek={() => {}} onChange={onChange} nearNotes={nearNotes ? geometry : undefined} onBoundsChange={setLyricBounds} />
        {notes.map(note => <button key={note.id} type="button" className={`ai-preview-note ${selectedPlacement && (selected?.startNoteId === selected?.endNoteId ? selected?.startNoteId === note.id
          : note.startBeat >= selectedPlacement.startBeat && note.startBeat < selectedPlacement.endBeat && noteSources?.get(note.id)?.id === noteSources?.get(selected?.startNoteId ?? '')?.id) ? 'selected' : ''}`}
          aria-label={`Nuotti ${note.name} · biitti ${+note.startBeat.toFixed(3)}${noteSources ? ` · ${noteSources.get(note.id)?.name}` : ''}`} title={`${noteSources?.get(note.id)?.name ?? track.name} · ${note.name} · biitti ${+note.startBeat.toFixed(3)}`}
          style={{ left: note.startBeat * scale, top: noteTop + (high - note.midi) / (high - low) * 94, width: Math.max(6, note.durationBeats * scale - 1), background: noteSources?.get(note.id)?.color ?? track.color }}
          onClick={event => {
            const beat = note.startBeat + Math.min(note.durationBeats * .999, Math.max(0, event.clientX - event.currentTarget.getBoundingClientRect().left) / scale);
            const alternatives = notes.filter(candidate => candidate.midi === note.midi && candidate.startBeat <= beat && candidate.startBeat + candidate.durationBeats > beat);
            if (alternatives.length > 1) setNoteChoice({ notes: alternatives, extend: event.shiftKey }); else assign(note, event.shiftKey);
          }} />)}
      </div>
    </div>
    {noteChoice && <div className="ai-note-choice" role="group" aria-label="Valitse päällekkäinen nuotti"><strong>Tässä on {noteChoice.notes.length} nuottia päällekkäin. Valitse raita:</strong>
      {noteChoice.notes.map(note => <button type="button" key={note.id} onClick={() => assign(note, noteChoice.extend)}>{noteSources?.get(note.id)?.name ?? track.name} · {note.name} · biitti {+note.startBeat.toFixed(3)}</button>)}
      <button type="button" onClick={() => setNoteChoice(null)}>Peruuta valinta</button></div>}
    {selected && <div className="ai-row"><span>Valittu: <strong>{selected.text}</strong></span>
      {selected.startNoteId && noteSources && <span>Raita: <strong>{noteSources.get(selected.startNoteId)?.name}</strong></span>}
      <button type="button" disabled={!selected.startNoteId} onClick={() => onChange({ ...lyrics, tokens: lyrics.tokens.map(token => token.id === selectedId ? { ...token, startNoteId: null, endNoteId: null } : token) })}>Irrota nuotista</button>
    </div>}
  </section>;
}
