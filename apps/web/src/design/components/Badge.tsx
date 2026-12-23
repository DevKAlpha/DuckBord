import type { ReactNode } from 'react';
import type { LabelColor } from '@devbord/shared';
import { cx } from '../cx';

/**
 * Soft tinted pill for labels, card types and priorities (tint background,
 * colored text). In colorblind mode (story 49) it also shows the color's pattern.
 */
export function Badge({
  color = 'gray',
  children,
  className,
}: {
  color?: LabelColor;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex h-5 items-center gap-1 rounded-md px-1.5 text-[11px] leading-none font-semibold',
        className,
      )}
      style={{ background: `var(--label-${color})`, color: `var(--label-${color}-ink)` }}
    >
      <span className="cb-swatch" data-color={color} aria-hidden="true" />
      {children}
    </span>
  );
}
