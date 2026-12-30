import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { Eraser, Minus, Plus, Maximize2, TextCursorInput, X } from 'lucide-react';
import type { MidiTrackData, NoteFeedback, TrackLyrics, VocalPitchSample } from '../types';
import { assignLyric, lyricPlacements } from '../lyrics';
import { LyricsLane } from './LyricsLane';
import { moveLyricsFollowing } from '../lyricGroupMove';
import type { LyricGroupEditing } from '../useLyricGroupMove';
import { LyricsDisplayControls } from './LyricsDisplayControls';
import type { LyricsDisplayPreferences } from '../lyricsDisplay';
import { NEAR_LYRIC_FOOTER, type LyricBounds } from '../lyricLayout';
import { midiToNoteName } from '../midi';
import { dragLoop, type LoopDragMode, type LoopRange } from '../practice';
import { fitLoopViewport, measurePitchViewport, resizePitchViewport, resolvePitchViewport } from '../pianoViewport';

interface PianoRollProps {
  tracks: MidiTrackData[];
  lyrics?: TrackLyrics;
  lyricsDisplay: LyricsDisplayPreferences;
  onLyricsDisplayChange: (value: LyricsDisplayPreferences) => void;
  onLyricsChange: (lyrics: TrackLyrics, label: string) => void | boolean;
  lyricGroupEditing?: LyricGroupEditing;
  lyricsEditing: boolean;
  selectedLyricId: string | null;
  onLyricSelect: (id: string | null) => void;
  onLyricsToggle: () => void;
  voiceTrackId: string;
  playheadBeat: number;
  totalBeats: number;
  loopStart: number;
  loopEnd: number;
  loopPreview?: LoopRange | null;
  focusRange?: LoopRange | null;
  loopRevision?: number;
  loopEnabled: boolean;
  snapToBeats: boolean;
  transpose: number;
  beatsPerMeasure: number;
  zoom: number;
  vocalSamples: VocalPitchSample[];
  comparisonSamples: VocalPitchSample[];
  traceLabel: string;
  traceShiftSemitones?: number;
  inspectedNote: { trackId: string; noteId: string; focus?: boolean } | null;
  noteFeedback: NoteFeedback[];
  feedbackTrackId?: string;
  onNoteInspect: (trackId: string, noteId: string) => void;
  onNoteLocate: (trackId: string, noteId: string) => void;
  vocalShiftSemitones: number;
  showViewTools?: boolean;
  showNoteInspector?: boolean;
  clearOnPlay: boolean;
  followPlayhead: boolean;
  hiddenTrackIds: string[];
  onZoomChange: (zoom: number) => void;
  onSeek: (beat: number) => void;
  onLoopSelection: (startBeat: number, endBeat: number) => void;
  hasLoopSelection: boolean;
  onLoopClear: () => void;
  onLoopPreview?: (range: LoopRange | null) => void;
  onClearVocalSamples: () => void;
  onClearOnPlayChange: (enabled: boolean) => void;
  onFollowPlayheadChange: (enabled: boolean) => void;
}

const BASE_ROW_HEIGHT = 12;

interface LoopGesture {
  mode: LoopDragMode;
  anchor: number;
  clientX: number;
  initial: LoopRange;
  moved: boolean;
  note?: { trackId: string; noteId: string };
}

const noteFromTarget = (target: EventTarget | null) => {
  const element = target instanceof Element ? target.closest<HTMLElement>('.midi-note') : null;
  const { trackId, noteId } = element?.dataset ?? {};
  return trackId && noteId ? { trackId, noteId } : undefined;
};

