/**
 * The board's trash (story 32): cards deleted lately, newest first, each with
 * the column it was in, when and (on team boards) who deleted it. Restoring
 * puts a card back in its column; emptying deletes them for good.
 */
import { TRASH_SIZE, type Board } from '@devbord/shared';
import { Button, Modal, confirm } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import { dateFormat, useT } from '../../i18n';

export function TrashModal({
  open,
  board,
  onClose,
}: {
  open: boolean;
  board: Board;
  onClose: () => void;
}) {
  const t = useT();
  const { restoreCard, emptyTrash } = useBoardController.getState();
  const entries = [...board.trash].reverse();
  const team = board.mode === 'team';
  const when = dateFormat({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const column = (id: string) =>
    board.columns.find((c) => c.id === id)?.title ?? board.columns[0]?.title ?? '';

  return (
    <Modal open={open} title={t('trash.title')} onClose={onClose}>
      <div className="flex flex-col gap-3">
        {entries.length === 0 ? (
          <p className="text-sm text-muted">{t('trash.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {entries.map(({ card, columnId, deletedAt, by }) => (
              <li
                key={card.id}
                className="flex items-start gap-3 rounded-lg border border-line-soft bg-card p-2.5"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <p className="line-clamp-2 text-sm font-semibold break-words">
                    {card.number !== null && (
                      <span className="mr-1.5 text-faint">#{card.number}</span>
                    )}
                    {card.title}
                  </p>
                  <p className="text-xs text-muted">
                    {t('trash.from', {
                      column: column(columnId),
                      date: when.format(new Date(deletedAt)),
                    })}
                    {team && ` · ${by ?? t('activity.someone')}`}
                  </p>
                </div>
                <Button size="sm" onClick={() => restoreCard(board.id, card.id)}>
                  {t('trash.restore')}
                </Button>
              </li>
            ))}
          </ul>
        )}
        <footer className="flex items-center justify-between gap-2 border-t border-line-soft pt-3">
          <p className="text-xs text-faint">{t('trash.keeps', { n: TRASH_SIZE })}</p>
          {entries.length > 0 && (
            <Button
              variant="ghost"
              className="text-danger hover:text-danger"
              onClick={() =>
                void confirm(t.n('trash.emptyConfirm', entries.length), {
                  confirmLabel: t('trash.emptyAction'),
                  danger: true,
                }).then((ok) => ok && emptyTrash(board.id))
              }
            >
              {t('trash.emptyAction')}
            </Button>
          )}
        </footer>
      </div>
    </Modal>
  );
}
