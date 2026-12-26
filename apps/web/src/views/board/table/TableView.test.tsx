import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { useBoardController } from '../../../controllers/boardController';
import { TableView } from './TableView';

const board = () => useBoardController.getState().boards[0]!;
/** The card names, in row order. */
const titles = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[0]!.textContent);

describe('TableView', () => {
  beforeEach(async () => {
    useBoardController.setState({ boards: [] });
    const { id, columns } = await useBoardController
      .getState()
      .createBoard({ name: 'Demo', profile: 'technical', columnTitles: ['To do', 'Done'] });
    const { addCard, updateCard } = useBoardController.getState();
    for (const [title, priority] of [
      ['Baja', 'low'],
      ['Alta', 'high'],
      ['Sin prioridad', null],
      ['Media', 'medium'],
    ] as const) {
      addCard(id, columns[0]!.id, title);
      const card = board().columns[0]!.cards.at(-1)!;
      updateCard(id, card.id, { priority });
    }
  });

  // Gherkin of story 33: sorting by priority puts the high ones first.
  it('sorts by priority with high first', async () => {
    const { rerender } = render(<TableView board={board()} />);
    expect(titles()[0]).toContain('Baja');
    await userEvent.click(screen.getByRole('button', { name: 'Prioridad' }));
    rerender(<TableView board={board()} />);
    expect(titles().map((t) => t?.replace(/^#\d+/, '').trim())).toEqual([
      'Alta',
      'Media',
      'Baja',
      'Sin prioridad',
    ]);
    expect(screen.getByRole('columnheader', { name: /Prioridad/ })).toHaveAttribute(
      'aria-sort',
      'ascending',
    );
  });

  it('edits a cell in place', async () => {
    const { rerender } = render(<TableView board={board()} />);
    const [select] = screen.getAllByRole('combobox', { name: /^Prioridad · Sin prioridad/ });
    // The options are built on first use (story 11).
    expect(select!.querySelectorAll('option')).toHaveLength(1);
    await userEvent.click(select!);
    await userEvent.selectOptions(select!, 'high');
    rerender(<TableView board={board()} />);
    const card = board().columns[0]!.cards.find((c) => c.title === 'Sin prioridad');
    expect(card?.priority).toBe('high');
  });
});
