import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useReducer, useRef, useState, type Dispatch, type KeyboardEvent, type PointerEvent, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, GripVertical, RotateCcw } from 'lucide-react';
import { MAX_WIDGET_HEIGHT, MIN_WIDGET_HEIGHT, moveSidebarWidget, panelForWidget, readWorkspaceWidgetLayout, widgetHeight, type WidgetPanel, type WorkspaceWidgetLayout } from '../widgetLayout';

type Handle = HTMLButtonElement | HTMLDivElement;
interface DropTarget { panel: WidgetPanel; id: string | null; placement: 'before' | 'after' }
interface WidgetNode { mount: HTMLElement; element: HTMLElement; title: string }
interface Gesture {
  id: string; kind: 'move' | 'resize'; startX: number; startY: number; x: number; y: number;
  height: number; width: number; offsetX: number; scrollTop: number; pointerId: number; moved: boolean;
}
interface Preview { id: string; title?: string; height?: number; x?: number; y?: number; width?: number; target?: DropTarget | null }
interface WidgetContextValue {
  layout: WorkspaceWidgetLayout; preview: Preview | null; announcement: string;
  registerWidget: (id: string, node: WidgetNode) => () => void;
  registerPanel: (panel: WidgetPanel, slot: HTMLElement) => () => void;
  visibleIds: (panel: WidgetPanel) => string[];
  begin: (event: PointerEvent<Handle>, id: string, kind: Gesture['kind']) => void;
  move: (event: PointerEvent<Handle>) => void;
  finish: (event: PointerEvent<Handle>) => void;
  cancelPointer: (event: PointerEvent<Handle>) => void;
  key: (event: KeyboardEvent<Handle>, id: string, kind: Gesture['kind']) => void;
  resetHeight: (id: string) => void;
  reset: () => void;
}
const WidgetContext = createContext<WidgetContextValue | null>(null);
function useWidgets() {
  const context = useContext(WidgetContext);
  if (!context) throw new Error('Widget requires a WidgetWorkspace.');
  return context;
}
const panelName = (panel: WidgetPanel) => panel === 'left' ? 'vasempaan' : 'oikeaan';

