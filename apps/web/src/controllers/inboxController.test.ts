import { beforeEach, describe, expect, it } from 'vitest';
import { createBoard, createCard, addCard } from '@devbord/shared';
import { useBoardController } from './boardController';
import { IDEA_MAX, INBOX_SIZE, addIdea, removeIdea, useInbox } from './inboxController';

describe('inbox (story 44)', () => {
  beforeEach(() => {
    localStorage.clear();
    useInbox.setState({ ideas: [], open: false, boardId: null, hosted: false });
  });

  it('adds trimmed ideas first, skips empty ones and stops when full', () => {
    let ideas = addIdea([], '  Proveedor de sillas  ');
    ideas = addIdea(ideas, 'Catering');
    expect(ideas.map((i) => i.text)).toEqual(['Catering', 'Proveedor de sillas']);
    expect(addIdea(ideas, '   ')).toBe(ideas);
    expect(addIdea([], 'x'.repeat(IDEA_MAX + 50))[0]!.text).toHaveLength(IDEA_MAX);
    const full = Array.from({ length: INBOX_SIZE }, (_, i) => ({
      id: `${i}`,
      text: 'i',
      createdAt: '',
    }));
    expect(addIdea(full, 'una más')).toBe(full);
    expect(removeIdea(ideas, ideas[0]!.id).map((i) => i.text)).toEqual(['Proveedor de sillas']);
  });

  it('keeps ideas on this device only', () => {
    useInbox.getState().add('Idea privada');
    expect(JSON.parse(localStorage.getItem('devbord:inbox')!)[0].text).toBe('Idea privada');
  });

  it('Gherkin: an idea dropped on "Proveedores" becomes a card of that column', async () => {
    let board = createBoard({
      name: 'Offsite',
      profile: 'simple',
      columnTitles: ['Ideas', 'Proveedores'],
    });
    board = addCard(board, board.columns[1]!.id, createCard('Sala'));
    await useBoardController.getState().addBoard(board);
    useInbox.getState().add('Catering');
    const idea = useInbox.getState().ideas[0]!;

    // Dropped on the "Sala" card: it lands before it.
    useInbox.getState().send(idea.id, board.id, board.columns[1]!.id, 0);
    const column = useBoardController.getState().boards.find((b) => b.id === board.id)!.columns[1]!;
    expect(column.cards.map((c) => c.title)).toEqual(['Catering', 'Sala']);
    expect(useInbox.getState().ideas).toEqual([]);
  });

  it('keeps the idea when the board does not take it', async () => {
    const board = {
      ...createBoard({ name: 'Viejo', profile: 'simple', columnTitles: ['A'] }),
      archivedAt: new Date().toISOString(),
    };
    await useBoardController.getState().addBoard(board);
    useInbox.getState().add('No se pierde');
    useInbox.getState().send(useInbox.getState().ideas[0]!.id, board.id, board.columns[0]!.id);
    expect(useInbox.getState().ideas).toHaveLength(1);
  });
});
