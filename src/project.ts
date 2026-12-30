import type { FeedbackSettings, PracticeRegion, PracticeTake, RepetitionSettings, SongData, TrackLyrics } from './types';
import { MAX_LYRIC_TOKENS } from './lyrics';

export const PROJECT_FORMAT = 'singing-pitch-project';
export const MAX_PROJECT_BYTES = 100 * 1024 * 1024;

export interface ProjectSettings {
  regions?: PracticeRegion[];
  repetition?: RepetitionSettings;
  voiceTrackId: string;
  bpm: number;
  transpose: number;
  transposeStep: 1 | 12;
  vocalOctaveShift: number;
  vocalSemitoneShift?: number;
  volume: number;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  snapToBeats: boolean;
  followPlayhead: boolean;
  clearOnPlay: boolean;
  hiddenTrackIds: string[];
  metronomeEnabled: boolean;
  countInBars: 0 | 1 | 2;
  inputLatencyMs: number;
  micSensitivity: number;
  feedback: FeedbackSettings;
}

export interface PracticeProject {
  format: typeof PROJECT_FORMAT;
  version: 1;
  savedAt: string;
  song: SongData;
  settings: ProjectSettings;
  takes: PracticeTake[];
}

function fail(): never { throw new Error('Projektitiedosto on virheellinen tai sen versiota ei tueta.'); }
function object(value: unknown): Record<string, unknown> { return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : fail(); }
function text(value: unknown, max = 500): string { return typeof value === 'string' && value.length <= max ? value : fail(); }
function number(value: unknown, min: number, max: number): number { return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max ? value : fail(); }
function integer(value: unknown, min: number, max: number): number { const result = number(value, min, max); return Number.isInteger(result) ? result : fail(); }
function boolean(value: unknown): boolean { return typeof value === 'boolean' ? value : fail(); }
function list(value: unknown, max: number): unknown[] { return Array.isArray(value) && value.length <= max ? value : fail(); }
function unique(values: string[]): void { if (new Set(values).size !== values.length || values.some((value) => !value)) fail(); }

function vocalShift(source: Record<string, unknown>) {
  const vocalOctaveShift = integer(source.vocalOctaveShift, -6, 6);
  const vocalSemitoneShift = source.vocalSemitoneShift === undefined ? undefined : integer(source.vocalSemitoneShift, -11, 11);
  if (Math.abs(vocalOctaveShift * 12 + (vocalSemitoneShift ?? 0)) > 72) fail();
  return { vocalOctaveShift, ...(vocalSemitoneShift === undefined ? {} : { vocalSemitoneShift }) };
}

