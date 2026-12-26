import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PanelErrand, ViewChange } from '@devbord/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPanel, type PanelOptions } from './panel';
import { openStore } from './store';
import { createViews, type View } from './views';

const cleanup: (() => void)[] = [];
afterEach(() => cleanup.splice(0).forEach((run) => run()));

const board = (updatedAt: string, name = 'A') => ({ id: 'a', updatedAt, name, columns: [] });

function setup(options: Partial<PanelOptions> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbord-'));
  const store = openStore(path.join(dir, 'duckbord.db'));
  cleanup.push(
    () => store.close(),
    () => fs.rmSync(dir, { recursive: true, force: true }),
  );
  const views = createViews(store);
  const heard: ViewChange[] = [];
  const window: View = { tell: (change) => heard.push(change) };
  views.add(window);
  const errands: PanelErrand[] = [];
  const panel = createPanel({
    views,
    file: async (name) =>
      name === 'index.html' ? Buffer.from('<html><head><title>x</title></head></html>') : null,
    script: () => 'run()',
    start: async () => ({ settings: { 'devbord:theme': '</script>' }, github: null }),
    calls: {
      'boards:get': (_, id) => store.getBoard(id),
      'boards:save': (from, b, base) => views.saveBoard(from, b, base),
      'boards:remove': (from, id) => views.removeBoard(from, id),
      'docs:get': (_, key) => store.getDoc(key),
      'docs:put': (from, key, state) => views.putDoc(from, key, state),
      'docs:remove': (_, key) => store.removeDoc(key),
    },
    askRemove: async () => true,
    errand: (errand) => errands.push(errand),
    log: () => {},
    waitMs: 50,
    ...options,
  });
  const get = (at: string) => panel.answer({ method: 'GET', path: at });
  const post = async (view: string, at: string, body: object = {}) => {
    const answer = await panel.answer({
      method: 'POST',
      path: `/~panel/${at}`,
      body: JSON.stringify({ view, ...body }),
    });
    const value: unknown = answer.type === 'application/json' ? JSON.parse(answer.text!) : null;
    return { status: answer.status, value };
  };
  const enter = async () => {
    const { text } = await get('/~panel/bridge.js');
    const start = JSON.parse(text!.slice(text!.indexOf('{'), text!.indexOf(';\n'))) as {
      view: string;
    };
    return start.view;
  };
  const call = (view: string, name: string, ...args: unknown[]) =>
    post(view, 'call', { name, args });
  return { store, views, window, heard, errands, panel, get, post, enter, call };
}

describe('DuckBord in the panel of Terminal_Duck', () => {
  it('serves the app with its bridge first', async () => {
    const { get } = setup();
    expect((await get('/')).text).toContain('<head><script src="/~panel/bridge.js"></script>');
    const bridge = await get('/~panel/bridge.js');
    expect(bridge.text).toContain('run()');
    expect(bridge.text).not.toContain('</script>');
    expect((await get('/nothing.js')).status).toBe(404);
  });

  it('tells each view what the other one changed, and not what it did itself', async () => {
    const { enter, call, post, views, window, heard } = setup();
    const view = await enter();
    await call(view, 'boards:save', board('1'), null);
    expect(heard).toEqual([{ kind: 'board', id: 'a' }]);
    expect((await post(view, 'changes')).value).toEqual([]);

    const waiting = post(view, 'changes');
    views.saveBoard(window, board('2'), '1');
    expect((await waiting).value).toEqual([{ kind: 'board', id: 'a' }]);
  });

  it('says each thing once, however many times it changed', async () => {
    const { enter, post, views, window } = setup();
    const view = await enter();
    views.saveBoard(window, board('1'), null);
    views.saveBoard(window, board('2'), '1');
    views.tell(window, { kind: 'setting', key: 'k', value: 'old' });
    views.tell(window, { kind: 'setting', key: 'k', value: 'new' });
    expect((await post(view, 'changes')).value).toEqual([
      { kind: 'board', id: 'a' },
      { kind: 'setting', key: 'k', value: 'new' },
    ]);
  });

  it('does not save over a change it had not seen', async () => {
    const { enter, call, store, views, window } = setup();
    const view = await enter();
    views.saveBoard(window, board('1', 'first'), null);
    views.saveBoard(window, board('2', 'from the window'), '1');
    expect((await call(view, 'boards:save', board('3', 'late'), '1')).value).toBe(false);
    expect(store.getBoard('a')).toMatchObject({ name: 'from the window' });
    // Nor does it bring back a board that was deleted.
    views.removeBoard(window, 'a');
    expect((await call(view, 'boards:save', board('3', 'late'), '2')).value).toBe(false);
    expect(store.getBoard('a')).toBeNull();
  });

  it('carries documents as bytes', async () => {
    const { enter, call, store } = setup();
    const view = await enter();
    await call(view, 'docs:put', 'sketch:a', {
      base64: Buffer.from([1, 2, 255]).toString('base64'),
    });
    expect([...store.getDoc('sketch:a')!]).toEqual([1, 2, 255]);
    expect((await call(view, 'docs:get', 'sketch:a')).value).toEqual({ base64: 'AQL/' });
  });

  it('deletes a board only after the person says yes, and only that one', async () => {
    const askRemove = vi.fn(async () => false);
    const { enter, call, store, views, window } = setup({ askRemove });
    const view = await enter();
    views.saveBoard(window, board('1'), null);
    expect((await call(view, 'boards:remove', 'a')).status).toBe(403);
    expect((await call(view, 'docs:remove', 'sketch:a')).status).toBe(403);
    expect((await call(view, 'panel:ask-remove', 'a')).value).toBe(false);
    expect((await call(view, 'boards:remove', 'a')).status).toBe(403);
    expect(store.getBoard('a')).not.toBeNull();

    views.saveBoard(window, { ...board('1'), id: 'b' }, null);
    askRemove.mockResolvedValue(true);
    await call(view, 'panel:ask-remove', 'a');
    expect((await call(view, 'boards:remove', 'b')).status).toBe(403);
    expect((await call(view, 'docs:remove', 'sketch:a')).status).toBe(200);
    expect((await call(view, 'boards:remove', 'a')).status).toBe(200);
    expect(store.getBoard('a')).toBeNull();
    // What is left of a board that is gone already is only tidied up.
    views.removeBoard(window, 'b');
    expect((await call(view, 'docs:remove', 'sketch:b')).status).toBe(200);
  });

  it('refuses a view it did not open, and what the bridge does not offer', async () => {
    const { enter, call } = setup();
    expect((await call('made-up', 'boards:get', 'a')).status).toBe(410);
    const view = await enter();
    expect((await call(view, 'toString')).status).toBe(404);
    expect((await call(view, 'agents:ask')).status).toBe(404);
  });

  it('forgets a panel that no longer asks', async () => {
    const { enter, call, panel, errands } = setup({ goneMs: 30 });
    const view = await enter();
    expect(panel.inUse()).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(panel.inUse()).toBe(false);
    expect(errands).toEqual([{ do: 'watch', boardId: null }]);
    expect((await call(view, 'boards:get', 'a')).status).toBe(410);
  });
});
