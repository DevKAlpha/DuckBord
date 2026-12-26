import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { NO_STATUS_COLUMN, priorityOf, snapPoints, type Board } from '@devbord/shared';
import { createApp } from '../app';
import type { GithubConfig } from '../config';
import { decrypt, encrypt, signPayload } from './crypto';
import { FakeGithub } from './FakeGithub';
import { createGithubApp } from './localApp';
import { labelColor } from './ProjectMapper';

const CONFIG: GithubConfig = {
  fake: false,
  clientId: 'id',
  clientSecret: 'secret',
  webhookSecret: 'hook-secret',
  appSlug: 'devbord-test',
  sessionSecret: 'session-secret',
  webUrl: 'https://web.test/app',
  apiUrl: 'https://api.test',
  database: ':memory:',
  pollSeconds: 0,
};
const PROJECT = 'PVT_fake1';

const apps: { github: { hub: { stop(): void } } | null }[] = [];

/** App wired to a fresh fake GitHub, plus a signed-in session. */
async function setup() {
  const fake = new FakeGithub();
  const app = createApp({ github: CONFIG, githubFetch: fake.fetch });
  apps.push(app);
  const login = await request(app).get('/api/github/login?state=web-state');
  const state = new URL(login.headers.location as string).searchParams.get('state');
  const back = await request(app).get(`/api/github/callback?code=abc&state=${state}`);
  const hash = new URLSearchParams(new URL(back.headers.location as string).hash.slice(1));
  expect(hash.get('state')).toBe('web-state');
  const session = hash.get('devbord_session')!;
  const auth = { Authorization: `Bearer ${session}` };
  const board = async () =>
    (await request(app).get(`/api/github/projects/${PROJECT}/board`).set(auth)).body as Board;
  const op = (body: object) =>
    request(app).post(`/api/github/projects/${PROJECT}/ops`).set(auth).send(body);
  return { app, fake, auth, board, op };
}

const column = (board: Board, title: string) => board.columns.find((c) => c.title === title)!;
const card = (board: Board, title: string) =>
  board.columns.flatMap((c) => c.cards).find((c) => c.title === title)!;

afterEach(() => {
  for (const app of apps.splice(0)) app.github?.hub.stop();
});

describe('github helpers', () => {
  it('maps label colors, estimates and priorities', () => {
    expect(labelColor('d73a4a')).toBe('red');
    expect(labelColor('a2eeef')).toBe('blue');
    expect(labelColor('ededed')).toBe('gray');
    expect(snapPoints(4)).toBe(5);
    expect(snapPoints(40)).toBe(13);
    expect(snapPoints(0)).toBeNull();
    expect(priorityOf('P0')).toBe('high');
    expect(priorityOf('Baja')).toBe('low');
  });

  it('encrypts tokens and rejects tampering', () => {
    const sealed = encrypt('k', 'gho_token');
    expect(decrypt('k', sealed)).toBe('gho_token');
    expect(() => decrypt('other', sealed)).toThrow();
  });
});

