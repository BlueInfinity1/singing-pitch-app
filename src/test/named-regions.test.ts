import { describe, expect, it } from 'vitest';
import { moveRegion, validateRegionDraft } from '../namedRegions';
import { PracticeHistory, type PracticeEditState } from '../practiceHistory';

const regions = ['a', 'b', 'c', 'd'].map((id, index) => ({ id, name: id.toUpperCase(), voiceTrackId: 'voice', startBeat: index * 4, endBeat: index * 4 + 4 }));

describe('named region editing', () => {
  it('accepts decimal commas without rounding and validates the full pair at once', () => {
    expect(validateRegionDraft({ name: '  Kertosäe  ', start: '15,125', end: '56,75', voiceTrackId: 'melody' }, 100)).toEqual({
      errors: {}, value: { name: 'Kertosäe', startBeat: 15.125, endBeat: 56.75, voiceTrackId: 'melody' },
    });
    expect(validateRegionDraft({ name: 'Loppu', start: '99.75', end: '100', voiceTrackId: 'voice' }, 100).value).not.toBeNull();
    expect(validateRegionDraft({ name: 'Lyhyt', start: '1.9', end: '2.15', voiceTrackId: 'voice' }, 100).value).not.toBeNull();
  });
  it.each([
    ['name', ' ', '1', '4'], ['start', 'Alue', '', '4'], ['start', 'Alue', '-1', '4'],
    ['start', 'Alue', '100', '100'], ['end', 'Alue', '1', ''], ['end', 'Alue', '1', '101'],
    ['end', 'Alue', '4', '2'], ['end', 'Alue', '4', '4.24'], ['end', 'Alue', '4', 'NaN'],
  ])('reports invalid %s without committing a partial range', (field, name, start, end) => {
    const result = validateRegionDraft({ name, start, end, voiceTrackId: 'voice' }, 100);
    expect(result.value).toBeNull(); expect(result.errors).toHaveProperty(field);
  });
  it('moves in both directions and to the ends while keeping every region intact', () => {
    const down = moveRegion(regions, 'a', 'c', 'after');
    expect(down.map(region => region.id)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveRegion(down, 'd', 'b', 'before').map(region => region.id)).toEqual(['d', 'b', 'c', 'a']);
    expect(moveRegion(regions, 'd', 'a', 'before').map(region => region.id)).toEqual(['d', 'a', 'b', 'c']);
    expect(regions.map(region => region.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(down.find(region => region.id === 'a')).toBe(regions[0]);
  });
  it('treats dropping beside the original position or a missing target as a no-op', () => {
    expect(moveRegion(regions, 'a', 'b', 'before')).toBe(regions);
    expect(moveRegion(regions, 'b', 'a', 'after')).toBe(regions);
    expect(moveRegion(regions, 'b', 'b', 'after')).toBe(regions);
    expect(moveRegion(regions, 'absent', 'a', 'before')).toBe(regions);
    expect(moveRegion(regions, 'a', 'absent', 'before')).toBe(regions);
  });
  it('undoes region edits and the active loop atomically, then restores ordering independently', () => {
    const history = new PracticeHistory();
    const before: PracticeEditState = { loopStart: 0, loopEnd: 4, loopEnabled: true, voiceTrackId: 'voice', regions };
    const updated = { ...regions[0], name: 'Uusi nimi', startBeat: 15.125, endBeat: 56.75 };
    const edited = { ...before, loopStart: updated.startBeat, loopEnd: updated.endBeat, regions: [updated, ...regions.slice(1)] };
    history.record(before, edited, 'Alueen muokkaus');
    const reordered = { ...edited, regions: moveRegion(edited.regions, 'a', 'd', 'after') };
    history.record(edited, reordered, 'Alueiden järjestys');
    const undoOrder = history.undo()!.patch;
    expect(Object.keys(undoOrder)).toEqual(['regions']);
    expect({ ...reordered, ...undoOrder }).toEqual(edited);
    expect({ ...edited, ...history.undo()!.patch }).toEqual(before);
    expect({ ...before, ...history.redo()!.patch }).toEqual(edited);
    expect({ ...edited, ...history.redo()!.patch }).toEqual(reordered);
  });
});
