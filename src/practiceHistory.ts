import type { PracticeRegion, TrackLyrics } from './types';

export interface PracticeEditState {
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
  voiceTrackId: string;
  regions: PracticeRegion[];
  lyrics?: TrackLyrics[];
}

export type PracticeEditPatch = Partial<PracticeEditState>;
interface Edit { label: string; before: PracticeEditPatch; after: PracticeEditPatch }

const copyPatch = (patch: PracticeEditPatch): PracticeEditPatch => ({
  ...patch,
  ...(patch.regions ? { regions: patch.regions.map(region => ({ ...region })) } : {}),
  ...(patch.lyrics ? { lyrics: patch.lyrics.map(lyrics => ({ ...lyrics, tokens: lyrics.tokens.map(token => ({ ...token })) })) } : {}),
});

const sameRegions = (a: PracticeRegion[], b: PracticeRegion[]) => a.length === b.length && a.every((region, index) => {
  const other = b[index];
  return region.id === other.id && region.name === other.name && region.voiceTrackId === other.voiceTrackId
    && region.startBeat === other.startBeat && region.endBeat === other.endBeat;
});

// Only committed changes are recorded. A pointer gesture, including all previews,
// produces one edit; patches leave unrelated practice settings untouched.
export class PracticeHistory {
  private past: Edit[] = [];
  private future: Edit[] = [];
  constructor(private readonly limit = 100) {}

  get undoLabel() { return this.past.at(-1)?.label; }
  get redoLabel() { return this.future.at(-1)?.label; }

  record(before: PracticeEditState, after: PracticeEditState, label: string): boolean {
    const oldPatch: PracticeEditPatch = {}, newPatch: PracticeEditPatch = {};
    if (before.loopStart !== after.loopStart) { oldPatch.loopStart = before.loopStart; newPatch.loopStart = after.loopStart; }
    if (before.loopEnd !== after.loopEnd) { oldPatch.loopEnd = before.loopEnd; newPatch.loopEnd = after.loopEnd; }
    if (before.loopEnabled !== after.loopEnabled) { oldPatch.loopEnabled = before.loopEnabled; newPatch.loopEnabled = after.loopEnabled; }
    if (before.voiceTrackId !== after.voiceTrackId) { oldPatch.voiceTrackId = before.voiceTrackId; newPatch.voiceTrackId = after.voiceTrackId; }
    if (!sameRegions(before.regions, after.regions)) { oldPatch.regions = before.regions; newPatch.regions = after.regions; }
    if (JSON.stringify(before.lyrics ?? []) !== JSON.stringify(after.lyrics ?? [])) { oldPatch.lyrics = before.lyrics ?? []; newPatch.lyrics = after.lyrics ?? []; }
    if (!Object.keys(oldPatch).length) return false;
    this.past.push({ label, before: copyPatch(oldPatch), after: copyPatch(newPatch) });
    if (this.past.length > this.limit) this.past.shift();
    this.future = [];
    return true;
  }

  undo() {
    const edit = this.past.pop();
    if (!edit) return null;
    this.future.push(edit);
    return { label: edit.label, patch: copyPatch(edit.before) };
  }

  redo() {
    const edit = this.future.pop();
    if (!edit) return null;
    this.past.push(edit);
    return { label: edit.label, patch: copyPatch(edit.after) };
  }

  clear() { this.past = []; this.future = []; }
}
