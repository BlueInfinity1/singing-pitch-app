import { describe, expect, it } from 'vitest';
import { dragLoop, formatTime, normalizeLoop, parseDecimal, parseTime } from '../practice';

describe('precise practice positions', () => {
  it('round-trips minutes and milliseconds, including a minute rollover', () => {
    expect(formatTime(59.9998)).toBe('1:00.000');
    expect(formatTime(125.625)).toBe('2:05.625');
    expect(parseTime('2:05.625')).toBe(125.625);
    expect(parseTime('0:01,250')).toBe(1.25);
    const beat = 16.25;
    const bpm = 97.5;
    expect(parseTime(formatTime(beat * 60 / bpm))! * bpm / 60).toBeCloseTo(beat, 3);
  });

  it('rejects incomplete, negative and invalid values without treating empty text as zero', () => {
    for (const input of ['', ' ', 'nope', '1:60', '-1:20', 'Infinity', '1:02:03']) {
      expect(parseTime(input)).toBeNull();
    }
    for (const input of ['', ' ', '-10', 'Infinity', '12x', '1e2']) {
      expect(parseDecimal(input)).toBeNull();
    }
    expect(parseDecimal(' 97,5 ')).toBe(97.5);
  });
});

describe('loop gestures', () => {
  const initial = { start: 2, end: 6 };

  it('snaps both ends in either drag direction', () => {
    expect(dragLoop('create', initial, 2.49, 6.6, 16, true)).toEqual({ start: 2, end: 7 });
    expect(dragLoop('create', initial, 6.6, 2.49, 16, true)).toEqual({ start: 2, end: 7 });
    expect(dragLoop('create', initial, 2.49, 6.6, 16, false)).toEqual({ start: 2.49, end: 6.6 });
  });

  it('keeps a small snapped selection playable at either song boundary', () => {
    expect(dragLoop('create', initial, 0.1, 0.2, 16, true)).toEqual({ start: 0, end: 1 });
    expect(dragLoop('create', initial, 15.8, 16, 16, true)).toEqual({ start: 15, end: 16 });
    const fractionalEnd = dragLoop('create', initial, 16.1, 16.25, 16.25, true);
    expect(Number.isInteger(fractionalEnd.start)).toBe(true);
    expect(fractionalEnd.end).toBeLessThanOrEqual(16.25);
  });

  it('prevents handles crossing and respects a fractional opposite boundary', () => {
    expect(dragLoop('start', initial, 2, 8, 16, true)).toEqual({ start: 5, end: 6 });
    expect(dragLoop('end', initial, 6, 0, 16, true)).toEqual({ start: 2, end: 3 });
    expect(dragLoop('start', { start: 2, end: 5.1 }, 2, 5, 16, true)).toEqual({ start: 4, end: 5.1 });
  });

  it('moves a loop by whole beats without changing its exact duration', () => {
    expect(dragLoop('move', initial, 3.2, 5.8, 16, true)).toEqual({ start: 5, end: 9 });
    expect(dragLoop('move', initial, 3, -50, 16, true)).toEqual({ start: 0, end: 4 });
    expect(dragLoop('move', initial, 3, 50, 16, true)).toEqual({ start: 12, end: 16 });
    expect(dragLoop('move', { start: 1.25, end: 5.75 }, 2, 3.8, 16, true)).toEqual({ start: 3.25, end: 7.75 });
  });

  it('clamps exact input to the song and enforces a positive loop duration', () => {
    expect(normalizeLoop(-4, 90, 16)).toEqual({ start: 0, end: 16 });
    expect(normalizeLoop(16, 16, 16)).toEqual({ start: 15.75, end: 16 });
    expect(normalizeLoop(5.125, 5, 16)).toEqual({ start: 5.125, end: 5.375 });
  });
});