export function WidgetWorkspace({ layout, onChange, visible, onRevealPanel, children }: {
  layout: WorkspaceWidgetLayout; onChange: Dispatch<SetStateAction<WorkspaceWidgetLayout>>;
  visible: Record<WidgetPanel, boolean>; onRevealPanel: (panel: WidgetPanel) => void; children: ReactNode;
}) {
  const widgets = useRef(new Map<string, WidgetNode>());
  const slots = useRef(new Map<WidgetPanel, HTMLElement>());
  const [registryRevision, refreshRegistry] = useReducer(value => value + 1, 0);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const gesture = useRef<Gesture | null>(null);
  const animation = useRef(0);
  const tick = useRef<() => void>(() => {});
  const focusAfterMove = useRef<string | null>(null);
  const cancel = useCallback(() => {
    gesture.current = null; cancelAnimationFrame(animation.current); setPreview(null);
  }, []);
  const registerWidget = useCallback((id: string, node: WidgetNode) => {
    widgets.current.set(id, node); refreshRegistry();
    return () => {
      if (gesture.current?.id === id) cancel();
      widgets.current.delete(id); node.mount.remove(); refreshRegistry();
    };
  }, [cancel]);
  const registerPanel = useCallback((panel: WidgetPanel, slot: HTMLElement) => {
    slots.current.set(panel, slot); refreshRegistry();
    return () => { slots.current.delete(panel); };
  }, []);

  useLayoutEffect(() => {
    // Each widget owns one permanent portal container. Moving that container
    // preserves React instances, unfinished form fields and ongoing tool state.
    const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    for (const panel of ['left', 'right'] as const) {
      const slot = slots.current.get(panel);
      if (!slot) continue;
      let next: ChildNode | null = null;
      for (const id of [...layout.panels[panel]].reverse()) {
        const node = widgets.current.get(id);
        if (!node) continue;
        if (node.mount.parentElement !== slot || node.mount.nextSibling !== next) {
          const body = node.element.querySelector('.widget-body');
          const scrollTop = body?.scrollTop ?? 0;
          slot.insertBefore(node.mount, next);
          if (body) body.scrollTop = scrollTop;
        }
        next = node.mount;
      }
    }
    if (focusAfterMove.current) {
      const element = widgets.current.get(focusAfterMove.current)?.element;
      element?.querySelector<HTMLElement>('.widget-drag-handle')?.focus({ preventScroll: true });
      element?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      focusAfterMove.current = null;
    } else if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true });
  }, [layout, registryRevision, visible.left, visible.right]);

  useEffect(() => {
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('blur', cancel); cancelAnimationFrame(animation.current); };
  }, [cancel]);
  const visibleIds = (panel: WidgetPanel) => layout.panels[panel].filter(id => widgets.current.has(id));
  const scroller = (panel: WidgetPanel) => slots.current.get(panel)?.closest<HTMLElement>('[data-widget-scroll]');
  const dropAt = (id: string, x: number, y: number): DropTarget | null => {
    for (const panel of ['left', 'right'] as const) {
      if (!visible[panel]) {
        if (y >= 42 && y <= window.innerHeight && (panel === 'left' ? x >= 0 && x <= 28 : x >= window.innerWidth - 28 && x <= window.innerWidth))
          return { panel, id: null, placement: 'after' };
        continue;
      }
      const rect = scroller(panel)?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) continue;
      const others = visibleIds(panel).filter(value => value !== id);
      for (const target of others) {
        const bounds = widgets.current.get(target)!.element.getBoundingClientRect();
        if (y < bounds.top + bounds.height / 2) return { panel, id: target, placement: 'before' };
      }
      return { panel, id: others.at(-1) ?? null, placement: 'after' };
    }
    return null;
  };
  const resizedHeight = (drag: Gesture) => widgetHeight(drag.height + drag.y - drag.startY
    + (scroller(panelForWidget(layout, drag.id))?.scrollTop ?? 0) - drag.scrollTop);
  const updatePreview = () => {
    const drag = gesture.current;
    if (!drag?.moved) return;
    setPreview(drag.kind === 'resize' ? { id: drag.id, height: resizedHeight(drag) }
      : { id: drag.id, title: widgets.current.get(drag.id)?.title, x: Math.max(4, Math.min(window.innerWidth - drag.width - 4, drag.x - drag.offsetX)), y: drag.y,
        width: drag.width, target: dropAt(drag.id, drag.x, drag.y) });
  };
  useLayoutEffect(() => {
    tick.current = () => {
      const drag = gesture.current;
      if (!drag?.moved) return;
      const panel = drag.kind === 'resize' ? panelForWidget(layout, drag.id) : dropAt(drag.id, drag.x, drag.y)?.panel;
      const container = panel && visible[panel] ? scroller(panel) : null;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const speed = drag.y < rect.top + 40 ? -Math.min(12, (rect.top + 40 - drag.y) / 4)
        : drag.y > rect.bottom - 40 ? Math.min(12, (drag.y - rect.bottom + 40) / 4) : 0;
      const previous = container.scrollTop;
      if (speed) container.scrollTop += speed;
      if (container.scrollTop !== previous) updatePreview();
    };
  });
  const begin = (event: PointerEvent<Handle>, id: string, kind: Gesture['kind']) => {
    if (event.button !== 0 || gesture.current) return;
    const node = widgets.current.get(id);
    if (!node) return;
    const rect = node.element.getBoundingClientRect();
    event.preventDefault(); event.currentTarget.focus({ preventScroll: true }); event.currentTarget.setPointerCapture(event.pointerId);
    gesture.current = { id, kind, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY,
      height: rect.height, width: Math.min(320, rect.width), offsetX: event.clientX - rect.left,
      scrollTop: scroller(panelForWidget(layout, id))?.scrollTop ?? 0, pointerId: event.pointerId, moved: false };
    const frame = () => { tick.current(); if (gesture.current) animation.current = requestAnimationFrame(frame); };
    animation.current = requestAnimationFrame(frame);
  };
  const updatePointer = (event: PointerEvent<Handle>) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return null;
    drag.x = event.clientX; drag.y = event.clientY;
    drag.moved ||= (drag.kind === 'resize' ? Math.abs(drag.y - drag.startY) : Math.hypot(drag.x - drag.startX, drag.y - drag.startY)) >= 4;
    return drag;
  };
  const move = (event: PointerEvent<Handle>) => { if (updatePointer(event)) updatePreview(); };
  const moveTo = (id: string, target: DropTarget) => {
    const next = moveSidebarWidget(layout, id, target.panel, target.id, target.placement);
    if (next === layout) return;
    focusAfterMove.current = id; onChange(next); onRevealPanel(target.panel);
    const index = next.panels[target.panel].filter(value => widgets.current.has(value)).indexOf(id);
    setAnnouncement(`${widgets.current.get(id)?.title} siirretty ${panelName(target.panel)} sivupaneeliin, kohtaan ${index + 1}.`);
  };
  const finish = (event: PointerEvent<Handle>) => {
    const drag = updatePointer(event);
    if (!drag) return;
    const target = drag.moved && drag.kind === 'move' ? dropAt(drag.id, drag.x, drag.y) : null;
    const height = resizedHeight(drag);
    cancel();
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (drag.moved && drag.kind === 'resize') onChange(current => ({ ...current, heights: { ...current.heights, [drag.id]: height } }));
    else if (target) moveTo(drag.id, target);
  };
  const cancelPointer = (event: PointerEvent<Handle>) => { if (gesture.current?.pointerId === event.pointerId) cancel(); };
  const resetHeight = (id: string) => onChange(current => {
    const heights = { ...current.heights }; delete heights[id]; return { ...current, heights };
  });
  const key = (event: KeyboardEvent<Handle>, id: string, kind: Gesture['kind']) => {
    if (event.key === 'Escape' && gesture.current) {
      event.preventDefault(); event.stopPropagation();
      const pointerId = gesture.current.pointerId; cancel();
      if (event.currentTarget.hasPointerCapture(pointerId)) event.currentTarget.releasePointerCapture(pointerId);
      return;
    }
    if (gesture.current || event.altKey || event.ctrlKey || event.metaKey) return;
    if (kind === 'resize') {
      if (event.key === 'Enter') { event.preventDefault(); resetHeight(id); }
      else if (['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        const height = widgets.current.get(id)?.element.getBoundingClientRect().height ?? MIN_WIDGET_HEIGHT;
        onChange(current => ({ ...current, heights: { ...current.heights, [id]: widgetHeight(height + (event.key === 'ArrowUp' ? -1 : 1) * (event.shiftKey ? 48 : 16)) } }));
      }
      return;
    }
    const panel = panelForWidget(layout, id);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const targetPanel = event.key === 'ArrowLeft' ? 'left' : 'right';
      if (targetPanel !== panel) moveTo(id, { panel: targetPanel, id: null, placement: 'after' });
      return;
    }
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const ids = visibleIds(panel), index = ids.indexOf(id);
    const nextIndex = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1);
    if (ids[nextIndex]) moveTo(id, { panel, id: ids[nextIndex], placement: nextIndex < index ? 'before' : 'after' });
  };
  const reset = () => {
    cancel(); onChange(readWorkspaceWidgetLayout(null)); onRevealPanel('left'); onRevealPanel('right');
    setAnnouncement('Osioiden paikat ja koot palautettu molemmissa sivupaneeleissa.');
  };
  const context: WidgetContextValue = { layout, preview, announcement, registerWidget, registerPanel, visibleIds, begin, move, finish, cancelPointer, key, resetHeight, reset };
  return <WidgetContext.Provider value={context}>
    {children}
    <span className="sr-only" role="status">{announcement}</span>
    {preview?.y !== undefined && <>
      <div className="widget-drag-preview" style={{ top: preview.y - 16, left: preview.x, width: preview.width }} aria-hidden="true">
        <GripVertical size={14} /><span>{preview.title}</span>
        {preview.target && <small>→ {preview.target.panel === 'left' ? 'Vasen' : 'Oikea'}</small>}
      </div>
      {(['left', 'right'] as const).filter(panel => !visible[panel]).map(panel => <div key={panel}
        className={`widget-collapsed-drop ${panel} ${preview.target?.panel === panel ? 'is-target' : ''}`} aria-hidden="true">
        {panel === 'left' ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}<span>Siirrä {panelName(panel)} paneeliin</span>
      </div>)}
    </>}
  </WidgetContext.Provider>;
}

