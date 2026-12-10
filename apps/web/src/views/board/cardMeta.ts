/** Display metadata (wording + color) for card enums. Pure presentation. */
import type { Card, CardType, LabelColor, Priority } from '@devbord/shared';
import { dateFormat, t, type MessageKey } from '../../i18n';

/** `label` is a text key: show it with `t(meta.label)`. */
export const CARD_TYPE_META: Record<CardType, { label: MessageKey; color: LabelColor }> = {
  task: { label: 'card.type.task', color: 'gray' },
  feature: { label: 'card.type.feature', color: 'purple' },
  bug: { label: 'card.type.bug', color: 'red' },
};

export const PRIORITY_META: Record<Priority, { label: MessageKey; color: LabelColor }> = {
  low: { label: 'card.priority.low', color: 'green' },
  medium: { label: 'card.priority.medium', color: 'yellow' },
  high: { label: 'card.priority.high', color: 'orange' },
};

/** Local midnight of a YYYY-MM-DD day: card dates are calendar days, not instants. */
const dayOf = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
};

/**
 * The dates on a card face: "8 dic – 9 dic" with a start and a due date,
 * "Desde 8 dic" with only a start, or the due date alone. Only the due date
 * makes a card overdue. Null when the card has no dates.
 */
/** A YYYY-MM-DD day as "9 dic", in the current language. */
export const shortDay = (iso: string) =>
  dateFormat({ day: 'numeric', month: 'short' }).format(dayOf(iso));

export function describeDates(
  card: Pick<Card, 'startDate' | 'dueDate'>,
  today = new Date(),
): { text: string; overdue: boolean } | null {
  const day = dateFormat({ day: 'numeric', month: 'short' });
  const start = card.startDate ? day.format(dayOf(card.startDate)) : null;
  if (!card.dueDate)
    return start ? { text: t('card.from', { date: start }), overdue: false } : null;
  const due = dayOf(card.dueDate);
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return {
    text: start ? `${start} – ${day.format(due)}` : day.format(due),
    overdue: due < startOfToday,
  };
}

/**
 * Plain-text preview of a Markdown description (user stories use `**bold**`,
 * `###` headings and ```gherkin fences). Keeps the card face calm: just words.
 */
export function previewText(markdown: string): string {
  return markdown
    .split('\n')
    .filter((line) => !line.trim().startsWith('```'))
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s*/, '')
        .replace(/^\s*[*-]\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1'),
    )
    .filter((line) => line.trim())
    .join(' · ');
}

/**
 * How cards and columns make room while one is dragged over them: 3 quick
 * sprite steps (dnd-kit's default 200ms ease felt sluggish).
 */
export const SHIFT = { duration: 120, easing: 'steps(3, end)' };
