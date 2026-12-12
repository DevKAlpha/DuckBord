/**
 * Inbox panel (story 44): jot an idea down (Enter), then take it to a column
 * of the open board, by dragging it (board view) or with "Llevar a…" (keyboard,
 * touch and the calendar view). Private: it lives on this device only.
 *
 * Not a modal on purpose: the board stays usable next to it, so ideas can be
 * dropped onto its columns.
 */
import { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { isObserver, type Board } from '@devbord/shared';
import { IconButton, Input, PixelIcon, Select, cx } from '../../design';
import { useBoard } from '../../controllers/boardController';
import { IDEA_MAX, INBOX_SIZE, useInbox, type Idea } from '../../controllers/inboxController';
import { useT } from '../../i18n';

/** `draggable`: drawn inside a board's drag context, so ideas can be dropped on columns. */
export function InboxPanel({ draggable = false }: { draggable?: boolean }) {
  const t = useT();
  const ideas = useInbox((s) => s.ideas);
  const boardId = useInbox((s) => s.boardId);
  const board = useBoard(boardId ?? undefined);
  const [text, setText] = useState('');
  const full = ideas.length >= INBOX_SIZE;
  // Only a board that can take new cards: not archived, not only watched (story 43).
  const target = board && !board.archivedAt && !isObserver(board) ? board : undefined;
  const Item = draggable && target ? DraggableIdea : IdeaItem;

  return (
    <aside
      aria-label={t('inbox.title')}
      className="fixed top-14 right-0 bottom-0 z-30 flex w-full max-w-sm animate-pixel-pop flex-col gap-3 border-l border-line-soft bg-surface p-4 shadow-lift"
      onKeyDown={(e) => e.key === 'Escape' && useInbox.getState().close()}
    >
      <header className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-pixel text-lg">
          <PixelIcon name="inbox" />
          {t('inbox.title')}
          <span className="rounded-full bg-surface-3 px-2 py-0.5 font-sans text-xs text-muted tabular-nums">
            {ideas.length}
          </span>
        </h2>
        <IconButton
          icon="close"
          label={t('common.close')}
          onClick={() => useInbox.getState().close()}
        />
      </header>
      <p className="-mt-2 text-xs text-muted">{t('inbox.private')}</p>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (useInbox.getState().add(text)) setText('');
        }}
      >
        <Input
          autoFocus
          aria-label={t('inbox.placeholder')}
          placeholder={t('inbox.placeholder')}
          maxLength={IDEA_MAX}
          disabled={full}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
      </form>
      {full && <p className="text-sm text-muted">{t('inbox.full', { n: INBOX_SIZE })}</p>}

      {ideas.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line p-4 text-center text-sm text-muted">
          {t('inbox.empty')}
        </p>
      ) : (
        <ul className="-mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 py-1">
          {ideas.map((idea) => (
            <Item key={idea.id} idea={idea} target={target} />
          ))}
        </ul>
      )}
      <p className="text-xs text-faint">
        {!target
          ? t('inbox.noBoard')
          : draggable
            ? t('inbox.dragHint', { board: target.name })
            : t('inbox.pickHint', { board: target.name })}
      </p>
    </aside>
  );
}

interface IdeaProps {
  idea: Idea;
  /** The open board, when the idea can go to one of its columns. */
  target?: Board;
}

/** An idea that can be lifted onto a column (only inside a board's drag context). */
function DraggableIdea(props: IdeaProps) {
  const drag = useDraggable({
    id: `idea:${props.idea.id}`,
    data: { type: 'idea', idea: props.idea },
  });
  return <IdeaItem {...props} drag={drag} />;
}

function IdeaItem({ idea, target, drag }: IdeaProps & { drag?: ReturnType<typeof useDraggable> }) {
  const t = useT();
  return (
    <li
      ref={drag?.setNodeRef}
      className={cx('pixel-box flex flex-col gap-2 bg-card p-3', drag?.isDragging && 'opacity-40')}
    >
      {/* The text is the handle, so the controls below still click normally. */}
      <p
        {...drag?.attributes}
        {...drag?.listeners}
        className={cx('text-sm break-words', drag && 'cursor-grab')}
      >
        {idea.text}
      </p>
      <div className="flex items-center gap-2">
        {target && (
          <Select
            aria-label={t('inbox.sendTo', { board: target.name })}
            className="h-8 min-w-0 flex-1 text-xs"
            value=""
            onChange={(e) =>
              e.target.value && useInbox.getState().send(idea.id, target.id, e.target.value)
            }
          >
            <option value="">{t('inbox.sendTo', { board: target.name })}</option>
            {target.columns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        )}
        <IconButton
          icon="trash"
          label={t('inbox.remove')}
          className="ml-auto"
          onClick={() => useInbox.getState().remove(idea.id)}
        />
      </div>
    </li>
  );
}
