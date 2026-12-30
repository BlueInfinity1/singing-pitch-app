import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { assignLyric, lyricPlacements, lyricsText, moveLyricRange, orderedNotes, placeLyricsInSequence, tokenizeLyrics } from '../lyrics';
import { createDemoSong, parseMidiFile } from '../midi';
import { parseProject, serializeProject, type ProjectSettings } from '../project';
import { PracticeHistory } from '../practiceHistory';
import { DEFAULT_FEEDBACK } from '../feedback';

const settings: ProjectSettings = { voiceTrackId: 'demo-melody', bpm: 96, transpose: 0, transposeStep: 1, vocalOctaveShift: 0, volume: 0,
  loopStart: 0, loopEnd: 16, loopEnabled: false, snapToBeats: true, followPlayhead: false, clearOnPlay: false, hiddenTrackIds: [],
  metronomeEnabled: false, countInBars: 0, inputLatencyMs: 0, micSensitivity: 50, feedback: DEFAULT_FEEDBACK };

describe('editable lyrics', () => {
  it('keeps Finnish text, syllables and verse breaks through text import and export', () => {
    const text = 'Au-rin-ko näkyy.\nÄä-ni soi!';
    const tokens = tokenizeLyrics(text);
    expect(tokens.map(token => token.text)).toEqual(['Au-', 'rin-', 'ko', 'näkyy.', 'Ää-', 'ni', 'soi!']);
    expect(lyricsText(tokens)).toBe(text);
    expect(lyricsText(tokenizeLyrics('Ensin\n\nToinen säe'))).toBe('Ensin\n\nToinen säe');
    expect(new Set(tokens.map(token => token.id)).size).toBe(tokens.length);
    expect(tokens.every(token => token.startNoteId === null && token.endNoteId === null)).toBe(true);
    expect(() => tokenizeLyrics('x'.repeat(201))).toThrow();
    expect(() => tokenizeLyrics('a '.repeat(5001))).toThrow();
  });

  it('assigns and extends a syllable across several notes with original beat precision', () => {
    const song = createDemoSong(), track = song.tracks[0];
    const original = { trackId: track.id, tokens: tokenizeLyrics('Soi') };
    const assigned = assignLyric(original, original.tokens[0].id, track.notes[1].id, false, track);
    const extended = assignLyric(assigned, original.tokens[0].id, track.notes[3].id, true, track);
    expect(lyricPlacements(extended, track)[0]).toMatchObject({ startBeat: 1, endBeat: 3.82 });
    expect(original.tokens[0].startNoteId).toBeNull();
    expect(assignLyric(extended, original.tokens[0].id, 'other-track-note', true, track)).toBe(extended);
  });

  it('moves a whole multi-note syllable and clamps resizing at both song ends', () => {
    const song = createDemoSong(), notes = orderedNotes(song.tracks[0]);
    const token = { ...song.lyrics![0].tokens[0], startNoteId: notes[1].id, endNoteId: notes[3].id };
    const moved = moveLyricRange(token, notes, 'move', 999);
    expect(moved.startNoteId).toBe(notes.at(-3)!.id);
    expect(moved.endNoteId).toBe(notes.at(-1)!.id);
    expect(moveLyricRange(token, notes, 'start', 999).startNoteId).toBe(token.endNoteId);
    expect(moveLyricRange(token, notes, 'end', -999).endNoteId).toBe(token.startNoteId);
  });

  it('places one token per onset in chords and leaves excess tokens unassigned', () => {
    const track = createDemoSong().tracks[0];
    const short = { ...track, notes: [track.notes[0], { ...track.notes[0], id: 'chord', midi: 72 }, track.notes[1]] };
    const lyrics = { trackId: track.id, tokens: tokenizeLyrics('A B C') };
    const placed = placeLyricsInSequence(lyrics, lyrics.tokens[0].id, track.notes[0].id, short);
    expect(placed.tokens.map(token => token.startNoteId)).toEqual([track.notes[0].id, track.notes[1].id, null]);
  });

  it('persists lyrics and provenance while preserving old projects without lyrics', () => {
    const song = createDemoSong();
    expect(parseProject(serializeProject(song, settings, [])).song.lyrics).toEqual(song.lyrics);
    const older = { ...song }; delete older.lyrics;
    expect(parseProject(serializeProject(older, settings, [])).song.lyrics).toBeUndefined();
    const slower = parseProject(serializeProject(song, { ...settings, bpm: 62.5 }, []));
    expect(lyricPlacements(slower.song.lyrics![0], slower.song.tracks[0])).toEqual(lyricPlacements(song.lyrics![0], song.tracks[0]));
  });

  it('rejects foreign notes, reversed ranges, unsafe URLs, duplicate IDs and incomplete anchors', () => {
    for (const kind of ['foreign', 'reversed', 'url', 'duplicate', 'incomplete', 'track']) {
      const song = createDemoSong(), lyrics = song.lyrics![0], token = lyrics.tokens[0];
      if (kind === 'foreign') token.startNoteId = song.tracks[1].notes[0].id;
      if (kind === 'reversed') token.startNoteId = song.tracks[0].notes[5].id;
      if (kind === 'url') lyrics.sourceUrl = 'javascript:alert(1)';
      if (kind === 'duplicate') lyrics.tokens[1].id = token.id;
      if (kind === 'incomplete') token.startNoteId = null;
      if (kind === 'track') lyrics.trackId = 'missing';
      expect(() => serializeProject(song, settings, [])).toThrow();
    }
  });

  it('undoes lyric edits without reverting the loop and retains independent token copies', () => {
    const song = createDemoSong(), history = new PracticeHistory();
    const before = { loopStart: 3, loopEnd: 10, loopEnabled: true, voiceTrackId: song.tracks[0].id, regions: [], lyrics: song.lyrics };
    const changed = assignLyric(song.lyrics![0], song.lyrics![0].tokens[0].id, song.tracks[0].notes[4].id, false, song.tracks[0]);
    history.record(before, { ...before, lyrics: [changed] }, 'Sanan kohdistus');
    const restored = history.undo()!.patch;
    expect(Object.keys(restored)).toEqual(['lyrics']);
    expect(restored.lyrics![0].tokens[0].startNoteId).toBe(song.tracks[0].notes[0].id);
    restored.lyrics![0].tokens[0].text = 'changed';
    expect(history.redo()!.patch.lyrics![0].tokens[0].text).toBe('Lau-');
  });
});