describe('github api', () => {
  it('answers 503 when GitHub is not configured', async () => {
    const res = await request(createApp({ github: null })).get('/api/github/me');
    expect(res.status).toBe(503);
  });

  it('signs in with a session id and lists Projects', async () => {
    const { app, auth } = await setup();
    expect((await request(app).get('/api/github/me')).status).toBe(401);
    expect((await request(app).get('/api/github/me').set(auth)).body.login).toBe('octocat');
    const list = await request(app).get('/api/github/projects').set(auth);
    expect(list.body.projects[0]).toMatchObject({ id: PROJECT, owner: 'devbord-demo' });
    expect(list.body).toMatchObject({
      oauthApp: false,
      accessUrl: 'https://github.com/apps/devbord-test/installations/new',
    });
    // Sign-in by code is only for the desktop app's local server.
    expect((await request(app).post('/api/github/device')).status).toBe(404);
  });

  it('signs in with the Device Flow, without a client secret (desktop app)', async () => {
    const fake = new FakeGithub();
    // The desktop app runs only the GitHub module (localApp), without the secret,
    // with an OAuth App (no slug): the only kind that reaches personal Projects.
    const app = createGithubApp({ ...CONFIG, clientSecret: '', appSlug: '' }, fake.fetch);
    apps.push(app);
    const start = await request(app).post('/api/github/device');
    expect(start.body).toMatchObject({
      userCode: 'FAKE-1234',
      verificationUri: 'https://github.com/login/device',
    });
    const poll = () => request(app).post(`/api/github/device/${start.body.flow}`);
    // A passing failure (a GitHub error page) keeps waiting: the code still stands.
    fake.deviceGlitches = 1;
    expect((await poll()).body).toEqual({ status: 'pending' });
    // The user has not typed the code yet, then approves.
    expect((await poll()).body).toEqual({ status: 'pending' });
    const done = await poll();
    expect(done.body.status).toBe('done');
    const auth = { Authorization: `Bearer ${done.body.session}` };
    expect((await request(app).get('/api/github/me').set(auth)).body.login).toBe('octocat');
    // Access is managed on the OAuth App's page in the user's settings.
    expect((await request(app).get('/api/github/projects').set(auth)).body).toMatchObject({
      oauthApp: true,
      accessUrl: 'https://github.com/settings/connections/applications/id',
    });
    // An organization that has not approved the App hides only its own Projects.
    fake.blockedOrg = true;
    const partial = await request(app).get('/api/github/projects').set(auth);
    expect(partial.status).toBe(200);
    expect(partial.body.projects).toHaveLength(2);
    // No secret ever left the app, and the finished flow cannot be reused.
    expect(fake.tokenRequests.every((b) => !('client_secret' in b))).toBe(true);
    // Scopes for an OAuth App (personal Projects); a GitHub App ignores them.
    expect(fake.deviceRequests[0]?.scope).toBe('repo read:org project');
    expect((await poll()).status).toBe(410);
    // Nothing else of the server: no webhooks, no boards API.
    expect((await request(app).post('/api/github/webhooks')).status).toBe(404);
    expect((await request(app).get('/api/boards')).status).toBe(404);
  });

  it('reports a device sign-in cancelled on GitHub', async () => {
    const fake = new FakeGithub();
    fake.deviceAnswer = 'denied';
    const app = createGithubApp({ ...CONFIG, clientSecret: '', appSlug: '' }, fake.fetch);
    apps.push(app);
    const { flow } = (await request(app).post('/api/github/device')).body as { flow: string };
    const res = await request(app).post(`/api/github/device/${flow}`);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('device_denied');
  });

  it('maps the Project into a board', async () => {
    const { board } = await setup();
    const b = await board();
    expect(b.columns.map((c) => c.title)).toEqual(['Sin estado', 'Todo', 'In Progress', 'Done']);
    expect(b.columns[0]!.id).toBe(NO_STATUS_COLUMN);
    expect(b.github).toMatchObject({
      defaultRepo: 'devbord-demo/app',
      fields: { estimate: true, iteration: true, priority: true },
    });
    const epic = card(b, 'Epic: Login');
    expect(epic.github?.subIssues).toEqual({ total: 2, completed: 0 });
    const child = card(b, 'Recordar sesión');
    expect(child.storyPoints).toBe(5); // 4 on GitHub, rounded up to Fibonacci
    expect(child.priority).toBe('high');
    expect(child.github?.parent?.number).toBe(1);
    expect(child.github?.pullRequests[0]).toMatchObject({ number: 7, state: 'open' });
    expect(card(b, 'Formulario de login').sprint).toBe('Sprint 1');
    expect(card(b, 'Idea sin issue').github).toBeNull();
    expect(b.labels.find((l) => l.name === 'bug')?.color).toBe('red');
  });

  it('writes DuckBord ops back to GitHub', async () => {
    const { board, op, fake } = await setup();
    let b = await board();
    const todo = column(b, 'Todo').id;
    const done = column(b, 'Done').id;

    const created = await op({ type: 'createCard', columnId: done, title: 'Nueva' });
    expect(created.status).toBe(200);
    expect(fake.calls.map(([n]) => n)).toEqual([
      'DuckBordCreateIssue',
      'DuckBordAddItem',
      'DuckBordSetField',
      'DuckBordCloseIssue',
    ]);
    b = created.body.board;
    expect(card(b, 'Nueva').github?.state).toBe('closed');

    const form = card(b, 'Formulario de login');
    await op({ type: 'moveCard', cardId: form.id, columnId: done, afterCardId: null });
    await op({
      type: 'updateCard',
      cardId: form.id,
      patch: { title: 'Login', storyPoints: 8, sprint: 'Sprint 2', labelIds: ['LA_bug'] },
    });
    await op({ type: 'setAssignees', cardId: form.id, logins: ['hubot'] });
    b = await board();
    const moved = card(b, 'Login');
    expect(column(b, 'Done').cards[0]!.id).toBe(moved.id);
    expect(moved).toMatchObject({ storyPoints: 8, sprint: 'Sprint 2', labelIds: ['LA_bug'] });
    expect(moved.github).toMatchObject({ state: 'closed', assignees: [{ login: 'hubot' }] });

    // Back out of "done" reopens it; epics follow sub-issues.
    await op({ type: 'moveCard', cardId: moved.id, columnId: todo, afterCardId: null });
    await op({ type: 'setParent', cardId: moved.id, parentCardId: null });
    b = await board();
    expect(card(b, 'Login').github).toMatchObject({ state: 'open', parent: null });
    expect(card(b, 'Epic: Login').github?.subIssues).toEqual({ total: 1, completed: 0 });

    await op({ type: 'removeCard', cardId: moved.id });
    expect(card(await board(), 'Login')).toBeUndefined();
  });

  it('rejects invalid ops', async () => {
    const { op } = await setup();
    expect((await op({ type: 'nope' })).status).toBe(400);
    expect((await op({ type: 'removeCard', cardId: 'missing' })).status).toBe(404);
    expect(
      (await op({ type: 'updateCard', cardId: 'PVTI_2', patch: { sprint: 'Sprint 9' } })).status,
    ).toBe(400);
  });

  it('checks webhook signatures and notifies watchers of the repo', async () => {
    const { app, board, auth } = await setup();
    await board(); // the hub learns which repos the Project shows
    const events: string[] = [];
    const stop = app.github!.hub.subscribe(PROJECT, auth.Authorization.slice(7), (e) =>
      events.push(e),
    );
    const payload = JSON.stringify({
      action: 'edited',
      repository: { full_name: 'devbord-demo/app' },
    });
    const send = (signature: string) =>
      request(app)
        .post('/api/github/webhooks')
        .set('Content-Type', 'application/json')
        .set('X-GitHub-Event', 'issues')
        .set('X-Hub-Signature-256', signature)
        .send(payload);

    expect((await send('sha256=bad')).status).toBe(401);
    const ok = await send(signPayload(CONFIG.webhookSecret, payload));
    expect(ok.body.notified).toEqual([PROJECT]);
    expect(events).toEqual(['changed']);
    stop();
  });

  it('polling notices changes made on GitHub', async () => {
    const { app, board, auth, fake } = await setup();
    await board();
    const events: string[] = [];
    const stop = app.github!.hub.subscribe(PROJECT, auth.Authorization.slice(7), (e) =>
      events.push(e),
    );
    await app.github!.hub.poll();
    expect(events).toEqual([]);
    fake.editOnGithub(2, 'Cambiado en GitHub');
    await app.github!.hub.poll();
    expect(events).toEqual(['changed']);
    stop();
  });
});
