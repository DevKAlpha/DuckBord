import { memo, useEffect, useRef } from 'react';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  CARD_TITLE_MAX,
  GITHUB_TITLE_MAX,
  isOverWip,
  type Card,
  type Column,
  type Label,
  type Member,
  type CustomField,
  type LabelColor,
  type ProfileFeatures,
} from '@devbord/shared';
import {
  IconButton,
  PixelIcon,
  animateShake,
  confirm,
  cx,
  pauseLoopsOffscreen,
} from '../../design';
import { cardMood, describeMood } from './cardMood';
import { CardView } from './CardView';
import { SHIFT } from './cardMeta';
import { ColumnSprite, Snowfall, StatusRing } from './ColumnDecor';
import { ColumnMenu } from './ColumnMenu';
import { columnKind } from './columnKind';
import { Composer } from './Composer';
import { InlineEdit } from './InlineEdit';
import { useT } from '../../i18n';

export interface ColumnViewProps {
  column: Column;
  labels: Label[];
  /** Team boards: the people, for the avatars of assigned cards (story 39). */
  members?: Member[];
  /** The board's custom fields, for the chips on the cards (story 42). */
  fields?: CustomField[];
  /** Where each mirror card of the column comes from, by card id (story 41). */
  mirrors?: ReadonlyMap<string, string>;
  features: ProfileFeatures;
  onRename: (columnId: string, title: string) => void;
  onRemove: (columnId: string) => void;
  onAddCard: (columnId: string, title: string) => void;
  onOpenCard: (cardId: string) => void;
  onSelectCard: (cardId: string, mode: 'toggle' | 'range') => void;
  onWipLimit: (columnId: string, wipLimit: number | null) => void;
  onDescribe: (columnId: string, description: string) => void;
  /** Last column (Done): its cards never gather cobwebs. */
  isLastColumn?: boolean;
  /** Shared clock (ms) for card moods; see useNow. */
  now: number;
  /**
   * Structure owned elsewhere (a GitHub Project's Status field): the column
   * cannot be renamed, moved or deleted here. WIP and description stay editable.
   */
  locked?: boolean;
  /** Watching a team board (story 43): nothing here edits it. */
  readOnly?: boolean;
  /**
   * Cards that pass the board filter (story 31), in order. Undefined when no
   * filter is on: then every card shows. WIP, count and estimate stay on all cards.
   */
  visibleCards?: Card[];
  /** No card of this column passes the filter: the column steps back. */
  dimmed?: boolean;
  /** Shown as a thin strip (story 37): a personal view, see columnFoldController. */
  folded?: boolean;
  /** Some column of the board is folded (the menu offers "unfold all"). */
  anyFolded?: boolean;
  onColor: (columnId: string, color: LabelColor | null) => void;
  onFold: (columnId: string) => void;
  onFoldAll: (fold: boolean) => void;
  /** "Automatizar esta columna…" (story 36); missing on linked boards. */
  onAutomate?: (columnId: string) => void;
}

const WIP_OPTIONS = [1, 2, 3, 4, 5, 6, 8, 10];

/**
 * Card count with the Lean WIP limit ("2/3"). The chip is also the editor: a
 * transparent native <select> sits on top, so it is keyboard and screen-reader
 * friendly without extra UI.
 */
