import { describe, expect, it } from 'vitest';
import {
  BoardSchema,
  addCard,
  createBoard,
  createCard,
  findCard,
  type GithubOp,
  MAX_ACTIVE_BOARDS,
  MAX_ARCHIVED_BOARDS,
  recurrenceFor,
} from '@devbord/shared';
import { IndexedDbBoardRepository } from '../models/repositories';
import { BoardLimitError, createBoardController, setGithubSink } from './boardController';

let n = 0;
const setup = () => {
  const repo = new IndexedDbBoardRepository(`ctrl-${++n}`);
  return { repo, store: createBoardController(repo) };
};

describe('boardController', () => {
  it('creates a board and persists it', async () => {
    const { repo, store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'Sprint', profile: 'technical', columnTitles: ['To do', 'Done'] });
    expect(store.getState().boards).toHaveLength(1);
    expect(await repo.get(board.id)).toEqual(board);
  });

  it('moves a card between columns and persists the result', async () => {
    const { repo, store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'B', profile: 'simple', columnTitles: ['A', 'B'] });
    const [a, b] = board.columns;
    store.getState().addCard(board.id, a!.id, 'Hello');
    const cardId = store.getState().boards[0]!.columns[0]!.cards[0]!.id;

    store.getState().moveCard(board.id, cardId, b!.id, 0);

    const state = store.getState().boards[0]!;
    expect(findCard(state, cardId)?.column.id).toBe(b!.id);
    await new Promise((r) => setTimeout(r, 10)); // let the async save flush
    expect(findCard((await repo.get(board.id))!, cardId)?.column.id).toBe(b!.id);
  });

  it('ignores blank titles', async () => {
    const { store } = setup();
    const board = await store.getState().createBoard({ name: 'B', profile: 'simple' });
    store.getState().addColumn(board.id, '   ');
    expect(store.getState().boards[0]!.columns).toHaveLength(0);
  });

  it('loads boards from storage', async () => {
    const { repo, store } = setup();
    const first = setup().store; // separate store on a different db: unaffected
    await store.getState().createBoard({ name: 'Saved', profile: 'simple' });
    const fresh = createBoardController(repo);
    await fresh.getState().load();
    expect(fresh.getState().boards.map((b) => b.name)).toEqual(['Saved']);
    expect(first.getState().boards).toHaveLength(0);
  });
});

describe('boardController.importCards', () => {
  const twoBoards = async () => {
    const { store } = setup();
    const source = await store
      .getState()
      .createBoard({ name: 'Scrum', profile: 'technical', columnTitles: ['Backlog'] });
    const target = await store
      .getState()
      .createBoard({ name: 'Casa', profile: 'simple', columnTitles: ['Por hacer'] });
    store.getState().addCard(source.id, source.columns[0]!.id, 'Historia');
    const cardId = store.getState().boards.find((b) => b.id === source.id)!.columns[0]!.cards[0]!
      .id;
    const board = (id: string) => store.getState().boards.find((b) => b.id === id)!;
    return { store, source, target, cardId, board };
  };

  it('copies cards and keeps the originals', async () => {
    const { store, source, target, cardId, board } = await twoBoards();
    store.getState().importCards({
      boardId: target.id,
      columnId: target.columns[0]!.id,
      sourceBoardId: source.id,
      cardIds: [cardId],
      move: false,
    });
    expect(board(target.id).columns[0]!.cards.map((c) => c.title)).toEqual(['Historia']);
    expect(board(source.id).columns[0]!.cards).toHaveLength(1);
  });

  it('moves cards when asked', async () => {
    const { store, source, target, cardId, board } = await twoBoards();
    store.getState().importCards({
      boardId: target.id,
      columnId: target.columns[0]!.id,
      sourceBoardId: source.id,
      cardIds: [cardId],
      move: true,
    });
    expect(board(target.id).columns[0]!.cards).toHaveLength(1);
    expect(board(source.id).columns[0]!.cards).toHaveLength(0);
  });
});

describe('boardController on boards linked to GitHub', () => {
  it('sends GitHub only what changed, and blocks column edits', async () => {
    const { store } = setup();
    const sent: GithubOp[] = [];
    setGithubSink((_board, ops) => sent.push(...ops));
    const base = createBoard({ name: 'P', profile: 'technical', columnTitles: ['Todo', 'Done'] });
    const [todo, done] = base.columns.map((c) => c.id) as [string, string];
    const a = createCard('A');
    const b = createCard('B');
    const linked = {
      ...addCard(addCard(base, todo, a), done, b),
      github: { projectId: 'PVT', number: 1, owner: 'o', url: 'https://github.com/o' },
    };
    const board = await store.getState().addBoard(BoardSchema.parse(linked));
    const s = store.getState();

    s.updateCard(board.id, a.id, { title: 'A', description: 'nueva', links: [] });
    s.moveCard(board.id, a.id, done, 1);
    s.addColumn(board.id, 'Nueva');
    expect(
      s.editBoard(board.id, [{ type: 'addColumn', id: 'x', title: 'IA', index: 1 }]),
    ).toBeNull();
    setGithubSink(null);

    expect(sent).toEqual([
      { type: 'updateCard', cardId: a.id, patch: { description: 'nueva' } },
      { type: 'moveCard', cardId: a.id, columnId: done, afterCardId: b.id },
    ]);
    expect(store.getState().boards[0]!.columns).toHaveLength(2);
  });
});

