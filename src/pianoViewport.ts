export const MAX_VERTICAL_ZOOM = 8;

export interface PitchViewport {
  start: number;
  end: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function fitLoopViewport(range: { start: number; end: number }, totalBeats: number, visibleWidth: number, minimumZoom: number, maximumZoom: number) {
  const span = Math.max(0.25, range.end - range.start);
  const padding = Math.min(2, Math.max(0.5, span * 0.08));
  const paddedStart = Math.max(0, range.start - padding);
  const paddedEnd = Math.min(totalBeats, range.end + padding);
  const zoom = clamp(visibleWidth / (42 * (paddedEnd - paddedStart)), minimumZoom, maximumZoom);
  const maximumLeft = Math.max(0, totalBeats * 42 * zoom - visibleWidth);
  const left = clamp((range.start + range.end) / 2 * 42 * zoom - visibleWidth / 2, 0, maximumLeft);
  return { zoom, left };
}

// Ratios describe pitches only. The sticky ruler never belongs to this range.
export function measurePitchViewport(scrollTop: number, visibleHeight: number, contentHeight: number): PitchViewport {
  if (contentHeight <= visibleHeight || visibleHeight <= 0) return { start: 0, end: 1 };
  const span = visibleHeight / contentHeight;
  const start = clamp(scrollTop / contentHeight, 0, 1 - span);
  return { start, end: start + span };
}

export function resizePitchViewport(initial: PitchViewport, edge: 'start' | 'end', delta: number): PitchViewport {
  const minimumSpan = 1 / MAX_VERTICAL_ZOOM;
  return edge === 'start'
    ? { start: clamp(initial.start + delta, 0, initial.end - minimumSpan), end: initial.end }
    : { start: initial.start, end: clamp(initial.end + delta, initial.start + minimumSpan, 1) };
}

export function resolvePitchViewport(range: PitchViewport, visibleHeight: number) {
  const zoom = clamp(1 / (range.end - range.start), 1, MAX_VERTICAL_ZOOM);
  return { zoom, scrollTop: range.start * visibleHeight * zoom };
}
