/**
 * Layout of the Timeline view (story 40): each card a bar from its start to
 * its due date, in the lane of its column. Pure, so overlaps and labels are
 * tested without rendering.
 *
 * Short cards keep a readable title: when it does not fit inside the bar it
 * goes right after it, and the space it takes is reserved in the row, so no
 * other bar or title covers it (bars go down a row instead).
 */
import { addDay, daysBetween, type Card, type Column } from '@devbord/shared';

export type Zoom = 'days' | 'weeks' | 'months';

/** Pixels per day at each zoom: about a month, a quarter or half a year on a laptop screen. */
export const DAY_WIDTH: Record<Zoom, number> = { days: 40, weeks: 16, months: 6 };

/** Widest title beside a bar; longer ones end in "…". */
export const LABEL_MAX = 220;
/** Room around a title inside its bar, and between a bar and the title beside it. */
export const LABEL_PAD = 8;
/** Space left between two things in the same row. */
const GAP = 6;

/** The days a card spans, both included, or null when it has no date. */
export function cardSpan(card: Pick<Card, 'startDate' | 'dueDate'>): {
  start: string;
  end: string;
} | null {
  const start = card.startDate ?? card.dueDate;
  const end = card.dueDate ?? card.startDate;
  return start && end ? { start, end: end < start ? start : end } : null;
}

/** First and last day on screen: every bar and today, with a little air on both sides. */
export function timelineRange(
  spans: readonly { start: string; end: string }[],
  today: string,
  /** Days that fill the screen at this zoom, so the grid never stops halfway. */
  minDays = 28,
): { from: string; to: string; days: number } {
  let from = today;
  let to = today;
  for (const s of spans) {
    if (s.start < from) from = s.start;
    if (s.end > to) to = s.end;
  }
  from = addDay(from, -3);
  // At least four weeks, so a board with few dates still reads as a timeline.
  to = addDay(to, 7);
  const least = Math.max(28, minDays);
  if (daysBetween(from, to) < least - 1) to = addDay(from, least - 1);
  return { from, to, days: daysBetween(from, to) + 1 };
}

export interface Bar {
  card: Card;
  start: string;
  end: string;
  /** Row of the lane, from 0. */
  row: number;
  /** Pixels from the first day on screen. */
  left: number;
  width: number;
  /** The title fits inside the bar; otherwise it goes right after it. */
  inside: boolean;
  /** Width the title may take (inside or beside the bar). */
  labelWidth: number;
}

export interface Lane {
  column: Column;
  bars: Bar[];
  /** Rows the lane needs (at least 1, so an empty column still shows). */
  rows: number;
}

/**
 * Bars of one column, packed in rows: each goes in the first row where it and
 * its title fit after what is already there. Longer bars first among equal
 * starts, so the long ones line up at the top.
 */
export function layoutLane(
  column: Column,
  cards: readonly Card[],
  from: string,
  dayWidth: number,
  measure: (title: string) => number,
): Lane {
  const items = cards
    .map((card) => ({ card, span: cardSpan(card) }))
    .filter((i): i is { card: Card; span: { start: string; end: string } } => i.span !== null)
    .sort(
      (a, b) => a.span.start.localeCompare(b.span.start) || b.span.end.localeCompare(a.span.end),
    );
  const rowEnds: number[] = [];
  const bars: Bar[] = [];
  for (const { card, span } of items) {
    const left = daysBetween(from, span.start) * dayWidth;
    const width = (daysBetween(span.start, span.end) + 1) * dayWidth;
    const text = Math.min(measure(card.title), LABEL_MAX);
    const inside = text + LABEL_PAD * 2 <= width;
    const labelWidth = inside ? width - LABEL_PAD * 2 : text;
    const right = left + width + (inside ? 0 : LABEL_PAD + labelWidth);
    let row = rowEnds.findIndex((end) => end + GAP <= left);
    if (row < 0) row = rowEnds.push(right) - 1;
    else rowEnds[row] = right;
    bars.push({ card, start: span.start, end: span.end, row, left, width, inside, labelWidth });
  }
  return { column, bars, rows: Math.max(1, rowEnds.length) };
}

export interface Ticks {
  /** First day of each month on screen (and the first day), for the month names. */
  months: { day: string; left: number }[];
  /** Where the grid draws a line and, unless zoomed out to months, a day number. */
  lines: { day: string; left: number }[];
}

/**
 * The grid of the time axis: a line every day zoomed in, every week (from the
 * locale's first weekday) in the middle, every month zoomed out.
 */
export function timelineTicks(from: string, days: number, zoom: Zoom, weekStart: 0 | 1): Ticks {
  const months: Ticks['months'] = [];
  const lines: Ticks['lines'] = [];
  for (let i = 0; i < days; i++) {
    const day = addDay(from, i);
    const left = i * DAY_WIDTH[zoom];
    const firstOfMonth = day.endsWith('-01');
    if (i === 0 || firstOfMonth) months.push({ day, left });
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (zoom === 'days' || (zoom === 'weeks' ? weekday === weekStart : firstOfMonth)) {
      lines.push({ day, left });
    }
  }
  return { months, lines };
}
