/**
 * Calendar view of a board (story 34): each card on the day it is due, by
 * month or by week, without connecting any account.
 *
 * - Drag a card to another day, or focus it and press Alt+arrows (a day left
 *   or right, a week up or down), to change its due date.
 * - "+" on a day creates a card due that day, in the first column.
 * - The board filter (story 31) applies here too, and a card opens the same
 *   detail as on the Kanban view.
 *
 * Start dates are not shown yet: cards have none (story 38).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  CARD_TITLE_MAX,
  PROFILE_FEATURES,
  canMirror,
  findCard,
  type Board,
  type Card,
  type ProfileFeatures,
} from '@devbord/shared';
import { Button, IconButton, Input, PixelIcon, cx } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import { cardMatches, isFilterActive, useBoardFilter } from '../../controllers/filterController';
import { useIdentity } from '../../controllers/identityController';
import { useFieldsPanel } from '../../controllers/fieldsController';
import { dateFormat, useT } from '../../i18n';
import { CardDetailModal } from './CardDetailModal';
import { CalendarFeedModal } from './CalendarFeedModal';
import { cardButtons } from './rules/describeRule';
import {
  addDays,
  dateOf,
  monthDays,
  sameMonth,
  shiftMonth,
  toDay,
  weekDays,
  weekStartFor,
  type Day,
} from './calendarGrid';
import { useNow } from './useNow';

const ctrl = () => useBoardController.getState();

type Mode = 'month' | 'week';
/** Cards a month cell shows before "+n más" (which opens that week). */
const MONTH_CHIPS = 3;
/** Alt+arrow on a focused card: days to move its due date. */
const KEY_DAYS: Record<string, number> = {
  ArrowLeft: -1,
  ArrowRight: 1,
  ArrowUp: -7,
  ArrowDown: 7,
};

interface Entry {
  card: Card;
  /** In the last column: finished. */
  done: boolean;
}

/** How a card looks on the calendar: finished, overdue or pending. */
function chipClass(entry: Entry, overdue: boolean) {
  return cx(
    'flex w-full min-w-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-left text-[12px] leading-tight',
    entry.done
      ? 'border-line-soft text-muted line-through'
      : overdue
        ? 'border-transparent'
        : 'border-line-soft bg-card text-ink hover:border-line',
  );
}
const overdueStyle = { background: 'var(--label-red)', color: 'var(--label-red-ink)' };

function ChipBody({ entry, features }: { entry: Entry; features: ProfileFeatures }) {
  return (
    <>
      {entry.done && <PixelIcon name="check" size={10} className="shrink-0" />}
      {features.devVocabulary && entry.card.number !== null && (
        <span className="shrink-0 text-faint">#{entry.card.number}</span>
      )}
      <span className="min-w-0 truncate">{entry.card.title}</span>
    </>
  );
}

/** A card on its day: drag it (or Alt+arrows) to another day, click to open it. */
function CalendarChip({
  entry,
  overdue,
  features,
  canDate,
  focus,
  onOpen,
  onMove,
  onFocused,
}: {
  entry: Entry;
  overdue: boolean;
  features: ProfileFeatures;
  canDate: boolean;
  /** Just moved with the keyboard: take the focus back in the new day. */
  focus: boolean;
  onOpen: (cardId: string) => void;
  onMove: (cardId: string, days: number) => void;
  onFocused: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: entry.card.id,
    disabled: !canDate,
  });
  const ref = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!focus) return;
    ref.current?.focus();
    onFocused(); // once: later renders (another month) must not steal the focus
  }, [focus, onFocused]);

  return (
    <li className="min-w-0">
      <button
        ref={(el) => {
          ref.current = el;
          setNodeRef(el);
        }}
        {...attributes}
        {...listeners}
        aria-describedby={canDate ? 'calendar-move-hint' : undefined}
        aria-label={entry.card.title}
        data-cursor-hint={entry.card.title}
        className={cx(chipClass(entry, overdue), isDragging && 'opacity-40')}
        style={overdue && !entry.done ? overdueStyle : undefined}
        onClick={() => !isDragging && onOpen(entry.card.id)}
        onKeyDown={(e) => {
          const days = KEY_DAYS[e.key];
          if (e.altKey && days && canDate) {
            e.preventDefault();
            onMove(entry.card.id, days);
          }
        }}
      >
        <ChipBody entry={entry} features={features} />
      </button>
    </li>
  );
}

