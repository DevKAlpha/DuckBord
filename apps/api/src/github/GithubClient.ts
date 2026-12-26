/**
 * Thin GitHub HTTP client (GraphQL, REST and the OAuth token endpoint) over
 * `fetch`, injectable so tests and GITHUB_FAKE mode use an in-memory GitHub.
 */
import { HttpError } from '../middleware/errors';

export type Fetch = typeof fetch;

export interface TokenSet {
  accessToken: string;
  accessExpiresAt: number | null;
  refreshToken: string | null;
  refreshExpiresAt: number | null;
}

/**
 * A device sign-in waiting for the user (GitHub's Device Flow): they type
 * `userCode` at `verificationUri`. The desktop app signs in this way, with
 * the App's client ID only: no client secret travels inside the installer.
 */
export interface DeviceCode {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  /** Seconds the code lasts. */
  expiresIn: number;
  /** Seconds to wait between checks. */
  interval: number;
}

/** An error GitHub's GraphQL API sent, maybe next to partial data. */
export interface GraphqlError {
  message: string;
  /** FORBIDDEN, NOT_FOUND… */
  type?: string;
  /** Where in the answer it happened, e.g. viewer › organizations › nodes › 0 › projectsV2. */
  path?: (string | number)[];
}

interface TokenResponse {
  /** Device Flow: authorization_pending, slow_down, expired_token, access_denied… */
  error?: string;
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error_description?: string;
}

const API = 'https://api.github.com';
/**
 * Scopes asked in the Device Flow. They matter for an OAuth App, the only
 * kind that reaches Projects of a personal account (a GitHub App gets
 * organization Projects only, and ignores scopes: its permissions are set
 * on the App).
 */
const DEVICE_SCOPES = 'repo read:org project';
const HEADERS = {
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'DuckBord',
};

export class GithubClient {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly fetchFn: Fetch = fetch,
  ) {}

  /** Runs a GraphQL operation as the user. GitHub errors become HTTP 502 with its message. */
  /**
   * GraphQL call as the user. GitHub can answer partial data plus errors;
   * any error fails the call, except those `tolerate` accepts.
   */
  async graphql<T>(
    token: string,
    query: string,
    variables: Record<string, unknown> = {},
    tolerate?: (error: GraphqlError) => boolean,
  ) {
    const res = await this.fetchFn(`${API}/graphql`, {
      method: 'POST',
      headers: { ...HEADERS, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
    });
    if (res.status === 401) throw new HttpError(401, 'github_unauthorized', 'GitHub session ended');
    const body = (await res.json()) as { data?: T; errors?: GraphqlError[] };
    const errors = (body.errors ?? []).filter((e) => !tolerate?.(e));
    if (!res.ok || errors.length || !body.data) {
      throw new HttpError(
        502,
        'github_error',
        body.errors?.map((e) => e.message).join('; ') || `GitHub answered ${res.status}`,
      );
    }
    return body.data;
  }

  /** REST call as the user (used where GraphQL needs extra lookups, e.g. assignees by login). */
  async rest<T>(token: string, method: string, path: string, payload?: unknown): Promise<T> {
    const res = await this.fetchFn(`${API}${path}`, {
      method,
      headers: { ...HEADERS, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (res.status === 401) throw new HttpError(401, 'github_unauthorized', 'GitHub session ended');
    if (!res.ok) throw new HttpError(502, 'github_error', `GitHub answered ${res.status}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  /** Device Flow, step 1: asks GitHub for a code the user will type. */
  async deviceCode(): Promise<DeviceCode> {
    const res = await this.fetchFn('https://github.com/login/device/code', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_id: this.clientId, scope: DEVICE_SCOPES }),
    });
    const body = (await res.json()) as {
      device_code?: string;
      user_code?: string;
      verification_uri?: string;
      expires_in?: number;
      interval?: number;
      error_description?: string;
    };
    if (!body.device_code || !body.user_code) {
      throw new HttpError(
        502,
        'github_device',
        body.error_description ?? 'GitHub did not start the sign-in',
      );
    }
    return {
      deviceCode: body.device_code,
      userCode: body.user_code,
      verificationUri: body.verification_uri ?? 'https://github.com/login/device',
      expiresIn: body.expires_in ?? 900,
      interval: body.interval ?? 5,
    };
  }

  /**
   * OAuth: swaps the callback code, a device code (Device Flow, step 2) or a
   * refresh token for user tokens. A device sign-in the user has not finished
   * yet throws an HttpError whose code is GitHub's (`authorization_pending`…).
   */
  async token(
    grant:
      { code: string; redirectUri: string } | { deviceCode: string } | { refreshToken: string },
  ): Promise<TokenSet> {
    const params: Record<string, string> =
      'code' in grant
        ? { code: grant.code, redirect_uri: grant.redirectUri }
        : 'deviceCode' in grant
          ? {
              device_code: grant.deviceCode,
              grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
            }
          : { refresh_token: grant.refreshToken, grant_type: 'refresh_token' };
    const res = await this.fetchFn('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      // Tokens from the Device Flow refresh without the secret (the desktop app has none).
      body: JSON.stringify({
        client_id: this.clientId,
        ...(this.clientSecret ? { client_secret: this.clientSecret } : {}),
        ...params,
      }),
    });
    const body = (await res.json()) as TokenResponse;
    if (!body.access_token) {
      throw new HttpError(
        401,
        body.error ?? 'github_oauth',
        body.error_description ?? 'GitHub sign-in failed',
      );
    }
    const now = Date.now();
    return {
      accessToken: body.access_token,
      accessExpiresAt: body.expires_in ? now + body.expires_in * 1000 : null,
      refreshToken: body.refresh_token ?? null,
      refreshExpiresAt: body.refresh_token_expires_in
        ? now + body.refresh_token_expires_in * 1000
        : null,
    };
  }
}
