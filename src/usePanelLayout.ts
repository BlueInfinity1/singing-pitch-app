import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { commitPanelResize, fitPanelWidths, MAIN_MINIMUM_WIDTH, PANEL_HANDLE_WIDTH, PANEL_MAXIMUM, PANEL_MINIMUM, panelEdgeWidth, readPanelLayout, type PanelSide } from './panelLayout';

const STORAGE_KEY = 'capella-panel-layout';
interface PanelDrag { side: PanelSide; x: number; width: number; pointerId: number }

export function usePanelLayout() {
  const [panels, setPanels] = useState(() => {
    try { return readPanelLayout(localStorage.getItem(STORAGE_KEY)); }
    catch { return readPanelLayout(null); }
  });
  const [windowWidth, setWindowWidth] = useState(window.innerWidth);
  const [preview, setPreview] = useState<{ side: PanelSide; width: number } | null>(null);
  const drag = useRef<PanelDrag | null>(null);
  useEffect(() => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(panels)); } catch { /* Keep the controls usable without storage. */ } }, [panels]);
  useEffect(() => { const resize = () => setWindowWidth(window.innerWidth); window.addEventListener('resize', resize); return () => window.removeEventListener('resize', resize); }, []);

  const widths = fitPanelWidths(panels, windowWidth);
  const maximumWidth = (side: PanelSide) => {
    const opposite = side === 'left' ? 'right' : 'left';
    return Math.min(PANEL_MAXIMUM, Math.max(1040, windowWidth) - MAIN_MINIMUM_WIDTH - PANEL_HANDLE_WIDTH - panelEdgeWidth(panels[`${opposite}Visible`]) - widths[opposite]);
  };
  const visible = { left: panels.leftVisible || preview?.side === 'left', right: panels.rightVisible || preview?.side === 'right' };
  const displayedWidths = { ...widths };
  if (preview) displayedWidths[preview.side] = Math.min(maximumWidth(preview.side), preview.width);
  const cancelDrag = () => { drag.current = null; setPreview(null); };
  const setVisible = (side: PanelSide, value: boolean) => {
    cancelDrag();
    setPanels(current => ({ ...current, [`${side}Visible`]: value }));
  };
  const widthAtPointer = (gesture: PanelDrag, clientX: number, canCollapse: boolean) => Math.max(canCollapse ? 0 : PANEL_MINIMUM[gesture.side],
    Math.min(maximumWidth(gesture.side), gesture.width + (clientX - gesture.x) * (gesture.side === 'left' ? 1 : -1)));
  const splitter = (side: PanelSide, canCollapse = true) => ({
    role: 'separator', tabIndex: panels[`${side}Visible`] ? 0 : -1, 'aria-orientation': 'vertical' as const,
    'aria-label': side === 'left' ? 'Vasemman sivupaneelin leveys' : 'Oikean sivupaneelin leveys',
    'aria-controls': `${side}-panel`,
    'aria-valuemin': canCollapse ? 0 : PANEL_MINIMUM[side], 'aria-valuemax': Math.round(maximumWidth(side)), 'aria-valuenow': Math.round(displayedWidths[side]),
    'aria-valuetext': panels[`${side}Visible`] || preview?.side === side ? `${Math.round(displayedWidths[side])} pikseliä` : 'Paneeli piilotettu',
    title: canCollapse ? 'Vedä leveyttä. Sulje vetämällä ikkunan reunaan. Enter piilottaa tai palauttaa, Esc peruu vedon.' : 'Vedä leveyttä. Kalibroinnin aikana paneeli pysyy näkyvissä.',
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || drag.current || !panels[`${side}Visible`]) return;
      event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { side, x: event.clientX, width: widths[side], pointerId: event.pointerId };
    },
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {
      const gesture = drag.current;
      if (!gesture || gesture.side !== side || gesture.pointerId !== event.pointerId || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      if (!preview && Math.abs(event.clientX - gesture.x) < 3) return;
      setPreview({ side, width: widthAtPointer(gesture, event.clientX, canCollapse) });
    },
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {
      const gesture = drag.current;
      if (!gesture || gesture.side !== side || gesture.pointerId !== event.pointerId) return;
      if (preview || Math.abs(event.clientX - gesture.x) >= 3) {
        const width = widthAtPointer(gesture, event.clientX, canCollapse);
        setPanels(current => commitPanelResize(current, side, width, maximumWidth(side), canCollapse));
      }
      cancelDrag();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    },
    onPointerCancel: (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.pointerId === event.pointerId) cancelDrag(); },
    onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => { if (drag.current?.pointerId === event.pointerId) cancelDrag(); },
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Escape' && drag.current) {
        event.preventDefault();
        const pointerId = drag.current.pointerId;
        cancelDrag();
        if (event.currentTarget.hasPointerCapture(pointerId)) event.currentTarget.releasePointerCapture(pointerId);
        return;
      }
      if (drag.current) return;
      if (event.key === 'Enter' || event.key === 'Home') {
        event.preventDefault();
        if (canCollapse) setVisible(side, event.key === 'Enter' && !panels[`${side}Visible`]);
        return;
      }
      if (event.key === 'End') {
        event.preventDefault();
        setPanels(current => commitPanelResize(current, side, maximumWidth(side), maximumWidth(side), canCollapse));
        return;
      }
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const delta = (event.key === 'ArrowLeft' ? -1 : 1) * (side === 'left' ? 1 : -1) * (event.shiftKey ? 40 : 10);
      if (!panels[`${side}Visible`]) { if (delta > 0) setVisible(side, true); return; }
      const width = canCollapse && delta < 0 && widths[side] <= PANEL_MINIMUM[side] ? 0 : widths[side] + delta;
      setPanels(current => commitPanelResize(current, side, width, maximumWidth(side), canCollapse));
    },
  });
  return { panels, visible, resizing: preview?.side ?? null, splitter, setVisible,
    columns: `${displayedWidths.left}px ${panelEdgeWidth(visible.left)}px minmax(0, 1fr) ${panelEdgeWidth(visible.right)}px ${displayedWidths.right}px` };
}
