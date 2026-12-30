import { Midi } from '@tonejs/midi';
import type { MidiNoteData, MidiTrackData, SongData } from './types';
import { exerciseLyrics } from './lyricExamples';

export const TRACK_COLORS = [
  '#ff8066',
  '#65d5bd',
  '#80a7ff',
  '#f3c96b',
  '#b78cff',
  '#f47fb4',
  '#77c7ee',
  '#9bd36a',
];

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  return `${NOTE_NAMES[((rounded % 12) + 12) % 12]}${Math.floor(rounded / 12) - 1}`;
}

export function parseMidiFile(data: ArrayBuffer, fileName: string): SongData {
  const midi = new Midi(data);
  const ppq = midi.header.ppq || 480;
  const firstTempo = midi.header.tempos[0]?.bpm ?? 120;
  const beatsPerMeasure = midi.header.timeSignatures[0]?.timeSignature[0] ?? 4;

  const tracks: MidiTrackData[] = midi.tracks
    .filter((track) => track.notes.length > 0)
    .map((track, trackIndex) => ({
      id: `track-${trackIndex}-${track.channel}`,
      name: track.name.trim() || track.instrument.name || `Raita ${trackIndex + 1}`,
      instrument: track.instrument.name || 'MIDI-instrumentti',
      channel: track.channel,
      color: TRACK_COLORS[trackIndex % TRACK_COLORS.length],
      isMuted: false,
      notes: track.notes.map((note, noteIndex): MidiNoteData => ({
        id: `note-${trackIndex}-${noteIndex}`,
        startBeat: note.ticks / ppq,
        durationBeats: Math.max(note.durationTicks / ppq, 0.04),
        midi: note.midi,
        velocity: note.velocity,
        name: note.name,
      })),
    }));

  if (tracks.length === 0) {
    throw new Error('MIDI-tiedostossa ei ole soitettavia nuotteja.');
  }

  const totalBeats = tracks.reduce(
    (songMax, track) => Math.max(
      songMax,
      track.notes.reduce((end, note) => Math.max(end, note.startBeat + note.durationBeats), 0),
    ),
    beatsPerMeasure,
  );

  const song: SongData = {
    name: fileName.replace(/\.mid(i)?$/i, ''),
    ppq,
    originalBpm: Math.round(firstTempo * 1000) / 1000,
    totalBeats: Math.ceil(totalBeats * 4) / 4,
    beatsPerMeasure,
    tracks,
  };
  return song;
}

export function createDemoSong(): SongData {
  const melody = [60, 62, 64, 65, 67, 67, 65, 64, 62, 60, 62, 64, 60];
  const melodyStarts = [0, 1, 2, 3, 4, 5.5, 7, 8, 9, 10, 11, 12, 14];
  const makeNotes = (pitches: number[], starts: number[], duration = 0.82): MidiNoteData[] =>
    pitches.map((midi, index) => ({
      id: `demo-${midi}-${index}-${starts[index]}`,
      startBeat: starts[index],
      durationBeats: index === pitches.length - 1 ? 1.8 : duration,
      midi,
      velocity: 0.72,
      name: midiToNoteName(midi),
    }));

  const bassPitches = [48, 48, 53, 53, 55, 55, 48, 48];
  const bassStarts = bassPitches.map((_, index) => index * 2);
  const harmonyPitches = [55, 57, 60, 59, 60, 62, 59, 60];

  const song: SongData = {
    name: 'Ääniharjoitus – demo',
    ppq: 480,
    originalBpm: 96,
    totalBeats: 16,
    beatsPerMeasure: 4,
    tracks: [
      {
        id: 'demo-melody',
        name: 'Laulumelodia',
        instrument: 'Voice Oohs',
        channel: 0,
        color: TRACK_COLORS[0],
        isMuted: false,
        notes: makeNotes(melody, melodyStarts),
      },
      {
        id: 'demo-harmony',
        name: 'Harmonia',
        instrument: 'Electric Piano',
        channel: 1,
        color: TRACK_COLORS[1],
        isMuted: false,
        notes: makeNotes(harmonyPitches, bassStarts, 1.75),
      },
      {
        id: 'demo-bass',
        name: 'Basso',
        instrument: 'Acoustic Bass',
        channel: 2,
        color: TRACK_COLORS[2],
        isMuted: false,
        notes: makeNotes(bassPitches, bassStarts, 1.75),
      },
    ],
  };
  song.lyrics = [exerciseLyrics(song.tracks[0])];
  return song;
}

export function findTargetNote(
  track: MidiTrackData | undefined,
  beat: number,
  transpose: number,
): MidiNoteData | undefined {
  if (!track) return undefined;
  const activeNote = track.notes.find(
    (note) => beat >= note.startBeat && beat < note.startBeat + note.durationBeats,
  );
  return activeNote
    ? { ...activeNote, midi: Math.min(127, Math.max(0, activeNote.midi + transpose)) }
    : undefined;
}

export function chooseVoiceTrack(tracks: MidiTrackData[]): MidiTrackData | undefined {
  const score = (track: MidiTrackData) => {
    const description = `${track.name} ${track.instrument}`.toLowerCase();
    const averagePitch = track.notes.reduce((sum, note) => sum + note.midi, 0) / Math.max(1, track.notes.length);
    let value = Math.min(6, track.notes.length / 80);
    if (/voice|vocal|melody|lead|laulu|sopran|alto|tenor/.test(description)) value += 100;
    if (/choir|flute|piccolo|clarinet|oboe|shakuhachi|sax/.test(description)) value += 38;
    if (averagePitch >= 55 && averagePitch <= 88) value += 18;
    if (track.channel === 9 || /drum|percussion|kit/.test(description)) value -= 100;
    return value;
  };

  return tracks.reduce<MidiTrackData | undefined>(
    (best, track) => (!best || score(track) > score(best) ? track : best),
    undefined,
  );
}

export function formatBeatPosition(beat: number, beatsPerMeasure: number): string {
  const safeBeat = Math.max(0, beat);
  const measure = Math.floor(safeBeat / beatsPerMeasure) + 1;
  const beatInMeasure = Math.floor(safeBeat % beatsPerMeasure) + 1;
  return `${measure}.${beatInMeasure}`;
}
