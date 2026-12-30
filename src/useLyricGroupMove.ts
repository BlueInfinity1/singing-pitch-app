import { useMemo, useState } from 'react';
import { createLyricMoveGrid, type LyricGroupMove, type LyricMoveGrid } from './lyricGroupMove';
import type { MidiTrackData, TrackLyrics } from './types';

export function useLyricGroupMove(track: MidiTrackData | undefined, lyrics: TrackLyrics | undefined, selectedId: string | null, sources?: ReadonlyMap<string, MidiTrackData>) {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState<LyricGroupMove | null>(null);
  const grid = useMemo<LyricMoveGrid>(() => track ? createLyricMoveGrid(track, sources) : { onsets: [], positions: new Map() }, [track, sources]);
  const [previous, setPrevious] = useState({ trackId: track?.id, selectedId, enabled, lyrics });
  if (previous.trackId !== track?.id || previous.selectedId !== selectedId || previous.enabled !== enabled || previous.lyrics !== lyrics) {
    if (previous.trackId !== track?.id) setEnabled(false);
    if (previous.trackId !== track?.id || previous.selectedId !== selectedId || previous.enabled !== enabled || status?.lyrics !== lyrics) {
      setStatus(null);
    }
    setPrevious({ trackId: track?.id, selectedId, enabled, lyrics });
  }
  return { enabled, setEnabled, status, setStatus, grid };
}

export type LyricGroupEditing = ReturnType<typeof useLyricGroupMove>;
