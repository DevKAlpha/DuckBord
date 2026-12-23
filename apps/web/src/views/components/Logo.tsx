import { PixelDuck, cx } from '../../design';

/**
 * DuckBord wordmark: the pixel rubber duck (rubber duck debugging: explain the
 * problem to the duck and the answer shows up) on a soft tile + pixel font.
 *
 * `compact`: on narrow screens only the duck shows, so the top bar fits a phone.
 */
export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 text-ink">
      <span className="grid size-7 place-items-center rounded-lg bg-accent-soft shadow-card">
        <PixelDuck size={22} />
      </span>
      <span
        className={cx('font-pixel text-lg font-bold tracking-wide', compact && 'max-sm:hidden')}
      >
        DuckBord
      </span>
    </span>
  );
}
