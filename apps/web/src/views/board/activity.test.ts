import { describe, expect, it } from 'vitest';
import {
  addCard,
  addComment,
  createBoard,
  createCard,
  findCard,
  moveCard,
  recordActivity,
  recordMoves,
} from '@devbord/shared';
import { cardTimeline } from './activity';

const seed = () => {
  const board = createBoard({ name: 'x', profile: 'simple', columnTitles: ['A', 'B', 'C'] });
  const card = createCard('Tarjeta');
  return { board: addCard(board, board.columns[0]!.id, card), card, cols: board.columns };
};

describe('cardTimeline', () => {
  it('tells the moves of an old card from its journey, without who', () => {
    const { board, card, cols } = seed();
    const moved = moveCard(board, card.id, cols[1]!.id, 0); // no activity log
    const found = findCard(moved, card.id)!;
    const kinds = cardTimeline(found.card, found.column.id).map((i) =>
      i.type === 'activity' ? `${i.entry.kind}:${i.entry.to}` : 'comment',
    );
    expect(kinds).toEqual([`moved:${cols[1]!.id}`, `created:${cols[0]!.id}`]);
  });

  it('does not repeat moves the log already has, and puts the newest first', () => {
    const { board, card, cols } = seed();
    let b = recordActivity(board, [card.id], {
      kind: 'created',
      by: 'Ana',
      at: card.createdAt,
      to: cols[0]!.id,
    });
    b = recordMoves(b, moveCard(b, card.id, cols[2]!.id, 0), 'Ana');
    b = addComment(b, card.id, 'Hecho', 'Ana');
    const found = findCard(b, card.id)!;
    const items = cardTimeline(found.card, found.column.id);
    expect(items.map((i) => (i.type === 'comment' ? 'comment' : i.entry.kind))).toEqual([
      'comment',
      'moved',
      'created',
    ]);
    expect(items[1]).toMatchObject({ entry: { by: 'Ana', from: cols[0]!.id, to: cols[2]!.id } });
  });
});
