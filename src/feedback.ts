import type { FeedbackSettings, MidiTrackData, NoteFeedback, PracticeTake, TakeFeedback } from './types';
import { vocalShiftInSemitones } from './vocalShift';

export const DEFAULT_FEEDBACK: FeedbackSettings = {
  pitchToleranceCents: 25, onsetToleranceMs: 150, durationTolerancePercent: 20, mode: 'live',
};

// Keep missing/unvoiced frames in the analysis. Silence is missing coverage,
// never a perfectly in-tune sample. Long gaps cannot stand in for held notes.
export function analyzeTake(take: PracticeTake, track: MidiTrackData | undefined, settings: FeedbackSettings): TakeFeedback {
  if (!track) return { notes: [], pitchAccuracy: null, coverage: 0, notesInTune: 0, notesOnTime: 0, timingNotes: 0 };
  const beatsPerSecond = take.bpm / 60;
  const vocalShift = vocalShiftInSemitones(take);
  const frameWidth = beatsPerSecond / 30;
  const maxGap = beatsPerSecond * 0.12;
  const samples = take.samples.filter((sample) => Number.isFinite(sample.beat)).slice().sort((a, b) => a.beat - b.beat);
  const targets = track.notes.slice().sort((a, b) => a.startBeat - b.startBeat);
  let allVoiced = 0;
  let allCorrect = 0;
  let allExpected = 0;

  const notes = targets.flatMap((note, index): NoteFeedback[] => {
    const start = Math.max(take.startBeat, note.startBeat);
    const end = Math.min(take.endBeat, note.startBeat + note.durationBeats);
    if (end <= start) return [];
    const midi = Math.max(0, Math.min(127, note.midi + take.transpose));
    let voiced = 0;
    let correct = 0;
    let centsSum = 0;
    samples.forEach((sample, sampleIndex) => {
      if (sample.midi === null) return;
      const nextBeat = samples[sampleIndex + 1]?.beat ?? sample.beat + frameWidth;
      const width = Math.max(0, Math.min(end, sample.beat + Math.min(maxGap, nextBeat - sample.beat)) - Math.max(start, sample.beat));
      if (width === 0) return;
      const cents = (sample.midi + vocalShift - midi) * 100;
      voiced += width;
      centsSum += cents * width;
      if (Math.abs(cents) <= settings.pitchToleranceCents) correct += width;
    });

    // Search the surrounding silence as well, so early starts and overlong
    // releases are measurable. Neighboring notes bound the search window.
    const margin = beatsPerSecond * 0.5;
    const previous = targets[index - 1];
    const next = targets[index + 1];
    const windowStart = Math.max(take.startBeat, note.startBeat - margin, previous ? previous.startBeat + previous.durationBeats : 0);
    const windowEnd = Math.min(take.endBeat, note.startBeat + note.durationBeats + margin, next?.startBeat ?? Infinity);
    const matching = samples.filter((sample) => sample.beat >= windowStart && sample.beat < windowEnd
      && sample.midi !== null && Math.abs(sample.midi + vocalShift - midi) <= 0.8);
    const onset = matching[0]?.beat;
    const last = matching.at(-1);
    const lastIndex = last ? samples.indexOf(last) : -1;
    const release = last ? Math.min(windowEnd, last.beat + Math.min(maxGap, (samples[lastIndex + 1]?.beat ?? last.beat + frameWidth) - last.beat)) : undefined;
    const clippedStart = take.startBeat > note.startBeat + 0.001;
    const clippedEnd = take.endBeat < note.startBeat + note.durationBeats - 0.001;
    const repeatedStart = previous?.midi === note.midi && previous.startBeat + previous.durationBeats >= note.startBeat - frameWidth;
    const repeatedEnd = next?.midi === note.midi && next.startBeat <= note.startBeat + note.durationBeats + frameWidth;
    const onsetMs = onset === undefined || clippedStart || repeatedStart ? null : (onset - note.startBeat) / beatsPerSecond * 1000;
    const durationPercent = onset === undefined || release === undefined || clippedStart || clippedEnd || repeatedStart || repeatedEnd
      ? null : (release - onset) / note.durationBeats * 100;
    const coverage = Math.min(100, voiced / (end - start) * 100);
    const pitchAccuracy = voiced > 0 ? correct / voiced * 100 : null;
    allVoiced += voiced;
    allCorrect += correct;
    allExpected += end - start;
    return [{
      noteId: note.id, midi, startBeat: start, endBeat: end, pitchAccuracy,
      meanCents: voiced > 0 ? centsSum / voiced : null, coverage, onsetMs, durationPercent,
      pitchOk: pitchAccuracy !== null && pitchAccuracy >= 80 && coverage >= 60,
      onsetOk: onsetMs === null ? null : Math.abs(onsetMs) <= settings.onsetToleranceMs,
      durationOk: durationPercent === null ? null : Math.abs(durationPercent - 100) <= settings.durationTolerancePercent,
    }];
  });

  return {
    notes, pitchAccuracy: allVoiced > 0 ? allCorrect / allVoiced * 100 : null,
    coverage: allExpected > 0 ? Math.min(100, allVoiced / allExpected * 100) : 0,
    notesInTune: notes.filter((note) => note.pitchOk).length,
    notesOnTime: notes.filter((note) => note.onsetOk === true).length,
    timingNotes: notes.filter((note) => note.onsetOk !== null).length,
  };
}
