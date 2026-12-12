import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import {
  addCard,
  createBoard,
  createCard,
  moveCard,
  removeCard,
  renameColumn,
  updateCard,
  addComment,
  trashCard,
  createRule,
  saveRule,
  upsertMember,
} from '@devbord/shared';
import { forgetSecrets, readBoard, writeBoard } from './yBoard';

const seedBoard = () => {
  let board = createBoard({
    name: 'Equipo',
    profile: 'technical',
    mode: 'team',
    columnTitles: ['A', 'B'],
  });
  board = addCard(board, board.columns[0]!.id, createCard('Uno'));
  board = addCard(board, board.columns[0]!.id, createCard('Dos'));
  return board;
};

/** Two peers that start from the same synced state. */
const twoPeers = () => {
  const board = seedBoard();
  const a = new Y.Doc();
  writeBoard(a, board);
  const b = new Y.Doc();
  Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  const sync = () => {
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
  };
  return { board, a, b, sync };
};

describe('yBoard', () => {
  it('round-trips a board', () => {
    const board = seedBoard();
    const doc = new Y.Doc();
    writeBoard(doc, board);
    // All but the editors' secret, which stays on each device (story 43).
    expect(readBoard(doc)).toEqual({ ...board, shareKey: null });
  });

  it('returns null for an empty document (teammate not synced yet)', () => {
    expect(readBoard(new Y.Doc())).toBeNull();
  });

  it('keeps both comments when two people comment on a card at once', () => {
    const { board, a, b, sync } = twoPeers();
    const one = board.columns[0]!.cards[0]!.id;
    writeBoard(a, addComment(readBoard(a)!, one, 'Hola de Ana', 'Ana'));
    writeBoard(b, addComment(readBoard(b)!, one, 'Hola de Beto', 'Beto'));
    sync();
    const comments = readBoard(a)!.columns[0]!.cards[0]!.comments.map((c) => c.text);
    expect(comments.sort()).toEqual(['Hola de Ana', 'Hola de Beto']);
    expect(readBoard(b)).toEqual(readBoard(a));
  });

  it('syncs the trash', () => {
    const { board, a, b, sync } = twoPeers();
    const one = board.columns[0]!.cards[0]!.id;
    writeBoard(a, trashCard(readBoard(a)!, one, 'Ana'));
    sync();
    expect(readBoard(b)!.trash.map((e) => e.card.id)).toEqual([one]);
  });

  it('keeps both people when two open the board at once, and syncs who a card is assigned to', () => {
    const { board, a, b, sync } = twoPeers();
    const ana = { id: 'ana', name: 'Ana', color: '#5e5ce6' };
    const beto = { id: 'beto', name: 'Beto', color: '#ff6b3d' };
    // Both join before hearing from each other: neither knows the other yet.
    writeBoard(a, upsertMember(readBoard(a)!, ana));
    writeBoard(b, upsertMember(readBoard(b)!, beto));
    sync();
    expect(readBoard(a)!.members.map((m) => m.name)).toEqual(['Ana', 'Beto']);
    expect(readBoard(b)).toEqual(readBoard(a));
    // A board without Beto (Ana's stale copy) never removes him.
    writeBoard(a, { ...readBoard(a)!, members: [ana] });
    sync();
    expect(readBoard(b)!.members).toHaveLength(2);

    const one = board.columns[0]!.cards[0]!.id;
    writeBoard(a, updateCard(readBoard(a)!, one, { assignees: ['ana'] }));
    sync();
    expect(readBoard(b)!.columns[0]!.cards[0]!.assignees).toEqual(['ana']);
  });
  it('syncs the automations', () => {
    const { board, a, b, sync } = twoPeers();
    const rule = createRule({ type: 'entered', columnId: board.columns[1]!.id }, [
      { type: 'checkAll' },
    ]);
    writeBoard(a, saveRule(readBoard(a)!, rule));
    sync();
    expect(readBoard(b)!.rules).toEqual([rule]);
  });

  it('merges simultaneous edits to different cards without losing any', () => {
    const { board, a, b, sync } = twoPeers();
    const [one, two] = board.columns[0]!.cards;
    writeBoard(a, updateCard(readBoard(a)!, one!.id, { title: 'Uno (Ana)' }));
    writeBoard(b, updateCard(readBoard(b)!, two!.id, { title: 'Dos (Beto)' }));
    sync();
    const titles = readBoard(a)!.columns[0]!.cards.map((c) => c.title);
    expect(titles).toEqual(['Uno (Ana)', 'Dos (Beto)']);
    expect(readBoard(b)).toEqual(readBoard(a));
  });

  it('merges a move on one peer with a rename on the other', () => {
    const { board, a, b, sync } = twoPeers();
    const [colA, colB] = board.columns;
    const card = colA!.cards[0]!;
    writeBoard(a, moveCard(readBoard(a)!, card.id, colB!.id, 0));
    writeBoard(b, renameColumn(readBoard(b)!, colA!.id, 'Por hacer'));
    sync();
    const merged = readBoard(a)!;
    expect(merged.columns[0]!.title).toBe('Por hacer');
    expect(merged.columns[1]!.cards.map((c) => c.id)).toEqual([card.id]);
    expect(readBoard(b)).toEqual(merged);
  });

  it('never shows a card twice when both peers move it at once', () => {
    const { board, a, b, sync } = twoPeers();
    const card = board.columns[0]!.cards[0]!;
    writeBoard(a, moveCard(readBoard(a)!, card.id, board.columns[1]!.id, 0));
    writeBoard(b, moveCard(readBoard(b)!, card.id, board.columns[1]!.id, 0));
    sync();
    const ids = readBoard(a)!.columns.flatMap((c) => c.cards.map((x) => x.id));
    expect(ids.filter((id) => id === card.id)).toHaveLength(1);
  });

  it('applies deletions', () => {
    const { board, a } = twoPeers();
    const card = board.columns[0]!.cards[0]!;
    writeBoard(a, removeCard(readBoard(a)!, card.id));
    expect(readBoard(a)!.columns[0]!.cards).toHaveLength(1);
  });

  it('never puts the editors secret in the document (story 43)', () => {
    const doc = new Y.Doc();
    const board = seedBoard();
    writeBoard(doc, board);
    expect(doc.getMap('board').has('shareKey')).toBe(false);
    expect(readBoard(doc)!.shareKey).toBeNull();

    // A document written by an older version still holds it: it is removed,
    // and what goes to the room no longer carries it.
    doc.getMap('board').set('shareKey', board.shareKey);
    forgetSecrets(doc);
    expect(doc.getMap('board').has('shareKey')).toBe(false);
    const sent = new TextDecoder().decode(Y.encodeStateAsUpdate(doc));
    expect(sent).not.toContain(board.shareKey!);
  });
});
