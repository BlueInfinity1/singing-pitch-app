export const MIN_LOOP_BEATS = 0.25;

export interface LoopRange { start: number; end: number }
export type LoopDragMode = 'create' | 'start' | 'end' | 'move';

export function clampBeat(beat: number, totalBeats: number): number {
  return Math.max(0, Math.min(totalBeats, beat));
}

export function normalizeLoop(start: number, end: number, totalBeats: number): LoopRange {
  const minimum = Math.min(MIN_LOOP_BEATS, totalBeats);
  const safeStart = clampBeat(start, totalBeats - minimum);
  return { start: safeStart, end: Math.min(totalBeats, Math.max(end, safeStart + minimum)) };
}

export function dragLoop(
  mode: LoopDragMode, initial: LoopRange, anchor: number, current: number,
  totalBeats: number, snap: boolean,
): LoopRange {
  const point = (beat: number) => clampBeat(snap ? Math.round(beat) : beat, totalBeats);
  const minimum = snap ? 1 : MIN_LOOP_BEATS;
  if (mode === 'move') {
    const delta = snap ? Math.round(current - anchor) : current - anchor;
    const duration = initial.end - initial.start;
    const start = clampBeat(initial.start + delta, totalBeats - duration);
    return { start, end: start + duration };
  }
  if (mode === 'start') {
    const latest = snap ? Math.floor(initial.end - MIN_LOOP_BEATS) : initial.end - MIN_LOOP_BEATS;
    return normalizeLoop(Math.min(point(current), latest), initial.end, totalBeats);
  }
  if (mode === 'end') {
    const earliest = snap ? Math.ceil(initial.start + MIN_LOOP_BEATS) : initial.start + MIN_LOOP_BEATS;
    return normalizeLoop(initial.start, Math.max(point(current), earliest), totalBeats);
  }
  let start = Math.min(point(anchor), point(current));
  const end = Math.min(totalBeats, Math.max(point(anchor), point(current), start + minimum));
  if (end - start < Math.min(minimum, totalBeats)) start = Math.max(0, snap ? Math.floor(end - minimum) : end - minimum);
  return normalizeLoop(start, end, totalBeats);
}

export function formatTime(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const minutes = Math.floor(milliseconds / 60000);
  const remainder = ((milliseconds % 60000) / 1000).toFixed(3).padStart(6, '0');
  return `${minutes}:${remainder}`;
}

export function parseTime(value: string): number | null {
  const match = /^(\d+):([0-5]?\d(?:[.,]\d{1,3})?)$/.exec(value.trim());
  if (!match) return null;
  const seconds = Number(match[1]) * 60 + Number(match[2].replace(',', '.'));
  return Number.isFinite(seconds) ? seconds : null;
}

export function parseDecimal(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}
