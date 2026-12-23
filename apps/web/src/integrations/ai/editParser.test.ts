import { describe, expect, it } from 'vitest';
import { addCard, applyEdits, createBoard, createCard } from '@devbord/shared';
import { parseEdits } from './editParser';
import { describeEdits } from '../../views/components/aiEditText';

const scrum = () =>
  createBoard({
    name: 'Scrum',
    profile: 'technical',
    columnTitles: ['Product Backlog', 'Sprint Backlog', 'In progress', 'Review', 'Done'],
  });
const titles = (b: ReturnType<typeof scrum>) => b.columns.map((c) => c.title);

describe('local provider: board changes in words (story 48)', () => {
  it('Gherkin: "agrega una columna Bloqueado" on a Scrum board, then revert', () => {
    const board = scrum();
    const plan = parseEdits(board, 'agrega una columna Bloqueado');
    expect(plan.notes).toEqual([]);
    expect(describeEdits(board, plan.edits)).toEqual([
      'Añadir la columna «Bloqueado» después de «Review»',
    ]);
    const { board: edited, undo } = applyEdits(board, plan.edits);
    // Before the last column, so "Done" stays last.
    expect(titles(edited)).toEqual([
      'Product Backlog',
      'Sprint Backlog',
      'In progress',
      'Review',
      'Bloqueado',
      'Done',
    ]);
    expect(titles(applyEdits(edited, undo).board)).toEqual(titles(board));
  });

  it('places a column after or before the one named, accents and case aside', () => {
    const board = scrum();
    const after = parseEdits(board, 'Añade una lista "Bloqueado" después de in progress.');
    expect(applyEdits(board, after.edits).board.columns[3]!.title).toBe('Bloqueado');
    const first = parseEdits(board, 'add a column called Ideas at the start');
    expect(applyEdits(board, first.edits).board.columns[0]!.title).toBe('Ideas');
  });

  it('reads several changes, each on the board the previous ones leave', () => {
    const board = scrum();
    const plan = parseEdits(
      board,
      'renombra Review a QA; mueve QA al principio; límite de In progress a 3\nagrega una tarjeta Revisar en móvil en Sprint Backlog',
    );
    expect(plan.notes).toEqual([]);
    expect(describeEdits(board, plan.edits)).toEqual([
      'Renombrar «Review» a «QA»',
      'Mover «QA» al principio',
      'Límite WIP de «In progress»: 3',
      'Añadir la tarjeta «Revisar en móvil» en «Sprint Backlog»',
    ]);
    const edited = applyEdits(board, plan.edits).board;
    expect(titles(edited)).toEqual([
      'QA',
      'Product Backlog',
      'Sprint Backlog',
      'In progress',
      'Done',
    ]);
    expect(edited.columns[3]!.wipLimit).toBe(3);
    expect(edited.columns[2]!.cards[0]!.title).toBe('Revisar en móvil');
  });

  it('leaves out what it cannot do, saying why', () => {
    let board = scrum();
    board = addCard(board, board.columns[2]!.id, createCard('Ocupada'));
    const plan = parseEdits(
      board,
      'borra la columna In progress; elimina la lista Marte; haz magia',
    );
    expect(plan.edits).toEqual([]);
    expect(plan.notes).toEqual([
      '«In progress» tiene 1 tarjeta: muévela antes de borrar la columna.',
      'No encontré la columna «Marte».',
      'No entendí «haz magia».',
    ]);
  });

  it('understands Korean with quoted names', () => {
    const board = scrum();
    const plan = parseEdits(board, "'보류' 열을 'In progress' 뒤에 추가해 줘");
    expect(titles(applyEdits(board, plan.edits).board)[3]).toBe('보류');
  });
});
