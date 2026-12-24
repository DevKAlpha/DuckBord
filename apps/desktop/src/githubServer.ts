/**
 * GitHub for the desktop app (story 19), without a DuckBord server: the GitHub
 * module of apps/api runs here, on 127.0.0.1, and the page reaches it through
 * its own origin (duckbord://app/api/github/…), which main.ts forwards here.
 * The web app talks to it exactly as it talks to the API on a server.
 *
 * - Sign-in: GitHub's Device Flow, with the App's client ID only (a secret
 *   inside an installer would not be secret).
 * - Tokens: encrypted in github.db, with a key the system keeps (safeStorage,
 *   in main.ts).
 * - Live: the open Projects are checked every 30 s (webhooks cannot reach a
 *   computer).
 *
 * Only the main process can use the port: each request needs a random key and
 * the right Host, so neither another program nor a web page (DNS rebinding)
 * gets in.
 */
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Fetch } from '../../api/src/github/GithubClient';
import { createGithubApp } from '../../api/src/github/localApp';

export interface GithubServerOptions {
  /** Client ID of the GitHub App (Device Flow enabled). Public: it is no secret. */
  clientId: string;
  /** Public name of the App, for the "install it on more repositories" link. */
  appSlug: string;
  /** SQLite file for the sessions; ":memory:" keeps nothing. */
  database: string;
  /** Encrypts the GitHub tokens stored in the database. */
  sessionSecret: string;
  /** In-memory GitHub, for trying it out without an App (DUCKBORD_GITHUB_FAKE=1). */
  fake?: boolean;
  /** Seconds between checks of the open Projects. */
  pollSeconds?: number;
  /** fetch used to reach GitHub (tests pass a fake). */
  fetch?: Fetch;
}

export interface GithubServer {
  /** Port on 127.0.0.1 (for the log and tests; the page never uses it). */
  readonly port: number;
  /** Answers a request of the page (duckbord://app/api/github/…). */
  forward(request: Request): Promise<Response>;
  stop(): Promise<void>;
}

const KEY_HEADER = 'x-duckbord-key';
/** What the page may send along; cookies and the rest stay out. */
const PASSED = ['authorization', 'content-type', 'accept'];

export async function startGithubServer(options: GithubServerOptions): Promise<GithubServer> {
  const app = createGithubApp(
    {
      fake: options.fake ?? false,
      clientId: options.clientId,
      clientSecret: '',
      // No webhooks and no popup sign-in on a computer: these are never used.
      webhookSecret: '',
      webUrl: '',
      apiUrl: '',
      appSlug: options.appSlug,
      sessionSecret: options.sessionSecret,
      database: options.database,
      pollSeconds: options.pollSeconds ?? 30,
    },
    options.fetch,
  );
  const key = randomBytes(32).toString('base64url');
  let host = '';
  const server = createServer((req, res) => {
    if (req.headers[KEY_HEADER] !== key || req.headers.host !== host) {
      res.writeHead(403).end();
      return;
    }
    void app(req, res);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const { port } = server.address() as AddressInfo;
  host = `127.0.0.1:${port}`;

  return {
    port,
    async forward(request) {
      const url = new URL(request.url);
      const headers = new Headers({ [KEY_HEADER]: key });
      for (const name of PASSED) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
      }
      const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
      // The answer streams back as it comes: the live notices are an endless response.
      return fetch(`http://${host}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: hasBody ? await request.arrayBuffer() : undefined,
        signal: request.signal,
      });
    },
    stop: () =>
      new Promise((resolve) => {
        app.github.hub.stop();
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}