interface WidgetProps { id: string; title: string; children: ReactNode; actions?: ReactNode; defaultHeight?: number }
export function Widget({ id, title, children, actions, defaultHeight }: WidgetProps) {
  const { layout, preview, registerWidget, begin, move, finish, cancelPointer, key, resetHeight } = useWidgets();
  const [mount] = useState(() => { const element = document.createElement('div'); element.className = 'widget-mount'; return element; });
  const element = useRef<HTMLElement>(null);
  const [measuredHeight, setMeasuredHeight] = useState(MIN_WIDGET_HEIGHT);
  useLayoutEffect(() => registerWidget(id, { mount, element: element.current!, title }), [id, title, mount, registerWidget]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => {
      const height = Math.round(element.current?.getBoundingClientRect().height ?? 0);
      if (height > 0) setMeasuredHeight(height);
    });
    observer.observe(element.current!); return () => observer.disconnect();
  }, []);
  const height = preview?.id === id && preview.height !== undefined ? preview.height : layout.heights[id] ?? defaultHeight;
  const target = preview?.target;
  return createPortal(<section ref={element} className={`sidebar-widget widget-${id} ${preview?.id === id ? 'is-manipulating' : ''} ${target?.id === id ? `drop-${target.placement}` : ''}`}
    data-widget-id={id} aria-label={title} style={{ height }}>
    <header className="widget-heading">
      <button type="button" className="widget-drag-handle" aria-label={`Siirrä osiota ${title}`}
        title="Vedä paikkaan kummassa tahansa sivupaneelissa. Vasen/oikea-nuoli vaihtaa paneelia, ylös/alas järjestää. Esc peruu vedon."
        onPointerDown={event => begin(event, id, 'move')} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer}
        onKeyDown={event => key(event, id, 'move')}><GripVertical size={14} /><span>{title}</span></button>
      {actions && <div className="widget-heading-actions">{actions}</div>}
      {layout.heights[id] !== undefined && <button type="button" className="widget-height-reset" aria-label={`Palauta osion ${title} korkeus`} title="Palauta oletuskorkeus" onClick={() => resetHeight(id)}><RotateCcw size={12} /></button>}
    </header>
    <div className="widget-body">{children}</div>
    <div className="widget-resize-handle" role="separator" aria-orientation="horizontal" tabIndex={0} aria-label={`Osion ${title} korkeus`}
      aria-valuemin={MIN_WIDGET_HEIGHT} aria-valuemax={MAX_WIDGET_HEIGHT} aria-valuenow={height ?? measuredHeight}
      title="Vedä korkeutta. Nuolet säätävät, Enter tai kaksoisklikkaus palauttaa oletuksen, Esc peruu vedon."
      onPointerDown={event => begin(event, id, 'resize')} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancelPointer} onLostPointerCapture={cancelPointer}
      onDoubleClick={() => resetHeight(id)} onKeyDown={event => key(event, id, 'resize')} />
  </section>, mount);
}

export function WidgetStack({ panel, children }: { panel: WidgetPanel; children: ReactNode }) {
  const { preview, registerPanel, visibleIds, reset } = useWidgets();
  const slot = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => registerPanel(panel, slot.current!), [panel, registerPanel]);
  const empty = visibleIds(panel).length === 0;
  return <div className={`widget-stack ${preview?.y !== undefined ? 'is-reordering' : ''} ${preview?.target?.panel === panel ? 'is-drop-target' : ''}`} data-widget-panel={panel}>
    <div className="widget-slots" ref={slot} />
    {children}
    {empty && <div className="widget-empty">Vedä osio tähän</div>}
    <button type="button" className="widget-layout-reset" title="Palauta molempien sivupaneelien osioiden alkuperäiset paikat ja koot" onClick={reset}><RotateCcw size={12} /> Palauta osioiden asettelu</button>
  </div>;
}
