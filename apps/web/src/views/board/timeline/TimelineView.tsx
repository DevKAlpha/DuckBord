/**
 * Timeline view of a board (story 40): each card a bar from its start to its
 * due date (story 38), in the lane of its column, to see overlaps and delays.
 *
 * - Overlapping cards go in rows of their lane; overdue ones are red, done ones
 *   (last column) quiet with a check.
 * - A title that does not fit its bar goes right beside it, with its room
 *   reserved (timeline.ts), so one-day cards stay readable.
 * - Cards without dates are counted above, as they have no place here.
 * - The board filter (story 31) applies, and a bar opens the same detail.
 *
 * The lane names and the dates stay in sight while the timeline scrolls.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { daysBetween, localDay, type Board, type Card } from '@devbord/shared';
import { Button, PixelIcon, cx } from '../../../design';
import { cardMatches, isFilterActive, useBoardFilter } from '../../../controllers/filterController';
import { useIdentity } from '../../../controllers/identityController';
import { dateFormat, useT } from '../../../i18n';
import { BoardCardDetail } from '../BoardCardDetail';
import { shortDay } from '../cardMeta';
import { dateOf, weekStartFor } from '../calendarGrid';
import { useNow } from '../useNow';
import { useElementWidth } from '../../components/useElementWidth';
import {
  DAY_WIDTH,
  LABEL_PAD,
  cardSpan,
  layoutLane,
  timelineRange,
  timelineTicks,
  type Bar,
  type Zoom,
} from './timeline';

/** Height of a row of bars, and of the bar inside it. */
const ROW = 30;
const BAR = 22;
const ZOOMS: Zoom[] = ['days', 'weeks', 'months'];

/** Widths already measured, by font and title: titles repeat across renders and zooms. */
const widths = new Map<string, number>();
let canvas: CanvasRenderingContext2D | null | undefined;

/** Text width in `font` (canvas: no layout). */
function measureTitle(title: string, font: string): number {
  const key = `${font}|${title}`;
  let width = widths.get(key);
  if (width === undefined) {
    if (canvas === undefined) canvas = document.createElement('canvas').getContext('2d');
    if (canvas) canvas.font = font;
    // Without canvas (tests), about 7px a character, like the pixel font.
    width = Math.ceil(canvas?.measureText(title).width ?? title.length * 7);
    widths.set(key, width);
  }
  return width;
}

type BarState = 'done' | 'overdue' | 'open';

function TimelineBar({
  bar,
  state,
  label,
  onOpen,
}: {
  bar: Bar;
  state: BarState;
  label: string;
  onOpen: (cardId: string) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      data-cursor-hint={bar.inside ? undefined : bar.card.title}
      className="group/bar absolute flex items-center text-left text-xs"
      style={{
        left: bar.left,
        top: bar.row * ROW + (ROW - BAR) / 2,
        height: BAR,
        // The title beside a short bar is part of the button: a bigger target.
        width: bar.width + (bar.inside ? 0 : LABEL_PAD + bar.labelWidth),
      }}
      onClick={() => onOpen(bar.card.id)}
    >
      <span
        className={cx(
          'flex h-full shrink-0 items-center gap-1 rounded-md border px-2 group-hover/bar:brightness-110',
          state === 'done' && 'border-line bg-surface-3 text-muted',
          state === 'open' && 'border-transparent bg-accent text-accent-ink',
        )}
        style={{
          width: bar.width,
          ...(state === 'overdue' && {
            background: 'var(--label-red)',
            color: 'var(--label-red-ink)',
            borderColor: 'var(--label-red-ink)',
          }),
        }}
      >
        {bar.inside && state === 'done' && (
          <PixelIcon name="check" size={10} className="shrink-0" />
        )}
        {bar.inside && <span className="min-w-0 flex-1 truncate">{bar.card.title}</span>}
      </span>
      {!bar.inside && (
        <span
          className="truncate text-ink"
          style={{ marginLeft: LABEL_PAD, width: bar.labelWidth }}
        >
          {bar.card.title}
        </span>
      )}
    </button>
  );
}

