/**
 * The card detail wired to a board's intents, for the views other than the
 * Kanban (calendar, table, timeline): the same detail, the same rules.
 */
import { PROFILE_FEATURES, canMirror, findCard, type Board } from '@devbord/shared';
import { useBoardController } from '../../controllers/boardController';
import { useFieldsPanel } from '../../controllers/fieldsController';
import { useIdentity } from '../../controllers/identityController';
import { CardDetailModal } from './CardDetailModal';
import { cardButtons } from './rules/describeRule';

const ctrl = () => useBoardController.getState();

export function BoardCardDetail({
  board,
  cardId,
  team,
  readOnly,
  onClose,
}: {
  board: Board;
  /** The open card; null keeps the detail closed. */
  cardId: string | null;
  team?: boolean;
  readOnly?: boolean;
  onClose: () => void;
}) {
  const me = useIdentity((s) => s.id);
  const open = cardId ? findCard(board, cardId) : null;
  return (
    <CardDetailModal
      boardId={board.id}
      card={open?.card ?? null}
      columnTitle={open?.column.title}
      labels={board.labels}
      features={PROFILE_FEATURES[board.profile]}
      board={board.github ? board : undefined}
      columns={board.columns}
      team={team}
      readOnly={readOnly}
      onClose={onClose}
      onSave={(id, patch, ai) => ctrl().updateCard(board.id, id, patch, ai)}
      onDelete={(id) => ctrl().removeCard(board.id, id)}
      onComment={(id, text) => ctrl().addComment(board.id, id, text)}
      onRemoveComment={(id, commentId) => ctrl().removeComment(board.id, id, commentId)}
      buttons={cardButtons(board)}
      members={team ? board.members : undefined}
      me={me}
      customFields={board.github ? undefined : board.fields}
      onManageFields={board.github ? undefined : () => useFieldsPanel.getState().open(board.id)}
      mirrorBoardId={canMirror(board) ? board.id : undefined}
      onButton={(id, ruleId, patch) => ctrl().runButton(board.id, id, ruleId, patch)}
    />
  );
}
