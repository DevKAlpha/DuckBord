import { useEffect, useState } from 'react';
import type { Board } from '@devbord/shared';
import { Button, Input, Modal } from '../../design';
import {
  calendarLinks,
  serverFeedUrl,
  useCalendarFeeds,
} from '../../controllers/calendarFeedController';
import { useT } from '../../i18n';

export interface CalendarFeedModalProps {
  open: boolean;
  board: Board;
  onClose: () => void;
}

/**
 * "Suscribirse" (story 50): a read-only link with the board's due dates for
 * a calendar app, which keeps it up to date on its own. The desktop app
 * serves a local link; the DuckBord server, a public one for online calendars.
 */
export function CalendarFeedModal({ open, board, onClose }: CalendarFeedModalProps) {
  const t = useT();
  return (
    <Modal open={open} title={t('calendarFeed.title')} onClose={onClose}>
      {open && <CalendarFeedBody board={board} />}
      <div className="mt-4 flex justify-end">
        <Button onClick={onClose}>{t('common.close')}</Button>
      </div>
    </Modal>
  );
}

function CalendarFeedBody({ board }: { board: Board }) {
  const t = useT();
  const local = useCalendarFeeds((s) => s.local[board.id]);
  const server = useCalendarFeeds((s) => s.server[board.id]);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    void useCalendarFeeds.getState().loadLocal(board.id);
  }, [board.id]);

  const run = (task: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    task().then(
      () => setBusy(false),
      () => {
        setBusy(false);
        setFailed(true);
      },
    );
  };
  const feeds = useCalendarFeeds.getState();

  return (
    <div className="flex flex-col gap-4 text-sm">
      <p className="text-muted">{t('calendarFeed.intro')}</p>

      {calendarLinks.local && (
        <section className="flex flex-col gap-2" aria-labelledby="feed-local">
          <h3 id="feed-local" className="font-semibold">
            {t('calendarFeed.local')}
          </h3>
          <p className="text-xs text-muted">{t('calendarFeed.localHelp')}</p>
          {local ? (
            <>
              <FeedLink url={local.url} label={t('calendarFeed.local')} />
              {!local.serving && (
                <p role="alert" className="text-xs text-danger">
                  {t('calendarFeed.portBusy')}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-2">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => feeds.createLocal(board.id))}
                >
                  {t('calendarFeed.regenerate')}
                </Button>
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => feeds.removeLocal(board.id))}
                >
                  {t('calendarFeed.stop')}
                </Button>
              </div>
            </>
          ) : (
            <Button
              variant="primary"
              className="self-start"
              disabled={busy || local === undefined}
              onClick={() => run(() => feeds.createLocal(board.id))}
            >
              {t('calendarFeed.create')}
            </Button>
          )}
        </section>
      )}

      {calendarLinks.server ? (
        <section className="flex flex-col gap-2" aria-labelledby="feed-server">
          <h3 id="feed-server" className="font-semibold">
            {t('calendarFeed.server')}
          </h3>
          <p className="text-xs text-muted">{t('calendarFeed.serverHelp')}</p>
          {server ? (
            <>
              <FeedLink url={serverFeedUrl(server)} label={t('calendarFeed.server')} />
              <div className="flex justify-end">
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => run(() => feeds.removeServer(board.id))}
                >
                  {t('calendarFeed.stop')}
                </Button>
              </div>
            </>
          ) : (
            <Button
              variant={calendarLinks.local ? 'secondary' : 'primary'}
              className="self-start"
              disabled={busy}
              onClick={() => run(() => feeds.createServer(board))}
            >
              {t('calendarFeed.create')}
            </Button>
          )}
        </section>
      ) : (
        <p className="text-xs text-faint">
          {calendarLinks.local ? t('calendarFeed.noServer') : t('calendarFeed.unavailable')}
        </p>
      )}

      {failed && (
        <p role="alert" className="text-xs text-danger">
          {t('calendarFeed.failed')}
        </p>
      )}
    </div>
  );
}

/** The link, selectable, with a copy button (and the text to copy by hand if blocked). */
function FeedLink({ url, label }: { url: string; label: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked: the field is selected, ready for Ctrl+C.
      document.getElementById(`feed-${url}`)?.focus();
    }
  };
  return (
    <div className="flex gap-2">
      <Input
        id={`feed-${url}`}
        readOnly
        spellCheck={false}
        aria-label={label}
        value={url}
        className="min-w-0 flex-1 font-mono text-xs"
        onFocus={(e) => e.currentTarget.select()}
      />
      <Button size="sm" onClick={() => void copy()}>
        {copied ? t('calendarFeed.copied') : t('calendarFeed.copy')}
      </Button>
    </div>
  );
}
