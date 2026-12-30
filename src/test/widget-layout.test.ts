import { describe, expect, it } from 'vitest';
import { MAX_WIDGET_HEIGHT, MIN_WIDGET_HEIGHT, moveWidget, readWidgetLayout, WIDGET_ORDERS, moveSidebarWidget, panelForWidget, readWorkspaceWidgetLayout } from '../widgetLayout';

describe('sidebar widget preferences', () => {
  it('puts tracks first by default and recovers from invalid storage', () => {
    for (const raw of [null, '', '{', 'null', 'true', '42']) {
      expect(readWidgetLayout(raw, 'left')).toEqual({ order: [...WIDGET_ORDERS.left], heights: {} });
    }
  });

  it('keeps saved ordering, ignores unknown IDs and appends newly available sections', () => {
    expect(readWidgetLayout(JSON.stringify({ order: ['recent', 'unknown', 'project', 'recent', 7] }), 'left').order)
      .toEqual(['recent', 'project', 'tracks', 'library']);
  });

  it('validates heights and never imports another panel’s settings', () => {
    const layout = readWidgetLayout(JSON.stringify({
      order: ['pitch'], heights: { tracks: 12, project: 20000, recent: 220.7, library: '300', pitch: 300 },
    }), 'left');
    expect(layout.heights).toEqual({ tracks: MIN_WIDGET_HEIGHT, project: MAX_WIDGET_HEIGHT, recent: 221 });
    expect(layout.order).toEqual(WIDGET_ORDERS.left);
  });

  it('moves before and after a target without losing hidden widgets', () => {
    const order = ['inspector', 'pitch', 'loop', 'training', 'transpose'];
    const moved = moveWidget(order, 'loop', 'pitch', 'before');
    expect(moved).toEqual(['inspector', 'loop', 'pitch', 'training', 'transpose']);
    expect(moveWidget(moved, 'loop', 'training', 'after')).toEqual(['inspector', 'pitch', 'training', 'loop', 'transpose']);
    expect(order).toEqual(['inspector', 'pitch', 'loop', 'training', 'transpose']);
  });

  it('ignores stale or self-targeted drops', () => {
    const order = [...WIDGET_ORDERS.left];
    expect(moveWidget(order, 'tracks', 'tracks', 'before')).toEqual(order);
    expect(moveWidget(order, 'removed', 'tracks', 'before')).toEqual(order);
    expect(moveWidget(order, 'tracks', 'removed', 'after')).toEqual(order);
  });

  it('restores a customized arrangement and heights after reload', () => {
    const layout = { order: ['library', 'tracks', 'project', 'recent'], heights: { tracks: 520, library: 260 } };
    expect(readWidgetLayout(JSON.stringify(layout), 'left')).toEqual(layout);
  });
});