export function TimelineView({
  board,
  team,
  readOnly,
}: {
  board: Board;
  team?: boolean;
  readOnly?: boolean;
}) {
  const t = useT();
  const now = useNow();
  const today = localDay(new Date(now));
  const [zoom, setZoom] = useState<Zoom>('weeks');
  const [openCardId, setOpenCardId] = useState<string | null>(null);
  const filter = useBoardFilter(board.id);
  const me = useIdentity((s) => s.id);
  const filtering = isFilterActive(filter);
  const scroller = useRef<HTMLDivElement>(null);
  // The lane names take up to 10rem; the days fill the rest of the box.
  const boxWidth = useElementWidth(scroller);
  const lastId = board.columns.at(-1)?.id;
  const dayWidth = DAY_WIDTH[zoom];

  const { lanes, range, undated } = useMemo(() => {
    const date = new Date(now);
    const shown = board.columns.map((column) => ({
      column,
      cards: column.cards.filter(
        (c) => !filtering || cardMatches(c, filter, board.labels, date, me, board.fields),
      ),
    }));
    const spans = shown.flatMap((l) => l.cards.map(cardSpan)).filter((s) => s !== null);
    const range = timelineRange(spans, today, Math.ceil((boxWidth - 160) / dayWidth));
    // The bars' font: the pixel font, or Galmuri for Korean.
    const font = `12px ${getComputedStyle(document.body).fontFamily}`;
    return {
      range,
      undated: shown.reduce((n, l) => n + l.cards.filter((c) => !cardSpan(c)).length, 0),
      lanes: shown.map((l) =>
        layoutLane(l.column, l.cards, range.from, dayWidth, (title) => measureTitle(title, font)),
      ),
    };
  }, [board, filter, filtering, me, now, today, dayWidth, boxWidth]);

  const ticks = useMemo(
    () => timelineTicks(range.from, range.days, zoom, weekStartFor(t.locale)),
    [range.from, range.days, zoom, t.locale],
  );
  const width = range.days * dayWidth;
  const todayLeft = daysBetween(range.from, today) * dayWidth;

  /** Brings today into view, a third from the left: what is late and what comes next. */
  const showToday = () => {
    const el = scroller.current;
    if (el) el.scrollLeft = Math.max(0, todayLeft - el.clientWidth / 3);
  };
  // On opening and on zooming: the same day stays in view.
  useLayoutEffect(showToday, [zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  const state = (card: Card, columnId: string): BarState =>
    columnId === lastId
      ? 'done'
      : card.dueDate !== null && card.dueDate < today
        ? 'overdue'
        : 'open';
  const stateText: Record<BarState, string> = {
    done: t('timeline.done'),
    overdue: t('timeline.overdue'),
    open: t('timeline.open'),
  };
  const monthName = dateFormat({ month: 'short', year: 'numeric' });

  return (
    <div className="mx-auto flex h-full w-full max-w-[1600px] flex-col gap-2 px-4 pt-2 pb-4">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={showToday}>
          {t('calendarView.today')}
        </Button>
        <div
          role="group"
          aria-label={t('timeline.zoom')}
          className="flex rounded-lg border border-line p-0.5"
        >
          {ZOOMS.map((z) => (
            <button
              key={z}
              aria-pressed={zoom === z}
              className={cx(
                'h-7 rounded-md px-2.5 text-sm',
                zoom === z ? 'bg-surface-3 text-ink' : 'text-muted hover:text-ink',
              )}
              onClick={() => setZoom(z)}
            >
              {t(`timeline.zoom.${z}`)}
            </button>
          ))}
        </div>
        {/* What the colors mean: never color alone (the bars also say it to screen readers). */}
        <ul className="flex flex-wrap items-center gap-3 text-xs text-muted" aria-hidden>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-accent" />
            {stateText.open}
          </li>
          <li className="flex items-center gap-1.5">
            <span
              className="h-2.5 w-4 rounded-sm border"
              style={{ background: 'var(--label-red)', borderColor: 'var(--label-red-ink)' }}
            />
            {stateText.overdue}
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm border border-line bg-surface-3" />
            {stateText.done}
          </li>
        </ul>
        <span className="flex-1" />
        {undated > 0 && (
          <p className="text-xs text-muted" aria-live="polite">
            {t.n('timeline.undated', undated)}
          </p>
        )}
      </div>

      <div
        ref={scroller}
        className="min-h-0 flex-1 overflow-auto rounded-xl border border-line-soft bg-surface [--lane:7rem] sm:[--lane:10rem]"
      >
        <div className="relative" style={{ width: `calc(var(--lane) + ${width}px)` }}>
          {/* Time axis: month names over the day numbers (none zoomed out to months). */}
          <div className="sticky top-0 z-20 flex border-b border-line-soft bg-surface-2">
            <div className="sticky left-0 z-10 w-[var(--lane)] shrink-0 border-r border-line-soft bg-surface-2" />
            <div
              className={cx('relative shrink-0', zoom === 'months' ? 'h-7' : 'h-11')}
              style={{ width }}
              aria-hidden
            >
              {ticks.months.map((m) => (
                <span
                  key={m.day}
                  className="absolute top-1.5 pl-1.5 text-xs font-semibold whitespace-nowrap text-muted first-letter:uppercase"
                  style={{ left: m.left }}
                >
                  {monthName.format(dateOf(m.day))}
                </span>
              ))}
              {zoom !== 'months' &&
                ticks.lines.map((l) => (
                  <span
                    key={l.day}
                    className={cx(
                      'absolute bottom-1 text-[11px] whitespace-nowrap tabular-nums',
                      l.day === today ? 'font-semibold text-accent' : 'text-faint',
                    )}
                    // Days: the number centered in its day. Weeks: the date after the line.
                    style={
                      zoom === 'days'
                        ? { left: l.left, width: dayWidth, textAlign: 'center' }
                        : { left: l.left + 4 }
                    }
                  >
                    {zoom === 'days' ? Number(l.day.slice(8)) : shortDay(l.day)}
                  </span>
                ))}
            </div>
          </div>

          {/* The grid and today, under the lanes. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-y-0"
            style={{ left: 'var(--lane)', width }}
          >
            {ticks.lines.map((l) => (
              <span
                key={l.day}
                className="absolute inset-y-0 w-px bg-line-soft"
                style={{ left: l.left }}
              />
            ))}
            <span
              className="absolute inset-y-0 w-0.5 bg-accent"
              style={{ left: todayLeft + dayWidth / 2 - 1 }}
            />
          </div>

          <ol aria-label={t('timeline.title')}>
            {lanes.map((lane) => (
              <li
                key={lane.column.id}
                className="relative flex border-b border-line-soft last:border-b-0"
              >
                <div className="sticky left-0 z-10 flex w-[var(--lane)] shrink-0 items-start gap-1.5 border-r border-line-soft bg-surface px-2 py-2 text-sm">
                  {lane.column.color && (
                    <span
                      className="cb-fill mt-1 size-2 shrink-0 rounded-sm"
                      data-color={lane.column.color}
                      style={{ background: `var(--label-${lane.column.color}-ink)` }}
                    />
                  )}
                  <span className="min-w-0 truncate font-medium">{lane.column.title}</span>
                  <span className="ml-auto text-xs text-muted tabular-nums">
                    {lane.bars.length}
                  </span>
                </div>
                <ul
                  aria-label={lane.column.title}
                  className="relative shrink-0"
                  style={{ width, height: lane.rows * ROW + 4 }}
                >
                  {lane.bars.map((bar) => {
                    const s = state(bar.card, lane.column.id);
                    const dates =
                      bar.start === bar.end
                        ? shortDay(bar.start)
                        : `${shortDay(bar.start)} – ${shortDay(bar.end)}`;
                    return (
                      <li key={bar.card.id} className="contents">
                        <TimelineBar
                          bar={bar}
                          state={s}
                          label={`${bar.card.title} · ${dates} · ${stateText[s]}`}
                          onOpen={setOpenCardId}
                        />
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </div>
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
