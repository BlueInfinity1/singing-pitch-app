import { describe, expect, it } from 'vitest';
import { DEFAULT_FEEDBACK } from '../feedback';
import { createDemoSong } from '../midi';
import { parseProject, serializeProject, type ProjectSettings } from '../project';
import type { PracticeTake } from '../types';
import { DEFAULT_REPETITION } from '../training';
import { makeAiRequest, materializeAlignment, splitAlignmentByTrack } from '../aiLyrics';

const settings: ProjectSettings = {
  voiceTrackId: 'demo-melody', bpm: 97.5, transpose: -2, transposeStep: 12, vocalOctaveShift: 1,
  volume: 65, loopStart: 2.25, loopEnd: 12.75, loopEnabled: true, snapToBeats: false,
  followPlayhead: true, clearOnPlay: false, hiddenTrackIds: ['demo-bass'], metronomeEnabled: true,
  countInBars: 2, inputLatencyMs: 130, micSensitivity: 75, feedback: { ...DEFAULT_FEEDBACK, mode: 'after' },
};
const take: PracticeTake = {
  id: 'take-1', name: 'Ensimmäinen otto', createdAt: '2026-09-08T12:00:00Z', voiceTrackId: 'demo-melody',
  bpm: 97.5, transpose: -2, vocalOctaveShift: 1, startBeat: 2.25, endBeat: 12.75, durationSeconds: 6.5, audioOffsetSeconds: 0.1,
  samples: [{ beat: 2.25, midi: 62.1, capturedAt: 100 }, { beat: 3, midi: null, capturedAt: 562 }],
  audioDataUrl: 'data:audio/webm;codecs=opus;base64,YXVkaW8=', endReason: 'loop',
};

describe('portable practice projects', () => {
  it('round-trips AI lyrics on two original tracks without saving preview IDs', () => {
    const song = createDemoSong();
    const request = makeAiRequest(song, 'Laula\nnyt', { phase: 'align', model: 'gpt-5.6-terra', scope: 'excerpt', instructions: '',
      trackId: 'demo-melody', trackIds: ['demo-melody', 'demo-harmony'], anchors: [], syllableMode: 'as-written' });
    const starts = [request.notes.findIndex(note => note.trackId === 'demo-melody' && note.startBeat === 0),
      request.notes.findIndex(note => note.trackId === 'demo-harmony' && note.startBeat === 2)];
    const result = { summary: 'Vuorolaulu', questions: [], words: request.tokens.map((token, index) => ({ token: index,
      parts: [{ text: token.text, start: starts[index], end: starts[index], uncertain: false }] })) };
    song.lyrics = splitAlignmentByTrack(materializeAlignment(result, request).lyrics, request);
    const restored = parseProject(serializeProject(song, settings, []));
    expect(restored.song.lyrics).toEqual(song.lyrics);
    expect(restored.song.lyrics).toHaveLength(2);
    expect(restored.song.lyrics!.every(lyrics => lyrics.tokens.every(token => song.tracks.find(track => track.id === lyrics.trackId)!.notes.some(note => note.id === token.startNoteId)))).toBe(true);
  });
  it('preserves separate live and recorded semitone offsets, including negative shifts', () => {
    const extended = { ...settings, vocalOctaveShift: -1, vocalSemitoneShift: -1 };
    const recorded = { ...take, vocalOctaveShift: 1, vocalSemitoneShift: 2 };
    const reopened = parseProject(serializeProject(createDemoSong(), extended, [recorded]));
    expect(reopened.settings).toEqual(extended);
    expect(reopened.takes).toEqual([recorded]);
  });
  it('rejects fractional, out-of-range or malformed offsets in both settings and takes', () => {
    for (const [octaves, semitones] of [[0, .5], [0, 12], [0, '1'], [6, 1], [-6, -1]]) {
      for (const location of ['settings', 'take']) {
        const project = JSON.parse(serializeProject(createDemoSong(), settings, [take]));
        const target = location === 'settings' ? project.settings : project.takes[0];
        target.vocalOctaveShift = octaves; target.vocalSemitoneShift = semitones;
        expect(() => parseProject(JSON.stringify(project))).toThrow();
      }
    }
  });
  it('preserves named areas and repetition settings while still reading older projects', () => {
    const extended = { ...settings, regions: [{ id: 'verse', name: 'Säkeistö', startBeat: 2, endBeat: 4, voiceTrackId: 'demo-melody' }], repetition: { ...DEFAULT_REPETITION, restSeconds: 3, adaptiveEnabled: true } };
    expect(parseProject(serializeProject(createDemoSong(), extended, [take])).settings).toEqual(extended);
    expect(parseProject(serializeProject(createDemoSong(), settings, [take])).settings.regions).toBeUndefined();
    expect(() => serializeProject(createDemoSong(), { ...extended, regions: [...extended.regions, ...extended.regions] }, [])).toThrow();
    expect(() => serializeProject(createDemoSong(), { ...extended, repetition: { ...extended.repetition, restSeconds: -1 } }, [])).toThrow();
  });
  it('round-trips notes, track state, exact settings, pitch traces and embedded audio', () => {
    const song = createDemoSong();
    song.tracks[1].isMuted = true;
    const reopened = parseProject(serializeProject(song, settings, [take]));
    expect(reopened.song).toEqual(song);
    expect(reopened.settings).toEqual(settings);
    expect(reopened.takes).toEqual([take]);
  });

  it.each([
    ['unsupported version', (project: Record<string, unknown>) => { project.version = 2; }],
    ['missing song', (project: Record<string, unknown>) => { project.song = null; }],
    ['invalid loop', (project: Record<string, unknown>) => { (project.settings as Record<string, unknown>).loopEnd = 1; }],
    ['unknown voice', (project: Record<string, unknown>) => { (project.settings as Record<string, unknown>).voiceTrackId = 'absent'; }],
    ['invalid tempo', (project: Record<string, unknown>) => { (project.settings as Record<string, unknown>).bpm = 0; }],
  ])('rejects %s', (_name, mutate) => {
    const project = JSON.parse(serializeProject(createDemoSong(), settings, [take]));
    mutate(project);
    expect(() => parseProject(JSON.stringify(project))).toThrow();
  });

  it('rejects executable audio URLs, duplicate IDs, and backwards sample order', () => {
    for (const invalid of [
      { ...take, audioDataUrl: 'data:text/html;base64,YXVkaW8=' },
      { ...take, samples: [...take.samples].reverse() },
    ]) expect(() => serializeProject(createDemoSong(), settings, [invalid])).toThrow();
    expect(() => serializeProject(createDemoSong(), settings, [take, take])).toThrow();
  });

  it('does not accept malformed or empty JSON', () => {
    for (const contents of ['', '{', 'null', '[]', '{}']) expect(() => parseProject(contents)).toThrow();
  });
});
