import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { addCard, boardCalendar, createBoard, createCard } from '@devbord/shared';
import { createApp } from './app';

const ics = (title: string) => {
  let board = createBoard({ name: 'Becas', profile: 'simple', columnTitles: ['Por hacer'] });
  board = addCard(board, board.columns[0]!.id, { ...createCard(title), dueDate: '2027-01-15' });
  return boardCalendar(board);
};

describe('public calendar links (story 50)', () => {
  it('Gherkin: a published board is served at its link, and updates replace it', async () => {
    const app = createApp({ github: null, calendarDatabase: ':memory:' });
    const created = await request(app).post('/api/calendar');
    expect(created.status).toBe(201);
    const { id, secret } = created.body as { id: string; secret: string };

    // Nothing to read until the app publishes it.
    expect((await request(app).get(`/api/calendar/${id}.ics`)).status).toBe(404);
    const put = (body: string, key = secret) =>
      request(app)
        .put(`/api/calendar/${id}`)
        .set('Authorization', `Bearer ${key}`)
        .set('Content-Type', 'text/calendar')
        .send(body);

    expect((await put(ics('Enviar'))).status).toBe(204);
    const feed = await request(app).get(`/api/calendar/${id}.ics`);
    expect(feed.status).toBe(200);
    expect(feed.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(feed.text).toContain('SUMMARY:Enviar');

    expect((await put(ics('Enviado'))).status).toBe(204);
    expect((await request(app).get(`/api/calendar/${id}.ics`)).text).toContain('SUMMARY:Enviado');
  });

  it('only the secret publishes or deletes, and only calendars are taken', async () => {
    const app = createApp({ github: null, calendarDatabase: ':memory:' });
    const { id, secret } = (await request(app).post('/api/calendar')).body as {
      id: string;
      secret: string;
    };
    const put = (body: string, key: string) =>
      request(app)
        .put(`/api/calendar/${id}`)
        .set('Authorization', `Bearer ${key}`)
        .set('Content-Type', 'text/calendar')
        .send(body);

    expect((await put(ics('X'), 'wrong')).status).toBe(401);
    expect((await put('<html>', secret)).status).toBe(400);
    expect((await request(app).delete(`/api/calendar/${id}`)).status).toBe(401);
    expect(
      (await request(app).delete(`/api/calendar/${id}`).set('Authorization', `Bearer ${secret}`))
        .status,
    ).toBe(204);
    expect((await put(ics('X'), secret)).status).toBe(404);
  });
});
