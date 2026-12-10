/**
 * Where a mirror card comes from (story 41), as the card and the detail say
 * it: "Marketing / In Progress" while the original is in a column, else that
 * it is in the trash or deleted. Pure apart from the translator.
 */
import { findCard, type Board, type CardRef } from '@devbord/shared';
import { t } from '../../i18n';

/** "Board / Column" of the original, or why it is not there. */
export function mirrorSource(boards: readonly Board[], ref: CardRef): string {
  const board = boards.find((b) => b.id === ref.boardId);
  const found = board && findCard(board, ref.cardId);
  if (found) return `${board.name} / ${found.column.title}`;
  if (board?.trash.some((e) => e.card.id === ref.cardId)) return t('mirror.trashed');
  return t('mirror.gone');
}

/** The source of every mirror card of `board`, by card id (none: an empty map). */
export function mirrorSources(boards: readonly Board[], board: Board): Map<string, string> {
  const out = new Map<string, string>();
  for (const card of board.columns.flatMap((c) => c.cards)) {
    if (card.mirror) out.set(card.id, mirrorSource(boards, card.mirror));
  }
  return out;
}
