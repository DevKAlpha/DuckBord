/**
 * Pixel sprites as SVG paths. A sprite drawn with one <rect> per pixel put
 * up to ~300 elements in a single card, and a board's style recalculation,
 * layout and drag measuring all grew with them (story 11). One <path> per
 * color draws exactly the same squares (crispEdges) with a single element.
 */

/** A block in grid units: [x, y, width, height]. */
export type PixelRect = readonly [number, number, number, number];

/** One path for many blocks: each is a closed, axis-aligned subpath. */
export function rectsPath(rects: Iterable<PixelRect>): string {
  let d = '';
  for (const [x, y, w, h] of rects) d += `M${x} ${y}h${w}v${h}h${-w}z`;
  return d;
}

/** One path for single pixels; neighbours on the same row merge into one run. */
export function pixelsPath(pixels: Iterable<readonly [number, number]>): string {
  const rows = new Map<number, number[]>();
  for (const [x, y] of pixels) {
    const row = rows.get(y);
    if (row) row.push(x);
    else rows.set(y, [x]);
  }
  const rects: PixelRect[] = [];
  for (const [y, xs] of rows) {
    xs.sort((a, b) => a - b);
    for (let i = 0; i < xs.length;) {
      let end = i;
      while (end + 1 < xs.length && xs[end + 1]! <= xs[end]! + 1) end++;
      rects.push([xs[i]!, y, xs[end]! - xs[i]! + 1, 1]);
      i = end + 1;
    }
  }
  return rectsPath(rects);
}

/** A colored path of a sprite. */
export interface SpritePath {
  fill: string;
  d: string;
}

/**
 * Paths of a text-grid sprite (one character per pixel): one path per color,
 * in the order the colors first appear. Characters without a color are empty.
 */
export function gridPaths(grid: readonly string[], palette: Record<string, string>): SpritePath[] {
  const byChar = new Map<string, PixelRect[]>();
  grid.forEach((row, y) => {
    for (let x = 0; x < row.length;) {
      const ch = row[x]!;
      let end = x + 1;
      while (row[end] === ch) end++;
      if (palette[ch] !== undefined) {
        const list = byChar.get(ch);
        if (list) list.push([x, y, end - x, 1]);
        else byChar.set(ch, [[x, y, end - x, 1]]);
      }
      x = end;
    }
  });
  return [...byChar].map(([ch, rects]) => ({ fill: palette[ch]!, d: rectsPath(rects) }));
}
