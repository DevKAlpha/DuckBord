/**
 * Board edits described in words (story 48): the changes an assistant can
 * propose, applied as one step that can always be reverted.
 *
 * `applyEdits` returns the edited board and the steps that undo it, computed
 * against the board as it was. Applying those steps later reverts only what
 * the edit did, so on a team board the changes others made meanwhile stay.
 * New columns and cards carry their id from the proposal, so a later step of
 * the same proposal can refer to them.
 */
import {
  addNewCard,
  createCard,
  findCard,
  moveColumn,
  recordActivity,
  removeCard,
  removeColumn,
  renameColumn,
  setColumnWipLimit,
} from './board-ops';
import type { Actor, Board, Column } from './schemas';

export type BoardEdit =
  | { type: 'addColumn'; id: string; title: string; index: number }
  | { type: 'renameColumn'; columnId: string; title: string }
  | { type: 'removeColumn'; columnId: string }
  | { type: 'moveColumn'; columnId: string; index: number }
  | { type: 'setWipLimit'; columnId: string; wipLimit: number | null }
  | { type: 'addCard'; id: string; columnId: string; title: string }
  // Only made by applyEdits, to undo the steps above:
  | { type: 'restoreColumn'; column: Column; index: number }
  | { type: 'dropColumn'; columnId: string }
  | { type: 'dropCard'; cardId: string };

const clamp = (index: number, max: number) => Math.max(0, Math.min(index, max));

/** Applies one step; returns the board and the steps that undo it. */
function applyEdit(board: Board, edit: BoardEdit, by: Actor): [Board, BoardEdit[]] {
  const at = (id: string) => board.columns.findIndex((c) => c.id === id);
  switch (edit.type) {
    case 'addColumn': {
      if (at(edit.id) !== -1 || !edit.title.trim()) return [board, []];
      const columns = [...board.columns];
      columns.splice(clamp(edit.index, columns.length), 0, {
        id: edit.id,
        title: edit.title.trim().slice(0, 60),
        description: null,
        wipLimit: null,
        color: null,
        cards: [],
      });
      return [
        { ...board, columns, updatedAt: new Date().toISOString() },
        [{ type: 'dropColumn', columnId: edit.id }],
      ];
    }
    case 'renameColumn': {
      const before = board.columns[at(edit.columnId)];
      if (!before || !edit.title.trim() || before.title === edit.title.trim()) return [board, []];
      return [
        renameColumn(board, edit.columnId, edit.title.slice(0, 60)),
        [{ type: 'renameColumn', columnId: edit.columnId, title: before.title }],
      ];
    }
    case 'removeColumn': {
      const index = at(edit.columnId);
      if (index === -1) return [board, []];
      return [
        removeColumn(board, edit.columnId),
        [{ type: 'restoreColumn', column: board.columns[index]!, index }],
      ];
    }
    case 'moveColumn': {
      const from = at(edit.columnId);
      if (from === -1 || from === clamp(edit.index, board.columns.length - 1)) return [board, []];
      return [
        moveColumn(board, edit.columnId, edit.index),
        [{ type: 'moveColumn', columnId: edit.columnId, index: from }],
      ];
    }
    case 'setWipLimit': {
      const before = board.columns[at(edit.columnId)];
      if (!before || before.wipLimit === edit.wipLimit) return [board, []];
      return [
        setColumnWipLimit(board, edit.columnId, edit.wipLimit),
        [{ type: 'setWipLimit', columnId: edit.columnId, wipLimit: before.wipLimit }],
      ];
    }
    case 'addCard': {
      if (at(edit.columnId) === -1 || findCard(board, edit.id) || !edit.title.trim())
        return [board, []];
      const card = { ...createCard(edit.title), id: edit.id };
      const added = addNewCard(board, edit.columnId, card);
      return [
        recordActivity(added, [card.id], {
          kind: 'created',
          at: card.createdAt,
          by,
          to: edit.columnId,
          ai: true,
        }),
        [{ type: 'dropCard', cardId: card.id }],
      ];
    }
    case 'restoreColumn': {
      if (at(edit.column.id) !== -1) return [board, []];
      const columns = [...board.columns];
      columns.splice(clamp(edit.index, columns.length), 0, edit.column);
      return [
        { ...board, columns, updatedAt: new Date().toISOString() },
        [{ type: 'removeColumn', columnId: edit.column.id }],
      ];
    }
    case 'dropColumn': {
      const index = at(edit.columnId);
      // A column that got cards since is kept: reverting never loses work.
      if (index === -1 || board.columns[index]!.cards.length > 0) return [board, []];
      return [
        removeColumn(board, edit.columnId),
        [{ type: 'restoreColumn', column: board.columns[index]!, index }],
      ];
    }
    case 'dropCard':
      return [removeCard(board, edit.cardId), []];
  }
}

/**
 * Applies the steps in order. `undo` reverts them (last step first); the
 * board is the same reference when nothing changed.
 */
export function applyEdits(
  board: Board,
  edits: readonly BoardEdit[],
  by: Actor = null,
): { board: Board; undo: BoardEdit[] } {
  let next = board;
  const undo: BoardEdit[] = [];
  for (const edit of edits) {
    const [after, steps] = applyEdit(next, edit, by);
    next = after;
    undo.unshift(...steps);
  }
  return { board: next, undo };
}
