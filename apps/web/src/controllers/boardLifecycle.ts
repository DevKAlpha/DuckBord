/**
 * Deleting a board everywhere it lives: its local whiteboard or team room and
 * the board itself. Used by the board page and by the archived list on home.
 */
import type { Board } from '@devbord/shared';
import { confirm } from '../design';
import { desktop } from '../models/desktop';
import { forgetUndo } from './agents/undo';
import { useBoardController } from './boardController';
import { useCollab } from './collabController';
import { useSketch } from './sketchController';

/**
 * Asks before deleting. In the side panel of Terminal_Duck the question comes
 * from DuckBord itself, in a dialog of the system: without its yes, the panel
 * cannot delete a board.
 */
export const confirmRemoval = (board: Board, question: string, confirmLabel: string) =>
  desktop?.panel
    ? desktop.panel.askRemove(board.id)
    : confirm(question, { confirmLabel, danger: true });

export async function removeBoard(board: Board) {
  if (board.mode === 'team') await useCollab.getState().forget(board.id);
  else await useSketch.getState().forget(board.id);
  await forgetUndo(board.id);
  await useBoardController.getState().deleteBoard(board.id);
}
