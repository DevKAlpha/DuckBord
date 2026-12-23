/**
 * Turning an accepted AI proposal into a board (story 46). Pure.
 */
import {
  recordActivity,
  type Board,
  type BoardMode,
  type BoardSkin,
  type Profile,
} from '@devbord/shared';
import { buildBoardFromTemplate } from '../../templates';
import type { BoardPlan } from './provider';

/**
 * The board of a reviewed plan. Its cards say in their activity that they
 * were created with AI, so the board keeps track of what was not written by
 * a person.
 */
export function boardFromPlan(
  plan: BoardPlan,
  options: { name?: string; profile?: Profile; mode?: BoardMode; skin?: BoardSkin } = {},
): Board {
  let board = buildBoardFromTemplate({ id: 'ai', description: '', ...plan }, options);
  for (const column of board.columns) {
    for (const card of column.cards) {
      board = recordActivity(board, [card.id], {
        kind: 'created',
        at: card.createdAt,
        by: null,
        to: column.id,
        ai: true,
      });
    }
  }
  return board;
}
