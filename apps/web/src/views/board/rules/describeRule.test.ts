import { describe, expect, it } from 'vitest';
import { createBoard, createRule, removeColumn } from '@devbord/shared';
import { t } from '../../../i18n';
import { describeRule } from './describeRule';

const board = createBoard({
  name: 'x',
  profile: 'technical',
  columnTitles: ['To do', 'Bloqueado', 'Done'],
  labels: [{ name: 'bug', color: 'red' }],
});
const [todo, blocked, done] = board.columns;
const bug = board.labels[0]!.id;

describe('describeRule', () => {
  it('says the Gherkin example in words', () => {
    const rule = createRule({ type: 'entered', columnId: blocked!.id }, [
      { type: 'addLabel', labelId: bug },
    ]);
    expect(describeRule(rule, board, t)).toEqual({
      when: 'Cuando una tarjeta llega a Bloqueado',
      then: 'añadir etiqueta bug',
    });
  });

  it('lists several actions and says the schedule', () => {
    const rule = createRule(
      { type: 'schedule', every: 'week', weekday: 1, hour: 9, columnId: done!.id },
      [
        { type: 'setDue', days: 3 },
        { type: 'setPriority', priority: 'high' },
        { type: 'moveTo', columnId: todo!.id, place: 'top' },
      ],
    );
    expect(describeRule(rule, board, t)).toEqual({
      when: 'Cada lunes a las 09:00, en Done',
      then: 'vencimiento en 3 días, prioridad alta y mover arriba de To do',
    });
  });

  it('marks what was deleted', () => {
    const rule = createRule({ type: 'created', columnId: blocked!.id }, [{ type: 'checkAll' }]);
    expect(describeRule(rule, removeColumn(board, blocked!.id), t).when).toBe(
      'Cuando se crea una tarjeta en (borrada)',
    );
  });
});
