import { describe, expect, it } from 'vitest';
import { layoutLyricsNearNotes, type LyricNoteRect } from '../lyricLayout';
import { readLyricsDisplay } from '../lyricsDisplay';
import type { LyricToken } from '../types';

const note = (id: string, left: number, top: number, width = 26): LyricNoteRect => ({ id, left, top, width, height: 10 });
const token = (id: string, start: string | null, end = start, text = 'la'): LyricToken => ({ id, text, line: 0, startNoteId: start, endNoteId: end });
const overlaps = (a: Omit<LyricNoteRect, 'id'>, b: Omit<LyricNoteRect, 'id'>) =>
  a.left < b.left + b.width && a.left + a.width > b.left && a.top < b.top + b.height && a.top + a.height > b.top;
const layout = (tokens: LyricToken[], notes: LyricNoteRect[], obstacles = notes) =>
  layoutLyricsNearNotes(tokens, { notes, obstacles, top: 52, rowHeight: 12 }, text => text.length * 7);

describe('lyrics beside MIDI notes', () => {
  it('defaults to nearby syllables and no duplicate reading line, retaining saved choices', () => {
    expect(readLyricsDisplay(null)).toEqual({ placement: 'notes', readingLine: false, readingLinePosition: 'above' });
    expect(readLyricsDisplay('{broken')).toEqual(readLyricsDisplay(null));
    expect(readLyricsDisplay('{"placement":"lane","readingLine":true}')).toEqual({ placement: 'lane', readingLine: true, readingLinePosition: 'above' });
    expect(readLyricsDisplay('{"placement":"lane","readingLine":true,"readingLinePosition":"below"}')).toEqual({ placement: 'lane', readingLine: true, readingLinePosition: 'below' });
    expect(readLyricsDisplay('{"readingLinePosition":"invalid"}')).toEqual(readLyricsDisplay(null));
    expect(readLyricsDisplay('{"placement":"above","readingLine":"false"}')).toEqual(readLyricsDisplay(null));
  });
  it('anchors a measured label below its actual note without changing timing or text', () => {
    const tokens = [token('word', 'a', 'a', 'Ää-ni')], notes = [note('a', 82, 30)];
    const original = JSON.stringify({ tokens, notes });
    const { boxes, bounds } = layout(tokens, notes);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ left: 82, top: 44, textWidth: 45, anchorY: 40, melisma: false });
    expect(bounds.right).toBeGreaterThan(boxes[0].left + boxes[0].width);
    expect(bounds.bottom).toBeGreaterThan(boxes[0].top + boxes[0].height);
    expect(JSON.stringify({ tokens, notes })).toBe(original);
  });
  it('keeps short adjacent phrases on a shared baseline when there is space', () => {
    const { boxes } = layout([token('one', 'a'), token('two', 'b')], [note('a', 0, 30), note('b', 55, 20)]);
    expect(boxes.map(box => box.top)).toEqual([44, 44]);
  });
  it('draws a melisma once and reserves its entire extension below intervening notes', () => {
    const notes = [note('a', 0, 0), note('b', 50, 50), note('c', 90, 10)];
    const { boxes } = layout([token('long', 'a', 'c')], notes);
    expect(boxes).toHaveLength(1);
    expect(boxes[0]).toMatchObject({ rangeWidth: 116, width: 116, melisma: true });
    expect(notes.every(note => !overlaps(note, boxes[0]))).toBe(true);
  });
  it.each([0.1, 1, 4])('avoids lyrics and every visible track at horizontal scale %s', scale => {
    const notes = Array.from({ length: 35 }, (_, index) => note(`n${index}`, index * 34 * scale, 20 + index % 5 * 12, Math.max(4, 28 * scale)));
    const obstacles = [...notes, ...notes.map((n, i) => ({ ...n, id: `bass${i}`, top: 100, width: Math.max(4, 60 * scale) }))];
    const { boxes, bounds } = layout(notes.map((n, i) => token(`t${i}`, n.id, n.id, i % 3 ? 'roh-' : 'rohkeasti')), notes, obstacles);
    expect(boxes).toHaveLength(notes.length);
    for (let index = 0; index < boxes.length; index++) {
      expect(obstacles.some(n => overlaps(boxes[index], n))).toBe(false);
      expect(boxes.slice(0, index).some(previous => overlaps(boxes[index], previous))).toBe(false);
      expect(boxes[index].top).toBeGreaterThanOrEqual(boxes[index].anchorY);
      expect(boxes[index].top + boxes[index].height).toBeLessThanOrEqual(bounds.bottom);
    }
  });
  it('does not show detached lyrics or lyrics whose track is hidden', () => {
    expect(layout([token('unplaced', null), token('other', 'missing')], [note('a', 0, 0)]).boxes).toEqual([]);
    expect(layout([token('hidden', 'a')], []).bounds).toEqual({ right: 0, bottom: 0 });
  });
  it('reserves editing handles below the text instead of covering short syllables', () => {
    const notes = [note('a', 0, 0, 6), note('b', 10, 0, 6)];
    const tokens = [token('one', 'a'), token('two', 'b')];
    const result = layoutLyricsNearNotes(tokens, { notes, obstacles: notes, top: 52, rowHeight: 12, editing: true }, () => 20);
    expect(result.boxes[0].height).toBeGreaterThanOrEqual(32);
    expect(overlaps(result.boxes[0], result.boxes[1])).toBe(false);
  });
});