/** One day of the grid: the drop target for cards. */
function DayCell({
  day,
  mode,
  entries,
  today,
  inMonth,
  canDate,
  canCreate,
  children,
  onCreate,
  onMore,
}: {
  day: Day;
  mode: Mode;
  entries: Entry[];
  today: Day;
  inMonth: boolean;
  canDate: boolean;
  canCreate: boolean;
  children: React.ReactNode;
  onCreate: (day: Day) => void;
  onMore: (day: Day) => void;
}) {
  const t = useT();
  const { setNodeRef, isOver } = useDroppable({ id: `day:${day}`, disabled: !canDate });
  const date = dateOf(day);
  const more = mode === 'month' ? entries.length - MONTH_CHIPS : 0;
  const label = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' }).format(date);

  return (
    <li
      ref={setNodeRef}
      aria-label={label}
      className={cx(
        'flex min-w-0 flex-col gap-1 rounded-lg border bg-surface-2 p-1 sm:p-1.5',
        mode === 'month' ? 'min-h-14 sm:min-h-28' : 'min-h-20 sm:min-h-[55vh]',
        isOver ? 'border-accent bg-accent-soft' : 'border-line-soft',
        !inMonth && 'opacity-45',
      )}
    >
      {/* Wraps on phones, where a month cell is too narrow for the day and its count. */}
      <div className="flex flex-wrap items-center gap-1">
        <span
          className={cx(
            'grid h-6 min-w-6 place-items-center rounded-full px-1 text-xs tabular-nums',
            day === today ? 'bg-accent font-semibold text-accent-ink' : 'text-muted',
          )}
        >
          {mode === 'week'
            ? dateFormat({ weekday: 'short', day: 'numeric' }).format(date)
            : date.getDate()}
        </span>
        <span className="flex-1" />
        {/* On phones the month only counts the cards; tapping opens that week's list. */}
        {mode === 'month' && entries.length > 0 && (
          <button
            aria-label={t.n('home.cards', entries.length)}
            className="rounded-full bg-surface-3 px-1.5 text-[11px] text-muted tabular-nums sm:hidden"
            onClick={() => onMore(day)}
          >
            {entries.length}
          </button>
        )}
        {canCreate && (
          <button
            aria-label={t('calendarView.add', { date: label })}
            className={cx(
              'grid size-6 place-items-center rounded-md text-faint hover:bg-surface-3 hover:text-ink',
              // Phones create from the week view: the month cells are too small.
              mode === 'month' && 'max-sm:hidden',
            )}
            onClick={() => onCreate(day)}
          >
            <PixelIcon name="plus" size={12} />
          </button>
        )}
      </div>
      <ul className={cx('flex min-w-0 flex-col gap-1', mode === 'month' && 'max-sm:hidden')}>
        {children}
      </ul>
      {more > 0 && (
        <button
          className="px-1 text-left text-[11px] text-muted hover:text-ink max-sm:hidden"
          onClick={() => onMore(day)}
        >
          {t('calendarView.more', { n: more })}
        </button>
      )}
    </li>
  );
}

