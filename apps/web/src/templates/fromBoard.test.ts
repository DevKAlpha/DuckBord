import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, type CustomField } from '@devbord/shared';
import { buildBoardFromTemplate } from '.';
import { inDays } from './model';
import { daysFrom, templateFromBoard } from './fromBoard';

const risk: CustomField = {
  id: 'risk',
  name: 'Riesgo',
  type: 'list',
  options: [{ id: 'hi', name: 'Alto', color: 'red' }],
  showOnCard: true,
};

/** "Offsite": two columns (one tinted), a label, a field and a busy card. */
const offsite = () => {
  let board = createBoard({
    name: 'Offsite',
    profile: 'technical',
    columnTitles: ['Ideas', 'Reservas'],
    wipLimits: [null, 3],
    columnDescriptions: [null, 'Lo que ya se paga'],
    labels: [{ name: 'Proveedor', color: 'blue' }],
  });
  board = {
    ...board,
    fields: [risk],
    columns: board.columns.map((c, i) => ({ ...c, color: i === 1 ? 'green' : null })),
  };
  const card = createCard('Reservar sala', {
    description: 'Para 20 personas',
    labelIds: [board.labels[0]!.id],
    dueDate: inDays(3),
    startDate: inDays(1),
    reminder: 1,
    priority: 'high',
    storyPoints: 3,
    checklist: [{ id: 'a', text: 'Pedir presupuesto', done: true }],
    comments: [{ id: 'c', text: 'Ojo', at: new Date().toISOString(), by: 'Ana' }],
    assignees: ['ana'],
    fieldValues: { risk: 'hi' },
  });
  return addCard(board, board.columns[1]!.id, card);
};

describe('templateFromBoard (story 45)', () => {
  it('counts days from today, before and after', () => {
    const today = new Date(2026, 11, 12, 15);
    expect(daysFrom(today, '2026-12-15')).toBe(3);
    expect(daysFrom(today, '2026-12-10')).toBe(-2);
    expect(daysFrom(today, '2027-01-01')).toBe(20);
  });

  it('Gherkin: a board saved as a template makes the same board again', () => {
    const source = offsite();
    const template = templateFromBoard(source, { name: 'Offsite', description: '' });
    expect(template.custom).toBe(true);
    expect(template.cards[0]).toMatchObject({ column: 1, dueInDays: 3, startInDays: 1 });

    const made = buildBoardFromTemplate(template, { name: 'Offsite 2027' });
    expect(made.profile).toBe('technical');
    expect(made.columns.map((c) => [c.title, c.wipLimit, c.description, c.color])).toEqual([
      ['Ideas', null, null, null],
      ['Reservas', 3, 'Lo que ya se paga', 'green'],
    ]);
    expect(made.labels.map((l) => [l.name, l.color])).toEqual([['Proveedor', 'blue']]);
    expect(made.fields).toEqual([risk]);

    const card = made.columns[1]!.cards[0]!;
    expect(card.title).toBe('Reservar sala');
    expect(card.labelIds).toEqual([made.labels[0]!.id]);
    // Dates move with the new board: still 1 and 3 days ahead.
    expect([card.startDate, card.dueDate, card.reminder]).toEqual([inDays(1), inDays(3), 1]);
    expect([card.priority, card.storyPoints, card.fieldValues]).toEqual([
      'high',
      3,
      { risk: 'hi' },
    ]);
    // A model, not the old work: subtasks unchecked, no comments or people.
    expect(card.checklist).toEqual([{ id: 'a', text: 'Pedir presupuesto', done: false }]);
    expect(card.comments).toEqual([]);
    expect(card.assignees).toEqual([]);
    expect(card.number).toBe(1);
  });
});
