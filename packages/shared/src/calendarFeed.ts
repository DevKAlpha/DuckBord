/**
 * A board's due dates as a subscribable iCalendar feed (story 50).
 *
 * Pure, so the desktop app (local link) and the API (public link) serve the
 * same calendar. Card dates are calendar days, so the events are all-day:
 * the due day, or from the start to the due day (story 38). The text stays
 * language-neutral (titles, column names, labels): the feed is built where
 * the app's language is unknown.
 */
import { REMINDER_HOUR } from './board-ops';
import type { Board } from './schemas';

/** Calendars that honor it check the feed this often. */
const REFRESH = 'PT15M';
/** RFC 5545 §3.1: content lines are folded at 75 octets. */
const LINE_OCTETS = 75;
/** A description longer than this is cut: calendars show a few lines anyway. */
const DESCRIPTION_MAX = 2000;

/** Escapes text for an iCalendar property value (RFC 5545 §3.3.11). */
export const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Bytes of a character in UTF-8 (shared runs where TextEncoder is not typed). */
export const utf8Length = (text: string): number => {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
};

/** Folds a content line at 75 octets (UTF-8), never inside a character. */
export function foldLine(line: string): string {
  if (utf8Length(line) <= LINE_OCTETS) return line;
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = utf8Length(char);
    // Continuation lines start with a space, which counts toward their 75.
    const limit = parts.length ? LINE_OCTETS - 1 : LINE_OCTETS;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** Days since 1970-01-01 of a YYYY-MM-DD day (no time zones involved). */
const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000;
const compact = (day: string) => day.replaceAll('-', '');
const nextDay = (day: string) =>
  new Date((dayNumber(day) + 1) * 86_400_000).toISOString().slice(0, 10);

/** An instant in iCalendar UTC form: 20261208T080000Z. */
const icsInstant = (iso: string) =>
  new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/**
 * The reminder as an offset from the event's start (local midnight of its
 * first day): `days` before the due day at 09:00, like the app's own
 * reminders. Relative, so it rings at 09:00 wherever the calendar is.
 */
export function reminderTrigger(first: string, due: string, days: number): string {
  const minutes = (dayNumber(due) - days - dayNumber(first)) * 1440 + REMINDER_HOUR * 60;
  const sign = minutes < 0 ? '-' : '';
  const abs = Math.abs(minutes);
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const m = abs % 60;
  const time = h || m ? `T${h ? `${h}H` : ''}${m ? `${m}M` : ''}` : '';
  return `${sign}P${d ? `${d}D` : ''}${time || (d ? '' : 'T0M')}`;
}

/**
 * The feed: one all-day event per card with a due date, in board order.
 * Cards in the last column (done) start with "✓". The stamp is the board's
 * last change, so an unchanged board gives the same text (cheap to compare).
 */
export function boardCalendar(board: Board): string {
  const stamp = icsInstant(board.updatedAt);
  const last = board.columns.at(-1)?.id;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DuckBord//Board feed//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(board.name)}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
  ];
  for (const column of board.columns) {
    for (const card of column.cards) {
      if (!card.dueDate) continue;
      const first =
        card.startDate && card.startDate <= card.dueDate ? card.startDate : card.dueDate;
      const title = `${column.id === last && board.columns.length > 1 ? '✓ ' : ''}${card.title}`;
      const labels = board.labels.filter((l) => card.labelIds.includes(l.id)).map((l) => l.name);
      const description = [column.title, card.description.trim()]
        .filter(Boolean)
        .join('\n\n')
        .slice(0, DESCRIPTION_MAX);
      lines.push(
        'BEGIN:VEVENT',
        `UID:${card.id}@devbord`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${compact(first)}`,
        `DTEND;VALUE=DATE:${compact(nextDay(card.dueDate))}`,
        `SUMMARY:${icsText(title)}`,
        `DESCRIPTION:${icsText(description)}`,
        'TRANSP:TRANSPARENT',
      );
      if (labels.length) lines.push(`CATEGORIES:${labels.map(icsText).join(',')}`);
      if (card.reminder !== null) {
        lines.push(
          'BEGIN:VALARM',
          'ACTION:DISPLAY',
          `DESCRIPTION:${icsText(card.title)}`,
          `TRIGGER:${reminderTrigger(first, card.dueDate, card.reminder)}`,
          'END:VALARM',
        );
      }
      lines.push('END:VEVENT');
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(foldLine).join('\r\n') + '\r\n';
}

/** The most a feed may weigh on a server (a board with thousands of dated cards fits). */
export const CALENDAR_FEED_MAX = 1024 * 1024;

/** True when `text` looks like a calendar this module wrote (what a server accepts). */
export const isCalendarFeed = (text: unknown): text is string =>
  typeof text === 'string' &&
  text.length <= CALENDAR_FEED_MAX &&
  text.startsWith('BEGIN:VCALENDAR\r\n') &&
  text.trimEnd().endsWith('END:VCALENDAR');
