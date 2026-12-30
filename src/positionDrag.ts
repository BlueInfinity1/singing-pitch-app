export type PositionUnit = 'beats' | 'time';
export interface PositionDrag {
  startX: number;
  lastX: number;
  value: number;
  min: number;
  max: number;
  unit: PositionUnit;
  bpm: number;
  moved: boolean;
}

// Twenty pixels changes one beat (or one second). Shift makes movement ten times finer.
export function movePositionDrag(drag: PositionDrag, clientX: number, fine: boolean): PositionDrag {
  if (!drag.moved && Math.abs(clientX - drag.startX) < 4) return drag;
  const beatsPerUnit = drag.unit === 'time' ? drag.bpm / 60 : 1;
  const delta = (clientX - drag.lastX) * beatsPerUnit / (fine ? 200 : 20);
  const value = Math.max(drag.min, Math.min(drag.max, Number((drag.value + delta).toFixed(9))));
  // Rebase at every event, including at the bounds, so reversing or changing Shift never jumps.
  return { ...drag, lastX: clientX, value, moved: true };
}
