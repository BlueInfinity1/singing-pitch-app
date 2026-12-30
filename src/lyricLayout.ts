import type { LyricToken } from './types';

export interface LyricNoteRect {
  id: string;
  left: number;
  top: number;
  width: number;
  height: number;
}
export interface NearLyricsGeometry {
  notes: LyricNoteRect[];
  obstacles: LyricNoteRect[];
  top: number;
  rowHeight: number;
  editing?: boolean;
}
export interface LyricBounds { right: number; bottom: number }
export interface NearLyricBox {
  token: LyricToken;
  left: number;
  top: number;
  width: number;
  height: number;
  textWidth: number;
  rangeWidth: number;
  anchorY: number;
  anchorX: number;
  melisma: boolean;
}

const GAP = 2;
export const NEAR_LYRIC_HEIGHT = 20;
export const NEAR_LYRIC_FOOTER = 52;

// Positions are independent of playback and scroll: annotations must not jump
// when their current/selected styling changes. Measurements use the actual font.
export function layoutLyricsNearNotes(tokens: LyricToken[], geometry: NearLyricsGeometry,
  measureText: (text: string) => number): { boxes: NearLyricBox[]; bounds: LyricBounds } {
  const notes = new Map(geometry.notes.map(note => [note.id, note]));
  const pending = tokens.flatMap(token => {
    const start = notes.get(token.startNoteId ?? ''), end = notes.get(token.endNoteId ?? '');
    if (!start || !end) return [];
    const textWidth = Math.max(18, Math.ceil(measureText(token.text)) + 10);
    const rangeWidth = Math.max(4, end.left + end.width - start.left);
    const melisma = start.id !== end.id;
    return [{ token, left: start.left, top: start.top + start.height + 4,
      width: melisma ? Math.max(rangeWidth, textWidth) : textWidth,
      height: NEAR_LYRIC_HEIGHT + (geometry.editing ? 14 : 0), textWidth, rangeWidth, melisma,
      anchorX: start.left + Math.min(8, start.width / 2), anchorY: start.top + start.height }];
  }).sort((a, b) => a.left - b.left);

  // Level short, nearby syllables of the same phrase when that stays close to
  // the melody. Large leaps keep their own preferred height.
  for (let first = 0; first < pending.length;) {
    let last = first + 1, baseline = pending[first].top;
    while (last < pending.length && pending[last].token.line === pending[first].token.line
      && pending[last].left - pending[first].left <= 160
      && pending[last].left - pending[last - 1].left <= 70
      && pending[last].left >= pending[last - 1].left + pending[last - 1].width + GAP
      && Math.abs(pending[last].top - pending[first].top) <= geometry.rowHeight * 2) {
      baseline = Math.max(baseline, pending[last].top); last++;
    }
    for (let index = first; index < last; index++) pending[index].top = baseline;
    first = last;
  }

  // Index horizontal spans, so distant notes/words do not enter collision work.
  const bins = new Map<number, LyricNoteRect[]>();
  const binWidth = 128;
  const add = (rect: LyricNoteRect) => {
    for (let key = Math.floor(rect.left / binWidth); key <= Math.floor((rect.left + rect.width + GAP) / binWidth); key++) {
      const bucket = bins.get(key) ?? []; bucket.push(rect); bins.set(key, bucket);
    }
  };
  geometry.obstacles.forEach(add);
  const boxes: NearLyricBox[] = [];
  const bounds = { right: 0, bottom: 0 };
  for (const box of pending) {
    const candidates = new Set<LyricNoteRect>();
    for (let key = Math.floor(box.left / binWidth); key <= Math.floor((box.left + box.width + GAP) / binWidth); key++)
      bins.get(key)?.forEach(rect => candidates.add(rect));
    const blockers = [...candidates].filter(rect => box.left < rect.left + rect.width + GAP && box.left + box.width + GAP > rect.left)
      .sort((a, b) => a.top - b.top);
    for (const rect of blockers) {
      if (box.top < rect.top + rect.height + GAP && box.top + box.height + GAP > rect.top)
        box.top = rect.top + rect.height + GAP;
    }
    boxes.push(box);
    add({ ...box, id: box.token.id });
    bounds.right = Math.max(bounds.right, box.left + box.width + 8);
    bounds.bottom = Math.max(bounds.bottom, box.top + box.height + 8);
  }
  return { boxes, bounds };
}
