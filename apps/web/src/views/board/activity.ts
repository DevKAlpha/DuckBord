/**
 * A card's "Comentarios y actividad" timeline (story 32), pure so it is tested
 * without a browser.
 */
import type { Activity, Card, CardComment } from '@devbord/shared';

export type TimelineItem =
  | { type: 'comment'; at: string; comment: CardComment }
  | { type: 'activity'; at: string; entry: Activity };

const entry = (at: string, kind: Activity['kind'], to: string, from: string | null = null) => ({
  at,
  by: null,
  kind,
  from,
  to,
  fields: [],
  rule: null,
  ai: false,
});

/**
 * Comments and history of a card, newest first.
 *
 * Cards from before the activity log still tell their known moves: their
 * journey (`Card.trail`, without who) up to where the log starts. Log entries
 * share the time of the trail step they describe, so nothing shows twice.
 */
export function cardTimeline(card: Card, columnId: string): TimelineItem[] {
  const legacy: Activity[] = [];
  if (card.trail.length === 0) {
    // Never moved since the trail exists: it was created where it is.
    if (!card.movedAt) legacy.push(entry(card.createdAt, 'created', columnId));
  } else {
    card.trail.forEach((step, i) => {
      const before = card.trail[i - 1];
      legacy.push(
        before
          ? entry(step.at, 'moved', step.columnId, before.columnId)
          : entry(step.at, 'created', step.columnId),
      );
    });
  }
  const start = card.activity[0]?.at;
  const known = start ? legacy.filter((e) => e.at < start) : legacy;

  const items: TimelineItem[] = [
    ...[...known, ...card.activity].map((e) => ({ type: 'activity' as const, at: e.at, entry: e })),
    ...card.comments.map((comment) => ({ type: 'comment' as const, at: comment.at, comment })),
  ];
  // Newest first; at the same millisecond, what was added last goes first.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => b.item.at.localeCompare(a.item.at) || b.i - a.i)
    .map(({ item }) => item);
}
