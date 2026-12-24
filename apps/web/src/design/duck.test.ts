import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DUCK_COLORS,
  DUCK_GRID,
  DUCK_HATS,
  SKIN_HAT,
  duckFaviconUri,
  duckSvg,
  hatRects,
  type DuckHat,
} from './duck';

describe('pixel duck', () => {
  it('is a 16×16 grid that only uses known colors', () => {
    expect(DUCK_GRID).toHaveLength(16);
    for (const row of DUCK_GRID) {
      expect(row).toHaveLength(16);
      for (const ch of row) expect(ch === '.' || ch in DUCK_COLORS).toBe(true);
    }
  });

  it('matches the favicon (regenerate public/favicon.svg with duckSvg after editing)', () => {
    const favicon = readFileSync(resolve(__dirname, '../../public/favicon.svg'), 'utf8');
    expect(favicon).toBe(duckSvg());
  });

  it('dresses up for the seasonal themes: a little devil and a reindeer (story 21)', () => {
    expect(SKIN_HAT).toEqual({ default: null, halloween: 'devil', christmas: 'reindeer' });
    for (const hat of Object.keys(DUCK_HATS) as DuckHat[]) {
      const { pal, grid, marks = [] } = DUCK_HATS[hat];
      for (const row of grid) {
        expect(row).toHaveLength(8);
        for (const ch of row) expect(ch === '.' || ch in pal).toBe(true);
      }
      for (const [x, y, ch] of marks) {
        expect(x >= 0 && x < 16 && y >= 0 && y < 16 && ch in pal).toBe(true);
      }
      // Every cell of the costume is in the favicon.
      const uri = decodeURIComponent(duckFaviconUri(hat));
      for (const color of Object.values(pal)) expect(uri).toContain(color);
    }
  });

  it("puts the reindeer's red nose on the beak, mirrored for a duck looking left", () => {
    const nose = DUCK_HATS.reindeer.pal.n;
    const right = hatRects('reindeer').filter((r) => r.fill === nose);
    expect(right.every((r) => DUCK_GRID[r.y]![r.x] === 'b')).toBe(true);
    const left = hatRects('reindeer', -1).filter((r) => r.fill === nose);
    expect(left.map((r) => r.x)).toEqual(right.map((r) => 15 - r.x));
  });
});
