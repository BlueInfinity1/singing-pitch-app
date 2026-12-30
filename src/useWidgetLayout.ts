import { useEffect, useState } from 'react';
import { panelForWidget, readWorkspaceWidgetLayout, WIDGET_LAYOUT_KEY } from './widgetLayout';

export function useWidgetLayout() {
  const [layout, setLayout] = useState(() => {
    try {
      return readWorkspaceWidgetLayout(localStorage.getItem(WIDGET_LAYOUT_KEY),
        localStorage.getItem('feathersing-widgets-left'), localStorage.getItem('feathersing-widgets-right'));
    } catch { return readWorkspaceWidgetLayout(null); }
  });
  useEffect(() => {
    try { localStorage.setItem(WIDGET_LAYOUT_KEY, JSON.stringify(layout)); }
    catch { /* The arrangement remains usable when storage is unavailable. */ }
  }, [layout]);
  return { layout, setLayout, panelFor: (id: string) => panelForWidget(layout, id) };
}
