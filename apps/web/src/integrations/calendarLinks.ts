/**
 * Client of the API's public calendar links (story 50, apps/api routes
 * /api/calendar). Online calendars (Google Calendar, Outlook on the web)
 * cannot read a file on this computer, so the app publishes each subscribed
 * board's .ics to the DuckBord server and they subscribe to its link.
 *
 * The server is the same one the GitHub module uses: VITE_GITHUB_API_URL
 * (or VITE_API_URL, which also moves the boards to the API). Without it,
 * only the desktop app's local link exists.
 */

/** The secret publishes and deletes; the id is the public link. */
export interface ServerFeed {
  id: string;
  secret: string;
}

const env = import.meta.env as Record<string, string | undefined>;

/** Base URL of the DuckBord server, or null when this build has none. */
export const CALENDAR_API =
  (env.VITE_GITHUB_API_URL || env.VITE_API_URL || '').replace(/\/+$/, '') || null;

const call = async (path: string, init: RequestInit = {}) => {
  if (!CALENDAR_API) throw new Error('No DuckBord server');
  const res = await fetch(`${CALENDAR_API}/api/calendar${path}`, init);
  if (!res.ok) throw new Error(`Calendar link: HTTP ${res.status}`);
  return res;
};

/** The link calendars subscribe to. */
export const serverFeedUrl = (feed: Pick<ServerFeed, 'id'>) =>
  `${CALENDAR_API ?? ''}/api/calendar/${feed.id}.ics`;

export async function createServerFeed(): Promise<ServerFeed> {
  return (await (await call('', { method: 'POST' })).json()) as ServerFeed;
}

export async function publishServerFeed(feed: ServerFeed, ics: string): Promise<void> {
  await call(`/${feed.id}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${feed.secret}`, 'Content-Type': 'text/calendar' },
    body: ics,
  });
}

export async function removeServerFeed(feed: ServerFeed): Promise<void> {
  await call(`/${feed.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${feed.secret}` },
  });
}
