// Original FeatherSing exercise text. No third-party lyrics or network calls here.
export function aiFixture() {
  const starts = [0, 1, 2, 3, 4, 5.5, 7, 8, 9, 10, 11, 12, 14];
  const pitches = [60, 62, 64, 65, 67, 67, 65, 64, 62, 60, 62, 64, 60];
  const notes = starts.map((startBeat, index) => ({ id: `n${index}`, startBeat, durationBeats: index === 12 ? 1.8 : 0.82, midi: pitches[index] }));
  const request = { phase: 'align', model: 'gpt-5.6-terra', songName: 'FeatherSing oma harjoitus', totalBeats: 16, beatsPerMeasure: 4,
    scope: 'song', instructions: 'Toinen säe eli sanoilla ääni kantaa alkava rivi alkaa tahdista 3, iskulta 1. Tavuta suomeksi.',
    tokens: ['Laula', 'nyt', 'rohkeasti,', 'ääni', 'kantaa', 'kauas.'].map((text, index) => ({ text, line: index < 3 ? 0 : 2 })),
    trackId: 'melody', tracks: [
      { id: 'melody', name: 'Laulumelodia', instrument: 'Voice Oohs', channel: 0, noteCount: 13, samples: notes.map((note, index) => [index, note.startBeat, note.midi, note.durationBeats]), activity: Array.from({ length: 16 }, (_, index) => starts.filter(beat => Math.floor(beat) === index).length), pitchRange: [60, 67], polyphony: 0, firstBeat: 0, lastBeat: 15.8 },
      { id: 'bass', name: 'Basso', instrument: 'Acoustic Bass', channel: 1, noteCount: 8, samples: Array.from({ length: 8 }, (_, index) => [index, index * 2, 48, 1.8]), activity: Array.from({ length: 16 }, (_, index) => index % 2 === 0 ? 1 : 0), pitchRange: [48, 48], polyphony: 0, firstBeat: 0, lastBeat: 15.8 },
    ], anchors: [{ line: 2, bar: 3, beatInBar: 1 }], notes };
  let note = 0;
  const result = { summary: 'Testiehdotus', questions: [], words: [['Lau', 'la'], ['nyt'], ['roh', 'ke', 'as', 'ti,'], ['ää', 'ni'], ['kan', 'taa'], ['kau', 'as.']].map((parts, token) => ({ token, parts: parts.map(text => ({ text, start: note, end: note++, uncertain: false })) })) };
  return { request, result };
}
