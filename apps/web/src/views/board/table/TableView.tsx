/**
 * Table view of a board (story 33): every card in a row, like a spreadsheet.
 *
 * - Columns: card, column, labels, priority, story points, sprint, due date and
 *   the board's custom fields (Trello's table leaves those out).
 * - A header sorts by its column (again: the other way; a third time: the board
 *   order). See tableRows.ts.
 * - Cells edit in place and save at once, through the same intents as the
 *   detail. Text saves on Enter or when leaving the cell.
 * - The board filter (story 31) applies, and a card opens the same detail.
 *
 * The header row and the card names stay in sight while the table scrolls.
 */
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  CARD_TITLE_MAX,
  GITHUB_TITLE_MAX,
  PROFILE_FEATURES,
  PrioritySchema,
  STORY_POINTS,
  StoryPointsSchema,
  localDay,
  type Board,
  type Card,
  type CustomField,
  type FieldValue,
} from '@devbord/shared';
import { Badge, IconButton, PixelIcon, cx } from '../../../design';
import { useBoardController } from '../../../controllers/boardController';
import { cardMatches, isFilterActive, useBoardFilter } from '../../../controllers/filterController';
import { useIdentity } from '../../../controllers/identityController';
import { useT } from '../../../i18n';
import { BoardCardDetail } from '../BoardCardDetail';
import { InlineEdit } from '../InlineEdit';
import { PRIORITY_META, shortDay } from '../cardMeta';
import { fieldValueText } from '../fields/fieldsText';
import { useNow } from '../useNow';
import { duePatch, nextSort, sortRows, tableRows, type SortKey, type TableSort } from './tableRows';

const ctrl = () => useBoardController.getState();

/** A cell control: quiet like a spreadsheet cell until hovered or focused. */
const control =
  'h-7 w-full min-w-0 rounded-md border border-transparent bg-transparent px-1.5 text-sm text-ink hover:border-line focus:border-line disabled:opacity-60 disabled:hover:border-transparent';