describe('standalone practice material', () => {
  it('aligns the exercise syllables with every target note', () => {
    const song = createDemoSong();
    const track = song.tracks[0];
    const lyrics = song.lyrics![0];
    expect(lyrics.trackId).toBe(track.id);
    expect(lyrics.sourceUrl).toBeUndefined();
    const cues = lyricPlacements(lyrics, track);
    expect(cues).toHaveLength(track.notes.length);
    cues.forEach((cue, index) => {
      const note = track.notes[index];
      expect(cue.startBeat).toBe(note.startBeat);
      expect(cue.endBeat).toBeCloseTo(note.startBeat + note.durationBeats);
    });
  });

  it.each(['warmup.mid', 'Ääniharjoitus – demo.midi', 'practice.MID', 'session.MIDI', 'voice.part.mid'])(
    'imports %s without injecting exercise lyrics or requiring a song library', filename => {
      const midi = new Midi();
      midi.addTrack().addNote({ midi: 60, ticks: 0, durationTicks: 240 });
      const song = parseMidiFile(midi.toArray().buffer as ArrayBuffer, filename);
      expect(song.name).toBe(filename.slice(0, filename.lastIndexOf('.')));
      expect(song.lyrics).toBeUndefined();
      expect(song.tracks[0].notes[0].midi).toBe(60);
      const current = { ...settings, voiceTrackId: song.tracks[0].id, loopEnd: song.totalBeats };
      const { song: restored } = parseProject(serializeProject(song, current, []));
      expect(restored.lyrics).toBeUndefined();
      expect(restored.tracks[0].notes).toEqual(song.tracks[0].notes);
    },
  );
});
