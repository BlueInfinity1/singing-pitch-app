import { describe, expect, it } from 'vitest';
import { fitLoopViewport, measurePitchViewport, resizePitchViewport, resolvePitchViewport } from '../pianoViewport';

describe('recalled practice region viewport', () => {
  it.each([[15, 56], [0, 16], [225, 247.5], [0, 247.5]])('keeps both boundaries of %s–%s visible', (start, end) => {
    const total = 247.5, width = 592;
    const { zoom, left } = fitLoopViewport({ start, end }, total, width, width / (42 * total), 4);
    expect(start * 42 * zoom - left).toBeGreaterThanOrEqual(-1e-8);
    expect(end * 42 * zoom - left).toBeLessThanOrEqual(width + 1e-8);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + width).toBeLessThanOrEqual(total * 42 * zoom + 1e-8);
  });

  it('caps short-region magnification and centers it instead of preserving an old scroll position', () => {
    const result = fitLoopViewport({ start: 15, end: 15.25 }, 247.5, 592, 0.05, 4);
    expect(result.zoom).toBe(4);
    expect((15 + 15.25) / 2 * 42 * result.zoom - result.left).toBe(296);
  });
});

describe('pitch viewport gestures', () => {
  it.each(['start', 'end'] as const)('keeps the opposite %s edge fixed across repeated zooms', edge => {
    let range = { start: 0, end: 1 };
    const fixedEdge = edge === 'start' ? 'end' : 'start';
    for (let i = 0; i < 12; i++) {
      const next = resizePitchViewport(range, edge, edge === 'start' ? 0.037 : -0.037);
      const { zoom, scrollTop } = resolvePitchViewport(next, 391.5);
      range = measurePitchViewport(scrollTop, 391.5, 391.5 * zoom);
      expect(range[fixedEdge]).toBeCloseTo(edge === 'start' ? 1 : 0, 10);
      expect(range.start).toBeCloseTo(next.start, 10);
      expect(range.end).toBeCloseTo(next.end, 10);
    }
  });

  it('honors the zoom limit without pushing the opposite handle away', () => {
    const initial = { start: 0.2, end: 0.8 };
    expect(resizePitchViewport(initial, 'start', 2)).toEqual({ start: 0.675, end: 0.8 });
    expect(resizePitchViewport(initial, 'end', -2)).toEqual({ start: 0.2, end: 0.325 });
    expect(resolvePitchViewport({ start: 0.875, end: 1 }, 400)).toEqual({ zoom: 8, scrollTop: 2800 });
  });

  it('allows either handle to return to the full pitch range', () => {
    expect(resizePitchViewport({ start: 0.7, end: 1 }, 'start', -2)).toEqual({ start: 0, end: 1 });
    expect(resizePitchViewport({ start: 0, end: 0.2 }, 'end', 2)).toEqual({ start: 0, end: 1 });
  });

  it('does not count the fixed header as visible pitch content', () => {
    const header = 52;
    const visiblePitchHeight = 444 - header;
    const fullPitchHeight = 836 - header;
    expect(measurePitchViewport(196, visiblePitchHeight, fullPitchHeight)).toEqual({ start: 0.25, end: 0.75 });
    expect(resolvePitchViewport({ start: 0.25, end: 0.75 }, visiblePitchHeight)).toEqual({ zoom: 2, scrollTop: 196 });
  });

  it('clamps scroll rounding at either end and handles a fitted or empty viewport', () => {
    expect(measurePitchViewport(-1, 400, 800)).toEqual({ start: 0, end: 0.5 });
    expect(measurePitchViewport(401, 400, 800)).toEqual({ start: 0.5, end: 1 });
    expect(measurePitchViewport(0, 400, 400)).toEqual({ start: 0, end: 1 });
    expect(measurePitchViewport(0, 0, 0)).toEqual({ start: 0, end: 1 });
  });
});
