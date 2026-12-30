import { analyzeTake } from './feedback';
import { vocalShiftInSemitones } from './vocalShift';
import type { FeedbackSettings, MidiTrackData, PracticeRegion, PracticeTake, RepetitionSettings, TakeFeedback } from './types';

export const DEFAULT_REPETITION: RepetitionSettings = { restSeconds: 0, countInEachLoop: false, adaptiveEnabled: false, successesRequired: 3, bpmStep: 5, maxBpm: 120 };
export const sameRange = (a: { startBeat: number; endBeat: number }, b: { startBeat: number; endBeat: number }) => Math.abs(a.startBeat - b.startBeat) < 0.02 && Math.abs(a.endBeat - b.endBeat) < 0.02;

export function successfulTake(result: TakeFeedback): boolean {
  const durations = result.notes.filter(note => note.durationOk !== null);
  return result.notes.length > 0 && result.coverage >= 80 && (result.pitchAccuracy ?? 0) >= 90
    && result.timingNotes > 0 && result.notesOnTime / result.timingNotes >= 0.8
    && durations.length > 0 && durations.filter(note => note.durationOk).length / durations.length >= 0.8;
}

export function nextTempo(settings: RepetitionSettings, bpm: number, streak: number, successful: boolean) {
  const next = successful ? streak + 1 : 0;
  if (!settings.adaptiveEnabled || !successful) return { bpm, streak: 0, increased: false };
  if (next < settings.successesRequired || bpm >= settings.maxBpm) return { bpm, streak: Math.min(next, settings.successesRequired), increased: false };
  return { bpm: Math.min(settings.maxBpm, Math.round((bpm + settings.bpmStep) * 10) / 10), streak: 0, increased: true };
}

export function difficultPassages(result: TakeFeedback, totalBeats: number) {
  const ranked = result.notes.filter(note => note.coverage >= 20 && (!note.pitchOk || note.onsetOk === false || note.durationOk === false))
    .map(note => ({
      noteId: note.noteId, startBeat: Math.max(0, note.startBeat - 0.5), endBeat: Math.min(totalBeats, note.endBeat + 0.5),
      reason: [!note.pitchOk && 'sävelpuhtaus', note.onsetOk === false && 'aloitus', note.durationOk === false && 'kesto'].filter(Boolean).join(', '),
      severity: (100 - (note.pitchAccuracy ?? 0)) + (note.onsetOk === false ? 35 : 0) + (note.durationOk === false ? 25 : 0),
    })).sort((a, b) => b.severity - a.severity);
  const picked: typeof ranked = [];
  for (const suggestion of ranked) {
    if (!picked.some(other => other.startBeat < suggestion.endBeat && suggestion.startBeat < other.endBeat)) picked.push(suggestion);
    if (picked.length === 3) break;
  }
  return picked;
}

export function regionHistory(takes: PracticeTake[], region: PracticeRegion, track: MidiTrackData | undefined, feedback: FeedbackSettings, transpose: number, vocalShift: number) {
  return takes.filter(take => take.voiceTrackId === region.voiceTrackId && sameRange(take, region)
    && take.transpose === transpose && vocalShiftInSemitones(take) === vocalShift && Number.isFinite(Date.parse(take.createdAt)))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map(take => ({ take, result: analyzeTake(take, track, feedback) }));
}
