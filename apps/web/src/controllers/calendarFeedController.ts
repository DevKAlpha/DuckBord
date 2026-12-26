/**
 * Subscribable calendar links of a board (story 50). Two kinds, both read-only:
 *
 * - Local (desktop app): served on 127.0.0.1 by apps/desktop, built from the
 *   database on every request. For calendar apps on this computer.
 * - Server (DuckBord API): the app publishes the board's .ics whenever it
 *   changes, while it is open; Google Calendar and Outlook on the web read it.
 *   Its id and secret stay on this device (`devbord:calfeeds`), never in the
 *   board, so an export or a team member never gets them.
 */
import { create } from 'zustand';
import { boardCalendar, type Board, type CalendarLink } from '@devbord/shared';
import { desktop } from '../models/desktop';
import {
  CALENDAR_API,
  createServerFeed,
  publishServerFeed,
  removeServerFeed,
  serverFeedUrl,
  type ServerFeed,
} from '../integrations/calendarLinks';
import { useBoardController } from './boardController';

const KEY = 'devbord:calfeeds';
/** Changes come in bursts (a drag, typing): publish once things settle. */
const PUBLISH_DELAY_MS = 3000;

const readFeeds = (): Record<string, ServerFeed> => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Record<string, ServerFeed>) : {};
  } catch {
    return {};
  }
};
const writeFeeds = (feeds: Record<string, ServerFeed>) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(feeds));
  } catch {
    /* storage blocked: the link lasts for this visit */
  }
};

/**
 * Whether each kind of link exists in this build. The server's needs a secret
 * that stays in DuckBord's window: not in the panel of Terminal_Duck.
 */
export const calendarLinks = {
  local: desktop !== null,
  server: CALENDAR_API !== null && !desktop?.panel,
};

/** The .ics last published for each board this session: unchanged boards are not sent again. */
const published = new Map<string, string>();

interface CalendarFeedState {
  /** Local links by board (undefined: not asked yet). */
  local: Record<string, CalendarLink | null>;
  server: Record<string, ServerFeed>;
  loadLocal: (boardId: string) => Promise<void>;
  /** Creates the local link, or replaces it (the old one stops working). */
  createLocal: (boardId: string) => Promise<void>;
  removeLocal: (boardId: string) => Promise<void>;
  /** Creates the server link and publishes the board right away. */
  createServer: (board: Board) => Promise<void>;
  removeServer: (boardId: string) => Promise<void>;
}

export const useCalendarFeeds = create<CalendarFeedState>((set, get) => ({
  local: {},
  server: readFeeds(),

  loadLocal: async (boardId) => {
    if (!desktop) return;
    const link = await desktop.calendar.get(boardId);
    set({ local: { ...get().local, [boardId]: link } });
  },
  createLocal: async (boardId) => {
    if (!desktop) return;
    const link = await desktop.calendar.create(boardId);
    set({ local: { ...get().local, [boardId]: link } });
  },
  removeLocal: async (boardId) => {
    if (!desktop) return;
    await desktop.calendar.remove(boardId);
    set({ local: { ...get().local, [boardId]: null } });
  },

  createServer: async (board) => {
    const feed = await createServerFeed();
    const ics = boardCalendar(board);
    await publishServerFeed(feed, ics);
    published.set(board.id, ics);
    const server = { ...get().server, [board.id]: feed };
    writeFeeds(server);
    set({ server });
  },
  removeServer: async (boardId) => {
    const feed = get().server[boardId];
    if (!feed) return;
    // Gone here even if the server cannot be reached: the link then shows a stale copy.
    await removeServerFeed(feed).catch(() => undefined);
    published.delete(boardId);
    const server = { ...get().server };
    delete server[boardId];
    writeFeeds(server);
    set({ server });
  },
}));

/** The public link of a board's server feed. */
export { serverFeedUrl };

/**
 * Keeps the server links up to date while the app is open: each board with a
 * link is published again a few seconds after it changes. A deleted board's
 * link is removed. Returns the stop function.
 */
export function watchCalendarFeeds(): () => void {
  if (!CALENDAR_API) return () => {};
  const timers = new Map<string, number>();
  const sync = (boards: Board[]) => {
    const feeds = useCalendarFeeds.getState().server;
    for (const [boardId, feed] of Object.entries(feeds)) {
      const board = boards.find((b) => b.id === boardId);
      if (!board) {
        if (useBoardController.getState().status === 'ready') {
          void useCalendarFeeds.getState().removeServer(boardId);
        }
        continue;
      }
      const ics = boardCalendar(board);
      if (published.get(boardId) === ics) continue;
      window.clearTimeout(timers.get(boardId));
      timers.set(
        boardId,
        window.setTimeout(() => {
          publishServerFeed(feed, ics).then(
            () => published.set(boardId, ics),
            // Offline or server down: the next change (or the next visit) tries again.
            () => undefined,
          );
        }, PUBLISH_DELAY_MS),
      );
    }
  };
  sync(useBoardController.getState().boards);
  const unsubscribe = useBoardController.subscribe((s, prev) => {
    if (s.boards !== prev.boards) sync(s.boards);
  });
  return () => {
    unsubscribe();
    for (const timer of timers.values()) window.clearTimeout(timer);
  };
}