/** Text that saves on Enter or blur (not on every key), Escape puts it back. */
function CommitInput({
  value,
  onCommit,
  label,
  type = 'text',
  maxLength,
  placeholder,
}: {
  value: string;
  onCommit: (value: string) => void;
  label: string;
  type?: 'text' | 'number';
  maxLength?: number;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
    setDraft(null);
  };
  return (
    <input
      aria-label={label}
      type={type}
      step={type === 'number' ? 'any' : undefined}
      maxLength={maxLength}
      placeholder={placeholder}
      className={control}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setDraft(null);
          // Blurring after the reset saves nothing.
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

/**
 * A cell select that builds its option list on first use (pointer, focus or a
 * key) and until then holds only the chosen option. The options of 200 rows
 * were a quarter of the table's nodes and slowed its opening (story 11). The
 * pointer handler runs before the browser opens the list, so it opens full.
 */
function CellSelect({
  value,
  options,
  label,
  className = control,
  onChange,
}: {
  value: string;
  options: readonly { value: string; label: string }[];
  label: string;
  className?: string;
  onChange: (value: string) => void;
}) {
  const [ready, setReady] = useState(false);
  const wake = () => setReady(true);
  // A value with no option shows the first one, as a full select would.
  const chosen = options.filter((o) => o.value === value);
  const shown = ready ? options : chosen.length ? chosen : options.slice(0, 1);
  return (
    <select
      aria-label={label}
      className={className}
      value={value}
      onPointerDown={wake}
      onFocus={wake}
      onKeyDown={wake}
      onChange={(e) => onChange(e.target.value)}
    >
      {shown.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** The card's labels; editable ones open a checklist of the board's labels. */
function LabelsCell({
  board,
  card,
  label,
  readOnly,
}: {
  board: Board;
  card: Card;
  label: string;
  readOnly: boolean;
}) {
  const t = useT();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  // The checklist exists only while open: one per row, closed, made up a
  // third of the table's nodes (story 11).
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    // Closed: no measuring, or every row would force a layout as it mounts.
    if (!open) return;
    const el = menu.current;
    const at = trigger.current?.getBoundingClientRect();
    if (!el || !at) return;
    // Under the cell, kept inside the window (the list is 14rem wide).
    el.style.top = `${Math.min(at.bottom + 4, window.innerHeight - 40)}px`;
    el.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - 232))}px`;
    el.showPopover();
    el.querySelector<HTMLElement>('input')?.focus();
    // Closing with focus inside the list (Escape): focus goes back to the
    // cell, not to the page. Checked before hiding, which moves it away.
    const onBeforeToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === 'closed' && el.contains(document.activeElement))
        trigger.current?.focus();
    };
    const onToggle = (e: Event) => {
      if ((e as ToggleEvent).newState === 'closed') setOpen(false);
    };
    el.addEventListener('beforetoggle', onBeforeToggle);
    el.addEventListener('toggle', onToggle);
    return () => {
      el.removeEventListener('beforetoggle', onBeforeToggle);
      el.removeEventListener('toggle', onToggle);
    };
  }, [open]);
  const chosen = board.labels.filter((l) => card.labelIds.includes(l.id));
  const badges = chosen.length ? (
    <span className="flex flex-wrap gap-1">
      {chosen.map((l) => (
        <Badge key={l.id} color={l.color}>
          {l.name}
        </Badge>
      ))}
    </span>
  ) : (
    <span className="text-faint">—</span>
  );
  if (readOnly || !board.labels.length) return badges;

  const toggle = (labelId: string) =>
    ctrl().updateCard(board.id, card.id, {
      labelIds: card.labelIds.includes(labelId)
        ? card.labelIds.filter((l) => l !== labelId)
        : [...card.labelIds, labelId],
    });

  return (
    <>
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        className="flex min-h-7 w-full items-center rounded-md border border-transparent px-1.5 text-left hover:border-line focus-visible:border-line"
        onClick={() => setOpen(true)}
      >
        {badges}
      </button>
      {open && (
        <div
          ref={menu}
          id={id}
          popover="auto"
          role="dialog"
          aria-label={label}
          className="fixed m-0 max-h-72 w-56 flex-col gap-0.5 overflow-y-auto rounded-xl border border-line-soft bg-surface p-1.5 text-ink shadow-lift [&:popover-open]:flex"
          style={{ inset: 'auto' }}
        >
          <p className="px-1.5 pb-1 text-xs text-muted">
            {t('table.labelsFor', { card: card.title })}
          </p>
          {board.labels.map((l) => (
            <label
              key={l.id}
              className="flex items-center gap-2 rounded-md px-1.5 py-1 text-sm hover:bg-surface-3/70"
            >
              <input
                type="checkbox"
                className="size-4 accent-[var(--accent)]"
                checked={card.labelIds.includes(l.id)}
                onChange={() => toggle(l.id)}
              />
              <Badge color={l.color}>{l.name}</Badge>
            </label>
          ))}
        </div>
      )}
    </>
  );
}

/** A custom field's cell (story 42): the same controls as the detail, one line high. */
function FieldCell({
  board,
  card,
  field,
  label,
  readOnly,
}: {
  board: Board;
  card: Card;
  field: CustomField;
  label: string;
  readOnly: boolean;
}) {
  const t = useT();
  const value = card.fieldValues[field.id];
  if (readOnly) {
    return (
      <span>
        {fieldValueText(field, value, t, shortDay) ?? <span className="text-faint">—</span>}
      </span>
    );
  }
  const set = (next: FieldValue | null) => {
    const fieldValues = { ...card.fieldValues };
    if (next === null || next === '') delete fieldValues[field.id];
    else fieldValues[field.id] = next;
    ctrl().updateCard(board.id, card.id, { fieldValues });
  };
  switch (field.type) {
    case 'checkbox':
      return (
        <input
          type="checkbox"
          aria-label={label}
          className="ml-1.5 size-4 accent-[var(--accent)]"
          checked={value === true}
          onChange={(e) => set(e.target.checked || null)}
        />
      );
    case 'list':
      return (
        <CellSelect
          label={label}
          value={typeof value === 'string' ? value : ''}
          options={[
            { value: '', label: '—' },
            ...field.options.map((o) => ({ value: o.id, label: o.name })),
          ]}
          onChange={(v) => set(v || null)}
        />
      );
    case 'date':
      return (
        <input
          type="date"
          aria-label={label}
          className={control}
          value={typeof value === 'string' ? value : ''}
          onChange={(e) => set(e.target.value || null)}
        />
      );
    case 'number':
      return (
        <CommitInput
          type="number"
          label={label}
          value={typeof value === 'number' ? String(value) : ''}
          onCommit={(v) => set(v === '' || !Number.isFinite(Number(v)) ? null : Number(v))}
        />
      );
    case 'text':
      return (
        <CommitInput
          label={label}
          maxLength={300}
          value={typeof value === 'string' ? value : ''}
          onCommit={(v) => set(v || null)}
        />
      );
  }
}

interface ColumnDef {
  key: SortKey;
  label: string;
  /** Minimum width, so the controls stay usable on small screens (the table scrolls). */
  width: string;
}

export function TableView({
  board,
  team,
  readOnly = false,
}: {
  board: Board;
  team?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const now = useNow();
  const today = localDay(new Date(now));
  const [sort, setSort] = useState<TableSort | null>(null);
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const filter = useBoardFilter(board.id);
  const me = useIdentity((s) => s.id);
  const filtering = isFilterActive(filter);
  const features = PROFILE_FEATURES[board.profile];
  const link = board.github;
  // Linked boards edit a field only if their Project has it (as in the detail).
  const can = (has = true) => !readOnly && (!link || has);
  const lastId = board.columns.at(-1)?.id;

  const rows = useMemo(() => {
    const date = new Date(now);
    const all = tableRows(board, (card) =>
      filtering ? cardMatches(card, filter, board.labels, date, me, board.fields) : true,
    );
    return sortRows(all, sort, board, t.locale);
  }, [board, filter, filtering, me, now, sort, t.locale]);

  const columns: ColumnDef[] = [
    { key: 'title', label: t('table.card'), width: 'min-w-48 sm:min-w-64' },
    { key: 'column', label: t('table.column'), width: 'min-w-36' },
    { key: 'labels', label: t('table.labels'), width: 'min-w-40' },
    ...(features.priority
      ? [{ key: 'priority' as const, label: t('cardDetail.priority'), width: 'min-w-28' }]
      : []),
    ...(features.agile
      ? [
          { key: 'points' as const, label: t('table.points'), width: 'min-w-24' },
          { key: 'sprint' as const, label: t('cardDetail.sprint'), width: 'min-w-32' },
        ]
      : []),
    { key: 'due', label: t('cardDetail.due'), width: 'min-w-36' },
    ...board.fields.map((f) => ({
      key: `field:${f.id}` as const,
      label: f.name,
      width: 'min-w-32',
    })),
  ];

  // Built once per render and shared by every row.
  const columnOptions = board.columns.map((c) => ({ value: c.id, label: c.title }));
  const priorityOptions = [
    { value: '', label: '—' },
    ...PrioritySchema.options.map((p) => ({ value: p, label: t(PRIORITY_META[p].label) })),
  ];
  const pointOptions = [
    { value: '', label: '—' },
    ...STORY_POINTS.map((p) => ({ value: String(p), label: String(p) })),
  ];

  const cell = (row: (typeof rows)[number], col: ColumnDef): ReactNode => {
    const { card, column } = row;
    const label = `${col.label} · ${card.title}`;
    const done = column.id === lastId;
    switch (col.key) {
      case 'title':
        return (
          <span className="flex min-w-0 items-center gap-1.5">
            {features.devVocabulary && card.number !== null && (
              <span className="shrink-0 text-xs text-faint tabular-nums">#{card.number}</span>
            )}
            {readOnly ? (
              <span className="min-w-0 truncate">{card.title}</span>
            ) : (
              <InlineEdit
                value={card.title}
                label={t('table.title')}
                maxLength={link ? GITHUB_TITLE_MAX : CARD_TITLE_MAX}
                onSave={(title) => ctrl().updateCard(board.id, card.id, { title })}
                className="min-w-0 flex-1"
              />
            )}
            <IconButton
              icon="expand"
              label={t('table.open', { card: card.title })}
              className="ml-auto shrink-0"
              onClick={() => setOpenCardId(card.id)}
            />
          </span>
        );
      case 'column':
        return readOnly ? (
          column.title
        ) : (
          <span className="flex items-center gap-1">
            <CellSelect
              label={label}
              value={column.id}
              options={columnOptions}
              onChange={(v) => {
                const to = board.columns.find((c) => c.id === v);
                if (to) ctrl().moveCard(board.id, card.id, to.id, to.cards.length);
              }}
            />
            {done && <PixelIcon name="check" size={12} className="shrink-0 text-muted" />}
          </span>
        );
      case 'labels':
        return <LabelsCell board={board} card={card} label={label} readOnly={readOnly} />;
      case 'priority':
        return can(link?.fields.priority) ? (
          <CellSelect
            label={label}
            value={card.priority ?? ''}
            options={priorityOptions}
            onChange={(v) =>
              ctrl().updateCard(board.id, card.id, {
                priority: v ? PrioritySchema.parse(v) : null,
              })
            }
          />
        ) : card.priority ? (
          <Badge color={PRIORITY_META[card.priority].color}>
            {t(PRIORITY_META[card.priority].label)}
          </Badge>
        ) : (
          <span className="text-faint">—</span>
        );
      case 'points':
        return can(link?.fields.estimate) ? (
          <CellSelect
            label={label}
            className={cx(control, 'tabular-nums')}
            value={card.storyPoints === null ? '' : String(card.storyPoints)}
            options={pointOptions}
            onChange={(v) =>
              ctrl().updateCard(board.id, card.id, {
                storyPoints: v ? StoryPointsSchema.parse(Number(v)) : null,
              })
            }
          />
        ) : (
          <span className="tabular-nums">{card.storyPoints ?? '—'}</span>
        );
      case 'sprint':
        if (!can(link?.fields.iteration))
          return card.sprint ?? <span className="text-faint">—</span>;
        return link ? (
          // GitHub: the Project's iterations.
          <CellSelect
            label={label}
            value={card.sprint ?? ''}
            options={[
              { value: '', label: '—' },
              ...(card.sprint && !link.iterations.some((i) => i.title === card.sprint)
                ? [{ value: card.sprint, label: card.sprint }]
                : []),
              ...link.iterations.map((i) => ({ value: i.title, label: i.title })),
            ]}
            onChange={(v) => ctrl().updateCard(board.id, card.id, { sprint: v || null })}
          />
        ) : (
          <CommitInput
            label={label}
            maxLength={30}
            placeholder="—"
            value={card.sprint ?? ''}
            onCommit={(v) => ctrl().updateCard(board.id, card.id, { sprint: v || null })}
          />
        );
      case 'due': {
        const overdue = !done && card.dueDate !== null && card.dueDate < today;
        if (!can(link?.fields.dueDate)) {
          return card.dueDate ? (
            <span className={cx(overdue && 'text-danger')}>{shortDay(card.dueDate)}</span>
          ) : (
            <span className="text-faint">—</span>
          );
        }
        return (
          <input
            type="date"
            aria-label={label}
            aria-invalid={overdue || undefined}
            className={cx(control, overdue && 'text-danger', !card.dueDate && 'text-faint')}
            value={card.dueDate ?? ''}
            onChange={(e) =>
              ctrl().updateCard(board.id, card.id, duePatch(card, e.target.value || null))
            }
          />
        );
      }
      default: {
        const field = board.fields.find((f) => `field:${f.id}` === col.key);
        return field ? (
          <FieldCell board={board} card={card} field={field} label={label} readOnly={readOnly} />
        ) : null;
      }
    }
  };

  return (
    <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-2 px-4 pt-2 pb-4">
      <p className="text-xs text-muted" aria-live="polite">
        {filtering ? t.n('table.countFiltered', rows.length) : t.n('table.count', rows.length)}
        <span className="max-sm:hidden"> · {t('table.sortHint')}</span>
      </p>
      <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-line-soft bg-surface">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              {columns.map((col, i) => {
                const active = sort?.key === col.key;
                return (
                  <th
                    key={col.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={cx(
                      'sticky top-0 z-10 border-b border-line-soft bg-surface-2 px-2 py-1.5 text-left text-xs font-semibold text-muted',
                      col.width,
                      // The card names stay in sight when the table scrolls sideways.
                      i === 0 && 'left-0 z-20',
                    )}
                  >
                    <button
                      type="button"
                      className={cx(
                        'inline-flex items-center gap-1 rounded px-0.5 hover:text-ink',
                        active && 'text-ink',
                      )}
                      onClick={() => setSort(nextSort(sort, col.key))}
                    >
                      {col.label}
                      {active && (
                        <PixelIcon
                          name="chevron"
                          size={10}
                          className={cx(sort.dir === 'asc' && 'rotate-180')}
                        />
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.card.id} className="group/row">
                {columns.map((col, i) => (
                  <td
                    key={col.key}
                    className={cx(
                      'border-b border-line-soft px-2 py-1 align-middle group-last/row:border-b-0 group-hover/row:bg-surface-2',
                      i === 0 && 'sticky left-0 z-[5] max-w-56 bg-surface sm:max-w-80',
                    )}
                  >
                    {cell(row, col)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-muted">
            {filtering ? t('table.noMatches') : t('table.empty')}
          </p>
        )}
      </div>
      <BoardCardDetail
        board={board}
        cardId={openCardId}
        team={team}
        readOnly={readOnly}
        onClose={() => setOpenCardId(null)}
      />
    </div>
  );
}
