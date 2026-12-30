import { describe, expect, it } from 'vitest';
import { movePositionDrag, type PositionDrag } from '../positionDrag';

const begin = (options: Partial<PositionDrag> = {}): PositionDrag => ({
  startX: 100, lastX: 100, value: 4, min: 0, max: 15.75, unit: 'beats', bpm: 96, moved: false, ...options,
});

describe('precise position dragging', () => {
  it('keeps a small click movement from changing the value', () => {
    const initial = begin();
    expect(movePositionDrag(initial, 103, false)).toEqual(initial);
    expect(movePositionDrag(initial, 97, false)).toEqual(initial);
    expect(movePositionDrag(initial, 104, false)).toMatchObject({ moved: true, value: 4.2 });
  });

  it('increases to the right and decreases to the left without rounding an exact starting beat', () => {
    const initial = begin({ value: 4.1234 });
    const right = movePositionDrag(initial, 140, false);
    expect(right.value).toBe(6.1234);
    expect(movePositionDrag(right, 100, false).value).toBe(4.1234);
    expect(movePositionDrag(initial, 60, false).value).toBe(2.1234);
    expect(initial.value).toBe(4.1234);
  });

  it('lets Shift change precision mid-drag without recalculating earlier movement', () => {
    const normal = movePositionDrag(begin(), 120, false);
    const fine = movePositionDrag(normal, 140, true);
    expect(fine.value).toBe(5.1);
    expect(movePositionDrag(fine, 140, false).value).toBe(5.1);
    expect(movePositionDrag(fine, 160, false).value).toBe(6.1);
  });

  it('clamps at either boundary and responds immediately when the drag reverses', () => {
    const atEnd = movePositionDrag(begin(), 900, false);
    expect(atEnd.value).toBe(15.75);
    expect(movePositionDrag(atEnd, 880, false).value).toBe(14.75);
    const atStart = movePositionDrag(begin(), -500, false);
    expect(atStart.value).toBe(0);
    expect(movePositionDrag(atStart, -480, false).value).toBe(1);
  });

  it('preserves a fractional opposite boundary and the minimum loop duration', () => {
    const end = movePositionDrag(begin({ min: 4.375, value: 10, max: 16.1234 }), -1000, false);
    expect(end.value).toBe(4.375);
    const start = movePositionDrag(begin({ max: 10.125 }), 1000, false);
    expect(start.value).toBe(10.125);
  });

  it('moves time positions in seconds using the tempo captured at the start of the gesture', () => {
    const initial = begin({ unit: 'time', bpm: 97.5 });
    expect(movePositionDrag(initial, 120, false).value).toBe(5.625);
    expect(movePositionDrag(initial, 120, true).value).toBe(4.1625);
  });
});
