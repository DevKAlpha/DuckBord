import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { startGithubServer, type GithubServer } from './githubServer';

const servers: GithubServer[] = [];
afterEach(async () => {
  for (const server of servers.splice(0)) await server.stop();
});

async function setup() {
  const server = await startGithubServer({
    clientId: 'desktop-client',
    // An OAuth App, like the one in package.json: no slug.
    appSlug: '',
    database: ':memory:',
    sessionSecret: 'test-secret',
    fake: true,
    pollSeconds: 0,
  });
  servers.push(server);
  /** A request of the page, as main.ts receives it on duckbord://app. */
  const page = (path: string, init?: RequestInit) =>
    server.forward(new Request(`duckbord://app/api/github${path}`, init));
  return { server, page };
}

/** Signs in with the Device Flow, like the web app does. Returns the session header. */
async function signIn(page: Awaited<ReturnType<typeof setup>>['page']) {
  const start = (await (await page('/device', { method: 'POST' })).json()) as { flow: string };
  for (;;) {
    const res = await page(`/device/${start.flow}`, { method: 'POST' });
    const body = (await res.json()) as { status: string; session?: string };
    if (body.status === 'done') return { Authorization: `Bearer ${body.session}` };
  }
}

describe('desktop GitHub server', () => {
  it('signs in with a code and lists the Projects', async () => {
    const { page } = await setup();
    const start = await page('/device', { method: 'POST' });
    expect(await start.json()).toMatchObject({ userCode: 'FAKE-1234' });
    const auth = await signIn(page);
    expect(await (await page('/me', { headers: auth })).json()).toMatchObject({
      login: 'octocat',
    });
    const list = (await (await page('/projects', { headers: auth })).json()) as {
      projects: { id: string }[];
      accessUrl: string;
    };
    expect(list.projects[0]?.id).toBe('PVT_fake1');
    expect(list.accessUrl).toBe(
      'https://github.com/settings/connections/applications/desktop-client',
    );
  });

  it('writes to the Project as the signed-in user', async () => {
    const { page } = await setup();
    const auth = await signIn(page);
    const board = (await (await page('/projects/PVT_fake1/board', { headers: auth })).json()) as {
      columns: { id: string; title: string; cards: { title: string }[] }[];
    };
    const done = board.columns.find((c) => c.title === 'Done')!;
    const res = await page('/projects/PVT_fake1/ops', {
      method: 'POST',
      headers: { ...auth, 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'createCard', columnId: done.id, title: 'Desde el escritorio' }),
    });
    expect(res.status).toBe(200);
    const after = ((await res.json()) as { board: typeof board }).board;
    expect(after.columns.find((c) => c.id === done.id)!.cards.map((c) => c.title)).toContain(
      'Desde el escritorio',
    );
  });

  it('streams the live notices of a Project', async () => {
    const { page } = await setup();
    const auth = await signIn(page);
    const controller = new AbortController();
    const res = await page('/projects/PVT_fake1/events', {
      headers: auth,
      signal: controller.signal,
    });
    expect(res.headers.get('content-type')).toBe('text/event-stream');
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    expect((await reader.read()).value).toContain('event: ready');
    controller.abort();
  });

  it('refuses anyone but the main process', async () => {
    const { server } = await setup();
    const status = await new Promise<number>((resolve, reject) =>
      http
        .request(
          { host: '127.0.0.1', port: server.port, path: '/api/github/device', method: 'POST' },
          (res) => resolve(res.statusCode ?? 0),
        )
        .on('error', reject)
        .end(),
    );
    expect(status).toBe(403);
  });
});
