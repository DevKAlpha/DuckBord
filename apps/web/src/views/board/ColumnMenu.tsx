/**
 * The "…" menu of a column (story 37): its color, folding it or all of them,
 * and a shortcut to automate it (story 36).
 *
 * It lives in the top layer (Popover API, `popover="auto"`): the column is a
 * clipped pixel box inside a scrolling board, so a menu drawn inside it would
 * be cut. `auto` also closes it on an outside click or Escape.
 */
import { useId, useRef } from 'react';
import { LabelColorSchema, type Column, type LabelColor } from '@devbord/shared';
import { IconButton, PixelIcon, cx } from '../../design';
import { useT } from '../../i18n';

export interface ColumnMenuProps {
  column: Column;
  /** Some column of the board is folded: the menu offers to unfold them all. */
  anyFolded: boolean;
  onColor: (color: LabelColor | null) => void;
  onFold: () => void;
  onFoldAll: (fold: boolean) => void;
  /** Opens a new automation on this column (story 36). Missing on boards linked to GitHub. */
  onAutomate?: () => void;
}

const item =
  'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm hover:bg-surface-3/70 focus-visible:bg-surface-3/70';

export function ColumnMenu({
  column,
  anyFolded,
  onColor,
  onFold,
  onFoldAll,
  onAutomate,
}: ColumnMenuProps) {
  const t = useT();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const open = () => {
    const el = menu.current;
    const at = trigger.current?.getBoundingClientRect();
    if (!el || !at) return;
    // Under the button, kept inside the window (the menu is 13rem wide).
    el.style.top = `${at.bottom + 6}px`;
    el.style.left = `${Math.max(8, Math.min(at.right - 208, window.innerWidth - 216))}px`;
    el.showPopover();
    el.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();
  };
  /** Runs a choice, then closes the menu. */
  const pick = (run: () => void) => () => {
    menu.current?.hidePopover();
    run();
  };

  return (
    <>
      <IconButton
        ref={trigger}
        icon="dots"
        label={t('column.menu', { name: column.title })}
        aria-haspopup="menu"
        aria-controls={id}
        // Quiet like the trash: shown on hover or with focus inside the column.
        className="hidden! group-focus-within/col:inline-flex! group-hover/col:inline-flex!"
        onClick={open}
      />
      <div
        ref={menu}
        id={id}
        popover="auto"
        role="menu"
        aria-label={t('column.menu', { name: column.title })}
        className="fixed m-0 w-52 flex-col rounded-xl border border-line-soft bg-surface p-1 text-ink shadow-lift [&:popover-open]:flex"
        style={{ inset: 'auto' }}
      >
        <p className="px-2.5 pt-1.5 pb-1 text-xs text-muted">{t('column.color')}</p>
        <div className="flex flex-wrap gap-1 px-2 pb-2">
          {([null, ...LabelColorSchema.options] as const).map((color) => (
            <button
              key={color ?? 'none'}
              role="menuitemradio"
              aria-checked={column.color === color}
              aria-label={color ? t(`labelColor.${color}`) : t('column.noColor')}
              data-cursor-hint={color ? t(`labelColor.${color}`) : t('column.noColor')}
              className={cx(
                'grid size-6 place-items-center rounded-md border',
                column.color === color ? 'border-ink' : 'border-line-soft hover:border-line',
              )}
              style={
                color
                  ? { background: `var(--label-${color})`, color: `var(--label-${color}-ink)` }
                  : undefined
              }
              onClick={pick(() => onColor(color))}
            >
              {color ? (
                <span
                  className="cb-fill size-2"
                  data-color={color}
                  style={{ background: `var(--label-${color}-ink)` }}
                />
              ) : (
                <PixelIcon name="close" size={10} className="text-faint" />
              )}
            </button>
          ))}
        </div>
        <button role="menuitem" className={item} onClick={pick(onFold)}>
          <PixelIcon name="shrink" /> {t('column.fold')}
        </button>
        <button role="menuitem" className={item} onClick={pick(() => onFoldAll(true))}>
          <PixelIcon name="shrink" /> {t('column.foldAll')}
        </button>
        {/* An open column's menu: "unfold all" is for the other, folded ones. */}
        {anyFolded && (
          <button role="menuitem" className={item} onClick={pick(() => onFoldAll(false))}>
            <PixelIcon name="expand" /> {t('column.unfoldAll')}
          </button>
        )}
        {onAutomate && (
          <button role="menuitem" className={item} onClick={pick(onAutomate)}>
            <PixelIcon name="robot" /> {t('column.automate')}
          </button>
        )}
      </div>
    </>
  );
}
