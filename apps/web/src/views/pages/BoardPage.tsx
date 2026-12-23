import { Suspense, lazy, useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { isObserver, type Label } from '@devbord/shared';
import { Button, IconButton, PixelIcon, confirm, cx } from '../../design';
import { useBoard, useBoardController } from '../../controllers/boardController';
import { removeBoard } from '../../controllers/boardLifecycle';
import { ArchiveFullModal } from '../components/ArchiveFullModal';
import { BoardCanvas } from '../board/BoardCanvas';
import { ExportMenu } from '../board/ExportMenu';
import { FilterBar } from '../board/FilterBar';
import { ImportCardsModal } from '../board/ImportCardsModal';
import { JourneyModal } from '../board/JourneyModal';
import { TrashModal } from '../board/TrashModal';
import { RulesModal } from '../board/rules/RulesModal';
import { FieldsModal } from '../board/fields/FieldsModal';
import { AiEditModal } from '../components/AiEditModal';
import { useFieldsPanel } from '../../controllers/fieldsController';
import { useRulesPanel, useScheduledRules } from '../../controllers/rulesController';
import { useFilterInAddress } from '../../controllers/filterController';
import { CalendarView } from '../board/CalendarView';
import { ConnectionsModal } from '../connections/ConnectionsModal';
import { GithubBadge } from '../connections/GithubBadge';
import { useGithub } from '../../controllers/githubController';
import { InlineEdit } from '../board/InlineEdit';
import { AppShell } from '../components/AppShell';
import { BoardSwitcher } from '../components/BoardSwitcher';
import { useCollab } from '../../controllers/collabController';
import { useInbox } from '../../controllers/inboxController';
import { useIdentity } from '../../controllers/identityController';
import { useSketch } from '../../controllers/sketchController';
import { useThemeController } from '../../controllers/themeController';
import { usePreferences } from '../../controllers/preferencesController';
import { SkinBackdrop } from '../board/SkinBackdrop';
import { NamePrompt } from '../team/NamePrompt';
import { TeamBar } from '../team/TeamBar';
import { useT } from '../../i18n';

/** The whiteboard ships in its own chunk, loaded the first time it opens. */
const Whiteboard = lazy(() => import('../sketch/Whiteboard'));

/** Stable empty list while the board loads, so the address sync does not rerun. */
const NO_LABELS: Label[] = [];

/** A single board: page header (name, card count, profile, delete) + Kanban canvas. */
export function BoardPage() {
  const { boardId } = useParams();
  const board = useBoard(boardId);
  const navigate = useNavigate();
  const { renameBoard, archiveBoard } = useBoardController.getState();
  /** Archiving with the archive full: pick an archived board to delete first. */
  const [archiveFull, setArchiveFull] = useState(false);
  const [importing, setImporting] = useState(false);
  const [journey, setJourney] = useState(false);
  const [connections, setConnections] = useState(false);
  const [trash, setTrash] = useState(false);
  const [aiEdit, setAiEdit] = useState(false);
  // Kanban or calendar (story 34): a way of looking, not saved with the board.
  const [view, setView] = useState<'board' | 'calendar'>('board');
  const team = board?.mode === 'team';
  // Opened with a read-only link (story 43): the board is shown, nothing is edited.
  const watching = Boolean(board && isObserver(board));
  const sketchOpen = useSketch((s) => s.open && s.boardId === boardId);
  // The filter rides in the address (story 51): "#/b/<id>?q=beca" opens filtered.
  useFilterInAddress(board?.id, board?.labels ?? NO_LABELS);

  // Team boards go live while they are on screen; leaving the page disconnects.
  useEffect(() => {
    if (!team || !boardId) return;
    const current = useBoardController.getState().boards.find((b) => b.id === boardId);
    if (current) void useCollab.getState().open(current);
    return () => useCollab.getState().close();
  }, [team, boardId]);

  // Team boards remember who opened them (story 39), so cards can be assigned
  // to people who are not online right now. Renaming updates the entry. Observers
  // only watch: they are not people of the board.
  const me = useIdentity();
  useEffect(() => {
    if (!team || watching || !boardId || !me.name.trim()) return;
    useBoardController
      .getState()
      .joinTeam(boardId, { id: me.id, name: me.name.trim(), color: me.color });
  }, [team, watching, boardId, me.id, me.name, me.color]);

  // Boards linked to a GitHub Project stay in sync while they are on screen.
  const linked = Boolean(board?.github);
  useEffect(() => {
    if (!linked || !boardId) return;
    return useGithub.getState().watch(boardId);
  }, [linked, boardId]);

  // Scheduled automations run while the board is open (story 36). Linked
  // boards have none: GitHub is their source of truth.
  const schedules = Boolean(
    !board?.github && board?.rules.some((r) => r.enabled && r.trigger.type === 'schedule'),
  );
  useScheduledRules(boardId, schedules);
  // The rules and fields panels belong to this page: leaving closes them.
  useEffect(
    () => () => {
      useRulesPanel.getState().close();
      useFieldsPanel.getState().close();
    },
    [boardId],
  );

  // The board's skin dresses the whole page while it is open; leaving restores the app look.
  const skin = board?.skin ?? 'default';
  // Effects use a block body: an effect that returns a value React cannot call
  // as a clean-up crashes the whole app when the page unmounts.
  useEffect(() => {
    useThemeController.getState().setSkin(skin);
  }, [skin]);
  // Our duck in the home bath dresses up for the last board we opened.
  useEffect(() => {
    usePreferences.getState().setLastSkin(skin);
  }, [skin]);
  useEffect(() => () => useThemeController.getState().setSkin('default'), []);

  const t = useT();

  // The inbox (story 44) offers this board's columns while it is on screen.
  useEffect(() => {
    useInbox.getState().setBoard(boardId ?? null);
    return () => useInbox.getState().setBoard(null);
  }, [boardId]);

  // Leaving the board (or switching to another) closes its whiteboard.
  useEffect(() => () => useSketch.getState().hide(), [boardId]);

  // Archived boards are read-only: they live on home (download or delete), never here.
  if (!board || board.archivedAt) return <Navigate to="/" replace />;
  const cardCount = board.columns.reduce((n, c) => n + c.cards.length, 0);

  return (
    <AppShell>
      <SkinBackdrop skin={board.skin} />
      {/* Kanban: the header stays and each column scrolls. Calendar: one scroll under
          the top bar, header included, so a short laptop screen shows more weeks. */}
      <div className={cx('flex min-h-0 flex-1 flex-col', view === 'calendar' && 'overflow-y-auto')}>
        <header className="mx-auto flex w-full max-w-[1600px] flex-wrap items-end gap-x-4 gap-y-2 px-4 pt-5 pb-3">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            {/* The view toggle sits by the switcher: next to the name it would squeeze it. */}
            <div className="flex items-center gap-3">
              <BoardSwitcher currentId={board.id} />
              <div
                role="group"
                aria-label={t('calendarView.switch')}
                className="flex shrink-0 rounded-lg border border-line-soft p-0.5"
              >
                {(['board', 'calendar'] as const).map((v) => (
                  <button
                    key={v}
                    aria-pressed={view === v}
                    className={cx(
                      'inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs',
                      view === v ? 'bg-surface-3 text-ink' : 'text-muted hover:text-ink',
                    )}
                    onClick={() => setView(v)}
                  >
                    <PixelIcon name={v} size={12} />
                    {t(`calendarView.${v}View`)}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2">
              {watching ? (
                <h1 className="min-w-0 truncate font-pixel text-2xl">{board.name}</h1>
              ) : (
                <InlineEdit
                  value={board.name}
                  label={t('board.name')}
                  onSave={(name) => renameBoard(board.id, name)}
                  className="min-w-0 truncate font-pixel text-2xl"
                />
              )}
              <span className="shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-xs text-muted tabular-nums">
                {cardCount}
              </span>
              {board.github && <GithubBadge link={board.github} />}
              {watching && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-3 px-2 py-0.5 text-xs text-muted">
                  <PixelIcon name="eye" size={12} />
                  {t('board.readOnly')}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <FilterBar board={board} />
            {team && <TeamBar board={board} />}
            {/* An observer only looks (story 43): what would change the board is left out. */}
            {!watching && (
              <Button size="sm" onClick={() => useSketch.getState().show(board.id, team)}>
                <PixelIcon name="sketch" />
                {t('board.sketch')}
              </Button>
            )}
            <Button size="sm" onClick={() => setJourney(true)}>
              <PixelIcon name="route" />
              {t('board.journey')}
            </Button>
            {!watching && (
              <Button size="sm" onClick={() => setConnections(true)}>
                <PixelIcon name="plug" />
                {t('board.connections')}
              </Button>
            )}
            {/* Linked boards follow GitHub's own workflows, not DuckBord automations. */}
            {!board.github && !watching && (
              <Button size="sm" onClick={() => useRulesPanel.getState().open(board.id)}>
                <PixelIcon name="robot" />
                {t('rules.button')}
              </Button>
            )}
            {/* Changes described in words (story 48): columns of linked boards are GitHub's. */}
            {!board.github && !watching && (
              <Button size="sm" onClick={() => setAiEdit(true)}>
                <PixelIcon name="sparkle" />
                {t('ai.edit.open')}
              </Button>
            )}
            <ExportMenu board={board} />
            {/* Linked boards get their cards from GitHub, not from other boards. */}
            {!board.github && !watching && (
              <Button size="sm" onClick={() => setImporting(true)}>
                <PixelIcon name="import" />
                {t('board.importCards')}
              </Button>
            )}
            {/* Deleted cards wait here (linked boards delete on GitHub, with no trash). */}
            {!board.github && !watching && board.trash.length > 0 && (
              <Button size="sm" onClick={() => setTrash(true)}>
                <PixelIcon name="trash" />
                {t('trash.button', { n: board.trash.length })}
              </Button>
            )}
            {!watching && (
              <IconButton
                icon="archive"
                label={t('board.archive')}
                onClick={async () => {
                  const ok = await confirm(
                    t('board.archiveConfirm', { name: board.name }) +
                      (team
                        ? t('board.archiveTeam')
                        : board.github
                          ? t('board.archiveGithub')
                          : ''),
                    { confirmLabel: t('common.archive') },
                  );
                  if (!ok) return;
                  if (archiveBoard(board.id)) navigate('/', { replace: true });
                  else setArchiveFull(true);
                }}
              />
            )}
            <IconButton
              icon="trash"
              label={t('board.delete')}
              onClick={async () => {
                const ok = await confirm(
                  team
                    ? t('board.leaveTeam', { name: board.name })
                    : board.github
                      ? t('board.removeGithub', { name: board.name })
                      : t('board.deleteConfirm', { name: board.name }),
                  { confirmLabel: t('common.delete'), danger: true },
                );
                if (!ok) return;
                await removeBoard(board);
                navigate('/', { replace: true });
              }}
            />
          </div>
        </header>

        <main
          key={board.id}
          className={cx(
            'mx-auto w-full max-w-[1600px] flex-1 animate-page-in',
            view === 'board' && 'min-h-0',
          )}
        >
          {/* key: switching boards starts with a clean canvas (no open card or drag state). */}
          {view === 'calendar' ? (
            <CalendarView key={board.id} board={board} team={team} readOnly={watching} />
          ) : (
            <BoardCanvas key={board.id} board={board} team={team} readOnly={watching} />
          )}
        </main>
      </div>
      {team && <NamePrompt />}
      <ArchiveFullModal
        open={archiveFull}
        boardName={board.name}
        onClose={() => setArchiveFull(false)}
        onFreed={() => {
          setArchiveFull(false);
          archiveBoard(board.id);
          navigate('/', { replace: true });
        }}
      />
      {sketchOpen && (
        <Suspense fallback={null}>
          <Whiteboard boardName={board.name} team={team} />
        </Suspense>
      )}
      <ImportCardsModal open={importing} board={board} onClose={() => setImporting(false)} />
      <JourneyModal open={journey} board={board} onClose={() => setJourney(false)} />
      <ConnectionsModal open={connections} board={board} onClose={() => setConnections(false)} />
      <TrashModal open={trash} board={board} onClose={() => setTrash(false)} />
      <RulesModal board={board} />
      <FieldsModal board={board} />
      <AiEditModal open={aiEdit} board={board} onClose={() => setAiEdit(false)} />
    </AppShell>
  );
}
