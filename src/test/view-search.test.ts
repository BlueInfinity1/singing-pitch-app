import { describe, expect, it } from 'vitest';
import { searchViewFeatures, VIEW_FEATURES } from '../viewPreferences';

describe('view tool search', () => {
  it.each([
    ['lähitarkastelu', ['noteInspector']],
    ['toleranssit', ['feedback']],
    ['  LAULUVIIVAN   oktaavit  ', ['vocalShift']],
    ['mikrofonin hienosaato', ['calibration']],
    ['äänitys', ['recordings']],
  ])('finds names and descriptions with query %s', (query, ids) => {
    expect(searchViewFeatures(query).map(feature => feature.id)).toEqual(ids);
  });

  it('returns all tools for a cleared search and none when a term is missing', () => {
    expect(searchViewFeatures(' \t ')).toEqual(VIEW_FEATURES);
    expect(searchViewFeatures('mikrofonin oktaavit')).toEqual([]);
    expect(searchViewFeatures('zzzz')).toEqual([]);
  });
});
