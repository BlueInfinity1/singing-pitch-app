import { describe, expect, it } from 'vitest';
import { PracticeHistory, type PracticeEditState } from '../practiceHistory';

const initial = (): PracticeEditState => ({ loopStart: 0, loopEnd: 100, loopEnabled: true, voiceTrackId: 'melody', regions: [] });
const region = () => ({ id: 'verse', name: 'Säkeistö', startBeat: 15, endBeat: 56, voiceTrackId: 'melody' });

describe('practice edit undo and redo', () => {
  it('undoes a saved region and its preceding selection as separate actions', () => {
    const history = new PracticeHistory();
    const before = initial(), selected = { ...before, loopStart: 15, loopEnd: 56 };
    const saved = { ...selected, regions: [region()] };
    history.record(before, selected, 'Loopin rajaus');
    history.record(selected, saved, 'Alueen tallennus');
    expect(history.undoLabel).toBe('Alueen tallennus');
    const unsaved = { ...saved, ...history.undo()!.patch };
    expect(unsaved).toEqual(selected);
    expect({ ...unsaved, ...history.undo()!.patch }).toEqual(before);
    expect(history.undo()).toBeNull();
    const selectedAgain = { ...before, ...history.redo()!.patch };
    expect({ ...selectedAgain, ...history.redo()!.patch }).toEqual(saved);
    expect(history.redo()).toBeNull();
  });

  it('restores exact decimals, loop activation and a recalled voice track together', () => {
    const history = new PracticeHistory();
    const before = { ...initial(), loopStart: 1.25, loopEnd: 18.125, loopEnabled: false };
    const after = { ...before, loopStart: 70.25, loopEnd: 80.75, loopEnabled: true, voiceTrackId: 'other' };
    history.record(before, after, 'Alueen valinta');
    expect({ ...after, ...history.undo()!.patch }).toEqual(before);
    expect({ ...before, ...history.redo()!.patch }).toEqual(after);
  });

  it('does not overwrite fields unrelated to an edit', () => {
    const history = new PracticeHistory();
    const before = initial(), after = { ...before, loopEnd: 56 };
    history.record(before, after, 'Loppu');
    expect(history.undo()!.patch).toEqual({ loopEnd: 100 });
    expect(history.redo()!.patch).toEqual({ loopEnd: 56 });
  });

  it('ignores unchanged selections without destroying redo, then branches on a real edit', () => {
    const history = new PracticeHistory();
    const before = { ...initial(), regions: [region()] }, after = { ...before, loopEnd: 56 };
    history.record(before, after, 'Loppu'); history.undo();
    expect(history.record(before, { ...before, regions: [{ ...region() }] }, 'Ei muutosta')).toBe(false);
    expect(history.redoLabel).toBe('Loppu');
    history.record(before, { ...before, loopStart: 5 }, 'Alku');
    expect(history.redo()).toBeNull();
  });

  it('keeps independent copies of names, region positions and ordering', () => {
    const history = new PracticeHistory();
    const before = { ...initial(), regions: [region(), { ...region(), id: 'chorus', name: 'Kertosäe' }] };
    const after = { ...before, regions: [before.regions[1]] };
    history.record(before, after, 'Alueen poisto');
    before.regions[0].name = 'Changed later';
    const restored = history.undo()!.patch.regions!;
    expect(restored.map(item => item.name)).toEqual(['Säkeistö', 'Kertosäe']);
    restored[1].startBeat = 99;
    expect(history.redo()!.patch.regions![0].startBeat).toBe(15);
  });

  it('bounds the history and clears both stacks when switching projects', () => {
    const history = new PracticeHistory(2);
    let state = initial();
    for (const loopStart of [1, 2, 3]) {
      const next = { ...state, loopStart };
      history.record(state, next, 'Alku'); state = next;
    }
    expect(history.undo()!.patch).toEqual({ loopStart: 2 });
    expect(history.undo()!.patch).toEqual({ loopStart: 1 });
    expect(history.undo()).toBeNull();
    history.redo(); history.clear();
    expect(history.undoLabel).toBeUndefined(); expect(history.redoLabel).toBeUndefined();
    expect(history.undo()).toBeNull(); expect(history.redo()).toBeNull();
  });
});
