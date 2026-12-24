/**
 * Only the GitHub module, for the desktop app (apps/desktop/src/githubServer.ts).
 * It runs on the user's computer, so GitHub works without a server of our own:
 * sign-in is GitHub's Device Flow (no client secret inside the installer) and
 * open Projects are checked by polling (webhooks cannot reach a computer).
 *
 * No CORS and no webhook route: the desktop page reaches it through its own
 * origin (duckbord://app/api/github), forwarded by the main process.
 */
import express from 'express';
import type { GithubConfig } from '../config';
import { errorHandler, notFound } from '../middleware/errors';
import { FakeGithub } from './FakeGithub';
import { GithubClient, type Fetch } from './GithubClient';
import { GithubController, githubRoutes } from './GithubController';
import { GithubService } from './GithubService';
import { SessionStore } from './SessionStore';

/** Express app with the /api/github routes. `fetchFn` reaches GitHub (tests pass a fake). */
export function createGithubApp(gh: GithubConfig, fetchFn?: Fetch) {
  const service = new GithubService(
    gh,
    new GithubClient(
      gh.clientId,
      gh.clientSecret,
      fetchFn ?? (gh.fake ? new FakeGithub().fetch : fetch),
    ),
    new SessionStore(gh.database, gh.sessionSecret),
  );
  const app = express();
  app.disable('x-powered-by');
  app.use(
    '/api/github',
    express.json({ limit: '1mb' }),
    githubRoutes(new GithubController(service, gh.webhookSecret), { device: true }),
  );
  app.use(notFound);
  app.use(errorHandler);
  return Object.assign(app, { github: service });
}
