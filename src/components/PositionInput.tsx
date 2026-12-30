import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { MoveHorizontal } from 'lucide-react';
import { formatTime, parseDecimal, parseTime } from '../practice';
import { movePositionDrag, type PositionDrag, type PositionUnit } from '../positionDrag';

interface PositionInputProps {
  label: string;
  beat: number;
  bpm: number;
  unit: PositionUnit;
  min: number;
  max: number;
  revision: number;
  previewing: boolean;
  onChange: (beat: number) => void;
  onPreview: (beat: number | null) => void;
}

interface InputDrag {
  position: PositionDrag;
  pointerId: number;
  element: HTMLElement;
  committedBeat: number;
  draft: string | null;
  invalid: boolean;
}

export function PositionInput({ label, beat, bpm, unit, min, max, revision, previewing, onChange, onPreview }: PositionInputProps) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [textEdited, setTextEdited] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [dragPosition, setDragPosition] = useState<PositionDrag | null>(null);
  const gesture = useRef<InputDrag | null>(null);
  const ignoreClick = useRef(false);
  const previewCallback = useRef(onPreview);
  useLayoutEffect(() => { previewCallback.current = onPreview; }, [onPreview]);
  const cancel = useRef(false);
  const editBpm = useRef(bpm);
  const originalText = useRef('');
  const displayedBeat = dragPosition?.value ?? beat;
  const value = unit === 'time' ? formatTime(displayedBeat * 60 / (dragPosition?.bpm ?? bpm)) : String(Number(displayedBeat.toFixed(4)));
  const parsedDraft = () => {
    if (draft === null || draft === originalText.current) return beat;
    const parsed = unit === 'time' ? parseTime(draft) : parseDecimal(draft);
    const nextBeat = parsed === null ? null : unit === 'time' ? parsed * editBpm.current / 60 : parsed;
    // Allow the rounding inherent in displaying milliseconds / four decimal beats.
    const tolerance = unit === 'time' ? editBpm.current / 120000 : 0.00005;
    return nextBeat === null || nextBeat < min - tolerance || nextBeat > max + tolerance
      ? null : Math.max(min, Math.min(max, nextBeat));
  };
  const commit = () => {
    if (gesture.current) return;
    if (cancel.current || draft === null || draft === originalText.current) {
      cancel.current = false;
      setDraft(null);
      setTextEdited(false);
      setInvalid(false);
      return;
    }
    const nextBeat = parsedDraft();
    if (nextBeat === null) {
      setInvalid(true);
      return;
    }
    onChange(nextBeat);
    setDraft(null);
    setTextEdited(false);
    setInvalid(false);
  };

  const cancelDrag = useCallback(() => {
    const drag = gesture.current;
    if (!drag) return;
    gesture.current = null;
    ignoreClick.current = true;
    setDragPosition(null);
    setDraft(drag.draft);
    setInvalid(drag.invalid);
    previewCallback.current(null);
    if (drag.element.hasPointerCapture(drag.pointerId)) drag.element.releasePointerCapture(drag.pointerId);
  }, []);
  const synchronize = useRef(() => {});
  useLayoutEffect(() => {
    synchronize.current = () => {
      cancelDrag();
      setDraft(null); setInvalid(false); setTextEdited(false);
      originalText.current = value;
      editBpm.current = bpm;
      cancel.current = false;
    };
  });
  // External selections and undo replace stale drafts without remounting the
  // input or losing keyboard focus. A field's own live drag remains in control.
  useLayoutEffect(() => { synchronize.current(); }, [revision]);
  useLayoutEffect(() => {
    if (previewing && !gesture.current) synchronize.current();
  }, [previewing]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && gesture.current) { event.preventDefault(); event.stopPropagation(); cancelDrag(); }
    };
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', cancelDrag);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', cancelDrag);
      if (gesture.current) previewCallback.current(null);
    };
  }, [cancelDrag]);

  const beginDrag = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || gesture.current || (event.currentTarget === input.current && document.activeElement === input.current)) return;
    event.preventDefault();
    ignoreClick.current = false;
    gesture.current = {
      position: { startX: event.clientX, lastX: event.clientX, value: parsedDraft() ?? beat, min, max, unit, bpm, moved: false },
      pointerId: event.pointerId, element: event.currentTarget, committedBeat: beat, draft, invalid,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (event.currentTarget !== input.current) event.currentTarget.focus({ preventScroll: true });
  };
  const moveDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = movePositionDrag(drag.position, event.clientX, event.shiftKey);
    const changed = next.moved && (!drag.position.moved || next.value !== drag.position.value);
    drag.position = next;
    if (changed) {
      setDraft(null); setInvalid(false); setDragPosition(next);
      onPreview(next.value);
    }
  };
  const finishDrag = (event: PointerEvent<HTMLElement>) => {
    const drag = gesture.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const next = movePositionDrag(drag.position, event.clientX, event.shiftKey);
    if (next.moved) {
      input.current?.blur();
      setDraft(null); setInvalid(false);
      if (Math.abs(next.value - drag.committedBeat) > 1e-8) onChange(next.value);
    }
    gesture.current = null;
    ignoreClick.current = next.moved;
    setDragPosition(null);
    onPreview(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const cancelPointer = (event: PointerEvent<HTMLElement>) => {
    if (gesture.current?.pointerId === event.pointerId) cancelDrag();
  };
  const dragEvents = { onPointerDown: beginDrag, onPointerMove: moveDrag, onPointerUp: finishDrag, onPointerCancel: cancelPointer, onLostPointerCapture: cancelPointer };
  const dragHint = 'Vedä vasemmalle tai oikealle. Shift hienosäätää, Esc peruu. Klikkaa numeroa kirjoittaaksesi.';

  return (
    <div className={`loop-position-field ${dragPosition !== null ? 'is-scrubbing' : ''}`}>
      <label htmlFor={inputId}>{label} · {unit === 'time' ? 'min:s' : 'biitti'}</label>
      <div className="position-input-control">
      <input
        ref={input} id={inputId}
        type="text"
        inputMode={unit === 'time' ? 'text' : 'decimal'}
        value={draft ?? value}
        aria-label={`${label} (${unit === 'time' ? 'minuutit ja sekunnit' : 'biitit'})`}
        aria-invalid={invalid}
        data-undo-scope={textEdited ? 'text' : 'practice'}
        title={dragHint}
        {...dragEvents}
        onClick={event => {
          if (ignoreClick.current) { ignoreClick.current = false; event.preventDefault(); return; }
          if (document.activeElement !== input.current) input.current?.focus();
        }}
        onFocus={(event) => {
          setTextEdited(false);
          editBpm.current = bpm;
          originalText.current = event.target.value;
          setDraft(event.target.value);
          event.target.select();
        }}
        onChange={(event) => { setDraft(event.target.value); setInvalid(false); setTextEdited(true); }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') { cancel.current = true; event.currentTarget.blur(); }
        }}
      />
      <button type="button" className="position-drag-handle" role="slider" aria-orientation="horizontal"
        aria-label={`Säädä ${label} vetämällä`} aria-valuemin={min} aria-valuemax={max} aria-valuenow={displayedBeat}
        aria-valuetext={unit === 'time' ? value : `${value} biittiä`} title={dragHint} {...dragEvents}
        onClick={event => {
          if (ignoreClick.current) { ignoreClick.current = false; event.preventDefault(); return; }
          input.current?.focus(); input.current?.select();
        }}
        onKeyDown={event => {
          if (gesture.current) return;
          ignoreClick.current = false;
          if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
          event.preventDefault(); event.stopPropagation();
          const step = (unit === 'time' ? bpm / 60 : 1) * (event.shiftKey ? 0.1 : 1);
          const next = Math.max(min, Math.min(max, beat + (event.key === 'ArrowLeft' ? -step : step)));
          if (next !== beat) { setDraft(null); setInvalid(false); onChange(next); }
        }}><MoveHorizontal size={14} aria-hidden="true" /></button>
      </div>
      {invalid && <small role="alert">{unit === 'time' ? 'Syötä aika muodossa 0:00.000' : 'Syötä biittikohta'} rajojen sisällä. Esc peruu.</small>}
    </div>
  );
}
