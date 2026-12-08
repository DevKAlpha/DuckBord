/**
 * Days of the board calendar (story 34), pure so it is tested without a
 * browser. Days are "YYYY-MM-DD" strings in local time, like Card.dueDate:
 * due dates are calendar days, not instants.
 */

/** A calendar day, "YYYY-MM-DD". */
export type Day = string;

const pad = (n: number) => String(n).padStart(2, '0');

export const toDay = (d: Date): Day =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Local midnight of a day. */
export const dateOf = (day: Day): Date => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

/** The day `n` days after (or before, with a negative `n`). */
export const addDays = (day: Day, n: number): Day => {
  const d = dateOf(day);
  return toDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** First day of the week: Monday in Spanish, Sunday in English and Korean. */
export const weekStartFor = (locale: string): 0 | 1 => (locale === 'es' ? 1 : 0);

/** The 7 days of the week that holds `day`. */
export function weekDays(day: Day, weekStart: 0 | 1): Day[] {
  const back = (dateOf(day).getDay() - weekStart + 7) % 7;
  const first = addDays(day, -back);
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
}

/** Six full weeks around the month of `day` (a steady grid, whatever the month). */
export function monthDays(day: Day, weekStart: 0 | 1): Day[] {
  const first = toDay(new Date(dateOf(day).getFullYear(), dateOf(day).getMonth(), 1));
  const start = weekDays(first, weekStart)[0]!;
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Same month and year ("YYYY-MM"). */
export const sameMonth = (a: Day, b: Day) => a.slice(0, 7) === b.slice(0, 7);

/** The first day of the month before or after the one of `day`. */
export const shiftMonth = (day: Day, n: number): Day => {
  const d = dateOf(day);
  return toDay(new Date(d.getFullYear(), d.getMonth() + n, 1));
};
