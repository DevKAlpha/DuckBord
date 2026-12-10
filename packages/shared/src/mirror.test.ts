import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard, findCard, moveCard, updateCard } from './board-ops';
import { canMirror, mirrorFamily, mirrorInto, mirrorPatch, syncMirrors } from './mirror';
import type { Board } from './schemas';

const board = (name: string, columns = ['Backlog', 'Hecho']) =>
  createBoard({ name, profile: 'technical', columnTitles: columns });

/** Marketing with one card ("Lanzamiento", labeled "web") and an empty Sprint. */
const seed = () => {
  let marketing = board('Marketing', ['Ideas', 'In Progress']);
  marketing = { ...marketing, labels: [{ id: 'mk-web', name: 'web', color: 'blue' }] };
  const card = createCard('Lanzamiento', {
    labelIds: ['mk-web'],
    checklist: [{ id: 's1', text: 'Copy', done: false }],
    assignees: ['ana'],
    fieldValues: { risk: 'high' },
  });
  marketing = addCard(marketing, marketing.columns[1]!.id, card);
  const sprint = board('Sprint');
  return { marketing, sprint, card };
};

const only = (b: Board) => b.columns.flatMap((c) => c.cards);

describe('mirror cards (story 41)', () => {
  it('mirrors a card into another board, pointing to the original', () => {
    const { marketing, sprint, card } = seed();
    const next = mirrorInto(sprint, sprint.columns[0]!.id, marketing, card.id);
    const mirror = only(next)[0]!;
    expect(mirror.id).not.toBe(card.id);
    expect(mirror.mirror).toEqual({ boardId: marketing.id, cardId: card.id });
    expect(mirror.title).toBe('Lanzamiento');
    // Labels by name; people and custom fields stay with each board.
    expect(next.labels.map((l) => l.name)).toEqual(['web']);
    expect(mirror.assignees).toEqual([]);
    expect(mirror.fieldValues).toEqual({});
    // Once is enough: the family is already there.
    expect(mirrorInto(next, next.columns[1]!.id, marketing, card.id)).toBe(next);
  });

  it('a mirror of a mirror points to the original', () => {
    const { marketing, sprint, card } = seed();
    const withMirror = mirrorInto(sprint, sprint.columns[0]!.id, marketing, card.id);
    const third = board('Personal');
    const next = mirrorInto(third, third.columns[0]!.id, withMirror, only(withMirror)[0]!.id);
    expect(only(next)[0]!.mirror).toEqual({ boardId: marketing.id, cardId: card.id });
    // Not back into the original's board.
    expect(
      mirrorInto(marketing, marketing.columns[0]!.id, withMirror, only(withMirror)[0]!.id),
    ).toBe(marketing);
    expect(
      mirrorFamily([marketing, withMirror, next], { boardId: marketing.id, cardId: card.id }),
    ).toHaveLength(3);
  });

  it('only personal boards that are not linked or archived take part', () => {
    const { marketing, card } = seed();
    const team: Board = { ...board('Equipo'), mode: 'team' };
    expect(canMirror(team)).toBe(false);
    expect(mirrorInto(team, team.columns[0]!.id, marketing, card.id)).toBe(team);
    expect(canMirror({ ...marketing, archivedAt: '2026-12-01T00:00:00.000Z' })).toBe(false);
  });

  it('Gherkin: editing either card changes the other; moving does not', () => {
    const { marketing, sprint, card } = seed();
    const sprint2 = mirrorInto(sprint, sprint.columns[0]!.id, marketing, card.id);
    const mirrorId = only(sprint2)[0]!.id;

    // In Sprint: new title, a subtask done and a new label.
    let after = updateCard(sprint2, mirrorId, {
      title: 'Lanzamiento v2',
      checklist: [{ id: 's1', text: 'Copy', done: true }],
    });
    after = {
      ...after,
      labels: [...after.labels, { id: 'sp-urg', name: 'Urgente', color: 'red' }],
    };
    after = updateCard(after, mirrorId, {
      labelIds: [...findCard(after, mirrorId)!.card.labelIds, 'sp-urg'],
    });
    const [mk] = syncMirrors([marketing, sprint2], sprint2, after);
    const original = findCard(mk!, card.id)!.card;
    expect(original.title).toBe('Lanzamiento v2');
    expect(original.checklist[0]!.done).toBe(true);
    expect(mk!.labels.map((l) => l.name)).toEqual(['web', 'Urgente']);
    expect(original.labelIds).toEqual(['mk-web', mk!.labels[1]!.id]);
    // Its own people, fields and column are untouched.
    expect(original.assignees).toEqual(['ana']);
    expect(original.fieldValues).toEqual({ risk: 'high' });
    expect(findCard(mk!, card.id)!.column.title).toBe('In Progress');

    // And back: Marketing edits, Sprint follows.
    const mk2 = updateCard(mk!, card.id, { description: 'Desde Marketing' });
    const [sp] = syncMirrors([mk!, after], mk!, mk2);
    expect(findCard(sp!, mirrorId)!.card.description).toBe('Desde Marketing');

    // Moving the mirror is Sprint's own business.
    const moved = moveCard(after, mirrorId, after.columns[1]!.id, 0);
    expect(syncMirrors([mk2, after], after, moved)).toEqual([]);
  });

  it('a patch says only what the family shares', () => {
    const { card } = seed();
    expect(mirrorPatch(card, { ...card, assignees: [] }, [])).toBeNull();
    expect(mirrorPatch(card, { ...card, dueDate: '2026-12-24' }, [])).toEqual({
      dueDate: '2026-12-24',
    });
  });

  it('cards without mirrors never sync', () => {
    const { marketing, sprint, card } = seed();
    const after = updateCard(marketing, card.id, { title: 'Otro' });
    expect(syncMirrors([marketing, sprint], marketing, after)).toEqual([]);
  });
});
