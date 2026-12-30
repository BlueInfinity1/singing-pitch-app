import { describe, expect, it } from 'vitest';
import { projectChangeKey } from '../projectChanges';
import { createDemoSong } from '../midi';
import { DEFAULT_FEEDBACK } from '../feedback';
import { DEFAULT_REPETITION } from '../training';
import type { ProjectSettings } from '../project';

const score = JSON.stringify(createDemoSong());
const settings: ProjectSettings = { voiceTrackId: 'demo-melody', bpm: 96, transpose: 0, transposeStep: 1,
  vocalOctaveShift: 0, volume: 75, loopStart: 0, loopEnd: 16, loopEnabled: true, snapToBeats: true,
  followPlayhead: false, clearOnPlay: false, hiddenTrackIds: [], metronomeEnabled: false,
  countInBars: 0, inputLatencyMs: 0, micSensitivity: 75, feedback: DEFAULT_FEEDBACK, repetition: DEFAULT_REPETITION };
describe('meaningful unsaved project changes', () => {
  const baseline = projectChangeKey(score, settings, []);
  it('ignores listening volume and display preferences', () => {
    expect(projectChangeKey(score, { ...settings, volume: 25, micSensitivity: 40, followPlayhead: true,
      clearOnPlay: true, hiddenTrackIds: ['demo-bass'], transposeStep: 12, snapToBeats: false }, [])).toBe(baseline);
  });
  it('detects musical edits, new takes and restoring the saved state', () => {
    expect(projectChangeKey(score, { ...settings, bpm: 120 }, [])).not.toBe(baseline);
    expect(projectChangeKey(score, { ...settings, loopEnd: 8 }, [])).not.toBe(baseline);
    expect(projectChangeKey(score, settings, [{ id: 'new-take' }])).not.toBe(baseline);
    expect(projectChangeKey(score, { ...settings, bpm: 96 }, [])).toBe(baseline);
    expect(projectChangeKey(score, settings, [])).toBe(baseline);
  });
});
