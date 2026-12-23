/**
 * Local calendar links (story 50): a tiny HTTP server on 127.0.0.1 that
 * serves each subscribed board's due dates as an iCalendar feed, built fresh
 * from the database on every request (so it is always up to date).
 *
 * Calendar apps on this computer (Outlook, Apple Calendar, Thunderbird)
 * subscribe to http://127.0.0.1:<port>/cal/<token>.ics and refresh it while
 * DuckBord is open. Online calendars (Google, Outlook on the web) cannot reach
 * this computer: those use the API's public link.
 *
 * - Listens only on the loopback address, and only while a feed exists.
 * - The token is the only key: 24 random bytes per board, replaced on "regenerate".
 * - The Host header must be the loopback address, so a web page cannot read a
 *   feed through DNS rebinding.
 * - Read-only: GET and HEAD.
 */
import { randomBytes } from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { BoardSchema, boardCalendar } from '@devbord/shared';

/** Fixed, so the links stay valid across restarts. */
export const CALENDAR_PORT = 47823;

/** A new calendar link token (32 URL-safe characters). */
export const newFeedToken = () => randomBytes(24).toString('base64url');

const FEED_PATH = /^\/cal\/([A-Za-z0-9_-]{32})\.ics$/;

/** What the server reads: the board behind a token. */
export interface FeedSource {
  boardForFeed(token: string): unknown;
}

/** Starts and stops the server; `port` 0 picks a free one (tests). */
export function createCalendarServer(
  source: FeedSource,
  onError: (message: string, detail?: string) => void,
  port = CALENDAR_PORT,
) {
  let server: http.Server | null = null;
  let listening: Promise<boolean> | null = null;
  let actualPort = port;

  const handler: http.RequestListener = (req, res) => {
    const hosts = [`127.0.0.1:${actualPort}`, `localhost:${actualPort}`];
    if (!hosts.includes(req.headers.host ?? '')) {
      res.writeHead(403).end();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const token = FEED_PATH.exec(new URL(req.url ?? '/', 'http://local').pathname)?.[1];
    const parsed = token ? BoardSchema.safeParse(source.boardForFeed(token)) : null;
    if (!parsed?.success) {
      res.writeHead(404).end();
      return;
    }
    try {
      const body = boardCalendar(parsed.data);
      res.writeHead(200, {
        'Content-Type': 'text/calendar; charset=utf-8',
        'Content-Disposition': 'inline; filename="duckbord.ics"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (err) {
      onError('Calendar feed failed', err instanceof Error ? err.stack : String(err));
      res.writeHead(500).end();
    }
  };

  return {
    /** The link calendar apps subscribe to. */
    url: (token: string) => `http://127.0.0.1:${actualPort}/cal/${token}.ics`,

    /** Listens (once); false when the port is taken, logged for the user. */
    start(): Promise<boolean> {
      listening ??= new Promise<boolean>((resolve) => {
        const s = http.createServer(handler);
        s.once('error', (err: NodeJS.ErrnoException) => {
          onError(`Calendar links unavailable: port ${port} (${err.code ?? err.message})`);
          listening = null;
          resolve(false);
        });
        s.listen(port, '127.0.0.1', () => {
          server = s;
          actualPort = (s.address() as AddressInfo).port;
          resolve(true);
        });
      });
      return listening;
    },

    /** Closes the server (no feed left, or the app quits). */
    stop(): Promise<void> {
      const s = server;
      server = null;
      listening = null;
      return new Promise((resolve) => (s ? s.close(() => resolve()) : resolve()));
    },

    get running() {
      return server !== null;
    },
  };
}

export type CalendarServer = ReturnType<typeof createCalendarServer>;
