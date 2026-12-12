import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router';
import { PixelIcon } from '../../design';
import { canAddBoard, useBoardController } from '../../controllers/boardController';
import { MAX_ACTIVE_BOARDS } from '@devbord/shared';
import { useCollab } from '../../controllers/collabController';
import { AppShell } from '../components/AppShell';
import { NamePrompt } from '../team/NamePrompt';
import { useT } from '../../i18n';

/** After this long without data, explain that someone must have the board open. */
const SLOW_AFTER_MS = 15000;

/**
 * Invite link landing: `#/join/:boardId/:key` (edit) or `#/watch/:boardId/:key`
 * (read-only, story 43). Connects to the team room and waits until a teammate
 * sends the board, then opens it.
 */
export function JoinPage({ watch = false }: { watch?: boolean }) {
  const { boardId = '', key = '' } = useParams();
  const local = useBoardController((s) => s.boards.find((b) => b.id === boardId));
  // Links with other keys than this device's copy: new links after a teammate
  // regenerated them, or an edit link for someone who only watched. Take them
  // first, or the board would reopen the old room. An editor keeps editing
  // when opening a watch link.
  const stale =
    key.length >= 16 &&
    local?.mode === 'team' &&
    !local.archivedAt &&
    (watch ? !local.shareKey && local.viewKey !== key : local.shareKey !== key);
  const arrived = Boolean(local) && !stale;
  // No room for one more board: joining would bring a board we cannot keep.
  const full = useBoardController((s) => !canAddBoard(s.boards));
  const [slow, setSlow] = useState(false);
  const t = useT();

  useEffect(() => {
    if (!stale) return;
    useBoardController
      .getState()
      .setTeamKeys(
        boardId,
        watch ? { shareKey: null, viewKey: key } : { shareKey: key, viewKey: null },
      );
  }, [stale, boardId, key, watch]);

  useEffect(() => {
    // Keys have 16 characters or more: a cut link would store a broken board.
    if (local || full || !boardId || key.length < 16) return;
    void useCollab.getState().join(boardId, watch ? { viewKey: key } : { shareKey: key });
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => clearTimeout(timer);
  }, [local, full, boardId, key, watch]);

  // The board page reopens the same room; leaving here before that would drop it.
  if (arrived) return <Navigate to={`/b/${boardId}`} replace />;

  return (
    <AppShell>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <PixelIcon name="team" size={48} />
        {full ? (
          <>
            <h1 className="text-2xl">{t('join.fullTitle')}</h1>
            <p className="text-muted" role="status">
              {t('join.full', { max: MAX_ACTIVE_BOARDS })}
            </p>
          </>
        ) : (
          <>
            <h1 className="text-2xl">{t('join.joining')}</h1>
            <p className="text-muted" role="status">
              {slow ? t('join.slow') : t('join.searching')}
            </p>
          </>
        )}
        <Link to="/" className="text-sm text-accent hover:underline">
          {t('join.back')}
        </Link>
      </main>
      <NamePrompt />
    </AppShell>
  );
}