describe('archive and limits', () => {
  const make = (store: ReturnType<typeof setup>['store'], name = 'B') =>
    store.getState().createBoard({ name, profile: 'simple', columnTitles: ['A'] });

  it('an archived board is read-only and frees an active slot', async () => {
    const { store } = setup();
    for (let i = 0; i < MAX_ACTIVE_BOARDS; i++) await make(store, 'B' + i);
    await expect(make(store)).rejects.toBeInstanceOf(BoardLimitError);

    const first = store.getState().boards.at(-1)!;
    expect(store.getState().archiveBoard(first.id)).toBe(true);
    store.getState().renameBoard(first.id, 'Changed');
    store.getState().addCard(first.id, first.columns[0]!.id, 'Nope');
    const archived = store.getState().boards.find((b) => b.id === first.id)!;
    expect(archived.archivedAt).not.toBeNull();
    expect(archived.name).toBe(first.name);
    expect(archived.columns[0]!.cards).toHaveLength(0);
    // Room again for one more active board.
    await expect(make(store, 'New')).resolves.toBeTruthy();
  });

  it('refuses to archive past the archived limit', async () => {
    const { store } = setup();
    const ids: string[] = [];
    for (let i = 0; i <= MAX_ARCHIVED_BOARDS; i++) {
      const b = await make(store, 'B' + i);
      ids.push(b.id);
      if (i < MAX_ARCHIVED_BOARDS) expect(store.getState().archiveBoard(b.id)).toBe(true);
    }
    const last = ids.at(-1)!;
    expect(store.getState().archiveBoard(last)).toBe(false);
    expect(store.getState().boards.find((b) => b.id === last)!.archivedAt).toBeNull();
  });
});

describe('boardController activity and trash', () => {
  it('records creation, moves and edits, and keeps deleted cards in the trash', async () => {
    const { store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'B', profile: 'simple', columnTitles: ['A', 'B'] });
    const [a, b] = board.columns;
    const s = () => store.getState();
    s().addCard(board.id, a!.id, 'Hola');
    const cardId = s().boards[0]!.columns[0]!.cards[0]!.id;
    s().moveCard(board.id, cardId, b!.id, 0);
    s().updateCard(board.id, cardId, { title: 'Hola 2', description: '' });
    s().addComment(board.id, cardId, 'Revisado');

    const card = findCard(s().boards[0]!, cardId)!.card;
    expect(card.activity.map((e) => e.kind)).toEqual(['created', 'moved', 'edited']);
    // Only what really changed: the description was already empty.
    expect(card.activity[2]!.fields).toEqual(['title']);
    expect(card.comments.map((c) => c.text)).toEqual(['Revisado']);

    s().removeCard(board.id, cardId);
    expect(s().boards[0]!.trash.map((e) => e.card.id)).toEqual([cardId]);
    s().restoreCard(board.id, cardId);
    expect(findCard(s().boards[0]!, cardId)?.column.id).toBe(b!.id);
    expect(BoardSchema.parse(s().boards[0])).toBeTruthy();
  });
});

describe('boardController mirror cards (story 41)', () => {
  it('Gherkin: a change made on either board shows on both, and is saved on both', async () => {
    const { repo, store } = setup();
    const s = () => store.getState();
    const mk = await s().createBoard({ name: 'Marketing', profile: 'simple', columnTitles: ['A'] });
    const sp = await s().createBoard({
      name: 'Sprint',
      profile: 'simple',
      columnTitles: ['X', 'Y'],
    });
    s().addCard(mk.id, mk.columns[0]!.id, 'Lanzamiento');
    const cardId = s().boards.find((b) => b.id === mk.id)!.columns[0]!.cards[0]!.id;

    s().mirrorCard(mk.id, cardId, sp.id, sp.columns[1]!.id);
    const sprint = () => s().boards.find((b) => b.id === sp.id)!;
    const marketing = () => s().boards.find((b) => b.id === mk.id)!;
    const mirrorId = sprint().columns[1]!.cards[0]!.id;

    s().updateCard(sp.id, mirrorId, { title: 'Lanzamiento v2' });
    expect(findCard(marketing(), cardId)!.card.title).toBe('Lanzamiento v2');
    s().updateCard(mk.id, cardId, { description: 'Detalle' });
    expect(findCard(sprint(), mirrorId)!.card.description).toBe('Detalle');

    await new Promise((r) => setTimeout(r, 10)); // let the async saves flush
    expect(findCard((await repo.get(mk.id))!, cardId)!.card.title).toBe('Lanzamiento v2');
    expect(findCard((await repo.get(sp.id))!, mirrorId)!.card.description).toBe('Detalle');
  });
});

