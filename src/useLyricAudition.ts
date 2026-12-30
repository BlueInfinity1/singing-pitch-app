import { useEffect, useState, useSyncExternalStore } from 'react';
import { LyricAudition } from './lyricAudition';

export function useLyricAudition(bpm: number) {
  const [player] = useState(() => new LyricAudition());
  const state = useSyncExternalStore(player.subscribe, player.getSnapshot);
  useEffect(() => { player.setBpm(bpm); }, [bpm, player]);
  useEffect(() => player.dispose, [player]);
  return { ...state, load: player.load, play: player.play, pause: player.pause, stop: player.stop, setRange: player.setRange,
    seek: player.seek, beginScrub: player.beginScrub, scrubTo: player.scrubTo, endScrub: player.endScrub, setVolume: player.setVolume };
}

export type LyricAuditionControls = ReturnType<typeof useLyricAudition>;
