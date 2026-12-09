import { describe, expect, it } from 'vitest';
import { toggleFold } from './columnFoldController';

describe('toggleFold', () => {
  it('folds and unfolds a column of one board without touching the others', () => {
    const once = toggleFold({ other: ['z'] }, 'b1', 'c1');
    expect(once).toEqual({ other: ['z'], b1: ['c1'] });
    expect(toggleFold(once, 'b1', 'c1')).toEqual({ other: ['z'], b1: [] });
  });
});
