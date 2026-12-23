import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, type Board, type Card } from '@devbord/shared';
import { boardStats, dueBucket } from './dashboard';

function seed(): Board {
  let board = createBoard({
    name: 'x',
    profile: 'technical',
    columnTitles: ['To do', 'Doing', 'Done'],
    labels: [
      { name: 'Web', color: 'blue' },
      { name: 'API', color: 'green' },
    ],
  });
  const [web, api] = board.labels.map((l) => l.id) as [string, string];
  const [todo, doing, done] = board.columns.map((c) => c.id) as [string, string, string];
  const cards: [string, Partial<Card>][] = [
    [todo, { labelIds: [web], dueDate: '2026-01-01', type: 'bug' }],
    [todo, { labelIds: [web, api], dueDate: '2026-01-10' }],
    [doing, { dueDate: '2026-01-15', type: 'feature' }],
    [doing, { labelIds: [web], dueDate: '2026-02-20' }],
    // Done long ago: not overdue.
    [done, { labelIds: [api], dueDate: '2025-12-01' }],
  ];
  for (const [col, patch] of cards) board = addCard(board, col, { ...createCard('c'), ...patch });
  return board;
}

describe('dashboard', () => {
  it('groups due dates by what needs attention first', () => {
    const today = '2026-01-10';
    expect(dueBucket({ dueDate: '2026-01-09' }, false, today)).toBe('overdue');
    expect(dueBucket({ dueDate: '2026-01-10' }, false, today)).toBe('today');
    expect(dueBucket({ dueDate: '2026-01-17' }, false, today)).toBe('week');
    expect(dueBucket({ dueDate: '2026-01-18' }, false, today)).toBe('later');
    expect(dueBucket({ dueDate: null }, false, today)).toBe('none');
    expect(dueBucket({ dueDate: '2026-01-01' }, true, today)).toBe('done');
  });

  it('counts the cards by column, label, type and due date', () => {
    const board = seed();
    const stats = boardStats(board, '2026-01-10');
    expect(stats.total).toBe(5);
    expect(stats.done).toBe(1);
    expect(stats.overdue).toBe(1);
    expect(stats.byColumn.map((c) => c.count)).toEqual([2, 2, 1]);
    expect(stats.byLabel.map((l) => [l.label?.name ?? null, l.count])).toEqual([
      ['Web', 3],
      ['API', 2],
      [null, 1],
    ]);
    expect(stats.byType).toEqual([
      { type: 'task', count: 3 },
      { type: 'feature', count: 1 },
      { type: 'bug', count: 1 },
    ]);
    expect(Object.fromEntries(stats.byDue.map((d) => [d.bucket, d.count]))).toEqual({
      overdue: 1,
      today: 1,
      week: 1,
      later: 1,
      none: 0,
      done: 1,
    });
  });

  it('only counts what the filter lets through', () => {
    const stats = boardStats(seed(), '2026-01-10', (c) => c.type === 'bug');
    expect(stats.total).toBe(1);
    expect(stats.byColumn.map((c) => c.count)).toEqual([1, 0, 0]);
  });
});
