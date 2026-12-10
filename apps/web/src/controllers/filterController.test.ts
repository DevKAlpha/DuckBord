import { describe, expect, it } from 'vitest';
import { createCard, type Label } from '@devbord/shared';
import { EMPTY_FILTER, cardMatches, filterCount, isFilterActive } from './filterController';

const labels: Label[] = [
  { id: 'l1', name: 'Becas', color: 'green' },
  { id: 'l2', name: 'bug', color: 'red' },
];
const today = new Date(2026, 11, 8); // 8 Dec 2026, local
const filter = (patch: Partial<typeof EMPTY_FILTER>) => ({ ...EMPTY_FILTER, ...patch });

describe('cardMatches', () => {
  it('finds words in title, description, number, labels and subtasks, ignoring case and accents', () => {
    const card = createCard('Solicitud de BECA', { number: 12 });
    expect(cardMatches(card, filter({ text: 'beca' }), labels, today)).toBe(true);
    expect(cardMatches(card, filter({ text: '#12' }), labels, today)).toBe(true);
    expect(cardMatches(card, filter({ text: 'beca otra' }), labels, today)).toBe(false);

    const accent = createCard('Plan', { description: 'Revisar la acción' });
    expect(cardMatches(accent, filter({ text: 'ACCION' }), labels, today)).toBe(true);
    const labelled = createCard('x', { labelIds: ['l1'] });
    expect(cardMatches(labelled, filter({ text: 'becas' }), labels, today)).toBe(true);
    const sub = createCard('x', { checklist: [{ id: 'a', text: 'Pedir beca', done: false }] });
    expect(cardMatches(sub, filter({ text: 'pedir' }), labels, today)).toBe(true);
  });

  it('needs one option per group and every group used', () => {
    const card = createCard('x', { labelIds: ['l2'], type: 'bug', priority: 'high' });
    expect(cardMatches(card, filter({ labelIds: ['l1', 'l2'] }), labels, today)).toBe(true);
    expect(cardMatches(card, filter({ labelIds: ['l1'] }), labels, today)).toBe(false);
    expect(cardMatches(card, filter({ types: ['bug'], priorities: ['high'] }), labels, today)).toBe(
      true,
    );
    expect(cardMatches(card, filter({ types: ['bug'], priorities: ['low'] }), labels, today)).toBe(
      false,
    );
    expect(cardMatches(createCard('y'), filter({ priorities: ['high'] }), labels, today)).toBe(
      false,
    );
  });

  it('filters by due date: overdue, next 7 days or none', () => {
    const due = (dueDate: string | null) => createCard('x', { dueDate });
    const overdue = filter({ due: 'overdue' });
    const week = filter({ due: 'week' });
    expect(cardMatches(due('2026-12-07'), overdue, labels, today)).toBe(true);
    expect(cardMatches(due('2026-12-08'), overdue, labels, today)).toBe(false);
    expect(cardMatches(due('2026-12-08'), week, labels, today)).toBe(true);
    expect(cardMatches(due('2026-12-15'), week, labels, today)).toBe(true);
    expect(cardMatches(due('2026-12-16'), week, labels, today)).toBe(false);
    expect(cardMatches(due(null), filter({ due: 'none' }), labels, today)).toBe(true);
    expect(cardMatches(due(null), week, labels, today)).toBe(false);
  });

  it('keeps only the cards assigned to me (story 39)', () => {
    const mine = createCard('x', { assignees: ['ana', 'beto'] });
    const other = createCard('y', { assignees: ['beto'] });
    expect(cardMatches(mine, filter({ mine: true }), labels, today, 'ana')).toBe(true);
    expect(cardMatches(other, filter({ mine: true }), labels, today, 'ana')).toBe(false);
    expect(cardMatches(mine, filter({ mine: true }), labels, today)).toBe(false); // no identity
    expect(filterCount(filter({ mine: true }))).toBe(1);
    expect(isFilterActive(filter({ mine: true }))).toBe(true);
  });

  it('searches custom field texts and list options (story 42)', () => {
    const risk = {
      id: 'risk',
      name: 'Riesgo',
      type: 'list' as const,
      options: [{ id: 'hi', name: 'Alto', color: 'red' as const }],
      showOnCard: true,
    };
    const client = {
      id: 'c',
      name: 'Cliente',
      type: 'text' as const,
      options: [],
      showOnCard: true,
    };
    const card = createCard('x', { fieldValues: { risk: 'hi', c: 'ACME Corp' } });
    const find = (text: string) =>
      cardMatches(card, filter({ text }), labels, today, undefined, [risk, client]);
    expect(find('alto')).toBe(true);
    expect(find('acme')).toBe(true);
    expect(find('bajo')).toBe(false);
  });
  it('tells when a filter is on and how many options it uses', () => {
    expect(isFilterActive(EMPTY_FILTER)).toBe(false);
    expect(isFilterActive(filter({ hideEmpty: true }))).toBe(false);
    expect(isFilterActive(filter({ text: ' beca ' }))).toBe(true);
    expect(filterCount(filter({ labelIds: ['l1'], types: ['bug'], due: 'week' }))).toBe(3);
  });
});
