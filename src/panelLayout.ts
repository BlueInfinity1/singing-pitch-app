export type PanelSide = 'left' | 'right';
export interface PanelLayout { left: number; right: number; leftVisible: boolean; rightVisible: boolean }
export const DEFAULT_PANELS: PanelLayout = { left: 268, right: 312, leftVisible: true, rightVisible: true };
export const PANEL_MINIMUM = { left: 220, right: 260 };
export const PANEL_MAXIMUM = 480;
export const PANEL_COLLAPSE_WIDTH = 80;
export const PANEL_HANDLE_WIDTH = 8;
export const MAIN_MINIMUM_WIDTH = 440;

export function readPanelLayout(raw: string | null): PanelLayout {
  try {
    const value = JSON.parse(raw ?? '{}');
    return {
      left: Number.isFinite(value.left) ? Math.max(PANEL_MINIMUM.left, Math.min(PANEL_MAXIMUM, value.left)) : DEFAULT_PANELS.left,
      right: Number.isFinite(value.right) ? Math.max(PANEL_MINIMUM.right, Math.min(PANEL_MAXIMUM, value.right)) : DEFAULT_PANELS.right,
      leftVisible: typeof value.leftVisible === 'boolean' ? value.leftVisible : true,
      rightVisible: typeof value.rightVisible === 'boolean' ? value.rightVisible : true,
    };
  } catch { return { ...DEFAULT_PANELS }; }
}

export function panelEdgeWidth(visible: boolean) {
  return visible ? PANEL_HANDLE_WIDTH : 0;
}

export function fitPanelWidths(panels: PanelLayout, windowWidth: number) {
  let left = panels.leftVisible ? panels.left : 0;
  let right = panels.rightVisible ? panels.right : 0;
  const available = Math.max(1040, windowWidth) - MAIN_MINIMUM_WIDTH - panelEdgeWidth(panels.leftVisible) - panelEdgeWidth(panels.rightVisible);
  const excess = Math.max(0, left + right - available);
  const leftRoom = Math.max(0, left - PANEL_MINIMUM.left), rightRoom = Math.max(0, right - PANEL_MINIMUM.right);
  if (excess && leftRoom + rightRoom) {
    left -= excess * leftRoom / (leftRoom + rightRoom);
    right -= excess * rightRoom / (leftRoom + rightRoom);
  }
  return { left, right };
}

export function commitPanelResize(panels: PanelLayout, side: PanelSide, width: number, maximum: number, canCollapse = true): PanelLayout {
  // Collapsing preserves the last usable width for the restore arrow.
  if (canCollapse && width < PANEL_COLLAPSE_WIDTH) return { ...panels, [`${side}Visible`]: false };
  return { ...panels, [side]: Math.max(PANEL_MINIMUM[side], Math.min(maximum, width)), [`${side}Visible`]: true };
}
