import { describe, expect, it } from 'vitest';
import {
  addCard,
  createBoard,
  createCard,
  type Board,
  type Card,
  type CustomField,
} from '@devbord/shared';
import { duePatch, nextSort, sortRows, tableRows, type TableSort } from './tableRows';

const size: CustomField = {
  id: 'size',
  name: 'Talla',
  type: 'list',
  options: [
    { id: 's', name: 'S', color: 'green' },
    { id: 'l', name: 'L', color: 'red' },
  ],
  showOnCard: true,
};

function seed(): Board {
  let board = createBoard({ name: 'x', profile: 'technical', columnTitles: ['To do', 'Done'] });
  board = { ...board, fields: [size] };
  const [todo, done] = board.columns.map((c) => c.id) as [string, string];
  const cards: [string, Partial<Card>][] = [
    [todo, { title: 'Baja', priority: 'low', sprint: 'Sprint 10', dueDate: '2026-03-02' }],
    [todo, { title: 'Sin prioridad', sprint: 'Sprint 2', fieldValues: { size: 'l' } }],
    [done, { title: 'Alta', priority: 'high', dueDate: '2026-01-15', fieldValues: { size: 's' } }],
    [todo, { title: 'Media', priority: 'medium', sprint: 'Sprint 1', dueDate: '2026-02-01' }],
  ];
  for (const [col, patch] of cards) board = addCard(board, col, { ...createCard('x'), ...patch });
  return board;
}

const titles = (board: Board, sort: TableSort | null) =>
  sortRows(tableRows(board), sort, board, 'es').map((r) => r.card.title);

describe('table rows', () => {
  it('lists every card column by column, through the filter', () => {
    const board = seed();
    expect(titles(board, null)).toEqual(['Baja', 'Sin prioridad', 'Media', 'Alta']);
    expect(tableRows(board, (c) => c.priority === 'high').map((r) => r.card.title)).toEqual([
      'Alta',
    ]);
  });

  it('puts high priority first, and cards with none last both ways', () => {
    const board = seed();
    expect(titles(board, { key: 'priority', dir: 'asc' })).toEqual([
      'Alta',
      'Media',
      'Baja',
      'Sin prioridad',
    ]);
    expect(titles(board, { key: 'priority', dir: 'desc' })).toEqual([
      'Baja',
      'Media',
      'Alta',
      'Sin prioridad',
    ]);
  });

  it('sorts dates, sprint numbers, columns and list fields by meaning', () => {
    const board = seed();
    expect(titles(board, { key: 'due', dir: 'asc' })).toEqual([
      'Alta',
      'Media',
      'Baja',
      'Sin prioridad',
    ]);
    expect(titles(board, { key: 'sprint', dir: 'asc' })).toEqual([
      'Media',
      'Sin prioridad',
      'Baja',
      'Alta',
    ]);
    expect(titles(board, { key: 'column', dir: 'desc' })[0]).toBe('Alta');
    expect(titles(board, { key: 'field:size', dir: 'asc' })).toEqual([
      'Alta',
      'Sin prioridad',
      'Baja',
      'Media',
    ]);
  });

  it('cycles a header through ascending, descending and the board order', () => {
    const asc = nextSort(null, 'due');
    expect(asc).toEqual({ key: 'due', dir: 'asc' });
    expect(nextSort(asc, 'due')).toEqual({ key: 'due', dir: 'desc' });
    expect(nextSort({ key: 'due', dir: 'desc' }, 'due')).toBeNull();
    expect(nextSort({ key: 'due', dir: 'desc' }, 'title')).toEqual({ key: 'title', dir: 'asc' });
  });
});

describe('due date from a cell', () => {
  const base = { dueDate: null, startDate: null, reminder: null, recurrence: null };
  it('follows the detail rules', () => {
    expect(duePatch(base, '2026-01-10')).toEqual({
      dueDate: '2026-01-10',
      recurrence: null,
      reminder: 1,
    });
    expect(duePatch({ ...base, dueDate: '2026-01-09', reminder: 2 }, '2026-01-10')).toEqual({
      dueDate: '2026-01-10',
      recurrence: null,
    });
    expect(duePatch({ ...base, startDate: '2026-01-20' }, '2026-01-10')).toMatchObject({
      startDate: '2026-01-10',
    });
    const weekly = duePatch(
      { ...base, dueDate: '2026-01-05', recurrence: { every: 'weekly', day: null, week: null } },
      null,
    );
    expect(weekly).toEqual({ dueDate: null, recurrence: null });
  });
});
