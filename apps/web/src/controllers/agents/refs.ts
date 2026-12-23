/**
 * How an AI agent names things: "Sprint 4", "In progress", "#12". Agents read
 * and write names, never ids they would have to carry around, so each name is
 * matched here, ignoring case and accents. A name that fits nothing, or more
 * than one thing, is an error that says what there is.
 */
import { isObserver, type Board, type Card, type Column, type CustomField } from '@devbord/shared';
import { useBoardController } from '../boardController';

/** Something the agent has to know about its request. The message is what it reads. */
export class ToolError extends Error {}

export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/** Lists names for an error, cut so a big board does not fill the answer. */
const names = (list: readonly string[]) =>
  list.length === 0
    ? 'there are none'
    : list
        .slice(0, 30)
        .map((n) => `"${n}"`)
        .join(', ') + (list.length > 30 ? '…' : '');

/** The one of `items` called `ref` (its id, or its name). */
export function pick<T extends { id: string }>(
  items: readonly T[],
  ref: string,
  nameOf: (item: T) => string,
  what: string,
): T {
  const byId = items.find((i) => i.id === ref);
  if (byId) return byId;
  const matches = items.filter((i) => fold(nameOf(i)) === fold(ref));
  if (matches.length === 1) return matches[0]!;
  if (matches.length > 1)
    throw new ToolError(
      `More than one ${what} is called "${ref}". Use its id: ${matches.map((m) => m.id).join(', ')}.`,
    );
  throw new ToolError(`No ${what} called "${ref}". Here: ${names(items.map(nameOf))}.`);
}

export function boardOf(ref: string | undefined): Board {
  const { boards } = useBoardController.getState();
  if (ref === undefined)
    throw new ToolError(
      `Say which board. Here: ${names(boards.filter((b) => !b.archivedAt).map((b) => b.name))}.`,
    );
  return pick(boards, ref, (b) => b.name, 'board');
}

/** The board as it is now: the controller replaces it with every change. */
export const current = (id: string): Board => {
  const board = useBoardController.getState().boards.find((b) => b.id === id);
  if (!board) throw new ToolError('The board is gone.');
  return board;
};

export const columnOf = (board: Board, ref: string): Column =>
  pick(board.columns, ref, (c) => c.title, 'column');

export const fieldOf = (board: Board, ref: string): CustomField =>
  pick(board.fields, ref, (f) => f.name, 'custom field');

/** The ids of the labels called `refs`. */
export const labelIds = (board: Board, refs: readonly string[]): string[] =>
  refs.map((ref) => pick(board.labels, ref, (l) => l.name, 'label').id);

export interface PlacedCard {
  card: Card;
  column: Column;
}

/** A card by "#12", 12 or its id. */
export function cardOf(board: Board, ref: string | number): PlacedCard {
  const number = /^#?(\d+)$/.exec(String(ref))?.[1];
  for (const column of board.columns)
    for (const card of column.cards)
      if (card.id === ref || (number !== undefined && card.number === Number(number)))
        return { card, column };
  throw new ToolError(`No card ${typeof ref === 'number' ? `#${ref}` : ref} in "${board.name}".`);
}

/** Why an agent cannot change the board, or null when it can. */
export function whyReadOnly(board: Board): string | null {
  if (board.archivedAt) return 'it is archived, so it is read-only';
  if (isObserver(board)) return 'this person only watches it';
  if (board.github)
    return 'it mirrors a GitHub Project: changing it here writes on GitHub, and agents do not do that yet';
  return null;
}
