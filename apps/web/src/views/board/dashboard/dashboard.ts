/**
 * Counts for the board Dashboard (story 35): cards by column, label, type and
 * due date. Pure, so the numbers are tested without drawing them.
 *
 * "Done" is the last column, as everywhere else (recurring cards, the
 * calendar's check mark). Done cards never count as overdue.
 */
import {
  addDay,
  type Board,
  type Card,
  type CardType,
  type Column,
  type Label,
} from '@devbord/shared';

/** Due-date groups, in reading order: what needs attention first. */
export const DUE_BUCKETS = ['overdue', 'today', 'week', 'later', 'none', 'done'] as const;
export type DueBucket = (typeof DUE_BUCKETS)[number];

export interface BoardStats {
  total: number;
  done: number;
  overdue: number;
  byColumn: { column: Column; count: number }[];
  /** Labels in use, most used first; `label` null counts the cards with none. */
  byLabel: { label: Label | null; count: number }[];
  byType: { type: CardType; count: number }[];
  byDue: { bucket: DueBucket; count: number }[];
}

/** Which due-date group a card falls in, `today` being a local YYYY-MM-DD day. */
export function dueBucket(card: Pick<Card, 'dueDate'>, done: boolean, today: string): DueBucket {
  if (done) return 'done';
  if (!card.dueDate) return 'none';
  if (card.dueDate < today) return 'overdue';
  if (card.dueDate === today) return 'today';
  return card.dueDate <= addDay(today, 7) ? 'week' : 'later';
}

/** The board's numbers, over the cards `include` lets through (the board filter). */
export function boardStats(
  board: Pick<Board, 'columns' | 'labels'>,
  today: string,
  include: (card: Card) => boolean = () => true,
): BoardStats {
  const lastId = board.columns.at(-1)?.id;
  const byLabel = new Map<string | null, number>();
  const byType = new Map<CardType, number>([
    ['task', 0],
    ['feature', 0],
    ['bug', 0],
  ]);
  const byDue = new Map<DueBucket, number>(DUE_BUCKETS.map((b) => [b, 0]));
  const byColumn: BoardStats['byColumn'] = [];
  let total = 0;

  for (const column of board.columns) {
    const cards = column.cards.filter(include);
    byColumn.push({ column, count: cards.length });
    for (const card of cards) {
      total++;
      const known = card.labelIds.filter((id) => board.labels.some((l) => l.id === id));
      for (const id of known.length ? known : [null]) byLabel.set(id, (byLabel.get(id) ?? 0) + 1);
      byType.set(card.type, (byType.get(card.type) ?? 0) + 1);
      const bucket = dueBucket(card, column.id === lastId, today);
      byDue.set(bucket, (byDue.get(bucket) ?? 0) + 1);
    }
  }

  return {
    total,
    done: byDue.get('done') ?? 0,
    overdue: byDue.get('overdue') ?? 0,
    byColumn,
    byLabel: [...byLabel]
      .map(([id, count]) => ({ label: board.labels.find((l) => l.id === id) ?? null, count }))
      // Most used first; "no label" always last, as it is not a label.
      .sort((a, b) => (a.label === null ? 1 : b.label === null ? -1 : b.count - a.count)),
    byType: [...byType].map(([type, count]) => ({ type, count })),
    byDue: DUE_BUCKETS.map((bucket) => ({ bucket, count: byDue.get(bucket) ?? 0 })),
  };
}