describe('shared sidebar layout', () => {
  it('migrates both existing panels without losing ordering or custom heights', () => {
    const left = JSON.stringify({ order: ['library', 'tracks', 'project', 'recent'], heights: { tracks: 520 } });
    const right = JSON.stringify({ order: ['loop', 'training', 'pitch'], heights: { loop: 280 } });
    const layout = readWorkspaceWidgetLayout(null, left, right);
    expect(layout.panels.left).toEqual(['library', 'tracks', 'project', 'recent']);
    expect(layout.panels.right.slice(0, 3)).toEqual(['loop', 'training', 'pitch']);
    expect(layout.heights).toEqual({ tracks: 520, loop: 280 });
    expect(readWorkspaceWidgetLayout('{', left, right)).toEqual(layout);
  });

  it('moves left to right and back while keeping the widget height', () => {
    const original = { ...readWorkspaceWidgetLayout(null), heights: { tracks: 480 } };
    const right = moveSidebarWidget(original, 'tracks', 'right', 'loop', 'before');
    expect(right.panels.left).not.toContain('tracks');
    expect(right.panels.right).toEqual(['inspector', 'pitch', 'tracks', 'loop', 'training', 'timing-feedback', 'transpose', 'calibration']);
    expect(panelForWidget(right, 'tracks')).toBe('right');
    const left = moveSidebarWidget(right, 'tracks', 'left', 'project', 'before');
    expect(left).toEqual(original);
    expect(original.panels.left).toEqual(WIDGET_ORDERS.left);
    expect(right.heights).toBe(original.heights);
  });

  it('moves a right-side tool between left-side tools without duplicates', () => {
    const layout = moveSidebarWidget(readWorkspaceWidgetLayout(null), 'training', 'left', 'tracks', 'after');
    expect(layout.panels.left).toEqual(['tracks', 'training', 'project', 'library', 'recent']);
    expect(layout.panels.right).not.toContain('training');
    const all = [...layout.panels.left, ...layout.panels.right];
    expect(new Set(all).size).toBe(WIDGET_ORDERS.left.length + WIDGET_ORDERS.right.length);
  });

  it('supports a completely empty panel and drops back into it', () => {
    let layout = readWorkspaceWidgetLayout(null);
    for (const id of WIDGET_ORDERS.left) layout = moveSidebarWidget(layout, id, 'right', null);
    expect(layout.panels.left).toEqual([]);
    expect(readWorkspaceWidgetLayout(JSON.stringify(layout))).toEqual(layout);
    const returned = moveSidebarWidget(layout, 'tracks', 'left', null);
    expect(returned.panels.left).toEqual(['tracks']);
    expect(returned.panels.right).not.toContain('tracks');
  });

  it('preserves hidden tools and their destinations on save and reload', () => {
    let layout = readWorkspaceWidgetLayout(null);
    layout = moveSidebarWidget(layout, 'calibration', 'left', 'project', 'before');
    layout = moveSidebarWidget(layout, 'transpose', 'left', 'calibration', 'after');
    layout.heights = { calibration: 330, transpose: 170, tracks: 450 };
    const restored = readWorkspaceWidgetLayout(JSON.stringify(layout), '{}', '{}');
    expect(restored).toEqual(layout);
    expect(panelForWidget(restored, 'calibration')).toBe('left');
  });

  it('keeps same-panel reordering and hidden positions after a cross-panel move', () => {
    const moved = moveSidebarWidget(readWorkspaceWidgetLayout(null), 'tracks', 'right', 'pitch', 'before');
    const reordered = moveSidebarWidget(moved, 'tracks', 'right', 'training', 'after');
    expect(reordered.panels.right).toEqual(['inspector', 'pitch', 'loop', 'training', 'tracks', 'timing-feedback', 'transpose', 'calibration']);
    expect(reordered.panels.left).toEqual(moved.panels.left);
  });

  it('normalizes duplicate and unknown IDs across panels and restores omitted tools once', () => {
    const layout = readWorkspaceWidgetLayout(JSON.stringify({ version: 1,
      panels: { left: ['pitch', 'pitch', 'unknown', 7], right: ['pitch', 'tracks', 'tracks'] },
      heights: { pitch: 10, tracks: 9000, loop: '400', unknown: 300 },
    }));
    expect(layout.panels.left[0]).toBe('pitch');
    expect(layout.panels.right[0]).toBe('tracks');
    const all = [...layout.panels.left, ...layout.panels.right];
    expect(all.length).toBe(new Set(all).size);
    expect([...all].sort()).toEqual([...WIDGET_ORDERS.left, ...WIDGET_ORDERS.right].sort());
    expect(layout.heights).toEqual({ pitch: MIN_WIDGET_HEIGHT, tracks: MAX_WIDGET_HEIGHT });
  });

  it('falls back to saved legacy settings for an unsupported or partial workspace value', () => {
    const legacy = JSON.stringify({ order: ['project'], heights: { project: 240 } });
    for (const raw of ['null', 'true', '42', '{}', '{"version":2,"panels":{"left":[],"right":[]}}', '{"version":1,"panels":{"left":[]}}']) {
      expect(readWorkspaceWidgetLayout(raw, legacy)).toEqual(readWorkspaceWidgetLayout(null, legacy));
    }
  });

  it('ignores invalid, self-targeted and unchanged drops', () => {
    const layout = readWorkspaceWidgetLayout(null);
    expect(moveSidebarWidget(layout, 'missing', 'right', 'pitch')).toBe(layout);
    expect(moveSidebarWidget(layout, 'tracks', 'right', 'missing')).toBe(layout);
    expect(moveSidebarWidget(layout, 'tracks', 'right', 'project')).toBe(layout);
    expect(moveSidebarWidget(layout, 'tracks', 'left', 'tracks')).toBe(layout);
    expect(moveSidebarWidget(layout, 'tracks', 'left', 'project', 'before')).toBe(layout);
  });
});
