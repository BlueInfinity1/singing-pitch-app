import type { ProjectSettings } from './project';
import type { PracticeTake } from './types';

// Listening volume and display/device preferences can be saved in a project,
// but changing them alone should not interrupt browsing songs with a warning.
export function projectChangeKey(score: string, settings: ProjectSettings, takes: Pick<PracticeTake, 'id'>[]): string {
  const { voiceTrackId, bpm, transpose, vocalOctaveShift, vocalSemitoneShift = 0,
    loopStart, loopEnd, loopEnabled, metronomeEnabled, countInBars, inputLatencyMs,
    feedback, regions = [], repetition } = settings;
  return JSON.stringify([score, { voiceTrackId, bpm, transpose,
    vocalShift: vocalOctaveShift * 12 + vocalSemitoneShift, loopStart, loopEnd, loopEnabled,
    metronomeEnabled, countInBars, inputLatencyMs, feedback, regions, repetition }, takes.map(take => take.id)]);
}
