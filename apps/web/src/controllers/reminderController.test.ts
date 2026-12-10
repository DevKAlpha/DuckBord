import { describe, expect, it } from 'vitest';
import {
  addCard,
  createBoard,
  createCard,
  mirrorInto,
  removeCard,
  type Board,
} from '@devbord/shared';
import { dueReminders, reminderText } from './reminderController';

const board = (): Board => {
  let b = createBoard({ name: 'B', profile: 'simple', columnTitles: ['To do', 'Done'] });
  b = addCard(b, b.columns[0]!.id, createCard('Entrega', { dueDate: '2026-12-10', reminder: 1 }));
  b = addCard(b, b.columns[0]!.id, createCard('Sin aviso', { dueDate: '2026-12-10' }));
  b = addCard(b, b.columns[1]!.id, createCard('Hecha', { dueDate: '2026-12-10', reminder: 1 }));
  return b;
};

describe('dueReminders', () => {
  it('reminds from 9:00 the chosen days before, until the due day ends', () => {
    const b = board();
    const none = new Set<string>();
    expect(dueReminders([b], new Date(2026, 11, 9, 8, 59), none)).toHaveLength(0);
    const due = dueReminders([b], new Date(2026, 11, 9, 9, 0), none);
    // Not the card without a reminder, nor the finished one (last column).
    expect(due.map((r) => r.title)).toEqual(['Entrega']);
    expect(dueReminders([b], new Date(2026, 11, 10, 23, 59), none)).toHaveLength(1);
    expect(dueReminders([b], new Date(2026, 11, 11, 0, 0), none)).toHaveLength(0);
  });

  it('reminds once, and skips archived boards', () => {
    const b = board();
    const at = new Date(2026, 11, 9, 10);
    const [first] = dueReminders([b], at, new Set());
    expect(dueReminders([b], at, new Set([first!.key]))).toHaveLength(0);
    expect(dueReminders([{ ...b, archivedAt: at.toISOString() }], at, new Set())).toHaveLength(0);
  });

  it('a card and its mirrors remind once (story 41)', () => {
    const b = board();
    const origin = b.columns[0]!.cards[0]!;
    const other = createBoard({ name: 'C', profile: 'simple', columnTitles: ['To do', 'Done'] });
    const third = createBoard({ name: 'D', profile: 'simple', columnTitles: ['To do', 'Done'] });
    const c = mirrorInto(other, other.columns[0]!.id, b, origin.id);
    const d = mirrorInto(third, third.columns[0]!.id, b, origin.id);
    const at = new Date(2026, 11, 9, 10);
    expect(dueReminders([c, b, d], at, new Set()).map((r) => r.boardName)).toEqual(['B']);
    // With the original gone, the first mirror warns for the family.
    const gone = removeCard(b, origin.id);
    expect(dueReminders([c, gone, d], at, new Set()).map((r) => r.boardName)).toEqual(['C']);
  });

  it('says when the card is due', () => {
    const now = new Date(2026, 11, 9, 9);
    expect(reminderText('2026-12-09', now)).toBe('Vence hoy');
    expect(reminderText('2026-12-10', now)).toBe('Vence mañana');
    expect(reminderText('2026-12-16', now)).toBe('Vence el 16 dic');
  });
});
