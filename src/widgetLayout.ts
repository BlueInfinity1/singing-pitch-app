export const WIDGET_ORDERS = {
  left: ['tracks', 'project', 'library', 'recent'],
  right: ['inspector', 'pitch', 'loop', 'training', 'timing-feedback', 'transpose', 'calibration'],
} as const;
export type WidgetPanel = keyof typeof WIDGET_ORDERS;
export interface WidgetLayout { order: string[]; heights: Record<string, number> }
export const MIN_WIDGET_HEIGHT = 120;
export const MAX_WIDGET_HEIGHT = 1200;
export const widgetHeight = (height: number) => Math.round(Math.max(MIN_WIDGET_HEIGHT, Math.min(MAX_WIDGET_HEIGHT, height)));

export function readWidgetLayout(raw: string | null, panel: WidgetPanel): WidgetLayout {
  const defaults: string[] = [...WIDGET_ORDERS[panel]];
  const result: WidgetLayout = { order: defaults, heights: {} };
  try {
    const value = JSON.parse(raw ?? '{}');
    if (!value || typeof value !== 'object') return result;
    const known = Array.isArray(value.order) ? value.order.filter((id: unknown): id is string => typeof id === 'string' && defaults.includes(id)) : [];
    result.order = [...new Set([...known, ...defaults])];
    for (const id of defaults) {
      const height = value.heights?.[id];
      if (typeof height === 'number' && Number.isFinite(height)) result.heights[id] = widgetHeight(height);
    }
  } catch { /* Invalid preferences use the default layout. */ }
  return result;
}

export function moveWidget(order: string[], id: string, target: string, placement: 'before' | 'after') {
  if (id === target || !order.includes(id) || !order.includes(target)) return order;
  const next = order.filter(value => value !== id);
  next.splice(next.indexOf(target) + (placement === 'after' ? 1 : 0), 0, id);
  return next;
}

export const WIDGET_LAYOUT_KEY = 'feathersing-widget-workspace';
export interface WorkspaceWidgetLayout {
  version: 1;
  panels: Record<WidgetPanel, string[]>;
  heights: Record<string, number>;
}
const allWidgetIds: readonly string[] = [...WIDGET_ORDERS.left, ...WIDGET_ORDERS.right];

export function readWorkspaceWidgetLayout(raw: string | null, legacyLeft: string | null = null, legacyRight: string | null = null): WorkspaceWidgetLayout {
  const left = readWidgetLayout(legacyLeft, 'left'), right = readWidgetLayout(legacyRight, 'right');
  const fallback: WorkspaceWidgetLayout = { version: 1, panels: { left: left.order, right: right.order }, heights: { ...left.heights, ...right.heights } };
  try {
    const value = JSON.parse(raw ?? 'null');
    if (value?.version !== 1 || !Array.isArray(value.panels?.left) || !Array.isArray(value.panels?.right)) return fallback;
    const result: WorkspaceWidgetLayout = { version: 1, panels: { left: [], right: [] }, heights: {} };
    const seen = new Set<string>();
    for (const panel of ['left', 'right'] as const) {
      for (const id of value.panels[panel]) {
        if (typeof id !== 'string' || !allWidgetIds.includes(id) || seen.has(id)) continue;
        result.panels[panel].push(id); seen.add(id);
      }
    }
    for (const panel of ['left', 'right'] as const) {
      for (const id of WIDGET_ORDERS[panel]) if (!seen.has(id)) result.panels[panel].push(id);
    }
    for (const id of allWidgetIds) {
      const height = value.heights?.[id];
      if (typeof height === 'number' && Number.isFinite(height)) result.heights[id] = widgetHeight(height);
    }
    return result;
  } catch { return fallback; }
}

export const panelForWidget = (layout: WorkspaceWidgetLayout, id: string): WidgetPanel => layout.panels.left.includes(id) ? 'left' : 'right';

export function moveSidebarWidget(layout: WorkspaceWidgetLayout, id: string, panel: WidgetPanel, target: string | null, placement: 'before' | 'after' = 'before'): WorkspaceWidgetLayout {
  if (!allWidgetIds.includes(id) || !layout.panels[panel] || target === id
    || (!layout.panels.left.includes(id) && !layout.panels.right.includes(id))
    || (target !== null && !layout.panels[panel].includes(target))) return layout;
  const panels = { left: layout.panels.left.filter(value => value !== id), right: layout.panels.right.filter(value => value !== id) };
  const index = target === null ? panels[panel].length : panels[panel].indexOf(target) + (placement === 'after' ? 1 : 0);
  panels[panel].splice(index, 0, id);
  if (panels.left.join('|') === layout.panels.left.join('|') && panels.right.join('|') === layout.panels.right.join('|')) return layout;
  return { ...layout, panels };
}
