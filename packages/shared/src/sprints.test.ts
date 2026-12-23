import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard } from './board-ops';
import {
  addDay,
  burndown,
  currentSprint,
  removeSprint,
  saveSprint,
  sprintNames,
  sprintWindow,
} from './sprints';
import type { Board, Card, StoryPoints } from './schemas';

/** Noon local time of a day: the same local day in every time zone the tests run in. */
const at = (day: string) => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d, 12).toISOString();
};

const seed = () =>
  createBoard({ name: 'x', profile: 'technical', columnTitles: ['To do', 'Doing', 'Done'] });

/** A card of `sprint` created on `created`, that reached each column of `moves` on its day. */
function card(
  board: Board,
  points: StoryPoints | null,
  sprint: string,
  created: string,
  moves: [columnIndex: number, day: string][] = [],
  extra: Partial<Card> = {},
): Card {
  const first = board.columns[0]!.id;
  return {
    ...createCard(`${points} pts`),
    storyPoints: points,
    sprint,
    createdAt: at(created),
    trail: [
      { columnId: first, at: at(created) },
      ...moves.map(([i, day]) => ({ columnId: board.columns[i]!.id, at: at(day) })),
    ],
    ...extra,
  };
}

/** Puts each card in the column it ended in (the last stop of its trail). */
const place = (board: Board, cards: Card[]) =>
  cards.reduce((b, c) => addCard(b, c.trail.at(-1)!.columnId, c), board);

describe('sprint dates', () => {
  it('saves, replaces and forgets the dates of a sprint', () => {
    let board = saveSprint(seed(), { name: 'Sprint 1', start: '2026-01-05', end: '2026-01-16' });
    board = saveSprint(board, { name: 'Sprint 1', start: '2026-01-05', end: '2026-01-18' });
    expect(board.sprints).toEqual([{ name: 'Sprint 1', start: '2026-01-05', end: '2026-01-18' }]);
    expect(removeSprint(board, 'Sprint 1').sprints).toEqual([]);
  });

  it('ignores a sprint that ends before it starts or lasts over a year', () => {
    const board = seed();
    expect(saveSprint(board, { name: 'S', start: '2026-02-01', end: '2026-01-01' })).toBe(board);
    expect(saveSprint(board, { name: 'S', start: '2026-01-01', end: '2027-06-01' })).toBe(board);
  });

  it('takes the window from saved dates, then GitHub iterations, then the cards', () => {
    let board = seed();
    board = place(board, [
      card(board, 3, 'S1', '2026-01-04', [], { startDate: '2026-01-05', dueDate: '2026-01-20' }),
      card(board, 5, 'S1', '2026-01-06', [], { dueDate: '2026-01-09' }),
      card(board, 2, 'S2', '2026-02-01'),
    ]);
    expect(sprintWindow(board, 'S1')).toEqual({
      start: '2026-01-05',
      end: '2026-01-20',
      source: 'cards',
    });
    // No due dates: two weeks from the start.
    expect(sprintWindow(board, 'S2')).toEqual({
      start: '2026-02-01',
      end: '2026-02-14',
      source: 'cards',
    });
    expect(sprintWindow(board, 'Nope')).toBeNull();

    const linked: Board = {
      ...board,
      github: {
        projectId: 'P',
        number: 1,
        owner: 'o',
        url: 'https://github.com/orgs/o/projects/1',
        defaultRepo: null,
        iterations: [{ id: 'I', title: 'S1', startDate: '2026-01-12', duration: 14 }],
        assignable: [],
        fields: { estimate: true, iteration: true, dueDate: false, priority: false },
      },
    };
    expect(sprintWindow(linked, 'S1')).toEqual({
      start: '2026-01-12',
      end: '2026-01-25',
      source: 'github',
    });
    const saved = saveSprint(linked, { name: 'S1', start: '2026-01-01', end: '2026-01-10' });
    expect(sprintWindow(saved, 'S1')?.source).toBe('saved');
  });

  it('lists the sprints by start and picks the one running today', () => {
    let board = seed();
    board = saveSprint(board, { name: 'Sprint 2', start: '2026-01-19', end: '2026-01-30' });
    board = saveSprint(board, { name: 'Sprint 1', start: '2026-01-05', end: '2026-01-16' });
    board = saveSprint(board, { name: 'Sprint 3', start: '2026-02-02', end: '2026-02-13' });
    expect(sprintNames(board)).toEqual(['Sprint 1', 'Sprint 2', 'Sprint 3']);
    expect(currentSprint(board, '2026-01-21')).toBe('Sprint 2');
    // Between sprints: the last one that started.
    expect(currentSprint(board, '2026-02-01')).toBe('Sprint 2');
    // Before any: the next one.
    expect(currentSprint(board, '2025-12-01')).toBe('Sprint 1');
    expect(currentSprint(seed(), '2026-01-01')).toBeNull();
  });
});

describe('burndown', () => {
  // A 40-point sprint from Jan 5 to Jan 9 (Gherkin of story 35).
  const build = () => {
    const board = seed();
    return place(board, [
      card(board, 13, 'S1', '2026-01-02', [
        [1, '2026-01-05'],
        [2, '2026-01-06'],
      ]),
      card(board, 8, 'S1', '2026-01-02', [[2, '2026-01-07']]),
      card(board, 8, 'S1', '2026-01-02', [[1, '2026-01-06']]),
      // Done, then reopened: it counts again.
      card(board, 5, 'S1', '2026-01-02', [
        [2, '2026-01-05'],
        [1, '2026-01-07'],
      ]),
      card(board, 3, 'S1', '2026-01-02'),
      // Added mid-sprint.
      card(board, 3, 'S1', '2026-01-07'),
      card(board, null, 'S1', '2026-01-02'),
      card(board, 8, 'Other', '2026-01-02'),
    ]);
  };
  const window = { start: '2026-01-05', end: '2026-01-09' };

  it('counts the points not done at the end of each day, and none for days to come', () => {
    const result = burndown(build(), 'S1', window, '2026-01-07');
    expect(result.total).toBe(40);
    expect(result.unestimated).toBe(1);
    expect(result.days).toEqual([
      { day: '2026-01-05', remaining: 32 },
      { day: '2026-01-06', remaining: 19 },
      // 8 done, 5 reopened, 3 added.
      { day: '2026-01-07', remaining: 19 },
      { day: '2026-01-08', remaining: null },
      { day: '2026-01-09', remaining: null },
    ]);
  });

  it('only counts the cards the filter lets through', () => {
    const result = burndown(build(), 'S1', window, '2026-01-09', (c) => c.storyPoints === 13);
    expect(result.total).toBe(13);
    expect(result.days.map((d) => d.remaining)).toEqual([13, 0, 0, 0, 0]);
  });

  it('caps a window to the longest sprint', () => {
    const days = burndown(
      seed(),
      'S1',
      { start: '2026-01-01', end: addDay('2026-01-01', 900) },
      '2026-01-01',
    ).days;
    expect(days).toHaveLength(366);
  });
});
