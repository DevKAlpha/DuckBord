import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, renameColumn } from './board-ops';
import { applyEdits } from './boardEdits';

const scrum = () =>
  createBoard({
    name: 'Scrum',
    profile: 'technical',
    columnTitles: ['Backlog', 'To do', 'In progress', 'Review', 'Done'],
  });
const titles = (b: ReturnType<typeof scrum>) => b.columns.map((c) => c.title);

describe('board edits (story 48)', () => {
  it('Gherkin: a column "Bloqueado" appears and the change can be reverted', () => {
    const board = scrum();
    const { board: edited, undo } = applyEdits(board, [
      { type: 'addColumn', id: 'blocked', title: 'Bloqueado', index: 3 },
    ]);
    expect(titles(edited)).toEqual([
      'Backlog',
      'To do',
      'In progress',
      'Bloqueado',
      'Review',
      'Done',
    ]);
    expect(titles(applyEdits(edited, undo).board)).toEqual(titles(board));
  });

  it('reverts several steps in reverse order, keeping changes made meanwhile', () => {
    const board = scrum();
    const [, todo, doing] = board.columns;
    const { board: edited, undo } = applyEdits(board, [
      { type: 'renameColumn', columnId: todo!.id, title: 'Ready' },
      { type: 'setWipLimit', columnId: doing!.id, wipLimit: 3 },
      { type: 'moveColumn', columnId: doing!.id, index: 0 },
      { type: 'addCard', id: 'c1', columnId: todo!.id, title: 'Spike' },
    ]);
    expect(titles(edited)).toEqual(['In progress', 'Backlog', 'Ready', 'Review', 'Done']);
    expect(edited.columns[0]!.wipLimit).toBe(3);
    expect(edited.columns[2]!.cards[0]).toMatchObject({ id: 'c1', title: 'Spike' });
    expect(edited.columns[2]!.cards[0]!.activity[0]).toMatchObject({ kind: 'created', ai: true });

    // Someone renames Review meanwhile: reverting keeps it.
    const meanwhile = renameColumn(edited, edited.columns[3]!.id, 'QA');
    const reverted = applyEdits(meanwhile, undo).board;
    expect(titles(reverted)).toEqual(['Backlog', 'To do', 'In progress', 'QA', 'Done']);
    expect(reverted.columns[2]!.wipLimit).toBeNull();
    expect(reverted.columns.flatMap((c) => c.cards)).toHaveLength(0);
  });

  it('restores a removed column with its cards, in its place', () => {
    let board = scrum();
    board = addCard(board, board.columns[3]!.id, createCard('En revisión'));
    const { board: edited, undo } = applyEdits(board, [
      { type: 'removeColumn', columnId: board.columns[3]!.id },
    ]);
    expect(titles(edited)).not.toContain('Review');
    const reverted = applyEdits(edited, undo).board;
    expect(reverted.columns[3]).toEqual(board.columns[3]);
  });

  it('never drops a new column that got cards since', () => {
    const board = scrum();
    const { board: edited, undo } = applyEdits(board, [
      { type: 'addColumn', id: 'x', title: 'Bloqueado', index: 5 },
    ]);
    const used = addCard(edited, 'x', createCard('Atascada'));
    expect(titles(applyEdits(used, undo).board)).toContain('Bloqueado');
  });

  it('returns the same board when nothing changes', () => {
    const board = scrum();
    const result = applyEdits(board, [
      { type: 'renameColumn', columnId: board.columns[0]!.id, title: 'Backlog' },
      { type: 'removeColumn', columnId: 'nope' },
    ]);
    expect(result.board).toBe(board);
    expect(result.undo).toEqual([]);
  });
});
