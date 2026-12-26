import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Board, DesktopBridge, PanelErrand, ViewChange } from '@devbord/shared';

/** The desktop app, as each of its two views sees it. */
function bridge(panel: boolean) {
  const boards = new Map<string, Board>();
  let tell: (change: ViewChange) => void = () => {};
  const errands: PanelErrand[] = [];
  const shared: [string, string | null][] = [];
  const shareGithub = vi.fn();
  const askRemove = vi.fn().mockResolvedValue(true);
  const duckbord = {
    platform: 'win32',
    boards: {
      list: () => Promise.resolve([...boards.values()]),
      get: (id: string) => Promise.resolve(boards.get(id) ?? null),
      save: (board: Board) => Promise.resolve(Boolean(boards.set(board.id, board))),
      remove: (id: string) => Promise.resolve(void boards.delete(id)),
    },
    docs: { get: () => Promise.resolve(null), put: vi.fn(), remove: vi.fn() },
    calendar: { get: vi.fn(), create: vi.fn(), remove: vi.fn() },
    views: {
      onChange: (run: typeof tell) => (tell = run),
      share: (key: string, value: string | null) => shared.push([key, value]),
      shareGithub,
    },
    ...(panel && {
      panel: {
        github: { configured: true, user: { login: 'ana' }, sync: 'live', error: null },
        errand: (errand: PanelErrand) => errands.push(errand),
        askRemove,
      },
    }),
    setLocale: vi.fn(),
    log: vi.fn(),
  } as unknown as DesktopBridge;
  return {
    duckbord,
    boards,
    errands,
    shared,
    shareGithub,
    askRemove,
    tell: (c: ViewChange) => tell(c),
  };
}

async function open(panel: boolean) {
  const side = bridge(panel);
  (window as { duckbord?: DesktopBridge }).duckbord = side.duckbord;
  vi.resetModules();
  const [views, board, github, connections, inbox, slack] = await Promise.all([
    import('./viewsController'),
    import('./boardController'),
    import('./githubController'),
    import('./connectionsController'),
    import('./inboxController'),
    import('../integrations/slack'),
  ]);
  return { ...side, ...views, ...board, ...github, ...connections, ...inbox, slack };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => localStorage.clear());
afterEach(() => {
  delete (window as { duckbord?: DesktopBridge }).duckbord;
  vi.unstubAllGlobals();
  vi.resetModules();
});

const move = { boardName: 'B', cards: [{ title: 'One', number: 1 }], to: 'Done', done: true };

describe('the panel of Terminal_Duck', () => {
  it('leaves GitHub and Slack to the window, which has the accounts', async () => {
    const { useGithub, tellSlack, errands } = await open(true);
    expect(useGithub.getState()).toMatchObject({ sync: 'live', user: { login: 'ana' } });
    const board = { id: 'b', github: { projectId: 'P' } } as unknown as Board;
    useGithub.getState().send(board, []);
    const stop = useGithub.getState().watch('b');
    stop();
    await useGithub.getState().refresh('b');
    tellSlack('b', move);
    expect(errands).toEqual([
      { do: 'github', boardId: 'b', ops: [] },
      { do: 'watch', boardId: 'b' },
      { do: 'watch', boardId: null },
      { do: 'refresh', boardId: 'b' },
      { do: 'moved', boardId: 'b', move },
    ]);
  });

  it('follows what the window does', async () => {
    const { followViews, useBoardController, useGithub, useInbox, boards, tell } = await open(true);
    followViews();
    const board = await useBoardController
      .getState()
      .createBoard({ name: 'Before', profile: 'simple', columnTitles: ['A'] });
    boards.set(board.id, { ...board, name: 'After', updatedAt: '2030-01-01T00:00:00.000Z' });
    tell({ kind: 'board', id: board.id });
    await settle();
    expect(useBoardController.getState().boards[0]?.name).toBe('After');
    boards.delete(board.id);
    tell({ kind: 'board', id: board.id });
    await settle();
    expect(useBoardController.getState().boards).toEqual([]);

    tell({ kind: 'github', state: { sync: 'off', user: null } });
    expect(useGithub.getState().sync).toBe('off');
    const ideas = [{ id: 'i', text: 'An idea', createdAt: '2026-01-01T00:00:00.000Z' }];
    tell({ kind: 'setting', key: 'devbord:inbox', value: JSON.stringify(ideas) });
    expect(useInbox.getState().ideas).toMatchObject([{ text: 'An idea' }]);
  });

  it('asks the system before deleting a board', async () => {
    const { askRemove } = await open(true);
    const { confirmRemoval } = await import('./boardLifecycle');
    expect(await confirmRemoval({ id: 'b' } as Board, '?', 'Delete')).toBe(true);
    expect(askRemove).toHaveBeenCalledWith('b');
  });
});

describe('the window', () => {
  it('gives the panel the choices of the person, and no account', async () => {
    localStorage.setItem('devbord:theme', 'dark');
    localStorage.setItem('devbord:github:session', 'secret-1');
    localStorage.setItem('devbord:slack:b', 'secret-2');
    localStorage.setItem('devbord:agents:key', 'secret-3');
    const { answerPanel } = await open(false);
    const { data } = answerPanel('start', {}) as { data: { settings: object; github: object } };
    expect(data.settings).toMatchObject({ 'devbord:theme': 'dark' });
    expect(Object.keys(data.github).sort()).toEqual(['configured', 'error', 'sync', 'user']);
    expect(JSON.stringify(data)).not.toMatch(/secret/);
  });

  it('takes no account from the panel', async () => {
    const { followViews, tell } = await open(false);
    followViews();
    tell({ kind: 'setting', key: 'devbord:github:session', value: 'planted' });
    tell({ kind: 'setting', key: 'devbord:slack:b', value: 'planted' });
    expect(Object.values({ ...localStorage })).not.toContain('planted');
  });

  it('tells the panel how GitHub is, only when it changes', async () => {
    const { useGithub, shareGithub } = await open(false);
    useGithub.setState({ busy: true });
    expect(shareGithub).not.toHaveBeenCalled();
    useGithub.setState({ sync: 'live' });
    expect(shareGithub).toHaveBeenCalledTimes(1);
  });

  it('does what the panel asks', async () => {
    const { answerPanel, useGithub, useBoardController, slack } = await open(false);
    const { id } = await useBoardController
      .getState()
      .createBoard({ name: 'B', profile: 'simple', columnTitles: ['A'] });
    const send = vi.fn();
    const stop = vi.fn();
    const watch = vi.fn(() => stop);
    useGithub.setState({ send, watch });
    answerPanel('errand', { do: 'github', boardId: id, ops: [] });
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id }), []);
    answerPanel('errand', { do: 'watch', boardId: id });
    answerPanel('errand', { do: 'watch', boardId: null });
    expect(watch).toHaveBeenCalledTimes(1);
    expect(stop).toHaveBeenCalledTimes(1);
    const fetch = vi.fn().mockResolvedValue(new Response('ok'));
    vi.stubGlobal('fetch', fetch);
    // Without a channel, nothing leaves.
    answerPanel('errand', { do: 'moved', boardId: id, move });
    expect(fetch).not.toHaveBeenCalled();
    expect(slack).toBeDefined();
  });
});
