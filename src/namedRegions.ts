import { MIN_LOOP_BEATS, parseDecimal } from './practice';
import type { PracticeRegion } from './types';

export interface RegionDraft { name: string; start: string; end: string; voiceTrackId: string }
export type RegionErrors = Partial<Record<'name' | 'start' | 'end', string>>;

export function validateRegionDraft(draft: RegionDraft, totalBeats: number) {
  const errors: RegionErrors = {};
  const name = draft.name.trim(), startBeat = parseDecimal(draft.start), endBeat = parseDecimal(draft.end);
  if (!name) errors.name = 'Anna alueelle nimi.';
  else if (name.length > 80) errors.name = 'Nimi saa olla enintään 80 merkkiä.';
  if (startBeat === null || startBeat < 0 || startBeat > totalBeats - MIN_LOOP_BEATS) errors.start = `Anna alkubiitti väliltä 0–${totalBeats - MIN_LOOP_BEATS}.`;
  if (endBeat === null || endBeat > totalBeats || endBeat < MIN_LOOP_BEATS) errors.end = `Anna loppubiitti väliltä ${MIN_LOOP_BEATS}–${totalBeats}.`;
  else if (startBeat !== null && endBeat < startBeat + MIN_LOOP_BEATS) errors.end = 'Lopun pitää olla vähintään 0,25 biittiä alun jälkeen.';
  return { errors, value: Object.keys(errors).length ? null : { name, startBeat: startBeat!, endBeat: endBeat!, voiceTrackId: draft.voiceTrackId } };
}

export function moveRegion(regions: PracticeRegion[], id: string, targetId: string, placement: 'before' | 'after'): PracticeRegion[] {
  const region = regions.find(item => item.id === id);
  if (!region || id === targetId || !regions.some(item => item.id === targetId)) return regions;
  const next = regions.filter(item => item.id !== id);
  const index = next.findIndex(item => item.id === targetId) + (placement === 'after' ? 1 : 0);
  next.splice(index, 0, region);
  return next.every((item, i) => item === regions[i]) ? regions : next;
}

export const regionSearchText = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fi').trim();
export const regionBeat = (value: number) => String(Number(value.toFixed(4)));
