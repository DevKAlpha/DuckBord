/**
 * Puts a card's dates in a calendar without any account connected: the
 * Google and Outlook links open their "new event" screen already filled in,
 * and the .ics file works with any calendar app. Card dates are date-only, so
 * the events are all-day: the due day, or from the start to the due day.
 */

export interface CalendarEvent {
  title: string;
  /** Due day, YYYY-MM-DD: the event's last day. */
  date: string;
  /** Start day, YYYY-MM-DD (story 38): the event spans from it to `date`. */
  start?: string | null;
  /** When to remind (an instant, ISO 8601), from the card's reminder. */
  remindAt?: string | null;
  details: string;
}

/** The day after `date` (all-day events end on the next day, exclusive). */
export function nextDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

const compact = (date: string) => date.replaceAll('-', '');
const firstDay = (e: CalendarEvent) => e.start ?? e.date;

/**
 * Minutes from the reminder to the start of the event (local midnight of its
 * first day), as Google and Outlook ask for. Null without a reminder, or when
 * it falls after the event has started: then the calendar's default applies.
 */
export function reminderMinutes(e: CalendarEvent): number | null {
  if (!e.remindAt) return null;
  const [y, m, d] = firstDay(e).split('-').map(Number) as [number, number, number];
  const minutes = Math.round((new Date(y, m - 1, d).getTime() - Date.parse(e.remindAt)) / 60_000);
  // Google's ceiling is four weeks.
  return minutes > 0 && minutes <= 40_320 ? minutes : null;
}

/** Google Calendar "create event" screen, prefilled. */
export function googleCalendarUrl(e: CalendarEvent): string {
  const q = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${compact(firstDay(e))}/${compact(nextDay(e.date))}`,
    details: e.details,
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

/** Outlook on the web (work or school accounts) "new event" screen, prefilled. */
export function outlookCalendarUrl(e: CalendarEvent): string {
  const q = new URLSearchParams({
    path: '/calendar/action/compose',
    rru: 'addevent',
    subject: e.title,
    body: e.details,
    startdt: firstDay(e),
    enddt: nextDay(e.date),
    allday: 'true',
  });
  return `https://outlook.office.com/calendar/deeplink/compose?${q}`;
}

/** Escapes text for an iCalendar property value (RFC 5545 §3.3.11). */
const icsText = (s: string) =>
  s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** An instant in iCalendar UTC form: 20261208T080000Z. */
const icsInstant = (iso: string) =>
  new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');

/** A one-event iCalendar file (Apple Calendar, Outlook desktop, Thunderbird...). */
export function icsFile(e: CalendarEvent, uid: string): string {
  const stamp = icsInstant(new Date().toISOString());
  // The alarm has its own instant: it works whatever the event's time zone.
  const alarm = e.remindAt
    ? [
        'BEGIN:VALARM',
        'ACTION:DISPLAY',
        `DESCRIPTION:${icsText(e.title)}`,
        `TRIGGER;VALUE=DATE-TIME:${icsInstant(e.remindAt)}`,
        'END:VALARM',
      ]
    : [];
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//DuckBord//ES',
    'BEGIN:VEVENT',
    `UID:${uid}@devbord`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(firstDay(e))}`,
    `DTEND;VALUE=DATE:${compact(nextDay(e.date))}`,
    `SUMMARY:${icsText(e.title)}`,
    `DESCRIPTION:${icsText(e.details)}`,
    ...alarm,
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
}