describe('watched team boards (story 43)', () => {
  it('Gherkin: the observer sees the board but cannot edit it', async () => {
    const { repo, store } = setup();
    const team = createBoard({
      name: 'Equipo',
      profile: 'simple',
      mode: 'team',
      columnTitles: ['A'],
    });
    // As it arrives from the room through a watch link: the view key, no secret.
    const watched = {
      ...addCard(team, team.columns[0]!.id, createCard('Uno')),
      shareKey: null,
      viewKey: 'v'.repeat(43),
    };
    store.getState().receiveBoard(watched);
    expect(store.getState().boards[0]!.columns[0]!.cards).toHaveLength(1);

    store.getState().addCard(team.id, team.columns[0]!.id, 'Dos');
    store.getState().renameBoard(team.id, 'Otro');
    expect(store.getState().boards[0]).toBe(watched);

    // Teammates' changes still arrive.
    const renamed = { ...watched, name: 'Equipo 2' };
    store.getState().receiveBoard(renamed);
    expect(store.getState().boards[0]!.name).toBe('Equipo 2');

    // An edit link makes this device an editor.
    store.getState().setTeamKeys(team.id, { shareKey: team.shareKey, viewKey: null });
    store.getState().addCard(team.id, team.columns[0]!.id, 'Dos');
    expect(store.getState().boards[0]!.columns[0]!.cards).toHaveLength(2);
    await new Promise((r) => setTimeout(r, 0));
    expect((await repo.get(team.id))!.viewKey).toBeNull();
  });
});

describe('recurring cards (story 47)', () => {
  it('a weekly card done comes back to the first column, due a week later, and is saved', async () => {
    const { repo, store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'B', profile: 'simple', columnTitles: ['To do', 'Doing', 'Done'] });
    const [todo, , done] = board.columns;
    // Due far ahead, so "never come back overdue" does not move it.
    store.getState().addCard(board.id, todo!.id, 'Informe', { dueDate: '2099-01-05' });
    const cardId = store.getState().boards[0]!.columns[0]!.cards[0]!.id;
    store.getState().updateCard(board.id, cardId, {
      recurrence: recurrenceFor('weekly', '2099-01-05'),
    });

    store.getState().moveCard(board.id, cardId, done!.id, 0);

    const state = store.getState().boards[0]!;
    const back = state.columns[0]!.cards;
    expect(back).toHaveLength(1);
    expect(back[0]!.dueDate).toBe('2099-01-12');
    expect(findCard(state, cardId)?.card.recurrence).toBeNull();
    await new Promise((r) => setTimeout(r, 10));
    expect((await repo.get(board.id))!.columns[0]!.cards[0]!.id).toBe(back[0]!.id);
  });
});

describe('AI assistant edits (story 46)', () => {
  it('marks the fields filled in with AI apart from the person’s own edits', async () => {
    const { store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'B', profile: 'simple', columnTitles: ['A', 'B'] });
    store.getState().addCard(board.id, board.columns[0]!.id, 'Tarea');
    const cardId = store.getState().boards[0]!.columns[0]!.cards[0]!.id;

    store
      .getState()
      .updateCard(
        board.id,
        cardId,
        { title: 'Tarea clara', checklist: [{ id: 'x', text: 'Hacerlo', done: false }] },
        ['checklist'],
      );

    const activity = findCard(store.getState().boards[0]!, cardId)!.card.activity;
    expect(activity.at(-2)).toMatchObject({ kind: 'edited', fields: ['title'], ai: false });
    expect(activity.at(-1)).toMatchObject({ kind: 'edited', fields: ['checklist'], ai: true });
  });
});

describe('board changes described in words (story 48)', () => {
  it('applies them as one change, saved, and reverts it', async () => {
    const { repo, store } = setup();
    const board = await store
      .getState()
      .createBoard({ name: 'S', profile: 'technical', columnTitles: ['To do', 'Doing', 'Done'] });
    const undo = store
      .getState()
      .editBoard(board.id, [{ type: 'addColumn', id: 'blocked', title: 'Bloqueado', index: 2 }]);
    const titles = () => store.getState().boards[0]!.columns.map((c) => c.title);
    expect(titles()).toEqual(['To do', 'Doing', 'Bloqueado', 'Done']);
    await new Promise((r) => setTimeout(r, 10));
    expect((await repo.get(board.id))!.columns).toHaveLength(4);

    expect(store.getState().editBoard(board.id, undo!)).not.toBeNull();
    expect(titles()).toEqual(['To do', 'Doing', 'Done']);
    // Nothing left to change: no step to revert.
    expect(store.getState().editBoard(board.id, undo!)).toBeNull();
  });
});
