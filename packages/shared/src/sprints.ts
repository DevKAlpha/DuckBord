/**
 * Sprints with dates and their burndown (story 35). Pure: the dashboard draws
 * what these return.
 *
 * A card's sprint is a name (`Card.sprint`). When that sprint runs comes from,
 * in order: the dates saved on the board (`Board.sprints`), the iteration of
 * the same name on boards linked to GitHub, or the cards themselves (from the
 * earliest start to the latest due date), so a burndown shows before anyone
 * sets dates.
 *
 * Days are local YYYY-MM-DD, as card dates are. "Done" is the last column, the
 * same rule recurring cards use (story 47).
 */
import { localDay } from './automation';
import { cardTrail } from './board-ops';
import { SPRINTS_SIZE, SprintSchema, type Board, type Card, type Sprint } from './schemas';

/** A sprint can be at most this long, so a typo in a year does not draw thousands of days. */
export const SPRINT_MAX_DAYS = 366;
/** Inferred sprints with no due dates on their cards: two weeks, the usual Scrum length. */
const DEFAULT_SPRINT_DAYS = 14;

/** Midnight UTC of a YYYY-MM-DD day: day arithmetic that ignores daylight saving. */
const utc = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return Date.UTC(y, m - 1, d);
};

/** The day `n` days after `day` (before, if negative). */
export function addDay(day: string, n: number): string {
  return new Date(utc(day) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (negative if `b` comes first). */
export function daysBetween(a: string, b: string): number {
  return Math.round((utc(b) - utc(a)) / 86_400_000);
}

/** The local day (YYYY-MM-DD) an instant happened in, for the person looking. */
const dayOf = (at: string) => localDay(new Date(at));

/**
 * Saves the dates of a sprint, replacing the ones it had. Invalid dates (the
 * end before the start, or longer than SPRINT_MAX_DAYS) change nothing.
 */
export function saveSprint(board: Board, sprint: Sprint): Board {
  const parsed = SprintSchema.safeParse(sprint);
  if (!parsed.success) return board;
  const next = parsed.data;
  if (daysBetween(next.start, next.end) >= SPRINT_MAX_DAYS) return board;
  const exists = board.sprints.some((s) => s.name === next.name);
  if (!exists && board.sprints.length >= SPRINTS_SIZE) return board;
  return {
    ...board,
    sprints: exists
      ? board.sprints.map((s) => (s.name === next.name ? next : s))
      : [...board.sprints, next],
    updatedAt: new Date().toISOString(),
  };
}

/** Forgets the saved dates of a sprint: they are worked out from its cards again. */
export function removeSprint(board: Board, name: string): Board {
  if (!board.sprints.some((s) => s.name === name)) return board;
  return {
    ...board,
    sprints: board.sprints.filter((s) => s.name !== name),
    updatedAt: new Date().toISOString(),
  };
}

/** Where a sprint's dates came from: saved on the board, a GitHub iteration, or its cards. */
export type SprintSource = 'saved' | 'github' | 'cards';

export interface SprintWindow {
  start: string;
  /** Included. */
  end: string;
  source: SprintSource;
}

const sprintCards = (board: Board, name: string): Card[] =>
  board.columns.flatMap((c) => c.cards.filter((card) => card.sprint === name));

/** When a sprint runs, or null when nothing names it (no dates, iteration or cards). */
export function sprintWindow(board: Board, name: string): SprintWindow | null {
  const saved = board.sprints.find((s) => s.name === name);
  if (saved) return { start: saved.start, end: saved.end, source: 'saved' };
  const iteration = board.github?.iterations.find((i) => i.title === name);
  if (iteration) {
    return {
      start: iteration.startDate,
      end: addDay(iteration.startDate, iteration.duration - 1),
      source: 'github',
    };
  }
  const cards = sprintCards(board, name);
  if (!cards.length) return null;
  const start = cards.map((c) => c.startDate ?? dayOf(c.createdAt)).sort()[0]!;
  const due = cards
    .map((c) => c.dueDate)
    .filter((d): d is string => d !== null && d >= start)
    .sort()
    .at(-1);
  const end = due ?? addDay(start, DEFAULT_SPRINT_DAYS - 1);
  return {
    start,
    end: daysBetween(start, end) >= SPRINT_MAX_DAYS ? addDay(start, SPRINT_MAX_DAYS - 1) : end,
    source: 'cards',
  };
}

/** Every sprint the board names (cards, saved dates, GitHub iterations), earliest first. */
export function sprintNames(board: Board): string[] {
  const names = new Set<string>();
  for (const col of board.columns) for (const c of col.cards) if (c.sprint) names.add(c.sprint);
  for (const s of board.sprints) names.add(s.name);
  for (const i of board.github?.iterations ?? []) names.add(i.title);
  const start = (name: string) => sprintWindow(board, name)?.start ?? '9999-12-31';
  return [...names].sort((a, b) => start(a).localeCompare(start(b)) || a.localeCompare(b));
}

/**
 * The sprint to show first: the one running today (the latest to start, if
 * several overlap), else the last one that started, else the next one.
 */
export function currentSprint(board: Board, today: string): string | null {
  const windows = sprintNames(board)
    .map((name) => ({ name, w: sprintWindow(board, name) }))
    .filter((s): s is { name: string; w: SprintWindow } => s.w !== null);
  const started = windows.filter((s) => s.w.start <= today);
  const running = started.filter((s) => s.w.end >= today);
  return (running.at(-1) ?? started.at(-1) ?? windows[0])?.name ?? null;
}

export interface BurndownDay {
  day: string;
  /** Story points not done at the end of the day. Null: the day has not come yet. */
  remaining: number | null;
}

export interface Burndown {
  /** Story points of the sprint's cards, as they are now. */
  total: number;
  /** The sprint's cards without story points (left out of the lines). */
  unestimated: number;
  days: BurndownDay[];
}

/**
 * The burndown of a sprint: for each day of its window, the story points not
 * done by the end of that day, read from each card's journey (`Card.trail`).
 * A card counts from the day it was created, so scope added mid-sprint shows
 * as a step up. `include` narrows the cards (the board filter).
 */
export function burndown(
  board: Board,
  name: string,
  window: Pick<SprintWindow, 'start' | 'end'>,
  today: string,
  include: (card: Card) => boolean = () => true,
): Burndown {
  const lastId = board.columns.at(-1)?.id;
  const cards = board.columns.flatMap((col) =>
    col.cards
      .filter((card) => card.sprint === name && include(card))
      .map((card) => ({ card, steps: cardTrail(card, col.id) })),
  );
  const estimated = cards.filter(({ card }) => card.storyPoints !== null);
  const length = Math.min(daysBetween(window.start, window.end) + 1, SPRINT_MAX_DAYS);
  const days: BurndownDay[] = [];
  for (let i = 0; i < length; i++) {
    const day = addDay(window.start, i);
    if (day > today) {
      days.push({ day, remaining: null });
      continue;
    }
    let remaining = 0;
    for (const { card, steps } of estimated) {
      if (dayOf(card.createdAt) > day) continue;
      // Where the card was at the end of the day. Before its first known stop
      // (an old card, or a long trail that lost its start) it was not done.
      const at = steps.filter((s) => dayOf(s.at) <= day).at(-1);
      if (at?.columnId !== lastId) remaining += card.storyPoints ?? 0;
    }
    days.push({ day, remaining });
  }
  return {
    total: estimated.reduce((n, { card }) => n + (card.storyPoints ?? 0), 0),
    unestimated: cards.length - estimated.length,
    days,
  };
}
