import type { MidiTrackData, TrackLyrics } from './types';

// The built-in warm-up is the only source of example lyrics.
// A MIDI file selected by the user always starts with an empty lyric editor.
export function exerciseLyrics(track: MidiTrackData): TrackLyrics {
  const syllables = ['Lau-', 'la', 'nyt', 'roh-', 'ke-', 'as-', 'ti,', 'ää-', 'ni', 'kan-', 'taa', 'kau-', 'as.'];
  return {
    trackId: track.id,
    sourceName: 'FeatherSing · oma harjoitusteksti',
    tokens: syllables.map((text, index) => ({
      id: 'demo-lyric-' + index,
      text,
      line: index < 7 ? 0 : 1,
      startNoteId: track.notes[index].id,
      endNoteId: track.notes[index].id,
    })),
  };
}
