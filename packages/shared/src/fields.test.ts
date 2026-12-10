import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, findCard, updateCard } from './board-ops';
import { cleanFieldValues, fieldValueOk, removeField, saveField } from './fields';
import { BoardSchema, type CustomField } from './schemas';

const risk: CustomField = {
  id: 'risk',
  name: 'Riesgo',
  type: 'list',
  options: [
    { id: 'low', name: 'Bajo', color: 'green' },
    { id: 'high', name: 'Alto', color: 'red' },
  ],
  showOnCard: true,
};
const done: CustomField = {
  id: 'ok',
  name: 'Revisado',
  type: 'checkbox',
  options: [],
  showOnCard: true,
};

const seed = () => {
  const board = createBoard({ name: 'x', profile: 'simple', columnTitles: ['A'] });
  const card = createCard('Tarea');
  return { board: addCard(board, board.columns[0]!.id, card), card };
};

describe('custom fields', () => {
  it('Gherkin: a suggested field added to the board is on every card', () => {
    const { board } = seed();
    const withRisk = saveField(board, risk);
    expect(withRisk.fields).toEqual([risk]);
    expect(BoardSchema.parse(withRisk).fields[0]!.name).toBe('Riesgo');
  });

  it('checks values against the field type and options', () => {
    expect(fieldValueOk(risk, 'high')).toBe(true);
    expect(fieldValueOk(risk, 'gone')).toBe(false);
    expect(fieldValueOk(done, true)).toBe(true);
    expect(fieldValueOk({ ...done, type: 'number' }, Number.NaN)).toBe(false);
    expect(fieldValueOk({ ...done, type: 'date' }, '2026-12-09')).toBe(true);
    expect(fieldValueOk({ ...done, type: 'text' }, '  ')).toBe(false);
    // Unset values are not stored: an unchecked box, empty text, a missing field.
    expect(cleanFieldValues([risk, done], { risk: 'low', ok: false, other: 3 })).toEqual({
      risk: 'low',
    });
  });

  it('drops values that no longer fit when a field changes or goes', () => {
    const { board, card } = seed();
    let b = saveField(saveField(board, risk), done);
    b = updateCard(b, card.id, { fieldValues: { risk: 'high', ok: true } });
    const noHigh = saveField(b, { ...risk, options: risk.options.slice(0, 1) });
    expect(findCard(noHigh, card.id)!.card.fieldValues).toEqual({ ok: true });
    const gone = removeField(b, 'ok');
    expect(gone.fields.map((f) => f.id)).toEqual(['risk']);
    expect(findCard(gone, card.id)!.card.fieldValues).toEqual({ risk: 'high' });
    expect(removeField(gone, 'ok')).toBe(gone);
  });
});
