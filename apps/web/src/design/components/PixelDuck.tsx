import { duckRects } from '../duck';
import { rectsPath, type PixelRect } from '../pixelPath';

/** One path per color: the same pixels with a few elements (design/pixelPath.ts). */
const PATHS = (() => {
  const byFill = new Map<string, PixelRect[]>();
  for (const r of duckRects()) {
    const list = byFill.get(r.fill) ?? [];
    list.push([r.x, r.y, r.w, 1]);
    byFill.set(r.fill, list);
  }
  return [...byFill].map(([fill, rects]) => ({ fill, d: rectsPath(rects) }));
})();

/** The pixel rubber duck (see design/duck.ts). Decorative unless `label` is given. */
export function PixelDuck({ size = 16, label }: { size?: number; label?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      shapeRendering="crispEdges"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {PATHS.map((p) => (
        <path key={p.fill} d={p.d} fill={p.fill} />
      ))}
    </svg>
  );
}
