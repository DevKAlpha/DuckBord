/**
 * Client of the DuckBord API's GitHub module (apps/api/src/github). GitHub
 * itself is never called from the browser: the API holds the GitHub App
 * tokens and writes to the Project as the signed-in user.
 *
 * The API URL comes from VITE_GITHUB_API_URL (or VITE_API_URL). Without it
 * the GitHub connection shows as "not set up" (see docs/github.md).
 *
 * The desktop app runs the same module itself (story 19) and answers on the
 * page's own origin; there, sign-in is by code (Device Flow) instead of a popup.
 */
import type { Board, GithubOp } from '@devbord/shared';
import { popupSignIn, randomString } from '../accounts';
import { desktop } from '../../models/desktop';
import { t } from '../../i18n';

const env = import.meta.env as Record<string, string | undefined>;

/** Base URL of the API, or null when GitHub sync is not set up in this build. */
export const GITHUB_API = desktop?.github
  ? location.origin
  : (env.VITE_GITHUB_API_URL || env.VITE_API_URL || '').replace(/\/+$/, '') || null;

/** True in the desktop app: sign in by typing a code on github.com. */
export const SIGN_IN_WITH_CODE = desktop?.github === true;

/** A code sign-in waiting for the user: they type `userCode` at `verificationUri`. */
export interface DeviceSignIn {
  userCode: string;
  verificationUri: string;
}

/**
 * Opaque session id handed out by the API after sign-in. Kept in localStorage
 * so every tab shares the sign-in; it is useless without the API's database.
 */
const SESSION_KEY = 'devbord:github:session';

export function githubSession(): string | null {
  try {
    return localStorage.getItem(SESSION_KEY);
  } catch {
    return null;
  }
}

function setSession(id: string | null) {
  try {
    if (id) localStorage.setItem(SESSION_KEY, id);
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // Storage blocked: the sign-in lasts until the page reloads.
  }
}

export class GithubApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** `signedIn: false` for the sign-in steps, which have no session yet. */
async function call<T>(method: string, path: string, body?: unknown, signedIn = true): Promise<T> {
  if (!GITHUB_API) throw new GithubApiError(503, t('github.notConfigured'));
  const session = githubSession();
  if (signedIn && !session) throw new GithubApiError(401, t('github.connectAccount'));
  let res: Response;
  try {
    res = await fetch(`${GITHUB_API}/api/github${path}`, {
      method,
      headers: {
        ...(signedIn ? { Authorization: `Bearer ${session}` } : {}),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new GithubApiError(0, t('github.noConnection'));
  }
  if (signedIn && res.status === 401) setSession(null);
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
    throw new GithubApiError(res.status, err?.error?.message ?? `Error ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export interface GithubProjectSummary {
  id: string;
  number: number;
  title: string;
  url: string;
  owner: string;
}

/** The Projects the user can bring, and where they decide what DuckBord reaches. */
export interface GithubProjectList {
  projects: GithubProjectSummary[];
  /** The GitHub App's install page, or the OAuth App's page in the user's settings. */
  accessUrl: string;
  /** OAuth App (personal Projects): access is granted per organization, not installed. */
  oauthApp: boolean;
}

export const githubApi = {
  /** Signs in through the GitHub App (popup) and keeps the session id. */
  async signIn() {
    if (!GITHUB_API) throw new GithubApiError(503, t('github.notConfigured'));
    const state = randomString(16);
    const params = await popupSignIn(
      `${GITHUB_API}/api/github/login?state=${encodeURIComponent(state)}`,
      state,
    );
    const session = params.get('devbord_session');
    if (!session) throw new GithubApiError(401, t('github.noSession'));
    setSession(session);
  },
  /**
   * Desktop app: signs in with a code the user types on github.com (`onCode`
   * shows it), then checks until they approve. Abort `signal` to give up.
   */
  async signInWithCode(onCode: (code: DeviceSignIn) => void, signal: AbortSignal) {
    const start = await call<DeviceSignIn & { flow: string; interval: number }>(
      'POST',
      '/device',
      undefined,
      false,
    );
    onCode({ userCode: start.userCode, verificationUri: start.verificationUri });
    const check = `/device/${encodeURIComponent(start.flow)}`;
    for (;;) {
      // GitHub's interval; the server asks it no faster anyway.
      await new Promise((resolve) => setTimeout(resolve, Math.max(1, start.interval) * 1000));
      if (signal.aborted) throw new GithubApiError(0, t('github.codeCancelled'));
      let answer: { status: 'pending' } | { status: 'done'; session: string };
      try {
        answer = await call('POST', check, undefined, false);
      } catch (e) {
        if (e instanceof GithubApiError && e.status === 410) {
          throw new GithubApiError(410, t('github.codeExpired'));
        }
        if (e instanceof GithubApiError && e.status === 403) {
          throw new GithubApiError(403, t('github.codeDenied'));
        }
        throw e;
      }
      if (answer.status === 'done') return setSession(answer.session);
    }
  },
  async signOut() {
    await call('POST', '/logout').catch(() => undefined);
    setSession(null);
  },
  me: () => call<{ login: string; avatarUrl: string }>('GET', '/me'),
  projects: () => call<GithubProjectList>('GET', '/projects'),
  board: (projectId: string) =>
    call<Board>('GET', `/projects/${encodeURIComponent(projectId)}/board`),
  op: (projectId: string, op: GithubOp) =>
    call<{ board: Board }>('POST', `/projects/${encodeURIComponent(projectId)}/ops`, op),
};

/**
 * Listens to "changed" notices of a Project (Server-Sent Events read with
 * fetch, so the session header can be sent). Reconnects with backoff until
 * stopped. `onState` reports whether the stream is live.
 */
export function watchProject(
  projectId: string,
  onChange: () => void,
  onState: (live: boolean) => void,
): () => void {
  let stopped = false;
  let controller: AbortController | null = null;
  let retry = 1_000;

  const connect = async () => {
    while (!stopped) {
      controller = new AbortController();
      try {
        const session = githubSession();
        if (!GITHUB_API || !session) return;
        const res = await fetch(
          `${GITHUB_API}/api/github/projects/${encodeURIComponent(projectId)}/events`,
          { headers: { Authorization: `Bearer ${session}` }, signal: controller.signal },
        );
        if (res.status === 401) {
          setSession(null);
          onState(false);
          return;
        }
        if (!res.ok || !res.body) throw new Error(`events ${res.status}`);
        onState(true);
        retry = 1_000;
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buffer = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += value;
          // Events end with a blank line; comments (": ping") keep the line alive.
          let end: number;
          while ((end = buffer.indexOf('\n\n')) !== -1) {
            const chunk = buffer.slice(0, end);
            buffer = buffer.slice(end + 2);
            if (/^event: changed$/m.test(chunk)) onChange();
          }
        }
      } catch {
        if (stopped) return;
      }
      onState(false);
      await new Promise((r) => setTimeout(r, retry));
      retry = Math.min(retry * 2, 30_000);
    }
  };
  void connect();
  return () => {
    stopped = true;
    controller?.abort();
  };
}
