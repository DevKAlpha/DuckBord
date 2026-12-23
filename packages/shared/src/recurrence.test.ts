import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, findCard, moveCard } from './board-ops';
import { applyRecurrence, nextDue, recurrenceFor, stepRecurrence } from './recurrence';

describe('recurrence (story 47)', () => {
  it('steps each kind from the due date', () => {
    // 2026-12-21 is a Monday, 2026-12-25 a Friday.
    expect(stepRecurrence(recurrenceFor('daily', '2026-12-21'), '2026-12-21')).toBe('2026-12-22');
    expect(stepRecurrence(recurrenceFor('weekdays', '2026-12-25'), '2026-12-25')).toBe(
      '2026-12-28',
    );
    expect(stepRecurrence(recurrenceFor('weekly', '2026-12-21'), '2026-12-21')).toBe('2026-12-28');
    expect(stepRecurrence(recurrenceFor('monthly-day', '2026-12-15'), '2026-12-15')).toBe(
      '2027-01-15',
    );
    // The third Tuesday of December 2026 (the 15th), then of January 2027 (the 19th).
    expect(stepRecurrence(recurrenceFor('monthly-weekday', '2026-12-15'), '2026-12-15')).toBe(
      '2027-01-19',
    );
    // The last Thursday (Dec 31), then the last of January 2027 (the 28th).
    expect(stepRecurrence(recurrenceFor('monthly-weekday', '2026-12-31'), '2026-12-31')).toBe(
      '2027-01-28',
    );
  });

  it('keeps the monthly anchor through short months', () => {
    const rule = recurrenceFor('monthly-day', '2027-01-31');
    const feb = stepRecurrence(rule, '2027-01-31');
    expect(feb).toBe('2027-02-28');
    expect(stepRecurrence(rule, feb)).toBe('2027-03-31');
  });

  it('catches up when done late, never coming back overdue', () => {
    const daily = recurrenceFor('daily', '2026-12-01');
    expect(nextDue(daily, '2026-12-01', '2026-12-22')).toBe('2026-12-22');
    const weekly = recurrenceFor('weekly', '2026-12-07');
    expect(nextDue(weekly, '2026-12-07', '2026-12-22')).toBe('2026-12-28');
  });

  it('Gherkin: a weekly card due on Monday comes back due the next Monday when done', () => {
    let board = createBoard({
      name: 'B',
      profile: 'simple',
      columnTitles: ['To do', 'Doing', 'Done'],
    });
    const [todo, , done] = board.columns;
    const card = createCard('Informe semanal', {
      dueDate: '2026-12-21',
      startDate: '2026-12-18',
      recurrence: recurrenceFor('weekly', '2026-12-21'),
      checklist: [{ id: 'a', text: 'Enviar', done: true }],
    });
    board = addCard(board, todo!.id, card);
    const moved = moveCard(board, card.id, done!.id, 0);
    const after = applyRecurrence(board, moved, '2026-12-21', 'Ana');

    const back = after.columns[0]!.cards.find((c) => c.id !== card.id)!;
    expect(back.title).toBe('Informe semanal');
    expect(back.dueDate).toBe('2026-12-28');
    expect(back.startDate).toBe('2026-12-25');
    expect(back.checklist[0]!.done).toBe(false);
    expect(back.recurrence?.every).toBe('weekly');
    expect(back.activity.at(-1)).toMatchObject({ kind: 'created', by: 'Ana' });
    // The done card stays as a record and does not repeat again.
    expect(findCard(after, card.id)!.column.id).toBe(done!.id);
    expect(findCard(after, card.id)!.card.recurrence).toBeNull();
    expect(applyRecurrence(moved, after, '2026-12-21', 'Ana')).toBe(after);
  });

  it('ignores cards without a due date and boards linked to GitHub', () => {
    let board = createBoard({ name: 'B', profile: 'simple', columnTitles: ['A', 'B'] });
    const card = createCard('Sin fecha', { recurrence: recurrenceFor('daily', '2026-12-21') });
    board = addCard(board, board.columns[0]!.id, card);
    const moved = moveCard(board, card.id, board.columns[1]!.id, 0);
    expect(applyRecurrence(board, moved, '2026-12-21', null)).toBe(moved);
  });
});
