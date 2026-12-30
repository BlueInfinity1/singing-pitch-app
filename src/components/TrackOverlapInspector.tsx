import { useEffect, useEffectEvent, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import { fullMidiReviewSource, overlapContext, reviewLocation, reviewTime, type OverlapReviewIssue } from '../overlapReview';
import { midiToNoteName } from '../midi';
import type { SongData } from '../types';
import type { LyricAuditionControls } from '../useLyricAudition';

export function TrackOverlapInspector({ song, bpm, issues, issue, reviewed, onSelect, onReviewed, onBack, hasPreview, audition }: {
  song: SongData; bpm: number; issues: OverlapReviewIssue[]; issue: OverlapReviewIssue; reviewed: Set<string>;
  onSelect: (id: string) => void; onReviewed: (id: string, value: boolean) => void; onBack: () => void; hasPreview: boolean;
  audition: LyricAuditionControls;
}) {
  const [mode, setMode] = useState<'solo' | 'all'>('solo');
  const [bars, setBars] = useState(2);
  const [loop, setLoop] = useState(false);
  const [error, setError] = useState('');
  const back = useRef<HTMLButtonElement>(null);
  const lastIssue = useRef<string | null>(null);
  const latestAudition = useEffectEvent(() => audition);
  const attempt = useRef({ value: 0 });
  const pointer = useRef<number | null>(null);
  const rangeDrag = useRef(false);
  const full = useMemo(() => fullMidiReviewSource(song), [song]);
  const source = mode === 'solo' ? issue.track : full.track;
  const { startBeat, endBeat } = overlapContext(issue.overlap, song.beatsPerMeasure, bars, song.totalBeats);
  const { load, pause, play, setRange } = audition;
  const [review, setReview] = useState({ source, id: issue.id, startBeat, endBeat, loop });
  if (review.source !== source || review.id !== issue.id || review.startBeat !== startBeat || review.endBeat !== endBeat || review.loop !== loop) {
    setReview({ source, id: issue.id, startBeat, endBeat, loop });
    setError('');
  }
  useEffect(() => {
    const sequence = attempt.current;
    back.current?.focus({ preventScroll: true });
    return () => { lastIssue.current = null; sequence.value++; pause(); };
  }, [pause]);
  useEffect(() => {
    const previous = latestAudition();
    const changed = lastIssue.current !== issue.id;
    const resume = changed || previous.playing || previous.preparing;
    const from = changed ? startBeat : Math.max(startBeat, Math.min(endBeat, previous.beat));
    lastIssue.current = issue.id; const id = ++attempt.current.value;
    pointer.current = null; rangeDrag.current = false;
    load(source, from, song.totalBeats);
    // load leaves the player paused, so setting the range is synchronous here.
    void setRange({ startBeat, endBeat, loop });
    if (resume) void play().catch(error => { if (attempt.current.value === id) setError(error instanceof Error ? error.message : 'Kuuntelu ei onnistunut.'); });
  }, [source, issue.id, startBeat, endBeat, loop, song.totalBeats, load, play, setRange]);

  const overlapIds = useMemo(() => new Set(issue.overlap.notes.map(note => note.id)), [issue.overlap]);
  const notes = useMemo(() => {
    const priority = (id: string) => {
      const original = mode === 'solo' ? { track: issue.track, noteId: id } : full.sources.get(id)!;
      return original.track.id !== issue.track.id ? 0 : overlapIds.has(original.noteId) ? 2 : 1;
    };
    return source.notes.filter(note => note.startBeat < endBeat && note.startBeat + note.durationBeats > startBeat)
      .sort((a, b) => priority(a.id) - priority(b.id));
  }, [source, startBeat, endBeat, full.sources, mode, issue.track, overlapIds]);
  const low = Math.min(...notes.map(note => note.midi), 60) - 2;
  const high = Math.max(...notes.map(note => note.midi), 72) + 2;
  const width = 940, left = 42, plotWidth = width - left - 12;
  const row = Math.max(4, Math.min(13, 290 / (high - low + 1))), top = 30, height = top + (high - low + 1) * row + 18;
  const x = (beat: number) => left + (Math.max(startBeat, Math.min(endBeat, beat)) - startBeat) / (endBeat - startBeat) * plotWidth;
  const y = (midi: number) => top + (high - midi) * row;
  const beat = audition.source === source ? audition.beat : startBeat;
  const playing = audition.source === source && (audition.playing || audition.preparing);
  const index = issues.findIndex(item => item.id === issue.id);
  const checked = issues.filter(item => reviewed.has(item.id)).length;
  const audioError = (error: unknown) => setError(error instanceof Error ? error.message : 'Kuuntelu ei onnistunut.');
  const toggle = () => { if (playing) pause(); else void play().catch(audioError); };
  const finishScrub = (cancelled = false) => { pointer.current = null; rangeDrag.current = false; void audition.endScrub(cancelled).catch(audioError); };
  const scrubPointer = (event: PointerEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const value = startBeat + ((event.clientX - rect.left) / rect.width * width - left) / plotWidth * (endBeat - startBeat);
    void audition.scrubTo(value).catch(audioError);
  };
  const seekKeys = (event: KeyboardEvent<SVGSVGElement>) => {
    const step = event.shiftKey ? .05 : .25;
    const value = event.key === 'Home' ? startBeat : event.key === 'End' ? endBeat
      : ['ArrowLeft', 'ArrowDown'].includes(event.key) ? beat - step : ['ArrowRight', 'ArrowUp'].includes(event.key) ? beat + step : undefined;
    if (value !== undefined) { event.preventDefault(); event.stopPropagation(); void audition.seek(value, true).catch(audioError); }
    if (event.code === 'Space') { event.preventDefault(); event.stopPropagation(); toggle(); }
  };
  const tickStep = Math.max(1, Math.ceil((endBeat - startBeat) / 28));
  const ticks = Array.from({ length: Math.ceil((endBeat - startBeat) / tickStep) + 1 }, (_, i) => Math.ceil(startBeat / tickStep) * tickStep + i * tickStep).filter(value => value <= endBeat);

  return <section className="overlap-inspector" aria-label="Päällekkäisen kohdan kuuntelu" onKeyDown={event => {
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (pointer.current !== null || rangeDrag.current) finishScrub(true); else onBack();
    }
    if ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())) event.stopPropagation();
  }}>
    <div className="overlap-review-heading"><button ref={back} type="button" onClick={onBack}><ArrowLeft size={16} />{hasPreview ? 'Takaisin kohdistukseen' : 'Takaisin tuontiin'}</button>
      <span>{checked}/{issues.length} tarkistettu</span></div>
    <h3>Kuuntele alkuperäistä raitaa</h3>
    <div className="overlap-review-navigation">
      <button type="button" aria-label="Kuuntele edellinen ongelmakohta" disabled={index === 0} onClick={() => onSelect(issues[index - 1].id)}><ChevronLeft size={17} /></button>
      <label>Ongelmakohdat<select value={issue.id} onChange={event => onSelect(event.target.value)}>{issues.map((item, i) => <option key={item.id} value={item.id}>
        {reviewed.has(item.id) ? '✓ ' : ''}{i + 1}/{issues.length} · {item.track.name} · {reviewLocation(item.overlap.startBeat, song.beatsPerMeasure)}
      </option>)}</select></label>
      <button type="button" aria-label="Kuuntele seuraava ongelmakohta" disabled={index === issues.length - 1} onClick={() => onSelect(issues[index + 1].id)}><ChevronRight size={17} /></button>
      <label className="overlap-review-check"><input type="checkbox" checked={reviewed.has(issue.id)} onChange={event => onReviewed(issue.id, event.target.checked)} />Tarkistettu</label>
    </div>
    <p className="overlap-review-location"><strong>{issue.track.name} · {reviewLocation(issue.overlap.startBeat, song.beatsPerMeasure)}</strong><br />
      {reviewTime(issue.overlap.startBeat, bpm)}–{reviewTime(issue.overlap.endBeat, bpm)} · biitit {+issue.overlap.startBeat.toFixed(3)}–{+issue.overlap.endBeat.toFixed(3)} · {issue.overlap.notes.length} päällekkäisyyteen osallistuvaa nuottia
    </p>
    <div className="overlap-review-options">
      <div className="overlap-review-mode" role="group" aria-label="Kuunneltavat raidat">
        <button type="button" aria-pressed={mode === 'solo'} onClick={() => setMode('solo')}>Raita yksin</button>
        <button type="button" aria-pressed={mode === 'all'} onClick={() => setMode('all')}>Koko MIDI</button>
      </div>
      <label>Ympäröivä melodia<select value={bars} onChange={event => setBars(+event.target.value)}>{[1, 2, 4].map(count => <option key={count} value={count}>{count} {count === 1 ? 'tahti' : 'tahtia'} molemmin puolin</option>)}</select></label>
    </div>
    <div className="ai-preview-transport">
      <div className="ai-preview-transport-row"><button type="button" className="ai-preview-play" aria-label={playing ? 'Tauko ongelmakohdan kuunteluun' : 'Toista ongelmakohta'} onClick={toggle}>{playing ? <Pause size={16} /> : <Play size={16} />}{playing ? 'Tauko' : 'Toista'}</button>
        <button type="button" aria-label="Palaa kuuntelualueen alkuun" onClick={audition.stop}><RotateCcw size={16} /></button>
        <output className="ai-preview-position" aria-label="Ongelmakohdan kuuntelukohta">{reviewTime(beat, bpm)} <span>· biitti {beat.toFixed(2)}</span></output>
        <label className="overlap-review-check"><input type="checkbox" checked={loop} onChange={event => setLoop(event.target.checked)} />Toista alue jatkuvasti</label>
        <label className="ai-preview-volume"><Volume2 size={15} /><input type="range" min={0} max={100} value={audition.volume} aria-label="Ongelmakohdan kuunteluvoimakkuus" onChange={event => audition.setVolume(+event.target.value)} /><span>{audition.volume} %</span></label>
      </div>
      <input className="ai-preview-seek" type="range" min={startBeat} max={endBeat} step={.01} value={beat} aria-label="Siirry ongelmakohdan kuuntelussa"
        onPointerDown={() => { rangeDrag.current = true; audition.beginScrub(); }}
        onChange={event => { void (rangeDrag.current ? audition.scrubTo(+event.target.value) : audition.seek(+event.target.value, true)).catch(audioError); }}
        onPointerUp={() => finishScrub()} onPointerCancel={() => finishScrub(true)} onLostPointerCapture={() => { if (rangeDrag.current) finishScrub(); }} />
      <small><strong>{issue.track.name} · ongelmakohta {reviewTime(issue.overlap.startBeat, bpm)}</strong> · Kuuntelualue {reviewTime(startBeat, bpm)}–{reviewTime(endBeat, bpm)} · {bpm} BPM.</small>
    </div>
    <div className="overlap-song-overview" role="img" aria-label={`Kuuntelualue biitit ${+startBeat.toFixed(2)}–${+endBeat.toFixed(2)}, koko kappale ${song.totalBeats} biittiä`}>
      <span className="overlap-context-window" style={{ left: `${startBeat / song.totalBeats * 100}%`, width: `${(endBeat - startBeat) / song.totalBeats * 100}%` }} />
      <span className="overlap-song-marker" style={{ left: `${issue.overlap.startBeat / song.totalBeats * 100}%`, width: `${Math.max(.3, (issue.overlap.endBeat - issue.overlap.startBeat) / song.totalBeats * 100)}%` }} />
    </div>
    <div className="overlap-overview-labels"><span>Kappaleen alku</span><span>{reviewTime(song.totalBeats, bpm)}</span></div>
    <svg className="overlap-context-roll" viewBox={`0 0 ${width} ${height}`} role="slider" aria-label="Ongelmakohdan aikajana, vedä kuunnellaksesi" tabIndex={0}
      aria-valuemin={startBeat} aria-valuemax={endBeat} aria-valuenow={+beat.toFixed(2)} aria-valuetext={`${reviewLocation(beat, song.beatsPerMeasure)}, ${reviewTime(beat, bpm)}`}
      onKeyDown={seekKeys} onPointerDown={event => {
        if (event.button !== 0) return;
        event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId); pointer.current = event.pointerId;
        audition.beginScrub(); scrubPointer(event);
      }} onPointerMove={event => { if (pointer.current === event.pointerId) scrubPointer(event); }}
      onPointerUp={event => { if (pointer.current === event.pointerId) { scrubPointer(event); finishScrub(); } }}
      onPointerCancel={() => finishScrub(true)} onLostPointerCapture={() => { if (pointer.current !== null) finishScrub(true); }}>
      {Array.from({ length: high - low + 1 }, (_, i) => high - i).map(midi => <g key={midi}>
        <rect x={left} y={y(midi)} width={plotWidth} height={row} fill={[1, 3, 6, 8, 10].includes(midi % 12) ? '#101923' : '#182630'} />
        {midi % 12 === 0 && <><text x={5} y={y(midi) + row - 1}>{midiToNoteName(midi)}</text><line x1={left} x2={width - 12} y1={y(midi) + row} y2={y(midi) + row} stroke="#40535f" /></>}
      </g>)}
      {ticks.map(value => <g key={value}><line x1={x(value)} x2={x(value)} y1={top} y2={height - 18} stroke={value % song.beatsPerMeasure === 0 ? '#455b66' : '#263b46'} />
        <text x={x(value) + 3} y={18}>{+value.toFixed(1)}</text></g>)}
      <rect className="overlap-problem-span" x={x(issue.overlap.startBeat)} y={top} width={Math.max(2, x(issue.overlap.endBeat) - x(issue.overlap.startBeat))} height={height - top - 18} fill="#ff84662b" />
      {notes.map(note => {
        const original = mode === 'solo' ? { track: issue.track, noteId: note.id } : full.sources.get(note.id)!;
        const problem = original.track.id === issue.track.id && overlapIds.has(original.noteId);
        return <rect key={note.id} className={problem ? 'overlap-context-note problem' : 'overlap-context-note'} data-track-id={original.track.id} data-note-id={original.noteId}
          x={x(note.startBeat)} y={y(note.midi) + 1} width={Math.max(2, x(note.startBeat + note.durationBeats) - x(note.startBeat) - 1)} height={Math.max(3, row - 2)} rx={2}
          fill={original.track.color} opacity={original.track.id === issue.track.id ? 1 : .55} stroke={problem ? '#ffad94' : 'none'} strokeWidth={problem ? 2 : 0}>
          <title>{original.track.name} · {note.name} · biitti {+note.startBeat.toFixed(3)}{problem ? ' · päällekkäisyys' : ''}</title>
        </rect>;
      })}
      <line className="overlap-review-playhead" x1={x(beat)} x2={x(beat)} y1={1} y2={height - 12} stroke="#fff0da" strokeWidth={2} />
      <path d={`M ${x(beat) - 5} 0 h 10 v 7 l -5 5 l -5 -5 z`} fill="#fff0da" />
    </svg>
    <small className="overlap-review-legend">Oranssi alue ja reunus näyttävät päällekkäisyyden. Muut nuotit näyttävät melodian ennen kohtaa ja sen jälkeen. Klikkaa tai vedä aikajanaa kuunnellaksesi. Nuolilla siirryt ¼ biittiä, Shift+nuolella tarkemmin. Välilyönti aikajanalla toistaa tai pysäyttää.</small>
    {error && <p className="lyrics-error ai-error" role="alert">{error}</p>}
    <p>Kuuntelu ja Tarkistettu-merkintä eivät muuta nuotteja tai sanoituksia. Kohdistuksen omat korjaukset ja kumoamishistoria säilyvät palatessa.</p>
  </section>;
}
