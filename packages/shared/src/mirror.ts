/**
 * Mirror cards (story 41): the same card in two or more personal boards.
 *
 * One card is the original; every mirror keeps its address in `Card.mirror`
 * (a mirror of a mirror points to the original too), so a family is the
 * original plus the cards that point to it. Editing any of them changes the
 * rest: the content travels (MIRROR_FIELDS, labels by name), while each
 * board keeps its own column and order, history, people and custom fields.
 *
 * Only personal boards that are neither linked to GitHub nor archived take
 * part: a team board lives in a shared document the other boards cannot
 * reach, and on a linked board GitHub is the source of truth.
 */
import { copyCardsInto, findCard, newId, updateCard } from './board-ops';
import type { Board, Card, CardPatch, Label } from './schemas';

/** What a family shares. Not columns, order, history, people (#39) or custom fields (#42). */
export const MIRROR_FIELDS = [
  'title',
  'description',
  'dueDate',
  'startDate',
  'reminder',
  'type',
  'priority',
  'storyPoints',
  'sprint',
  'links',
  'checklist',
  'comments',
] as const satisfies readonly (keyof Card)[];

type MirrorField = (typeof MIRROR_FIELDS)[number];

/** What changed in one card of a family. Labels go by name: every board has its own. */
export type MirrorPatch = Partial<Pick<Card, MirrorField>> & {
  labels?: Pick<Label, 'name' | 'color'>[];
};

/** Where a card lives: a board and a card id. */
export type CardRef = NonNullable<Card['mirror']>;

/** Whether a board takes part in mirrors: personal, not linked to GitHub, not archived. */
export const canMirror = (board: Board) =>
  board.mode !== 'team' && !board.github && !board.archivedAt;

/** The original of a card's family: the card it mirrors, or itself. */
export const originOf = (boardId: string, card: Card): CardRef =>
  card.mirror ?? { boardId, cardId: card.id };

const inFamily = (boardId: string, card: Card, origin: CardRef) => {
  const ref = originOf(boardId, card);
  return ref.boardId === origin.boardId && ref.cardId === origin.cardId;
};

/** Every card of a family across the boards (the original first if it is in a column). */
export function mirrorFamily(
  boards: readonly Board[],
  origin: CardRef,
): { board: Board; card: Card }[] {
  return boards
    .flatMap((board) =>
      board.columns
        .flatMap((c) => c.cards)
        .filter((card) => inFamily(board.id, card, origin))
        .map((card) => ({ board, card })),
    )
    .sort((a, b) => Number(b.card.mirror === null) - Number(a.card.mirror === null));
}

/**
 * Mirrors a card of `source` into a column of `target`, at the end. Reuses the
 * cross-board copy (labels by name, the target's next number) and links it to
 * the original. Returns `target` unchanged when it already has a card of the
 * family, or when either board cannot take part.
 */
export function mirrorInto(target: Board, columnId: string, source: Board, cardId: string): Board {
  const found = findCard(source, cardId);
  if (!found || target.id === source.id || !canMirror(target) || !canMirror(source)) return target;
  const origin = originOf(source.id, found.card);
  const hasFamily = target.columns.some((c) => c.cards.some((k) => inFamily(target.id, k, origin)));
  if (target.id === origin.boardId || hasFamily) return target;

  const next = copyCardsInto(target, columnId, source, [cardId]);
  if (next === target) return target;
  const copyId = next.columns.find((c) => c.id === columnId)!.cards.at(-1)!.id;
  return {
    ...next,
    columns: next.columns.map((c) =>
      c.id !== columnId
        ? c
        : {
            ...c,
            // People and custom fields belong to each board: the mirror starts without them.
            cards: c.cards.map((k) =>
              k.id === copyId ? { ...k, mirror: origin, assignees: [], fieldValues: {} } : k,
            ),
          },
    ),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * What a family must copy after one of its cards went from `before` to
 * `after`. `labels` are the labels of that card's board. Null: nothing shared
 * changed (a move, a person, a custom field…).
 */
export function mirrorPatch(
  before: Card,
  after: Card,
  labels: readonly Label[],
): MirrorPatch | null {
  const patch: MirrorPatch = {};
  for (const field of MIRROR_FIELDS) {
    if (!same(before[field], after[field])) Object.assign(patch, { [field]: after[field] });
  }
  // Only the card's own label changes travel (renaming a board label does not).
  if (!same(before.labelIds, after.labelIds)) {
    patch.labels = after.labelIds.flatMap((id) => {
      const label = labels.find((l) => l.id === id);
      return label ? [{ name: label.name, color: label.color }] : [];
    });
  }
  return Object.keys(patch).length ? patch : null;
}

/** Applies a family's change to one card of `board`; a missing label is created with its color. */
export function applyMirrorPatch(board: Board, cardId: string, patch: MirrorPatch): Board {
  const { labels: named, ...fields } = patch;
  if (!named) return updateCard(board, cardId, fields);
  const labels = [...board.labels];
  const labelIds = named.map(({ name, color }) => {
    let label = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (!label) {
      label = { id: newId(), name, color };
      labels.push(label);
    }
    return label.id;
  });
  const next = updateCard(board, cardId, {
    ...fields,
    labelIds: [...new Set(labelIds)],
  } as CardPatch);
  return next === board ? board : { ...next, labels };
}

/**
 * Carries one board's change to the rest of each family it touched: `before`
 * and `after` are that board around the change, `boards` all of them. Returns
 * the other boards that changed, for the caller to store; applying them never
 * starts another round, so a change cannot bounce between boards.
 */
export function syncMirrors(boards: readonly Board[], before: Board, after: Board): Board[] {
  if (!canMirror(after)) return [];
  const others = boards.filter((b) => b.id !== after.id && canMirror(b));
  if (others.length === 0) return [];
  // An original takes part only while some board mirrors it.
  const mirrored = new Set(
    [after, ...others].flatMap((b) =>
      b.columns.flatMap((c) =>
        c.cards.flatMap((k) => (k.mirror ? [`${k.mirror.boardId}:${k.mirror.cardId}`] : [])),
      ),
    ),
  );

  const changed = new Map<string, Board>();
  for (const card of after.columns.flatMap((c) => c.cards)) {
    if (!card.mirror && !mirrored.has(`${after.id}:${card.id}`)) continue;
    const prev = findCard(before, card.id)?.card;
    // A card that just arrived (a new mirror, a restored one) has nothing to carry yet.
    if (!prev || prev === card) continue;
    const patch = mirrorPatch(prev, card, after.labels);
    if (!patch) continue;
    const origin = originOf(after.id, card);
    for (const other of others) {
      const current = changed.get(other.id) ?? other;
      const next = current.columns
        .flatMap((c) => c.cards)
        .filter((k) => inFamily(other.id, k, origin))
        .reduce((acc, k) => applyMirrorPatch(acc, k.id, patch), current);
      if (next !== current) changed.set(other.id, next);
    }
  }
  return [...changed.values()];
}
