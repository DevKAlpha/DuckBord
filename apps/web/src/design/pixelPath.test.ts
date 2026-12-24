import { describe, expect, it } from 'vitest';
import { gridPaths, pixelsPath, rectsPath } from './pixelPath';

describe('pixel paths', () => {
  it('draws each block as a closed square subpath', () => {
    expect(rectsPath([[1, 2, 3, 4]])).toBe('M1 2h3v4h-3z');
    expect(rectsPath([])).toBe('');
  });

  it('merges neighbouring pixels of a row into one run', () => {
    expect(
      pixelsPath([
        [2, 0],
        [0, 0],
        [1, 0],
        [4, 0],
        [0, 1],
      ]),
    ).toBe('M0 0h3v1h-3zM4 0h1v1h-1zM0 1h1v1h-1z');
  });

  it('gives one path per color of a grid, skipping empty characters', () => {
    expect(gridPaths(['.rr', 'ry.'], { r: 'red', y: 'gold' })).toEqual([
      { fill: 'red', d: 'M1 0h2v1h-2zM0 1h1v1h-1z' },
      { fill: 'gold', d: 'M1 1h1v1h-1z' },
    ]);
  });
});
