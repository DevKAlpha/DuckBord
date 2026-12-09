import { describe, expect, it } from 'vitest';
import {
  applyRules,
  createRule,
  dueSchedules,
  lastOccurrence,
  removeRule,
  ruleIsBroken,
  runButton,
  runSchedule,
  saveRule,
  setRuleEnabled,
} from './automation';
import {
  addCard,
  createBoard,
  createCard,
  findCard,
  moveCard,
  removeColumn,
  updateCard,
} from './board-ops';
import { BoardSchema, type Board } from './schemas';

const seed = () => {
  let board = createBoard({
    name: 'x',
    profile: 'technical',
    columnTitles: ['To do', 'Doing', 'Bloqueado', 'Done'],
    labels: [{ name: 'bug', color: 'red' }],
  });
  const card = createCard('Tarea', {
    checklist: [
      { id: 'a', text: 'Uno', done: false },
      { id: 'b', text: 'Dos', done: true },
    ],
  });
  board = addCard(board, board.columns[0]!.id, card);
  const [todo, doing, blocked, done] = board.columns as [
    Board['columns'][0],
    Board['columns'][0],
    Board['columns'][0],
    Board['columns'][0],
  ];
  return { board, card, todo, doing, blocked, done, bug: board.labels[0]!.id };
};

const today = '2026-12-09';

describe('automations', () => {
  it('Gherkin: a card moved to Bloqueado gets the bug label, and the activity says so', () => {
    const { board, card, blocked, bug } = seed();
    const rule = createRule({ type: 'entered', columnId: blocked.id }, [
      { type: 'addLabel', labelId: bug },
    ]);
    const b = saveRule(board, rule);
    const moved = applyRules(b, moveCard(b, card.id, blocked.id, 0), today, 'Ana');
    const after = findCard(moved, card.id)!.card;
    expect(after.labelIds).toEqual([bug]);
    expect(after.activity.at(-1)).toMatchObject({
      kind: 'edited',
      rule: rule.id,
      fields: ['labelIds'],
    });
    expect(BoardSchema.parse(moved)).toBeTruthy();
  });

  it('does not chain: a rule that moves a card does not fire the rules of its new column', () => {
    const { board, card, todo, doing, done, bug } = seed();
    let b = saveRule(
      board,
      createRule({ type: 'created', columnId: todo.id }, [
        { type: 'moveTo', columnId: doing.id, place: 'top' },
      ]),
    );
    b = saveRule(
      b,
      createRule({ type: 'entered', columnId: doing.id }, [{ type: 'addLabel', labelId: bug }]),
    );
    const fresh = createCard('Nueva');
    const after = applyRules(b, addCard(b, todo.id, fresh), today, null);
    const found = findCard(after, fresh.id)!;
    expect(found.column.id).toBe(doing.id);
    expect(found.card.labelIds).toEqual([]); // the "entered" rule did not run
    expect(findCard(after, card.id)!.column.id).toBe(todo.id);
    expect(done).toBeTruthy();
  });

  it('reacts to a completed checklist, and completes subtasks when asked', () => {
    const { board, card, done, blocked } = seed();
    let b = saveRule(
      board,
      createRule({ type: 'checklistDone' }, [
        { type: 'moveTo', columnId: done.id, place: 'bottom' },
      ]),
    );
    b = saveRule(b, createRule({ type: 'entered', columnId: blocked.id }, [{ type: 'checkAll' }]));
    const checked = updateCard(b, card.id, {
      checklist: card.checklist.map((i) => ({ ...i, done: true })),
    });
    expect(findCard(applyRules(b, checked, today, null), card.id)!.column.id).toBe(done.id);
    // "Al llegar a Bloqueado, completar subtareas": the move checks them, no chain to Done.
    const moved = applyRules(b, moveCard(b, card.id, blocked.id, 0), today, null);
    const found = findCard(moved, card.id)!;
    expect(found.card.checklist.every((i) => i.done)).toBe(true);
    expect(found.column.id).toBe(blocked.id);
  });

  it('sets due dates from the day it runs and skips what no longer exists', () => {
    const { board, card, blocked, bug } = seed();
    const rule = createRule({ type: 'button', name: 'Para el viernes' }, [
      { type: 'setDue', days: 3 },
      { type: 'moveTo', columnId: blocked.id, place: 'bottom' },
      { type: 'addLabel', labelId: bug },
    ]);
    let b = saveRule(board, rule);
    b = removeColumn(b, blocked.id);
    expect(ruleIsBroken(rule, b)).toBe(true);
    const after = findCard(runButton(b, card.id, rule.id, today, null), card.id)!;
    expect(after.card.dueDate).toBe('2026-12-12');
    expect(after.card.labelIds).toEqual([bug]);
    const off = setRuleEnabled(b, rule.id, false);
    expect(runButton(off, card.id, rule.id, today, null)).toBe(off); // a disabled button does nothing
  });

  it('runs a missed schedule once when the board opens, then waits for the next time', () => {
    const { board, card, todo, bug } = seed();
    const rule = {
      ...createRule({ type: 'schedule', every: 'week', weekday: 1, hour: 9, columnId: todo.id }, [
        { type: 'addLabel', labelId: bug },
      ]),
      createdAt: new Date(2026, 10, 1).toISOString(), // weeks ago: several Mondays missed
    };
    const b = saveRule(board, rule);
    const now = new Date(2026, 11, 9, 10); // Wednesday
    expect(lastOccurrence(rule.trigger as never, now)).toEqual(new Date(2026, 11, 7, 9));
    expect(dueSchedules(b, now).map((r) => r.id)).toEqual([rule.id]);
    const ran = runSchedule(b, rule.id, now, null);
    expect(findCard(ran, card.id)!.card.labelIds).toEqual([bug]);
    expect(dueSchedules(ran, now)).toEqual([]);
    expect(dueSchedules(ran, new Date(2026, 11, 14, 9))).toHaveLength(1);
    expect(removeRule(ran, rule.id).rules).toEqual([]);
  });

  it('never runs on boards linked to GitHub', () => {
    const { board, card, blocked, bug } = seed();
    const linked = {
      ...saveRule(
        board,
        createRule({ type: 'entered', columnId: blocked.id }, [{ type: 'addLabel', labelId: bug }]),
      ),
      github: { projectId: 'p', number: 1, owner: 'o', url: 'https://github.com/x' } as never,
    };
    const moved = moveCard(linked, card.id, blocked.id, 0);
    expect(applyRules(linked, moved, today, null)).toBe(moved);
  });
});