function WipChip({
  column,
  onChange,
}: {
  column: Column;
  /** Missing when the board is only watched (story 43): the chip just shows. */
  onChange?: (limit: number | null) => void;
}) {
  const over = isOverWip(column);
  const count = column.cards.length;
  const t = useT();
  return (
    <span
      className={cx(
        'relative grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums',
        over ? '' : 'bg-surface-3 text-muted hover:text-ink',
      )}
      style={over ? { background: 'var(--label-red)', color: 'var(--label-red-ink)' } : undefined}
    >
      {column.wipLimit === null ? count : `${count}/${column.wipLimit}`}
      {onChange && (
        <select
          aria-label={t(over ? 'column.wipOver' : 'column.wip', { name: column.title })}
          className="absolute inset-0 cursor-pointer opacity-0"
          value={column.wipLimit ?? ''}
          onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}
        >
          <option value="">{t('column.noWip')}</option>
          {WIP_OPTIONS.map((n) => (
            <option key={n} value={n}>
              WIP {n}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}

/**
 * One Kanban column. The column itself is sortable (drag by the grip) and is
 * also the drop target for cards, so empty columns still accept drops.
 */
export const ColumnView = memo(function ColumnView({
  column,
  labels,
  members,
  fields,
  mirrors,
  features,
  onRename,
  onRemove,
  onAddCard,
  onOpenCard,
  onSelectCard,
  onWipLimit,
  onDescribe,
  isLastColumn = false,
  now,
  locked = false,
  readOnly = false,
  visibleCards,
  dimmed = false,
  folded = false,
  anyFolded = false,
  onColor,
  onFold,
  onFoldAll,
  onAutomate,
}: ColumnViewProps) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: column.id,
    data: { type: 'column' },
    // A folded column still takes cards (they go to its end); unfold it to move it.
    // A linked column (its Status, owned by GitHub) never moves but takes cards
    // too: the drag finds the column under the pointer first, then its cards.
    disabled: readOnly ? true : { draggable: locked || folded, droppable: false },
    transition: SHIFT,
  });
  const shown = visibleCards ?? column.cards;
  const points = column.cards.reduce((sum, c) => sum + (c.storyPoints ?? 0), 0);
  const overWip = isOverWip(column);
  const kind = columnKind(column.title, isLastColumn);
  // Name, order and the column itself stay as they are: owned by GitHub, or only watched.
  const fixed = locked || readOnly;
  const t = useT();

  // Shake once when the column crosses its WIP limit (not on every render).
  const headerRef = useRef<HTMLElement>(null);
  const wasOver = useRef(overWip);
  useEffect(() => {
    if (overWip && !wasOver.current) animateShake(headerRef.current);
    wasOver.current = overWip;
  }, [overWip]);

  // Wide boards: the decorations of columns out of view stop ticking.
  useEffect(() => {
    const section = headerRef.current?.parentElement;
    if (!section) return;
    return pauseLoopsOffscreen(section);
  }, [folded]);

  if (folded) {
    // A strip with the column's color, name, count and filter matches.
    return (
      <section
        ref={setNodeRef}
        data-flip-id={`col:${column.id}`}
        aria-label={t('column.aria', { name: column.title })}
        data-color={column.color ?? undefined}
        data-over-wip={overWip || undefined}
        style={{ transform: CSS.Translate.toString(transform), transition }}
        className={cx(
          'kb-col pixel-box relative flex min-h-48 w-11 shrink-0 snap-start bg-surface-2 p-[3px]',
          dimmed && 'opacity-55',
        )}
      >
        <button
          aria-expanded={false}
          aria-label={t('column.unfold', { name: column.title })}
          data-cursor-hint={t('column.unfold', { name: column.title })}
          className="flex w-full flex-col items-center gap-2 rounded-md py-2 hover:bg-surface-3/60"
          onClick={() => onFold(column.id)}
        >
          <StatusRing kind={kind} />
          {/* Colorblind mode (story 49): the column color's pattern beside the ring. */}
          {column.color && (
            <span
              className="cb-swatch"
              data-color={column.color}
              style={{ color: `var(--label-${column.color}-ink)` }}
              aria-hidden="true"
            />
          )}
          <span className="grid h-5 min-w-5 place-items-center rounded-full bg-surface-3 px-1 text-[11px] font-semibold text-muted tabular-nums">
            {column.cards.length}
          </span>
          {visibleCards && (
            <span
              className="inline-flex h-5 items-center rounded-full bg-accent-soft px-1 text-[11px] font-semibold text-accent tabular-nums"
              aria-label={t.n('filter.matches', visibleCards.length)}
            >
              {visibleCards.length}
            </span>
          )}
          <span
            className="min-h-0 truncate font-pixel text-sm"
            style={{ writingMode: 'vertical-rl' }}
          >
            {column.title}
          </span>
        </button>
      </section>
    );
  }

  return (
    <section
      ref={setNodeRef}
      data-flip-id={`col:${column.id}`}
      aria-label={t('column.aria', { name: column.title })}
      // Tint from the label palette, and over the WIP limit a red frame (frames.css).
      data-color={column.color ?? undefined}
      data-over-wip={overWip || undefined}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={cx(
        // *:relative keeps the content above decorative layers (icebox snowfall).
        'kb-col group/col pixel-box relative flex max-h-full w-[min(320px,85vw)] shrink-0 snap-start flex-col gap-3 bg-surface-2 p-[7px] *:relative',
        isDragging && 'opacity-50',
        dimmed && !isDragging && 'opacity-55',
      )}
    >
      {kind === 'icebox' && <Snowfall />}
      {/* GitHub Projects-style header: status ring, name, count/WIP, estimate, then the column's sprite. */}
      <header ref={headerRef} className="flex flex-col gap-0.5 px-1">
        <div className="flex items-center gap-1.5">
          {!fixed && (
            <button
              ref={setActivatorNodeRef}
              {...attributes}
              {...listeners}
              aria-label={t('column.move', { name: column.title })}
              className="-ml-1 cursor-grab rounded-md p-0.5 text-faint hover:text-ink"
            >
              <PixelIcon name="grip" size={12} />
            </button>
          )}
          <StatusRing kind={kind} />
          {/* Colorblind mode (story 49): the column color's pattern beside the ring. */}
          {column.color && (
            <span
              className="cb-swatch"
              data-color={column.color}
              style={{ color: `var(--label-${column.color}-ink)` }}
              aria-hidden="true"
            />
          )}
          {fixed ? (
            <span
              className="min-w-0 truncate font-pixel text-base"
              data-cursor-hint={locked ? t('column.githubStatus') : undefined}
            >
              {column.title}
            </span>
          ) : (
            <InlineEdit
              value={column.title}
              label={t('column.name')}
              maxLength={60}
              onSave={(title) => onRename(column.id, title)}
              className="min-w-0 font-pixel text-base"
            />
          )}
          {features.agile ? (
            <WipChip
              column={column}
              onChange={readOnly ? undefined : (limit) => onWipLimit(column.id, limit)}
            />
          ) : (
            // Count chip, as in the mockups ("To Do ④").
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-surface-3 px-1.5 text-[11px] font-semibold text-muted tabular-nums">
              {column.cards.length}
            </span>
          )}
          {features.agile && (
            <span
              className="shrink-0 rounded-full border border-line px-1.5 py-px text-[10px] text-muted tabular-nums"
              title={t('column.estimateTitle')}
            >
              {t('column.estimate', { n: points })}
            </span>
          )}
          {visibleCards && (
            // How many cards of the column pass the filter.
            <span
              className="inline-flex h-5 shrink-0 items-center gap-1 rounded-full bg-accent-soft px-1.5 text-[11px] font-semibold text-accent tabular-nums"
              aria-label={t.n('filter.matches', visibleCards.length)}
            >
              <PixelIcon name="search" size={10} />
              {visibleCards.length}
            </span>
          )}
          <span className="flex-1" />
          <ColumnSprite kind={kind} />
          {!readOnly && (
            <ColumnMenu
              column={column}
              anyFolded={anyFolded}
              onColor={(color) => onColor(column.id, color)}
              onFold={() => onFold(column.id)}
              onFoldAll={onFoldAll}
              onAutomate={onAutomate && (() => onAutomate(column.id))}
            />
          )}
          {!fixed && (
            <IconButton
              icon="trash"
              // Quiet until the column is hovered or focused: less noise, same reach.
              // Hidden (no space taken) until the column is hovered or has focus inside.
              className="hidden! group-focus-within/col:inline-flex! group-hover/col:inline-flex!"
              label={t('column.delete', { name: column.title })}
              onClick={() => {
                const msg = column.cards.length
                  ? t.n('column.deleteWithCards', column.cards.length, { name: column.title })
                  : t('column.deleteConfirm', { name: column.title });
                void confirm(msg, { confirmLabel: t('common.delete'), danger: true }).then(
                  (ok) => ok && onRemove(column.id),
                );
              }}
            />
          )}
        </div>
        {readOnly ? (
          column.description && <p className="pl-5 text-xs text-muted">{column.description}</p>
        ) : (
          <InlineEdit
            value={column.description ?? ''}
            placeholder={t('column.addDescription')}
            label={t('column.description')}
            maxLength={140}
            onSave={(text) => onDescribe(column.id, text)}
            className={cx(
              'pl-5 text-xs text-muted',
              // The empty placeholder only shows on hover: calm columns by default.
              !column.description &&
                'opacity-0 group-hover/col:opacity-100 focus-visible:opacity-100',
            )}
          />
        )}
      </header>

      {/* The column's id names its cards' container: the board finds collisions column by column. */}
      <SortableContext
        id={column.id}
        items={shown.map((c) => c.id)}
        strategy={verticalListSortingStrategy}
      >
        <ul className="-mx-1 flex min-h-8 flex-col gap-2.5 overflow-y-auto px-1 py-1">
          {shown.map((card) => {
            const mood = cardMood(card, column, isLastColumn, now);
            return (
              <CardView
                key={card.id}
                card={card}
                labels={labels}
                members={members}
                fields={fields}
                mirrorOf={mirrors?.get(card.id)}
                features={features}
                onOpen={onOpenCard}
                onSelect={onSelectCard}
                mood={mood}
                moodLabel={describeMood(mood, card, now)}
              />
            );
          })}
        </ul>
      </SortableContext>

      {!readOnly && (
        <Composer
          triggerLabel={t('column.addCard')}
          placeholder={t('column.cardPlaceholder')}
          submitLabel={t('common.add')}
          // A linked board's cards are GitHub issues, with GitHub's shorter title limit.
          maxLength={locked ? GITHUB_TITLE_MAX : CARD_TITLE_MAX}
          onSubmit={(title) => onAddCard(column.id, title)}
        />
      )}
    </section>
  );
});
