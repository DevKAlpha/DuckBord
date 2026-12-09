import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PROFILE_FEATURES, createCard, type ChecklistItem } from '@devbord/shared';
import { CardChecklist } from './CardChecklist';
import { CardFace } from './CardView';

/** The modal keeps the checklist in its draft; this stands in for it. */
function Draft() {
  const [items, setItems] = useState<ChecklistItem[]>([]);
  return <CardChecklist items={items} onChange={setItems} />;
}

describe('CardChecklist', () => {
  it('adds subtasks in a row, ticks them and hides the checked ones', async () => {
    render(<Draft />);
    const field = screen.getByRole('textbox', { name: 'Añadir una subtarea…' });
    for (const text of ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco']) {
      await userEvent.type(field, `${text}{Enter}`);
    }
    // Enter keeps the focus in the field, ready for the next one.
    expect(field).toHaveFocus();
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);

    for (const name of ['Uno', 'Dos', 'Tres']) {
      await userEvent.click(screen.getByRole('checkbox', { name }));
    }
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '60');
    expect(screen.getByText('3/5 · 60%')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Ocultar marcadas' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Mostrar marcadas (3)' }));
    expect(screen.getAllByRole('checkbox')).toHaveLength(5);
  });
});

describe('card face', () => {
  it('shows the checklist progress: 3/5 and the bar at 60%', () => {
    const checklist = ['a', 'b', 'c', 'd', 'e'].map((text, i) => ({ id: text, text, done: i < 3 }));
    render(
      <CardFace
        card={createCard('Historia', { checklist })}
        labels={[]}
        features={PROFILE_FEATURES.simple}
      />,
    );
    expect(screen.getByText('3/5')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: '3 de 5 subtareas hechas' })).toHaveAttribute(
      'aria-valuenow',
      '60',
    );
  });
});
