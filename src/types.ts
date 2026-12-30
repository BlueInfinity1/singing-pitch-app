export interface MidiNoteData {
  id: string;
  startBeat: number;
  durationBeats: number;
  midi: number;
  velocity: number;
  name: string;
}

export interface MidiTrackData {
  id: string;
  name: string;
  instrument: string;
  channel: number;
  color: string;
  isMuted: boolean;
  notes: MidiNoteData[];
}

export interface SongData {
  name: string;
  ppq: number;
  originalBpm: number;
  totalBeats: number;
  beatsPerMeasure: number;
  tracks: MidiTrackData[];
  lyrics?: TrackLyrics[];
}

export interface LyricToken {
  id: string;
  text: string;
  line: number;
  startNoteId: string | null;
  endNoteId: string | null;
}

export interface TrackLyrics {
  trackId: string;
  tokens: LyricToken[];
  sourceName?: string;
  sourceUrl?: string;
  isExcerpt?: boolean;
}

export interface DetectedPitch {
  frequency: number;
  midi: number;
  note: string;
  cents: number;
  confidence: number;
}

export interface VocalPitchSample {
  beat: number;
  midi: number | null;
  capturedAt: number;
}

export interface FeedbackSettings {
  pitchToleranceCents: number;
  onsetToleranceMs: number;
  durationTolerancePercent: number;
  mode: 'live' | 'after';
}

export interface PracticeTake {
  regionId?: string;
  id: string;
  name: string;
  createdAt: string;
  voiceTrackId: string;
  bpm: number;
  transpose: number;
  vocalOctaveShift: number;
  vocalSemitoneShift?: number;
  startBeat: number;
  endBeat: number;
  durationSeconds: number;
  audioOffsetSeconds: number;
  samples: VocalPitchSample[];
  audioDataUrl?: string;
  endReason: 'loop' | 'stop' | 'seek' | 'settings' | 'song-end';
}

export interface PracticeRegion {
  id: string;
  name: string;
  voiceTrackId: string;
  startBeat: number;
  endBeat: number;
}

export interface RepetitionSettings {
  restSeconds: number;
  countInEachLoop: boolean;
  adaptiveEnabled: boolean;
  successesRequired: number;
  bpmStep: number;
  maxBpm: number;
}

export interface NoteFeedback {
  noteId: string;
  midi: number;
  startBeat: number;
  endBeat: number;
  pitchAccuracy: number | null;
  meanCents: number | null;
  coverage: number;
  onsetMs: number | null;
  durationPercent: number | null;
  pitchOk: boolean;
  onsetOk: boolean | null;
  durationOk: boolean | null;
}

export interface TakeFeedback {
  notes: NoteFeedback[];
  pitchAccuracy: number | null;
  coverage: number;
  notesInTune: number;
  notesOnTime: number;
  timingNotes: number;
}
