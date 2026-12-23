import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard } from '@devbord/shared';
import { createCalendarServer, newFeedToken, type CalendarServer } from './calendarServer';
import { openStore, type Store } from './store';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbord-cal-'));
  const store: Store = openStore(path.join(dir, 'duckbord.db'));
  const server: CalendarServer = createCalendarServer(store, () => {}, 0);
  cleanup.push(
    () => fs.rmSync(dir, { recursive: true, force: true }),
    () => store.close(),
    () => server.stop(),
  );
  let board = createBoard({ name: 'Becas', profile: 'simple', columnTitles: ['Por hacer'] });
  board = addCard(board, board.columns[0]!.id, { ...createCard('Enviar'), dueDate: '2027-01-15' });
  store.saveBoard(board);
  return { store, server, board };
}

/** A raw request, to set any Host header. */
const get = (url: string, host?: string) =>
  new Promise<{ status: number; type: string; body: string }>((resolve, reject) => {
    const u = new URL(url);
    http
      .get(
        { host: u.hostname, port: u.port, path: u.pathname, headers: host ? { host } : {} },
        (res) => {
          let body = '';
          res.on('data', (chunk: Buffer) => (body += chunk.toString()));
          res.on('end', () =>
            resolve({ status: res.statusCode ?? 0, type: res.headers['content-type'] ?? '', body }),
          );
        },
      )
      .on('error', reject);
  });

describe('local calendar links (story 50)', () => {
  it('Gherkin: the board link serves its due dates, up to date on every request', async () => {
    const { store, server, board } = setup();
    const token = newFeedToken();
    store.setFeed(board.id, token);
    expect(await server.start()).toBe(true);

    const first = await get(server.url(token));
    expect(first.status).toBe(200);
    expect(first.type).toBe('text/calendar; charset=utf-8');
    expect(first.body).toContain('SUMMARY:Enviar');

    // A change in the app shows up on the next refresh.
    const renamed = {
      ...board,
      columns: [
        { ...board.columns[0]!, cards: [{ ...board.columns[0]!.cards[0]!, title: 'Enviado' }] },
      ],
    };
    store.saveBoard({ ...renamed, updatedAt: new Date().toISOString() });
    expect((await get(server.url(token))).body).toContain('SUMMARY:Enviado');
  });

  it('answers nothing to an old token, a deleted board or another host', async () => {
    const { store, server, board } = setup();
    const old = newFeedToken();
    store.setFeed(board.id, old);
    await server.start();
    const port = new URL(server.url(old)).port;

    expect((await get(server.url(old), `evil.example:${port}`)).status).toBe(403);
    store.setFeed(board.id, newFeedToken());
    expect((await get(server.url(old))).status).toBe(404);
    expect(store.hasFeeds()).toBe(true);
    store.removeBoard(board.id);
    expect(store.hasFeeds()).toBe(false);
  });
});