/** `readOnly`: a watched team board (story 43): no moving, no creating, no editing. */
export function CalendarView({
  board,
  team = false,
  readOnly = false,
}: {
  board: Board;
  team?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const now = useNow();
  const today = toDay(new Date(now));
  const [anchor, setAnchor] = useState<Day>(today);
  // Subscribable link with the due dates (story 50).
  const [subscribing, setSubscribing] = useState(false);
  const [mode, setMode] = useState<Mode>('month');
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const [creating, setCreating] = useState<Day | null>(null);
  const [title, setTitle] = useState('');
  const [dragging, setDragging] = useState<Entry | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const clearFocus = useCallback(() => setFocusId(null), []);

  const features = PROFILE_FEATURES[board.profile];
  const link = board.github;
  // Linked boards keep dates only if the Project has a date field, and their
  // new cards are GitHub issues (created from the board view).
  const canDate = !readOnly && (!link || link.fields.dueDate);
  const firstColumn = board.columns[0];
  const canCreate = !readOnly && !link && Boolean(firstColumn);
  const weekStart = weekStartFor(t.locale);
  const days = mode === 'month' ? monthDays(anchor, weekStart) : weekDays(anchor, weekStart);
  const filter = useBoardFilter(board.id);
  const me = useIdentity((s) => s.id);
  const filtering = isFilterActive(filter);
  const lastId = board.columns.at(-1)?.id;

  const byDay = useMemo(() => {
    const map = new Map<Day, Entry[]>();
    const date = new Date(now);
    for (const col of board.columns) {
      for (const card of col.cards) {
        if (!card.dueDate) continue;
        if (filtering && !cardMatches(card, filter, board.labels, date, me, board.fields)) continue;
        map.set(card.dueDate, [
          ...(map.get(card.dueDate) ?? []),
          { card, done: col.id === lastId },
        ]);
      }
    }
    return map;
  }, [board.columns, board.labels, filter, filtering, now, lastId, me, board.fields]);

  const moveTo = (cardId: string, day: Day) => {
    const card = findCard(board, cardId)?.card;
    if (!card?.dueDate || !canDate || card.dueDate === day) return;
    // The start moves the same days, so the card keeps its span (story 38).
    const shift = Math.round((dateOf(day).getTime() - dateOf(card.dueDate).getTime()) / 86_400_000);
    ctrl().updateCard(board.id, cardId, {
      dueDate: day,
      ...(card.startDate && { startDate: addDays(card.startDate, shift) }),
    });
    // Keep the card in sight when it leaves the days on screen.
    if (!days.includes(day)) setAnchor(day);
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
  );
  const onDragStart = ({ active }: DragStartEvent) => {
    const found = findCard(board, String(active.id));
    setDragging(found ? { card: found.card, done: found.column.id === lastId } : null);
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    const target = over ? String(over.id) : '';
    if (target.startsWith('day:')) moveTo(String(active.id), target.slice(4));
  };

  const add = () => {
    if (!creating || !firstColumn || !title.trim()) return;
    // With the default reminder, as when a due date is set in the detail.
    ctrl().addCard(board.id, firstColumn.id, title, { dueDate: creating, reminder: 1 });
    setTitle('');
  };

  const heading =
    mode === 'month'
      ? dateFormat({ month: 'long', year: 'numeric' }).format(dateOf(anchor))
      : dateFormat({ day: 'numeric', month: 'short', year: 'numeric' }).formatRange(
          dateOf(days[0]!),
          dateOf(days[6]!),
        );
  const step = (n: number) =>
    setAnchor(mode === 'month' ? shiftMonth(anchor, n) : addDays(anchor, n * 7));
  const openCard = openCardId ? findCard(board, openCardId) : null;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 px-4 pt-2 pb-6">
      <div className="flex flex-wrap items-center gap-2">
        <IconButton
          icon="chevron"
          label={t('calendarView.prev')}
          className="[&_svg]:rotate-90"
          onClick={() => step(-1)}
        />
        <Button size="sm" onClick={() => setAnchor(today)}>
          {t('calendarView.today')}
        </Button>
        <IconButton
          icon="chevron"
          label={t('calendarView.next')}
          className="[&_svg]:-rotate-90"
          onClick={() => step(1)}
        />
        <h2 className="font-pixel text-lg first-letter:uppercase" aria-live="polite">
          {heading}
        </h2>
        <span className="flex-1" />
        {canDate && (
          <p id="calendar-move-hint" className="text-xs text-faint max-sm:sr-only">
            {t('calendarView.moveHint')}
          </p>
        )}
        <Button size="sm" onClick={() => setSubscribing(true)}>
          <PixelIcon name="calendar" />
          {t('calendarFeed.subscribe')}
        </Button>
        <div
          role="group"
          aria-label={t('calendarView.mode')}
          className="flex rounded-lg border border-line p-0.5"
        >
          {(['month', 'week'] as const).map((m) => (
            <button
              key={m}
              aria-pressed={mode === m}
              className={cx(
                'h-7 rounded-md px-2.5 text-sm',
                mode === m ? 'bg-surface-3 text-ink' : 'text-muted hover:text-ink',
              )}
              onClick={() => setMode(m)}
            >
              {t(`calendarView.${m}`)}
            </button>
          ))}
        </div>
      </div>

      {creating && firstColumn && (
        <form
          className="flex animate-pixel-pop flex-wrap items-center gap-2 rounded-xl border border-line-soft bg-surface-2 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label htmlFor="calendar-new" className="text-sm text-muted">
            {t('calendarView.newIn', {
              date: dateFormat({ day: 'numeric', month: 'long' }).format(dateOf(creating)),
              column: firstColumn.title,
            })}
          </label>
          <Input
            id="calendar-new"
            autoFocus
            maxLength={CARD_TITLE_MAX}
            className="min-w-48 flex-1"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setCreating(null)}
          />
          <Button type="submit" variant="primary" disabled={!title.trim()}>
            {t('common.add')}
          </Button>
          <IconButton icon="close" label={t('common.cancel')} onClick={() => setCreating(null)} />
        </form>
      )}

      <DndContext
        sensors={sensors}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
        onDragCancel={() => setDragging(null)}
      >
        {/* Weekday names; phones list the week as rows, which name their day. */}
        <div
          aria-hidden
          className={cx(
            'grid grid-cols-7 gap-1 px-1 text-[11px] text-muted uppercase',
            mode === 'week' && 'max-sm:hidden',
          )}
        >
          {days.slice(0, 7).map((d) => (
            <span key={d}>{dateFormat({ weekday: 'short' }).format(dateOf(d))}</span>
          ))}
        </div>
        <ol
          className={cx(
            'grid gap-1',
            mode === 'month' ? 'grid-cols-7' : 'grid-cols-1 sm:grid-cols-7',
          )}
        >
          {days.map((day) => {
            const entries = byDay.get(day) ?? [];
            const shown = mode === 'month' ? entries.slice(0, MONTH_CHIPS) : entries;
            return (
              <DayCell
                key={day}
                day={day}
                mode={mode}
                entries={entries}
                today={today}
                inMonth={mode === 'week' || sameMonth(day, anchor)}
                canDate={canDate}
                canCreate={canCreate}
                onCreate={(d) => {
                  setCreating(d);
                  setTitle('');
                }}
                onMore={(d) => {
                  setMode('week');
                  setAnchor(d);
                }}
              >
                {shown.map((entry) => (
                  <CalendarChip
                    key={entry.card.id}
                    entry={entry}
                    overdue={day < today}
                    features={features}
                    canDate={canDate}
                    focus={focusId === entry.card.id}
                    onOpen={setOpenCardId}
                    onMove={(cardId, n) => {
                      setFocusId(cardId);
                      moveTo(cardId, addDays(day, n));
                    }}
                    onFocused={clearFocus}
                  />
                ))}
              </DayCell>
            );
          })}
        </ol>
        <DragOverlay dropAnimation={null}>
          {dragging && (
            <div className={cx(chipClass(dragging, false), 'w-44 rotate-[2deg] shadow-lift')}>
              <ChipBody entry={dragging} features={features} />
            </div>
          )}
        </DragOverlay>
      </DndContext>

      <CardDetailModal
        card={openCard?.card ?? null}
        columnTitle={openCard?.column.title}
        labels={board.labels}
        features={features}
        board={board.github ? board : undefined}
        columns={board.columns}
        team={team}
        readOnly={readOnly}
        onClose={() => setOpenCardId(null)}
        onSave={(cardId, patch, ai) => ctrl().updateCard(board.id, cardId, patch, ai)}
        onDelete={(cardId) => ctrl().removeCard(board.id, cardId)}
        onComment={(cardId, text) => ctrl().addComment(board.id, cardId, text)}
        onRemoveComment={(cardId, commentId) => ctrl().removeComment(board.id, cardId, commentId)}
        buttons={cardButtons(board)}
        members={team ? board.members : undefined}
        me={me}
        customFields={board.github ? undefined : board.fields}
        onManageFields={board.github ? undefined : () => useFieldsPanel.getState().open(board.id)}
        mirrorBoardId={canMirror(board) ? board.id : undefined}
        onButton={(cardId, ruleId, patch) => ctrl().runButton(board.id, cardId, ruleId, patch)}
      />
      <CalendarFeedModal open={subscribing} board={board} onClose={() => setSubscribing(false)} />
    </div>
  );
}
