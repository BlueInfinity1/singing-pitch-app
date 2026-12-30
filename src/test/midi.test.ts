import { describe, expect, it } from 'vitest';
import { Midi } from '@tonejs/midi';
import { chooseVoiceTrack, createDemoSong, findTargetNote, formatBeatPosition, midiToNoteName, parseMidiFile } from '../midi';

describe('MIDI helpers', () => {
  it('formats MIDI pitches and measure positions', () => {
    expect(midiToNoteName(60)).toBe('C4');
    expect(midiToNoteName(66)).toBe('F♯4');
    expect(formatBeatPosition(4, 4)).toBe('2.1');
    expect(formatBeatPosition(7, 4)).toBe('2.4');
  });

  it('finds and transposes the active vocal target', () => {
    const demo = createDemoSong();
    const result = findTargetNote(demo.tracks[0], 0.25, 2);
    expect(result?.midi).toBe(62);
    expect(findTargetNote(demo.tracks[0], 0.95, 0)).toBeUndefined();
  });

  it('prefers a named voice track over percussion', () => {
    const demo = createDemoSong();
    const percussion = { ...demo.tracks[2], name: 'Percussion', instrument: 'standard kit', channel: 9 };
    expect(chooseVoiceTrack([percussion, ...demo.tracks])?.name).toBe('Laulumelodia');
  });

  it('preserves a fractional MIDI tempo and exact note positions', () => {
    const midi = new Midi();
    midi.header.setTempo(97.5);
    midi.addTrack().addNote({ midi: 60, ticks: 125, durationTicks: 345 });
    const song = parseMidiFile(midi.toArray().buffer as ArrayBuffer, 'tempo.mid');
    expect(song.originalBpm).toBeCloseTo(97.5, 3);
    expect(song.tracks[0].notes[0].startBeat).toBe(125 / midi.header.ppq);
    expect(song.tracks[0].notes[0].durationBeats).toBe(345 / midi.header.ppq);
  });
});
