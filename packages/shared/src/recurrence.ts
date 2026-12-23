/**
 * Recurring cards (story 47).
 *
 * A card that repeats goes on like any other until it is done: reaching the
 * board's last column. Then a new card with the same content comes back to
 * the first column, due on the next date, and the done one stays in the last
 * column as a record (without the recurrence, so it never repeats twice).
 *
 * Days are local YYYY-MM-DD strings, like Card.dueDate; the arithmetic runs
 * on UTC midnights so no time zone or daylight change can shift them.
 */
import { addNewCard, createCard, findCard, recordActivity, updateCard } from './board-ops';
import type { Actor, Board, Card, Recurrence, RecurrenceEvery } from './schemas';

const parse = (day: string) => new Date(`${day}T00:00:00Z`);
const format = (date: Date) => date.toISOString().slice(0, 10);
const plusDays = (day: string, n: number) => {
  const d = parse(day);
  d.setUTCDate(d.getUTCDate() + n);
  return format(d);
};
const daysInMonth = (year: number, month: number) =>
  new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
/** Whole days from `a` to `b` (negative when `b` is earlier). */
const daysBetween = (a: string, b: string) => Math.round((+parse(b) - +parse(a)) / 86_400_000);

/** Which `weekday` of its month `day` is: 1–4, or 5 when it is the fifth (always the last). */
export function weekOfMonth(day: string): number {
  return Math.min(5, Math.ceil(parse(day).getUTCDate() / 7));
}

/** The recurrence for `every`, anchored on the due date (monthly ones keep their day or week). */
export function recurrenceFor(every: RecurrenceEvery, due: string): Recurrence {
  return {
    every,
    day: every === 'monthly-day' ? parse(due).getUTCDate() : null,
    week: every === 'monthly-weekday' ? weekOfMonth(due) : null,
  };
}

/** The date one repetition after `due`. */
export function stepRecurrence(rule: Recurrence, due: string): string {
  const d = parse(due);
  switch (rule.every) {
    case 'daily':
      return plusDays(due, 1);
    case 'weekdays': {
      let next = plusDays(due, 1);
      // Saturday (6) and Sunday (0) are skipped.
      while (parse(next).getUTCDay() % 6 === 0) next = plusDays(next, 1);
      return next;
    }
    case 'weekly':
      return plusDays(due, 7);
    case 'monthly-day': {
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth() + 1;
      const day = Math.min(rule.day ?? d.getUTCDate(), daysInMonth(year, month));
      return format(new Date(Date.UTC(year, month, day)));
    }
    case 'monthly-weekday': {
      const year = d.getUTCFullYear();
      const month = d.getUTCMonth() + 1;
      const weekday = d.getUTCDay();
      const week = rule.week ?? weekOfMonth(due);
      if (week === 5) {
        // The last one: back from the month's last day to that weekday.
        const last = new Date(Date.UTC(year, month, daysInMonth(year, month)));
        last.setUTCDate(last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7));
        return format(last);
      }
      const first = new Date(Date.UTC(year, month, 1));
      first.setUTCDate(1 + ((weekday - first.getUTCDay() + 7) % 7) + (week - 1) * 7);
      return format(first);
    }
  }
}

/**
 * The next due date after `due`, never before `today`: a card done late
 * catches up instead of coming back already overdue.
 */
export function nextDue(rule: Recurrence, due: string, today: string): string {
  let next = stepRecurrence(rule, due);
  // Bounded: daily repetitions over many years still end.
  for (let i = 0; next < today && i < 5000; i++) next = stepRecurrence(rule, next);
  return next;
}

/** The new card that comes back: same content, next dates, subtasks to do again. */
function repeatOf(card: Card, today: string): Card {
  const due = nextDue(card.recurrence!, card.dueDate!, today);
  const shift = daysBetween(card.dueDate!, due);
  return createCard(card.title, {
    description: card.description,
    labelIds: card.labelIds,
    type: card.type,
    priority: card.priority,
    storyPoints: card.storyPoints,
    sprint: card.sprint,
    links: card.links,
    assignees: card.assignees,
    fieldValues: card.fieldValues,
    reminder: card.reminder,
    recurrence: card.recurrence,
    checklist: card.checklist.map((item) => ({ ...item, done: false })),
    dueDate: due,
    startDate: card.startDate ? plusDays(card.startDate, shift) : null,
  });
}

/**
 * After a change (`before` → `after`), brings back the recurring cards that
 * just reached the last column. Cards that were already there, or that are
 * new to the board, do not count. Boards linked to GitHub are left alone:
 * their cards are issues, and a new one would need GitHub.
 */
export function applyRecurrence(before: Board, after: Board, today: string, by: Actor): Board {
  if (after === before || after.github || after.columns.length < 2) return after;
  const first = after.columns[0]!;
  const last = after.columns.at(-1)!;
  let board = after;
  for (const card of last.cards) {
    if (!card.recurrence || !card.dueDate) continue;
    const was = findCard(before, card.id);
    if (!was || was.column.id === last.id) continue;
    const repeat = repeatOf(card, today);
    board = addNewCard(board, first.id, repeat);
    board = recordActivity(board, [repeat.id], {
      kind: 'created',
      at: repeat.createdAt,
      by,
      to: first.id,
    });
    board = updateCard(board, card.id, { recurrence: null });
  }
  return board;
}
