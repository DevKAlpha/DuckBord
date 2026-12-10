/**
 * Search and filters of the open board (story 31): a search field plus a
 * "Filtros" menu with labels, type, priority and due date. The filter lives in
 * filterController; the board and the calendar read it.
 */
import { useEffect, useRef, useState } from 'react';
import { CardTypeSchema, PROFILE_FEATURES, PrioritySchema, type Board } from '@devbord/shared';
import { Badge, Button, PixelIcon, cx } from '../../design';
import {
  filterCount,
  isFilterActive,
  useBoardFilter,
  useFilters,
  type CardFilter,
  type DueFilter,
} from '../../controllers/filterController';
import { CARD_TYPE_META, PRIORITY_META } from './cardMeta';
import { useT } from '../../i18n';

const DUE_OPTIONS: DueFilter[] = ['any', 'overdue', 'week', 'none'];

/** Adds `value` to the list, or takes it out when it is already there. */
const toggled = <T,>(list: T[], value: T) =>
  list.includes(value) ? list.filter((v) => v !== value) : [...list, value];

export function FilterBar({ board }: { board: Board }) {
  const t = useT();
  const filter = useBoardFilter(board.id);
  const update = (patch: Partial<CardFilter>) => useFilters.getState().update(board.id, patch);
  const features = PROFILE_FEATURES[board.profile];
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const count = filterCount(filter);
  const active = isFilterActive(filter);

  // Close on outside click or Escape, like ExportMenu.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const group = 'flex flex-col gap-1.5';
  const legend = 'mb-1 text-xs font-semibold tracking-wide text-muted uppercase';
  const option = 'flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-sm';
  const check = 'size-4 accent-[var(--accent)]';

  return (
    <div className="flex items-center gap-2">
      <label className="relative flex items-center">
        <PixelIcon name="search" className="pointer-events-none absolute left-2.5 text-muted" />
        <input
          type="search"
          spellCheck={false}
          aria-label={t('filter.search')}
          placeholder={t('filter.search')}
          value={filter.text}
          onChange={(e) => update({ text: e.target.value })}
          onKeyDown={(e) => e.key === 'Escape' && update({ text: '' })}
          className="h-8 w-40 rounded-lg border border-line bg-card pr-2 pl-8 text-sm text-ink outline-none placeholder:text-faint focus:border-accent focus:shadow-[0_0_0_3px_var(--accent-soft)] sm:w-48"
        />
      </label>

      <div ref={ref} className="relative">
        <Button
          size="sm"
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
          className={cx(count > 0 && 'text-accent')}
        >
          {count > 0 ? t('filter.buttonCount', { n: count }) : t('filter.button')}
        </Button>
        {open && (
          <div
            role="dialog"
            aria-label={t('filter.button')}
            className="absolute right-0 z-30 mt-1.5 flex max-h-[70vh] w-64 animate-pixel-pop flex-col gap-3 overflow-y-auto rounded-xl border border-line-soft bg-surface p-3 shadow-lift"
          >
            {/* Team boards (story 39): what I have to do, in one click. */}
            {board.mode === 'team' && (
              <label className={option}>
                <input
                  type="checkbox"
                  className={check}
                  checked={filter.mine}
                  onChange={(e) => update({ mine: e.target.checked })}
                />
                {t('filter.mine')}
              </label>
            )}
            {board.labels.length > 0 && (
              <fieldset className={group}>
                <legend className={legend}>{t('cardDetail.labels')}</legend>
                {board.labels.map((l) => (
                  <label key={l.id} className={option}>
                    <input
                      type="checkbox"
                      className={check}
                      checked={filter.labelIds.includes(l.id)}
                      onChange={() => update({ labelIds: toggled(filter.labelIds, l.id) })}
                    />
                    <Badge color={l.color}>{l.name}</Badge>
                  </label>
                ))}
              </fieldset>
            )}
            {features.cardTypes && (
              <fieldset className={group}>
                <legend className={legend}>{t('cardDetail.type')}</legend>
                {CardTypeSchema.options.map((type) => (
                  <label key={type} className={option}>
                    <input
                      type="checkbox"
                      className={check}
                      checked={filter.types.includes(type)}
                      onChange={() => update({ types: toggled(filter.types, type) })}
                    />
                    {t(CARD_TYPE_META[type].label)}
                  </label>
                ))}
              </fieldset>
            )}
            {features.priority && (
              <fieldset className={group}>
                <legend className={legend}>{t('cardDetail.priority')}</legend>
                {PrioritySchema.options.map((p) => (
                  <label key={p} className={option}>
                    <input
                      type="checkbox"
                      className={check}
                      checked={filter.priorities.includes(p)}
                      onChange={() => update({ priorities: toggled(filter.priorities, p) })}
                    />
                    {t(PRIORITY_META[p].label)}
                  </label>
                ))}
              </fieldset>
            )}
            <fieldset className={group}>
              <legend className={legend}>{t('cardDetail.due')}</legend>
              {DUE_OPTIONS.map((due) => (
                <label key={due} className={option}>
                  <input
                    type="radio"
                    name={`due-${board.id}`}
                    className={check}
                    checked={filter.due === due}
                    onChange={() => update({ due })}
                  />
                  {t(`filter.due.${due}`)}
                </label>
              ))}
            </fieldset>
            <label className={cx(option, 'border-t border-line-soft pt-3')}>
              <input
                type="checkbox"
                className={check}
                checked={filter.hideEmpty}
                onChange={(e) => update({ hideEmpty: e.target.checked })}
              />
              {t('filter.hideEmpty')}
            </label>
          </div>
        )}
      </div>

      {active && (
        <Button size="sm" variant="ghost" onClick={() => useFilters.getState().clear(board.id)}>
          {t('filter.clear')}
        </Button>
      )}
    </div>
  );
}
