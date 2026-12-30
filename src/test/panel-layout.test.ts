import { describe, expect, it } from 'vitest';
import { commitPanelResize, DEFAULT_PANELS, fitPanelWidths, panelEdgeWidth, readPanelLayout } from '../panelLayout';

describe('collapsible side panels', () => {
  it.each(['left', 'right'] as const)('remembers the last usable %s width when collapsed', side => {
    const resized = commitPanelResize(DEFAULT_PANELS, side, 350, 480);
    const collapsed = commitPanelResize(resized, side, 12, 480);
    expect(collapsed[`${side}Visible`]).toBe(false);
    expect(collapsed[side]).toBe(350);
    const restored = { ...collapsed, [`${side}Visible`]: true };
    expect(fitPanelWidths(restored, 1440)[side]).toBe(350);
    expect(DEFAULT_PANELS[`${side}Visible`]).toBe(true);
  });

  it('keeps normal resizing readable and within the available space', () => {
    expect(commitPanelResize(DEFAULT_PANELS, 'left', 100, 400)).toMatchObject({ left: 220, leftVisible: true });
    expect(commitPanelResize(DEFAULT_PANELS, 'right', 1000, 360)).toMatchObject({ right: 360, rightVisible: true });
  });

  it('keeps calibration controls visible when collapsing is locked', () => {
    expect(commitPanelResize(DEFAULT_PANELS, 'right', 0, 480, false)).toMatchObject({ right: 260, rightVisible: true });
  });

  it('preserves old stored widths and visibility across restarts', () => {
    const saved = { left: 340, right: 390, leftVisible: false, rightVisible: false };
    expect(readPanelLayout(JSON.stringify(saved))).toEqual(saved);
    expect(fitPanelWidths(saved, 1060)).toEqual({ left: 0, right: 0 });
    expect(panelEdgeWidth(false)).toBe(0);
  });

  it('fits restored panels in a small window without squeezing the score', () => {
    const panels = { ...DEFAULT_PANELS, left: 480, right: 480 };
    const widths = fitPanelWidths(panels, 1040);
    expect(widths.left).toBeGreaterThanOrEqual(220);
    expect(widths.right).toBeGreaterThanOrEqual(260);
    expect(1040 - widths.left - widths.right - 2 * panelEdgeWidth(true)).toBeCloseTo(440);
    expect(panels.left).toBe(480);
    expect(panels.right).toBe(480);
  });

  it('recovers safely from missing or invalid preferences', () => {
    for (const raw of [null, '{broken', 'null', '{}']) expect(readPanelLayout(raw)).toEqual(DEFAULT_PANELS);
    expect(readPanelLayout('{"left":0,"right":999,"leftVisible":false}')).toEqual({ left: 220, right: 480, leftVisible: false, rightVisible: true });
  });
});
