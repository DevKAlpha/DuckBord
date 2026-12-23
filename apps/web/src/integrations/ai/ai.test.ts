import { describe, expect, it } from 'vitest';
import { createCard } from '@devbord/shared';
import { localProvider, subjectOf, subtasks, summarize } from './localProvider';
import { boardFromPlan } from './plan';

describe('local AI test provider (story 46)', () => {
  it('Gherkin: the goal "sprint de una app de reservas" gives columns and stories to review', async () => {
    const plan = await localProvider.planBoard({
      locale: 'es',
      goal: 'sprint de una app de reservas',
      profile: 'technical',
    });
    expect(plan.name).toBe('Sprint de una app de reservas');
    expect(plan.columns).toEqual(['Backlog', 'Por hacer', 'En curso', 'En revisión', 'Hecho']);
    expect(plan.cards).toHaveLength(6);
    expect(plan.cards[0]!.title).toBe('Definir el alcance de una app de reservas');
    expect(plan.cards.every((c) => c.column < plan.columns.length)).toBe(true);
  });

  it('takes the subject out of the goal', () => {
    expect(subjectOf('sprint de una app de reservas')).toBe('una app de reservas');
    expect(subjectOf('Sprint for a booking app.')).toBe('a booking app');
    expect(subjectOf('예약 앱 스프린트')).toBe('예약 앱');
    expect(subjectOf('Mudanza')).toBe('Mudanza');
  });

  it('summarizes with the first sentences, without Markdown', () => {
    const card = createCard('X', {
      description:
        '### Necesidad\n**Como** cliente quiero pagar. Rápido y seguro. Tercera frase muy larga '.concat(
          'que ya no cabe '.repeat(20),
        ),
    });
    expect(summarize(card)).toBe('Necesidad Como cliente quiero pagar. Rápido y seguro.');
    expect(summarize(createCard('Vacía'))).toBeNull();
  });

  it('proposes subtasks from bullets, else Gherkin steps, never repeating one', () => {
    const bullets = createCard('X', {
      description: 'Pasos:\n- Diseñar la pantalla\n- **Probar** en el móvil',
      checklist: [{ id: 'a', text: 'diseñar la pantalla', done: false }],
    });
    expect(subtasks(bullets)).toEqual(['Probar en el móvil']);
    const gherkin = createCard('X', {
      description: '```gherkin\nDado un tablero\nCuando pido la columna\nEntonces aparece\n```',
    });
    expect(subtasks(gherkin)).toEqual([
      'Comprobar: Dado un tablero',
      'Comprobar: Cuando pido la columna',
      'Comprobar: Entonces aparece',
    ]);
    expect(subtasks(createCard('Nada'))).toHaveLength(4);
  });

  it('marks the cards of a reviewed plan as created with AI', async () => {
    const plan = await localProvider.planBoard({
      locale: 'es',
      goal: 'Mudanza',
      profile: 'simple',
    });
    const board = boardFromPlan(plan, { name: 'Casa nueva' });
    const cards = board.columns.flatMap((c) => c.cards);
    expect(board.name).toBe('Casa nueva');
    expect(cards).toHaveLength(5);
    expect(cards.every((c) => c.activity[0]?.ai && c.activity[0].kind === 'created')).toBe(true);
  });
});
