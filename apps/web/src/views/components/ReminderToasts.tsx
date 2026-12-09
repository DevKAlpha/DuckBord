/**
 * Due-date reminders on screen (story 38): a small stack at the bottom right,
 * on every page, while DuckBord is open. It also keeps checking: on load,
 * every minute and whenever the boards change.
 */
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { Button, IconButton, PixelIcon } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import {
  notificationPermission,
  reminderText,
  useReminders,
} from '../../controllers/reminderController';
import { useT } from '../../i18n';
import { useNow } from '../board/useNow';

export function ReminderToasts() {
  const t = useT();
  const navigate = useNavigate();
  const boards = useBoardController((s) => s.boards);
  const now = useNow();
  const shown = useReminders((s) => s.shown);

  useEffect(() => {
    useReminders.getState().check(boards, new Date(now));
  }, [boards, now]);

  return (
    <section
      aria-label={t('reminder.region')}
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-40 flex w-[min(340px,calc(100vw-2rem))] flex-col gap-2"
    >
      {shown.map((r) => (
        <div
          key={r.key}
          className="pixel-box pointer-events-auto flex animate-pixel-pop items-start gap-2.5 bg-surface p-3 shadow-lift"
        >
          <PixelIcon name="calendar" size={14} className="mt-0.5 shrink-0 text-accent" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <p className="text-xs font-semibold text-accent">{reminderText(r.dueDate)}</p>
            <p className="line-clamp-2 text-sm font-semibold break-words">{r.title}</p>
            <p className="truncate text-xs text-muted">{r.boardName}</p>
            <Button
              size="sm"
              className="mt-1 self-start"
              onClick={() => {
                useReminders.getState().dismiss(r.key);
                void navigate(`/b/${r.boardId}`);
              }}
            >
              {t('reminder.open')}
            </Button>
          </div>
          <IconButton
            icon="close"
            label={t('reminder.dismiss')}
            onClick={() => useReminders.getState().dismiss(r.key)}
          />
        </div>
      ))}
    </section>
  );
}

/**
 * Under a card's reminder: offers system notifications (they need a click to
 * be asked), or says they are blocked. Nothing once they are allowed.
 */
export function SystemNotices() {
  const t = useT();
  const [permission, setPermission] = useState(notificationPermission);
  if (permission === 'default') {
    return (
      <button
        type="button"
        className="mt-1 self-start text-xs text-accent hover:underline"
        onClick={() => void useReminders.getState().allowSystem().then(setPermission)}
      >
        {t('reminder.allow')}
      </button>
    );
  }
  if (permission === 'denied')
    return <p className="mt-1 text-xs text-faint">{t('reminder.denied')}</p>;
  return null;
}