export function parseProject(contents: string): PracticeProject {
  if (contents.length > MAX_PROJECT_BYTES) throw new Error('Projektin enimmäiskoko on 100 Mt.');
  let root: Record<string, unknown>;
  try { root = object(JSON.parse(contents)); } catch { return fail(); }
  if (root.format !== PROJECT_FORMAT || root.version !== 1) return fail();
  const source = object(root.song);
  const totalBeats = number(source.totalBeats, 0.25, 100000);
  let noteCount = 0;
  const song: SongData = {
    name: text(source.name), ppq: integer(source.ppq, 1, 32767), originalBpm: number(source.originalBpm, 1, 1000),
    totalBeats, beatsPerMeasure: number(source.beatsPerMeasure, 0.25, 32),
    tracks: list(source.tracks, 256).map((item) => {
      const track = object(item);
      const color = text(track.color, 7);
      if (!/^#[\da-f]{6}$/i.test(color)) fail();
      const notes = list(track.notes, 250000).map((item) => {
        if (++noteCount > 250000) fail();
        const note = object(item);
        const startBeat = number(note.startBeat, 0, totalBeats);
        const durationBeats = number(note.durationBeats, 0.00001, totalBeats);
        if (startBeat + durationBeats > totalBeats + 0.001) fail();
        return { id: text(note.id, 200), startBeat, durationBeats, midi: integer(note.midi, 0, 127), velocity: number(note.velocity, 0, 1), name: text(note.name, 30) };
      });
      unique(notes.map((note) => note.id));
      return { id: text(track.id, 200), name: text(track.name), instrument: text(track.instrument), channel: integer(track.channel, 0, 15), color, isMuted: boolean(track.isMuted), notes };
    }),
  };
  if (!song.tracks.length || !noteCount) fail();
  unique(song.tracks.map((track) => track.id));
  const trackId = (value: unknown) => { const id = text(value, 200); return song.tracks.some((track) => track.id === id) ? id : fail(); };
  if (source.lyrics !== undefined) {
    song.lyrics = list(source.lyrics, 256).map((item): TrackLyrics => {
      const lyrics = object(item), id = trackId(lyrics.trackId);
      const notes = new Map(song.tracks.find(track => track.id === id)!.notes.map(note => [note.id, note]));
      let previousLine = 0;
      const tokens = list(lyrics.tokens, MAX_LYRIC_TOKENS).map(item => {
        const token = object(item);
        const word = text(token.text, 200).trim();
        if (!word || /\r|\n/.test(word)) fail();
        const startNoteId = token.startNoteId === null ? null : text(token.startNoteId, 200);
        const endNoteId = token.endNoteId === null ? null : text(token.endNoteId, 200);
        if ((startNoteId === null) !== (endNoteId === null)) fail();
        if (startNoteId !== null && endNoteId !== null) {
          const start = notes.get(startNoteId), end = notes.get(endNoteId);
          if (!start || !end || end.startBeat < start.startBeat) fail();
        }
        const line = integer(token.line, previousLine, 50000);
        previousLine = line;
        return { id: text(token.id, 200), text: word, line, startNoteId, endNoteId };
      });
      unique(tokens.map(token => token.id));
      const sourceUrl = lyrics.sourceUrl === undefined ? undefined : text(lyrics.sourceUrl, 2000);
      if (sourceUrl !== undefined && !/^https?:\/\/[^\s]+$/i.test(sourceUrl)) fail();
      return { trackId: id, tokens,
        ...(sourceUrl === undefined ? {} : { sourceUrl }),
        ...(lyrics.sourceName === undefined ? {} : { sourceName: text(lyrics.sourceName) }),
        ...(lyrics.isExcerpt === undefined ? {} : { isExcerpt: boolean(lyrics.isExcerpt) }) };
    });
    unique(song.lyrics.map(lyrics => lyrics.trackId));
  }
  const sourceSettings = object(root.settings);
  const feedback = object(sourceSettings.feedback);
  if (feedback.mode !== 'live' && feedback.mode !== 'after') fail();
  const loopStart = number(sourceSettings.loopStart, 0, totalBeats - 0.25);
  const loopEnd = number(sourceSettings.loopEnd, loopStart + 0.25, totalBeats);
  const transposeStep = integer(sourceSettings.transposeStep, 1, 12);
  if (transposeStep !== 1 && transposeStep !== 12) fail();
  const settings: ProjectSettings = {
    voiceTrackId: trackId(sourceSettings.voiceTrackId), bpm: number(sourceSettings.bpm, 1, 1000),
    transpose: integer(sourceSettings.transpose, -36, 36), transposeStep,
    ...vocalShift(sourceSettings), volume: number(sourceSettings.volume, 0, 100),
    loopStart, loopEnd, loopEnabled: boolean(sourceSettings.loopEnabled), snapToBeats: boolean(sourceSettings.snapToBeats),
    followPlayhead: boolean(sourceSettings.followPlayhead), clearOnPlay: boolean(sourceSettings.clearOnPlay),
    hiddenTrackIds: list(sourceSettings.hiddenTrackIds, 256).map(trackId),
    metronomeEnabled: boolean(sourceSettings.metronomeEnabled), countInBars: integer(sourceSettings.countInBars, 0, 2) as 0 | 1 | 2,
    inputLatencyMs: number(sourceSettings.inputLatencyMs, 0, 1000), micSensitivity: number(sourceSettings.micSensitivity, 0, 100),
    feedback: { mode: feedback.mode, pitchToleranceCents: number(feedback.pitchToleranceCents, 5, 100), onsetToleranceMs: number(feedback.onsetToleranceMs, 30, 500), durationTolerancePercent: number(feedback.durationTolerancePercent, 5, 100) },
  };
  if (sourceSettings.regions !== undefined) {
    settings.regions = list(sourceSettings.regions, 100).map(item => {
      const region = object(item);
      const startBeat = number(region.startBeat, 0, totalBeats - 0.25);
      const name = text(region.name, 80).trim();
      if (!name) fail();
      return { id: text(region.id, 200), name, voiceTrackId: trackId(region.voiceTrackId), startBeat, endBeat: number(region.endBeat, startBeat + 0.25, totalBeats) };
    });
    unique(settings.regions.map(region => region.id));
  }
  if (sourceSettings.repetition !== undefined) {
    const repetition = object(sourceSettings.repetition);
    settings.repetition = { restSeconds: number(repetition.restSeconds, 0, 30), countInEachLoop: boolean(repetition.countInEachLoop), adaptiveEnabled: boolean(repetition.adaptiveEnabled), successesRequired: integer(repetition.successesRequired, 1, 10), bpmStep: number(repetition.bpmStep, 1, 20), maxBpm: number(repetition.maxBpm, 40, 1000) };
  }
  const takes = list(root.takes, 100).map((item): PracticeTake => {
    const take = object(item);
    const startBeat = number(take.startBeat, 0, totalBeats);
    const endBeat = number(take.endBeat, startBeat, totalBeats);
    const endReason = text(take.endReason);
    if (!['loop', 'stop', 'seek', 'settings', 'song-end'].includes(endReason)) fail();
    const audioDataUrl = take.audioDataUrl === undefined ? undefined : text(take.audioDataUrl, MAX_PROJECT_BYTES);
    if (audioDataUrl !== undefined && !/^data:audio\/(?:webm|ogg|mp4|wav)(?:;codecs=[\w.-]+)?;base64,[A-Za-z0-9+/]*={0,2}$/.test(audioDataUrl)) fail();
    let previousBeat = startBeat;
    const samples = list(take.samples, 100000).map((item) => {
      const sample = object(item);
      const beat = number(sample.beat, previousBeat, endBeat + 0.001);
      previousBeat = beat;
      return { beat, midi: sample.midi === null ? null : number(sample.midi, -1, 128), capturedAt: number(sample.capturedAt, 0, Number.MAX_SAFE_INTEGER) };
    });
    return { ...(take.regionId === undefined ? {} : { regionId: text(take.regionId, 200) }), id: text(take.id, 200), name: text(take.name), createdAt: text(take.createdAt, 100), voiceTrackId: trackId(take.voiceTrackId), bpm: number(take.bpm, 1, 1000), transpose: integer(take.transpose, -36, 36), ...vocalShift(take), startBeat, endBeat, durationSeconds: number(take.durationSeconds, 0, 86400), audioOffsetSeconds: number(take.audioOffsetSeconds, -2, 2), samples, audioDataUrl, endReason: endReason as PracticeTake['endReason'] };
  });
  unique(takes.map((take) => take.id));
  return { format: PROJECT_FORMAT, version: 1, savedAt: text(root.savedAt, 100), song, settings, takes };
}

export function serializeProject(song: SongData, settings: ProjectSettings, takes: PracticeTake[]): string {
  const contents = JSON.stringify({ format: PROJECT_FORMAT, version: 1, savedAt: new Date().toISOString(), song, settings, takes });
  // Use the same validation on writes and reads; every saved file must reopen.
  parseProject(contents);
  if (new Blob([contents]).size > MAX_PROJECT_BYTES) throw new Error('Projektin enimmäiskoko on 100 Mt. Vie otoksia erillisiksi äänitiedostoiksi ennen tallentamista.');
  return contents;
}

export function downloadFile(data: Blob, fileName: string): void {
  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