export function PianoRoll({
  tracks,
  lyrics,
  lyricsDisplay,
  onLyricsDisplayChange,
  onLyricsChange,
  lyricGroupEditing,
  lyricsEditing,
  selectedLyricId,
  onLyricSelect: setSelectedLyricId,
  onLyricsToggle,
  voiceTrackId,
  playheadBeat,
  totalBeats,
  loopStart,
  loopEnd,
  loopPreview,
  focusRange,
  loopRevision = 0,
  loopEnabled,
  snapToBeats,
  transpose,
  beatsPerMeasure,
  zoom,
  vocalSamples,
  comparisonSamples,
  traceLabel,
  traceShiftSemitones,
  inspectedNote,
  noteFeedback,
  feedbackTrackId,
  onNoteInspect,
  onNoteLocate,
  vocalShiftSemitones,
  showViewTools = true,
  showNoteInspector = true,
  clearOnPlay,
  followPlayhead,
  hiddenTrackIds,
  onZoomChange,
  onSeek,
  onLoopSelection,
  hasLoopSelection,
  onLoopClear,
  onLoopPreview,
  onClearVocalSamples,
  onClearOnPlayChange,
  onFollowPlayheadChange,
}: PianoRollProps) {
  const lyricTrack = tracks.find(track => track.id === voiceTrackId);
  const placements = useMemo(() => lyricPlacements(lyrics, lyricTrack), [lyrics, lyricTrack]);
  const currentLyric = placements.find(cue => playheadBeat >= cue.startBeat && playheadBeat < cue.endBeat);
  const selectedLyric = lyricsEditing ? placements.find(cue => cue.token.id === selectedLyricId) : undefined;
  const shownLine = currentLyric?.token.line ?? placements.find(cue => cue.startBeat >= playheadBeat)?.token.line;
  const showLyrics = !!lyrics?.tokens.length || lyricsEditing;
  const showNearLyrics = showLyrics && lyricsDisplay.placement === 'notes' && !hiddenTrackIds.includes(voiceTrackId);
  const showLyricsLane = showLyrics && lyricsDisplay.placement === 'lane';
  const RULER_HEIGHT = showLyricsLane ? 94 : 52;
  const [lyricBounds, setLyricBounds] = useState<LyricBounds>({ right: 0, bottom: 0 });
  const assignSelectedLyric = (noteId: string, extend: boolean) => {
    if (!lyrics || !lyricTrack || !selectedLyricId) return;
    const selected = lyrics.tokens.find(token => token.id === selectedLyricId);
    const target = lyricGroupEditing?.grid.positions.get(noteId);
    if (lyricGroupEditing?.enabled && !extend && selected?.startNoteId && target) {
      const result = moveLyricsFollowing(lyrics, selectedLyricId, lyricGroupEditing.grid, target.note.startBeat, noteId);
      if (result.problem || result.lyrics === lyrics) { lyricGroupEditing.setStatus(result); return; }
      const accepted = onLyricsChange(result.lyrics, 'Sanoitusten loppuosan siirto');
      lyricGroupEditing.setStatus(accepted === false ? null : result);
    } else { onLyricsChange(assignLyric(lyrics, selectedLyricId, noteId, extend, lyricTrack), 'Sanan kohdistus'); lyricGroupEditing?.setStatus(null); }
  };
  const scrollRef = useRef<HTMLDivElement>(null);
  const overviewRef = useRef<HTMLDivElement>(null);
  const verticalNavigatorRef = useRef<HTMLDivElement>(null);
  const horizontalResizeRef = useRef<{
    edge: 'start' | 'end';
    anchorBeat: number;
    initialStart: number;
    initialEnd: number;
  } | null>(null);
  const verticalResizeRef = useRef<{
    edge: 'start' | 'end';
    anchorRatio: number;
    initialStart: number;
    initialEnd: number;
    trackTop: number;
    trackHeight: number;
  } | null>(null);
  const gestureRef = useRef<LoopGesture | null>(null);
  const pendingViewport = useRef<{ zoom: number; left: number } | null>(null);
  const manualNavigationUntil = useRef(0);
  const lastFollowPosition = useRef({ beat: playheadBeat, enabled: followPlayhead });
  const lastFocusedNote = useRef(inspectedNote);
  const lastFocusedRange = useRef<LoopRange | null>(null);
  const [dragSelection, setDragSelection] = useState<LoopRange | null>(null);
  const [viewport, setViewport] = useState({ start: 0, end: totalBeats });
  const [verticalViewport, setVerticalViewport] = useState({ start: 0, end: 1 });
  const [verticalScrollTop, setVerticalScrollTop] = useState(0);
  const [verticalZoom, setVerticalZoom] = useState(1);
  const [verticalDragEdge, setVerticalDragEdge] = useState<'start' | 'end' | null>(null);
  const [viewportSize, setViewportSize] = useState({ width: 0, height: 0 });
  const autoFitHorizontal = useRef(totalBeats <= 32);
  const pendingVertical = useRef<number | null>(null);
  const visibleTracks = useMemo(
    () => tracks.filter((track) => !hiddenTrackIds.includes(track.id)),
    [hiddenTrackIds, tracks],
  );
  const pitchRange = useMemo(() => {
    let lowest = 127;
    let highest = 0;
    visibleTracks.forEach((track) => track.notes.forEach((note) => {
      const pitch = Math.min(127, Math.max(0, note.midi + transpose));
      lowest = Math.min(lowest, pitch);
      highest = Math.max(highest, pitch);
    }));
    if (highest < lowest) { lowest = 60; highest = 72; }
    const min = Math.max(0, lowest - 3);
    const max = Math.min(127, highest + 3);
    return { min, max };
  }, [transpose, visibleTracks]);

  const pixelsPerBeat = 42 * zoom;
  const pitchRowCount = pitchRange.max - pitchRange.min + 1;
  const lyricFooter = showNearLyrics ? NEAR_LYRIC_FOOTER : 0;
  const fittedRowHeight = viewportSize.height > RULER_HEIGHT ? Math.max(24, viewportSize.height - RULER_HEIGHT - lyricFooter) / pitchRowCount : BASE_ROW_HEIGHT;
  const rowHeight = fittedRowHeight * verticalZoom;
  const width = Math.max(viewportSize.width, totalBeats * pixelsPerBeat, showNearLyrics ? lyricBounds.right : 0);
  const fittedHeight = pitchRowCount * fittedRowHeight + lyricFooter;
  const height = Math.max(fittedHeight * verticalZoom, showNearLyrics ? lyricBounds.bottom : 0);
  const nearLyricsGeometry = useMemo(() => {
    const obstacles = visibleTracks.flatMap(track => track.notes.map(note => ({ id: note.id, trackId: track.id,
      left: note.startBeat * pixelsPerBeat + 1, width: Math.max(4, note.durationBeats * pixelsPerBeat - 2),
      top: (pitchRange.max - Math.min(127, Math.max(0, note.midi + transpose))) * rowHeight + 1,
      height: Math.max(3, rowHeight - 2) })));
    return { notes: obstacles.filter(note => note.trackId === voiceTrackId), obstacles, top: RULER_HEIGHT, rowHeight, editing: lyricsEditing };
  }, [visibleTracks, voiceTrackId, pixelsPerBeat, pitchRange.max, transpose, rowHeight, RULER_HEIGHT, lyricsEditing]);
  const fittedZoom = Math.max(0.0001, viewportSize.width / (42 * totalBeats));
  const minimumZoom = Math.min(0.45, fittedZoom);
  const maximumZoom = Math.max(4, fittedZoom);
  const changeZoom = (value: number) => { autoFitHorizontal.current = false; onZoomChange(Math.min(maximumZoom, Math.max(minimumZoom, value))); };
  const fitScore = () => {
    autoFitHorizontal.current = true;
    pendingVertical.current = 0;
    setVerticalZoom(1);
    onZoomChange(fittedZoom);
    if (scrollRef.current) { scrollRef.current.scrollLeft = 0; scrollRef.current.scrollTop = 0; }
  };
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const resize = () => {
      if (!scroll.clientWidth || !scroll.clientHeight) return;
      setViewportSize(previous => previous.width === scroll.clientWidth && previous.height === scroll.clientHeight ? previous : { width: scroll.clientWidth, height: scroll.clientHeight });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(scroll); resize();
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (autoFitHorizontal.current && viewportSize.width) onZoomChange(fittedZoom);
  }, [fittedZoom, onZoomChange, viewportSize.width]);
  useLayoutEffect(() => {
    if (pendingVertical.current !== null && scrollRef.current) { scrollRef.current.scrollTop = pendingVertical.current; pendingVertical.current = null; }
  }, [verticalZoom, fittedRowHeight]);
  const measures = Math.ceil(totalBeats / beatsPerMeasure);
  const selectionStart = dragSelection?.start ?? loopPreview?.start ?? loopStart;
  const selectionEnd = dragSelection?.end ?? loopPreview?.end ?? loopEnd;
  const showLoopSelection = hasLoopSelection || !!dragSelection || !!loopPreview;
  const [dragRevision, setDragRevision] = useState(loopRevision);
  if (dragRevision !== loopRevision) {
    setDragRevision(loopRevision);
    setDragSelection(null);
  }
  useLayoutEffect(() => { gestureRef.current = null; }, [loopRevision]);
  const voicedSampleCount = vocalSamples.filter((sample) => sample.midi !== null).length;
  const displayedTraceShift = traceShiftSemitones ?? vocalShiftSemitones;
  const tracePaths = useMemo(() => [vocalSamples, comparisonSamples].map((traceSamples) => {
    let path = '';
    let drawing = false;
    let previous: VocalPitchSample | undefined;

    traceSamples.forEach((sample) => {
      const displayedMidi = sample.midi === null ? null : sample.midi + vocalShiftSemitones;
      if (displayedMidi === null || displayedMidi < pitchRange.min || displayedMidi > pitchRange.max) {
        drawing = false;
        previous = sample;
        return;
      }
      const x = sample.beat * pixelsPerBeat;
      const y = (pitchRange.max - displayedMidi) * rowHeight + rowHeight / 2;
      const startsNewSegment = !drawing
        || !previous
        || sample.capturedAt - previous.capturedAt > 180
        || sample.beat < previous.beat - 0.08
        || Math.abs(sample.beat - previous.beat) > 1;
      path += `${startsNewSegment ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)} `;
      drawing = true;
      previous = sample;
    });

    return path.trim();
  }), [comparisonSamples, pixelsPerBeat, pitchRange.max, pitchRange.min, rowHeight, vocalShiftSemitones, vocalSamples]);
  const [vocalTracePath, comparisonTracePath] = tracePaths;
  const feedbackByNote = useMemo(() => new Map(noteFeedback.map((note) => [note.noteId, note])), [noteFeedback]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const pending = pendingViewport.current;
    if (!scroll || !pending) return;
    if (pending.zoom === zoom) scroll.scrollLeft = pending.left;
    pendingViewport.current = null;
  }, [zoom]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!focusRange || lastFocusedRange.current === focusRange || !scroll || !viewportSize.width) return;
    lastFocusedRange.current = focusRange;
    autoFitHorizontal.current = false;
    gestureRef.current = null;
    horizontalResizeRef.current = null;
    setDragSelection(null);
    // A recalled region stays visible even when automatic playback following is on.
    lastFollowPosition.current = { beat: focusRange.start, enabled: followPlayhead };
    manualNavigationUntil.current = performance.now() + 1500;
    const next = fitLoopViewport(focusRange, totalBeats, viewportSize.width, minimumZoom, maximumZoom);
    if (next.zoom === zoom) { pendingViewport.current = null; scroll.scrollLeft = next.left; }
    else { pendingViewport.current = next; onZoomChange(next.zoom); }
  }, [focusRange, followPlayhead, maximumZoom, minimumZoom, onZoomChange, totalBeats, viewportSize.width, zoom]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const handleWheel = (event: WheelEvent) => {
      // React's delegated wheel listener is passive: preventDefault there also
      // allowed native vertical scrolling, making a horizontal zoom jump.
      event.preventDefault();
      autoFitHorizontal.current = false;
      manualNavigationUntil.current = performance.now() + 1500;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroll.clientHeight : 1;
      const x = event.deltaX * unit;
      const y = event.deltaY * unit;
      const pending = pendingViewport.current;
      const currentZoom = pending?.zoom ?? zoom;
      const currentLeft = pending?.left ?? scroll.scrollLeft;
      const constrainLeft = (left: number, nextZoom: number) => Math.max(0,
        Math.min(Math.max(scroll.clientWidth, totalBeats * 42 * nextZoom) - scroll.clientWidth, left));
      if (event.shiftKey || Math.abs(x) > Math.abs(y)) {
        const left = constrainLeft(currentLeft + (Math.abs(x) > Math.abs(y) ? x : y), currentZoom);
        if (pending) pending.left = left;
        else scroll.scrollLeft = left;
        return;
      }
      const nextZoom = Math.min(maximumZoom, Math.max(minimumZoom, currentZoom * Math.exp(-y * 0.0018)));
      if (nextZoom === currentZoom) return;
      const pointerX = Math.min(scroll.clientWidth, Math.max(0, event.clientX - scroll.getBoundingClientRect().left));
      const beatAtPointer = (currentLeft + pointerX) / (42 * currentZoom);
      const left = constrainLeft(beatAtPointer * 42 * nextZoom - pointerX, nextZoom);
      // Accumulate rapid events before React commits; apply the position only
      // once the surface has its new width, before the browser paints it.
      if (nextZoom === zoom) {
        pendingViewport.current = null;
        scroll.scrollLeft = left;
      } else pendingViewport.current = { zoom: nextZoom, left };
      onZoomChange(nextZoom);
    };
    scroll.addEventListener('wheel', handleWheel, { passive: false });
    return () => scroll.removeEventListener('wheel', handleWheel);
  }, [maximumZoom, minimumZoom, onZoomChange, totalBeats, zoom]);

  useEffect(() => {
    if (!inspectedNote || inspectedNote.focus === false) { lastFocusedNote.current = inspectedNote; return; }
    if (lastFocusedNote.current === inspectedNote) return;
    lastFocusedNote.current = inspectedNote;
    const note = tracks.find((track) => track.id === inspectedNote.trackId)?.notes.find((note) => note.id === inspectedNote.noteId);
    const scroll = scrollRef.current;
    if (!note || !scroll) return;
    autoFitHorizontal.current = false;
    const nextZoom = Math.max(2, zoom);
    onZoomChange(nextZoom);
    const frame = requestAnimationFrame(() => {
      scroll.scrollLeft = Math.max(0, note.startBeat * 42 * nextZoom - scroll.clientWidth * 0.25);
      scroll.scrollTop = Math.max(0, (pitchRange.max - note.midi - transpose) * rowHeight - scroll.clientHeight / 2);
    });
    return () => cancelAnimationFrame(frame);
  }, [inspectedNote, onZoomChange, pitchRange.max, rowHeight, tracks, transpose, zoom]);

  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    if (!scroll) return undefined;
    const updateViewport = () => {
      setViewport({
        start: Math.max(0, scroll.scrollLeft / pixelsPerBeat),
        end: Math.min(totalBeats, (scroll.scrollLeft + scroll.clientWidth) / pixelsPerBeat),
      });
      setVerticalViewport(measurePitchViewport(scroll.scrollTop, scroll.clientHeight - RULER_HEIGHT, height));
      setVerticalScrollTop(scroll.scrollTop);
    };
    const observer = new ResizeObserver(updateViewport);
    scroll.addEventListener('scroll', updateViewport);
    observer.observe(scroll);
    updateViewport();
    return () => {
      scroll.removeEventListener('scroll', updateViewport);
      observer.disconnect();
    };
  }, [RULER_HEIGHT, height, pixelsPerBeat, totalBeats]);

  useEffect(() => {
    const previous = lastFollowPosition.current;
    lastFollowPosition.current = { beat: playheadBeat, enabled: followPlayhead };
    if (!followPlayhead || gestureRef.current || horizontalResizeRef.current) return;
    if (previous.enabled && (previous.beat === playheadBeat || performance.now() < manualNavigationUntil.current)) return;
    const scroll = scrollRef.current;
    if (!scroll) return;
    const playheadX = playheadBeat * pixelsPerBeat;
    const leftEdge = scroll.scrollLeft;
    const rightFollowEdge = leftEdge + scroll.clientWidth * 0.72;
    const leftFollowEdge = leftEdge + scroll.clientWidth * 0.12;
    if (playheadX > rightFollowEdge) scroll.scrollLeft = playheadX - scroll.clientWidth * 0.72;
    else if (playheadX < leftFollowEdge) scroll.scrollLeft = Math.max(0, playheadX - scroll.clientWidth * 0.18);
  }, [followPlayhead, pixelsPerBeat, playheadBeat]);

  const beatFromSurfaceEvent = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const beat = (event.clientX - rect.left) / pixelsPerBeat;
    return Math.min(totalBeats, Math.max(0, beat));
  };

  const beatFromOverviewEvent = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return Math.min(totalBeats, Math.max(0, ((event.clientX - rect.left) / rect.width) * totalBeats));
  };

  const beginSelection = (event: PointerEvent<HTMLDivElement>, beat: number) => {
    if (event.button !== 0) return;
    const targetNote = noteFromTarget(event.target);
    if (lyricsEditing && selectedLyricId && targetNote?.trackId === voiceTrackId) {
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      assignSelectedLyric(targetNote.noteId, event.shiftKey);
      return;
    }
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    gestureRef.current = { mode: 'create', anchor: beat, clientX: event.clientX, initial: { start: loopStart, end: loopEnd }, moved: false, note: noteFromTarget(event.target) };
  };

  const previewSelection = (clientX: number, beat: number) => {
    const gesture = gestureRef.current;
    if (!gesture) return null;
    gesture.moved ||= Math.abs(clientX - gesture.clientX) >= 4;
    if (!gesture.moved) return null;
    const current = gesture.mode === 'start' || gesture.mode === 'end'
      ? gesture.initial[gesture.mode] + beat - gesture.anchor : beat;
    return dragLoop(gesture.mode, gesture.initial, gesture.anchor, current, totalBeats, snapToBeats);
  };

  const moveSelection = (event: PointerEvent<HTMLDivElement>, beat: number) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const range = previewSelection(event.clientX, beat);
    if (range) { setDragSelection(range); onLoopPreview?.(range); }
  };

  const cancelSelection = () => {
    gestureRef.current = null;
    setDragSelection(null);
    onLoopPreview?.(null);
  };

  const handleEscape = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    if (horizontalResizeRef.current || verticalResizeRef.current) return;
    if (lyricsEditing && selectedLyricId && !gestureRef.current) { event.stopPropagation(); setSelectedLyricId(null); return; }
    if (!gestureRef.current && !showLoopSelection) return;
    event.preventDefault();
    event.stopPropagation();
    if (gestureRef.current) cancelSelection();
    else {
      // Boundary buttons disappear on clear; keep keyboard focus on the timeline.
      if (event.target instanceof Element && event.target.closest('.loop-edge-handle, .loop-move-handle, .loop-boundary')) {
        scrollRef.current?.querySelector<HTMLElement>('.piano-surface')?.focus({ preventScroll: true });
      }
      onLoopClear();
    }
  };

  const finishSelection = (event: PointerEvent<HTMLDivElement>, beat: number) => {
    const gesture = gestureRef.current;
    if (!gesture || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const range = previewSelection(event.clientX, beat);
    if (range) onLoopSelection(range.start, range.end);
    else if (gesture.mode === 'create') {
      if (gesture.note) onNoteLocate(gesture.note.trackId, gesture.note.noteId);
      else onSeek(beat);
    }
    cancelSelection();
    event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const beginLoopEdit = (event: PointerEvent<HTMLButtonElement>, mode: LoopDragMode) => {
    event.stopPropagation();
    if (event.button !== 0) return;
    const surface = event.currentTarget.closest<HTMLElement>('.piano-surface');
    if (!surface) return;
    surface.setPointerCapture(event.pointerId);
    gestureRef.current = {
      mode, anchor: (event.clientX - surface.getBoundingClientRect().left) / pixelsPerBeat,
      clientX: event.clientX, initial: { start: loopStart, end: loopEnd }, moved: false,
    };
  };

  const beginBoundaryEdit = (event: PointerEvent<HTMLButtonElement>) => {
    const edge = event.currentTarget.dataset.edge;
    if (edge === 'start' || edge === 'end') beginLoopEdit(event, edge);
  };

  const nudgeLoop = (event: React.KeyboardEvent<HTMLButtonElement>, mode: LoopDragMode) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? beatsPerMeasure : snapToBeats ? 1 : 0.25;
    const delta = (event.key === 'ArrowLeft' ? -1 : 1) * step;
    const anchor = mode === 'end' ? loopEnd : loopStart;
    const range = dragLoop(mode, { start: loopStart, end: loopEnd }, anchor, anchor + delta, totalBeats, snapToBeats);
    onLoopSelection(range.start, range.end);
  };

  const beatFromOverviewClient = (clientX: number) => {
    const rect = overviewRef.current?.getBoundingClientRect();
    if (!rect) return 0;
    return Math.min(totalBeats, Math.max(0, ((clientX - rect.left) / rect.width) * totalBeats));
  };

  const applyHorizontalViewport = (start: number, end: number) => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const visibleBeats = Math.max(0.25, end - start);
    const nextZoom = Math.min(maximumZoom, Math.max(minimumZoom, scroll.clientWidth / (42 * visibleBeats)));
    manualNavigationUntil.current = performance.now() + 1500;
    onZoomChange(nextZoom);
    requestAnimationFrame(() => {
      scroll.scrollLeft = start * 42 * nextZoom;
    });
  };

  const beginHorizontalResize = (event: PointerEvent<HTMLButtonElement>, edge: 'start' | 'end') => {
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    autoFitHorizontal.current = false;
    horizontalResizeRef.current = {
      edge,
      anchorBeat: beatFromOverviewClient(event.clientX),
      initialStart: viewport.start,
      initialEnd: viewport.end,
    };
  };

  const moveHorizontalResize = (event: PointerEvent<HTMLButtonElement>) => {
    const resize = horizontalResizeRef.current;
    const scroll = scrollRef.current;
    if (!resize || !scroll || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.stopPropagation();
    const delta = beatFromOverviewClient(event.clientX) - resize.anchorBeat;
    const minimumBeats = Math.min(totalBeats, Math.max(0.5, scroll.clientWidth / (42 * maximumZoom)));
    if (resize.edge === 'start') {
      const start = Math.max(0, Math.min(resize.initialEnd - minimumBeats, resize.initialStart + delta));
      applyHorizontalViewport(start, resize.initialEnd);
    } else {
      const end = Math.min(totalBeats, Math.max(resize.initialStart + minimumBeats, resize.initialEnd + delta));
      applyHorizontalViewport(resize.initialStart, end);
    }
  };

  const endHorizontalResize = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    horizontalResizeRef.current = null;
  };

  const applyVerticalViewport = (start: number, end: number) => {
    const scroll = scrollRef.current;
    if (!scroll) return;
    const { zoom: nextZoom, scrollTop } = resolvePitchViewport({ start, end }, fittedHeight);
    pendingVertical.current = scrollTop;
    if (nextZoom === verticalZoom) { scroll.scrollTop = pendingVertical.current; pendingVertical.current = null; }
    // A rapid reversal must also replace any zoom still queued by React.
    setVerticalZoom(nextZoom);
  };

  const beginVerticalResize = (event: PointerEvent<HTMLButtonElement>, edge: 'start' | 'end') => {
    event.stopPropagation();
    if (event.button !== 0) return;
    event.preventDefault();
    const navigator = verticalNavigatorRef.current;
    const scroll = scrollRef.current;
    if (!navigator || !scroll || !navigator.clientHeight) return;
    const trackTop = navigator.getBoundingClientRect().top + navigator.clientTop;
    const trackHeight = navigator.clientHeight;
    const initial = measurePitchViewport(scroll.scrollTop, scroll.clientHeight - RULER_HEIGHT, height);
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    setVerticalDragEdge(edge);
    verticalResizeRef.current = {
      edge,
      anchorRatio: (event.clientY - trackTop) / trackHeight,
      initialStart: initial.start,
      initialEnd: initial.end,
      trackTop,
      trackHeight,
    };
  };

  const moveVerticalResize = (event: PointerEvent<HTMLButtonElement>) => {
    const resize = verticalResizeRef.current;
    if (!resize || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.stopPropagation();
    const delta = (event.clientY - resize.trackTop) / resize.trackHeight - resize.anchorRatio;
    const range = resizePitchViewport({ start: resize.initialStart, end: resize.initialEnd }, resize.edge, delta);
    applyVerticalViewport(range.start, range.end);
  };

  const endVerticalResize = (event: PointerEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    verticalResizeRef.current = null;
    setVerticalDragEdge(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const readingLine = lyricsDisplay.readingLine && !!lyrics?.tokens.length && <div
    className={`lyrics-reading ${lyricsDisplay.readingLinePosition === 'below' ? 'is-below' : ''}`} aria-label="Nykyinen sanoitusrivi">
    <span className="lyrics-reading-label">{lyrics.isExcerpt ? 'SANOITUSNÄYTE' : 'SANOITUS'}</span>
    <span>{shownLine === undefined ? placements.length ? 'Sanoitusjakso päättyi' : 'Kohdista sanat nuotteihin Sanoitukset-painikkeesta' : lyrics.tokens.filter(token => token.line === shownLine).map((token, index, line) =>
      <span key={token.id} className={currentLyric?.token.id === token.id ? 'is-current' : undefined}>{index === 0 || line[index - 1].text.endsWith('-') ? '' : ' '}{token.text.endsWith('-') ? token.text.slice(0, -1) : token.text}</span>)}</span>
  </div>;

  return (
    <section className="roll-card" aria-label="Sävelnäkymä" onKeyDown={handleEscape}>
      <div className="roll-heading">
        <div>
          <span className="eyebrow">SÄVELNÄKYMÄ</span>
          <h2>Harjoitusraita</h2>
        </div>
        <div className="roll-tools">
          <button type="button" className="clear-trace lyrics-toggle" aria-expanded={lyricsEditing} onClick={onLyricsToggle}
            title="Lisää sanoja, kohdista ne lauluraidan nuotteihin ja muokkaa ajoitusta"><TextCursorInput size={14} /> Sanoitukset</button>
          {showLyrics && <LyricsDisplayControls value={lyricsDisplay} onChange={onLyricsDisplayChange} />}
          <button type="button" className="clear-trace clear-loop" onClick={onLoopClear}
            disabled={!showLoopSelection} aria-keyshortcuts="Escape"
            title="Tyhjennä loopin rajaus ja lopeta looppaus. Esc sävelnäkymässä; Ctrl+Z palauttaa.">
            <X size={13} aria-hidden="true" /> Tyhjennä valinta <kbd aria-hidden="true">Esc</kbd>
          </button>
          <span className={`trace-legend ${voicedSampleCount > 0 ? 'has-trace' : ''}`}>
            <i /> {traceLabel}{displayedTraceShift === 0 ? '' : ` ${displayedTraceShift > 0 ? '+' : ''}${displayedTraceShift} puolisäv.`}
          </span>
          {showViewTools && <>
          <button type="button" className="clear-trace" onClick={onClearVocalSamples} disabled={voicedSampleCount === 0}>
            <Eraser size={13} /> Tyhjennä
          </button>
          <label className="clear-on-play" title="Tyhjennä laulun sävelviiva Play-painikkeesta ja aina loopin alkaessa uudelleen">
            <input
              type="checkbox"
              checked={clearOnPlay}
              onChange={(event) => onClearOnPlayChange(event.target.checked)}
            />
            <span />
            <em>Tyhjennä toistolla</em>
          </label>
          <label className="clear-on-play" title="Vieritä näkymää toiston mukana. Rullauksen jälkeen seuranta jatkuu 1,5 sekunnin kuluttua.">
            <input
              type="checkbox"
              checked={followPlayhead}
              onChange={(event) => onFollowPlayheadChange(event.target.checked)}
            />
            <span />
            <em>Seuraa osoitinta</em>
          </label>
          </>}
          <button type="button" className="clear-trace" onClick={fitScore} title="Sovita koko kappale sävelnäkymään"><Maximize2 size={13} /> Sovita</button>
          <div className="zoom-controls" aria-label="Näkymän zoomaus">
            <button type="button" onClick={() => changeZoom(zoom / 1.2)} aria-label="Loitonna">
              <Minus size={15} />
            </button>
            <span>{Math.round(zoom * 100)} %</span>
            <button type="button" onClick={() => changeZoom(zoom * 1.2)} aria-label="Lähennä">
              <Plus size={15} />
            </button>
          </div>
          {showNoteInspector && <button type="button" className="clear-trace" onClick={() => {
            const track = tracks.find((track) => track.id === voiceTrackId);
            const note = track?.notes.find((note) => note.startBeat + note.durationBeats > playheadBeat) ?? track?.notes[0];
            if (track && note) onNoteInspect(track.id, note.id);
          }} title="Tutki lauluraidan nykyistä tai seuraavaa nuottia. Voit myös kaksoisklikata nuottia.">Tutki nuottia</button>}
        </div>
      </div>

      {lyricsDisplay.readingLinePosition === 'above' && readingLine}

      <div className="piano-frame">
        <div className="pitch-axis" aria-hidden="true">
          <div className="pitch-axis-header" style={{ height: RULER_HEIGHT }}><span className="timeline-unit">Biitit</span></div>
          <div
            className="pitch-axis-content"
            style={{ height: height + RULER_HEIGHT, transform: `translateY(${-verticalScrollTop}px)` }}
          >
            <div className="axis-spacer" style={{ height: RULER_HEIGHT }} />
            {Array.from({ length: pitchRange.max - pitchRange.min + 1 }, (_, index) => {
              const midi = pitchRange.max - index;
              return (
                <div className={`pitch-label ${midi % 12 === 0 ? 'is-c' : ''}`} style={{ height: rowHeight }} key={midi}>
                  {midi % 12 === 0 ? midiToNoteName(midi) : ''}
                </div>
              );
            })}
          </div>
        </div>

        <div className="piano-scroll" ref={scrollRef} title="Rulla ylös: lähennä · Rulla alas: loitonna · Shift + rulla: siirrä aikajanaa">
          <div
            className={`piano-surface ${dragSelection ? 'is-painting' : ''}`}
            style={{ width, height: height + RULER_HEIGHT }}
            onPointerDown={(event) => beginSelection(event, beatFromSurfaceEvent(event))}
            onDoubleClick={(event) => {
              if (lyricsEditing) return;
              // Pointer capture retargets the double click to the surface; hit-test the rendered note.
              const note = noteFromTarget(document.elementFromPoint(event.clientX, event.clientY));
              if (note) onNoteInspect(note.trackId, note.noteId);
            }}
            onPointerMove={(event) => moveSelection(event, beatFromSurfaceEvent(event))}
            onPointerUp={(event) => finishSelection(event, beatFromSurfaceEvent(event))}
            onPointerCancel={cancelSelection}
            onLostPointerCapture={cancelSelection}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                onSeek(Math.max(0, Math.min(totalBeats, playheadBeat + (event.key === 'ArrowLeft' ? -1 : 1))));
              }
            }}
            role="group"
            aria-label="Sävelnäkymän aikajana"
            tabIndex={0}
          >
            <div className="timeline-header" style={{ height: RULER_HEIGHT }} onDoubleClick={event => event.stopPropagation()}>
              <div className="measure-ruler" style={{ height: 28 }} role="group" aria-label="Aikajana biitteinä" title="Biitit lasketaan kappaleen alusta (0), kuten harjoitusalueen kentissä.">
                {Array.from({ length: measures }, (_, measure) => (
                  <span
                    className="measure-number"
                    key={measure}
                    style={{ left: measure * beatsPerMeasure * pixelsPerBeat }}
                    title={`Biitti ${measure * beatsPerMeasure} · tahti ${measure + 1}`}
                  >
                    {measure * beatsPerMeasure}
                  </span>
                ))}
              </div>
              <div className="ruler-playhead" style={{ left: playheadBeat * pixelsPerBeat }} aria-hidden="true" />
              <div className={`loop-lane ${loopEnabled ? '' : 'disabled'}`}>
                {showLoopSelection ? <>
                <button type="button" className="loop-move-handle"
                  style={{ left: selectionStart * pixelsPerBeat, width: (selectionEnd - selectionStart) * pixelsPerBeat }}
                  onPointerDown={(event) => beginLoopEdit(event, 'move')}
                  onKeyDown={(event) => nudgeLoop(event, 'move')}
                  aria-label="Siirrä harjoituslooppia" title="Vedä siirtääksesi koko looppia. Nuolinäppäimet hienosäätävät.">
                  {(selectionEnd - selectionStart) * pixelsPerBeat > 100 ? '↔ LOOPPI' : '↔'}
                </button>
                <button type="button" className="loop-edge-handle start"
                  style={{ left: selectionStart * pixelsPerBeat, transform: selectionStart * pixelsPerBeat < 18 ? 'none' : undefined }}
                  onPointerDown={(event) => beginLoopEdit(event, 'start')}
                  onKeyDown={(event) => nudgeLoop(event, 'start')}
                  aria-label="Siirrä loopin alkua" title="A · Vedä alkua tai käytä nuolinäppäimiä">A</button>
                <button type="button" className="loop-edge-handle end"
                  style={{ left: selectionEnd * pixelsPerBeat, transform: selectionEnd * pixelsPerBeat > width - 18 ? 'translateX(-100%)' : undefined }}
                  onPointerDown={(event) => beginLoopEdit(event, 'end')}
                  onKeyDown={(event) => nudgeLoop(event, 'end')}
                  aria-label="Siirrä loopin loppua" title="B · Vedä loppua tai käytä nuolinäppäimiä">B</button>
                </> : <span className="loop-empty-hint">Ei valintaa · Vedä uusi alue</span>}
              </div>
              {showLyricsLane && <LyricsLane lyrics={lyrics} track={lyricTrack} pixelsPerBeat={pixelsPerBeat} playheadBeat={playheadBeat}
                moveFollowing={lyricGroupEditing?.enabled} moveGrid={lyricGroupEditing?.grid} onGroupMove={lyricGroupEditing?.setStatus}
                editing={lyricsEditing} selectedId={selectedLyricId} onSelect={setSelectedLyricId} onSeek={onSeek} onChange={onLyricsChange} />}
            </div>
            <div
              className="note-grid"
              style={{
                top: RULER_HEIGHT,
                height,
                backgroundSize: `${pixelsPerBeat}px ${rowHeight}px, ${pixelsPerBeat * beatsPerMeasure}px 100%`,
              }}
            />

            {loopEnabled && <div className="outside-loop before" style={{ left: 0, width: selectionStart * pixelsPerBeat, top: RULER_HEIGHT, height }} />}
            {loopEnabled &&
            <div
              className="outside-loop after"
              style={{ left: selectionEnd * pixelsPerBeat, width: (totalBeats - selectionEnd) * pixelsPerBeat, top: RULER_HEIGHT, height }}
            />}
            {showLoopSelection && <div
              className="loop-bracket"
              style={{ left: selectionStart * pixelsPerBeat, width: (selectionEnd - selectionStart) * pixelsPerBeat, top: RULER_HEIGHT, height, opacity: loopEnabled ? 1 : 0.3 }}
            />}
            {showLoopSelection && (['start', 'end'] as const).map(edge => {
              const position = (edge === 'start' ? selectionStart : selectionEnd) * pixelsPerBeat;
              return <button type="button" key={edge} className={`loop-boundary ${edge}`} tabIndex={-1}
                style={{ left: Math.max(0, Math.min(width - 16, position - 8)), top: RULER_HEIGHT, height }}
                aria-label={edge === 'start' ? 'Vedä loopin A-rajaa' : 'Vedä loopin B-rajaa'}
                title={edge === 'start' ? 'A · Vedä loopin alkua' : 'B · Vedä loopin loppua'}
                onDoubleClick={event => event.stopPropagation()} data-edge={edge} onPointerDown={beginBoundaryEdit} />;
            })}
            {dragSelection && (
              <div
                className="painted-loop-preview"
                style={{ left: selectionStart * pixelsPerBeat, width: (selectionEnd - selectionStart) * pixelsPerBeat, top: RULER_HEIGHT, height }}
              />
            )}

            {visibleTracks.flatMap((track) =>
              track.notes.map((note) => {
                const pitch = Math.min(127, Math.max(0, note.midi + transpose));
                const top = RULER_HEIGHT + (pitchRange.max - pitch) * rowHeight + 1;
                const isVoice = track.id === voiceTrackId;
                const noteWidth = Math.max(4, note.durationBeats * pixelsPerBeat - 2);
                const feedback = track.id === feedbackTrackId ? feedbackByNote.get(note.id) : undefined;
                const feedbackClass = !feedback ? '' : feedback.coverage < 20 ? 'feedback-missing' : feedback.pitchOk ? 'feedback-good' : 'feedback-poor';
                return (
                  <div
                    className={`midi-note ${isVoice ? 'voice-note' : ''} ${track.isMuted ? 'muted-note' : ''} ${feedbackClass} ${inspectedNote?.trackId === track.id && inspectedNote.noteId === note.id ? 'inspected' : ''} ${isVoice && selectedLyric && note.startBeat >= selectedLyric.startBeat && note.startBeat < selectedLyric.endBeat ? 'lyric-linked-note' : ''}`}
                    key={`${track.id}-${note.id}`}
                    data-track-id={track.id} data-note-id={note.id}
                    role={lyricsEditing && isVoice ? 'button' : undefined} tabIndex={lyricsEditing && isVoice ? 0 : undefined}
                    aria-label={lyricsEditing && isVoice ? `Kohdista nuottiin ${midiToNoteName(pitch)}, biitti ${Number(note.startBeat.toFixed(3))}` : undefined}
                    onKeyDown={event => {
                      if (lyricsEditing && isVoice && selectedLyricId && (event.key === 'Enter' || event.key === ' ')) {
                        event.preventDefault(); event.stopPropagation(); assignSelectedLyric(note.id, event.shiftKey);
                      }
                    }}
                    title={`${track.name}: ${midiToNoteName(pitch)} · Klikkaa paikantaaksesi raidan. Kaksoisklikkaa tarkastellaksesi nuottia.`}
                    style={{
                      left: note.startBeat * pixelsPerBeat + 1,
                      top,
                      width: noteWidth,
                      height: Math.max(3, rowHeight - 2),
                      backgroundColor: track.color,
                      borderColor: track.color,
                    }}
                  >
                    {noteWidth > 42 ? midiToNoteName(pitch) : ''}
                  </div>
                );
              }),
            )}

            {showNearLyrics && <LyricsLane lyrics={lyrics} track={lyricTrack} pixelsPerBeat={pixelsPerBeat} playheadBeat={playheadBeat}
              moveFollowing={lyricGroupEditing?.enabled} moveGrid={lyricGroupEditing?.grid} onGroupMove={lyricGroupEditing?.setStatus}
              editing={lyricsEditing} selectedId={selectedLyricId} onSelect={setSelectedLyricId} onSeek={onSeek} onChange={onLyricsChange}
              nearNotes={nearLyricsGeometry} onBoundsChange={setLyricBounds} />}

            {vocalTracePath && (
              <svg
                className="vocal-trace"
                style={{ left: 0, top: RULER_HEIGHT, width, height }}
                viewBox={`0 0 ${width} ${height}`}
                preserveAspectRatio="none"
                aria-label="Lauletun sävelkorkeuden viiva"
              >
                <path className="vocal-trace-glow" d={vocalTracePath} />
                <path className="vocal-trace-line" d={vocalTracePath} />
              </svg>
            )}

            {comparisonTracePath && <svg className="vocal-trace comparison-trace" style={{ left: 0, top: RULER_HEIGHT, width, height }} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-label="Vertailuoton sävelviiva"><path d={comparisonTracePath} /></svg>}

            <div className="playhead" style={{ left: playheadBeat * pixelsPerBeat }} aria-hidden="true">
              <span />
            </div>
          </div>
        </div>
        <div className="vertical-navigator" ref={verticalNavigatorRef} aria-label="Pystyzoomaus">
          <div
            className="vertical-viewport-range"
            style={{
              top: `${verticalViewport.start * 100}%`,
              height: `${Math.max(3, (verticalViewport.end - verticalViewport.start) * 100)}%`,
            }}
          />
          <button
            type="button"
            className={`vertical-zoom-handle start ${verticalDragEdge === 'start' ? 'is-dragging' : ''}`}
            style={{ top: `${verticalViewport.start * 100}%` }}
            onPointerDown={(event) => beginVerticalResize(event, 'start')}
            onPointerMove={moveVerticalResize}
            onPointerUp={endVerticalResize}
            onPointerCancel={endVerticalResize}
            onLostPointerCapture={endVerticalResize}
            aria-label="Zoomaa pystysuunnassa yläreunasta"
          />
          <button
            type="button"
            className={`vertical-zoom-handle end ${verticalDragEdge === 'end' ? 'is-dragging' : ''}`}
            style={{ top: `${verticalViewport.end * 100}%` }}
            onPointerDown={(event) => beginVerticalResize(event, 'end')}
            onPointerMove={moveVerticalResize}
            onPointerUp={endVerticalResize}
            onPointerCancel={endVerticalResize}
            onLostPointerCapture={endVerticalResize}
            aria-label="Zoomaa pystysuunnassa alareunasta"
          />
        </div>
      </div>

      {lyricsDisplay.readingLinePosition === 'below' && readingLine}

      <div className="overview-row">
        <div className="overview-label">KOKO<br />KAPPALE</div>
        <div
          className="song-overview"
          ref={overviewRef}
          onPointerDown={(event) => beginSelection(event, beatFromOverviewEvent(event))}
          onPointerMove={(event) => moveSelection(event, beatFromOverviewEvent(event))}
          onPointerUp={(event) => finishSelection(event, beatFromOverviewEvent(event))}
          onPointerCancel={cancelSelection}
          onLostPointerCapture={cancelSelection}
          tabIndex={0}
          title="Vedä valitaksesi loopin"
        >
          <svg viewBox="0 0 1000 46" preserveAspectRatio="none" aria-label="Koko kappaleen pienoiskuva">
            <rect className="overview-background" x="0" y="0" width="1000" height="46" />
            {tracks.filter((track) => !hiddenTrackIds.includes(track.id)).flatMap((track) => track.notes.map((note) => {
              const pitch = Math.min(127, Math.max(0, note.midi + transpose));
              const noteX = (note.startBeat / totalBeats) * 1000;
              const noteWidth = Math.max(0.7, (note.durationBeats / totalBeats) * 1000);
              const noteY = 4 + ((pitchRange.max - pitch) / Math.max(1, pitchRange.max - pitchRange.min)) * 36;
              return (
                <rect
                  className={track.isMuted ? 'overview-note muted' : 'overview-note'}
                  key={`overview-${track.id}-${note.id}`}
                  x={noteX}
                  y={noteY}
                  width={noteWidth}
                  height="2.2"
                  fill={track.color}
                />
              );
            }))}
            {showLoopSelection && <rect
              className={`overview-loop ${loopEnabled ? '' : 'disabled'}`}
              x={(selectionStart / totalBeats) * 1000}
              y="0"
              width={Math.max(1, ((selectionEnd - selectionStart) / totalBeats) * 1000)}
              height="46"
            />}
            <rect
              className="overview-viewport"
              x={(viewport.start / totalBeats) * 1000}
              y="1"
              width={Math.max(2, ((viewport.end - viewport.start) / totalBeats) * 1000)}
              height="44"
            />
            <line
              className="overview-playhead"
              x1={(playheadBeat / totalBeats) * 1000}
              x2={(playheadBeat / totalBeats) * 1000}
              y1="0"
              y2="46"
            />
          </svg>
          <button
            type="button"
            className="horizontal-zoom-handle start"
            style={{ left: `${(viewport.start / totalBeats) * 100}%` }}
            onPointerDown={(event) => beginHorizontalResize(event, 'start')}
            onPointerMove={moveHorizontalResize}
            onPointerUp={endHorizontalResize}
            onPointerCancel={endHorizontalResize}
            aria-label="Zoomaa aikajanan vasemmasta reunasta"
          />
          <button
            type="button"
            className="horizontal-zoom-handle end"
            style={{ left: `${(viewport.end / totalBeats) * 100}%` }}
            onPointerDown={(event) => beginHorizontalResize(event, 'end')}
            onPointerMove={moveHorizontalResize}
            onPointerUp={endHorizontalResize}
            onPointerCancel={endHorizontalResize}
            aria-label="Zoomaa aikajanan oikeasta reunasta"
          />
          <span className="overview-help">Vedä: looppi · Esc: tyhjennä valinta · Rulla ↑/↓: zoom · Shift+rulla: siirrä</span>
        </div>
      </div>
    </section>
  );
}
