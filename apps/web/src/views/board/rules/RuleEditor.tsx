/**
 * Editor of one automation (story 36): "Cuando…" (a trigger and its data) and
 * "Entonces…" (up to RULE_ACTIONS_SIZE actions, run in order). The draft is
 * checked with the shared schema, so only valid rules reach the board.
 */
import { useId, useState } from 'react';
import {
  PrioritySchema,
  RULE_ACTIONS_SIZE,
  RuleSchema,
  createRule,
  type Board,
  type Rule,
  type RuleAction,
  type RuleTrigger,
} from '@devbord/shared';
import { Button, Field, IconButton, Input, PixelIcon, Select } from '../../../design';
import { useT } from '../../../i18n';
import { PRIORITY_META } from '../cardMeta';
import { hourText, weekdayName } from './describeRule';

type TriggerType = RuleTrigger['type'];
type ActionType = RuleAction['type'];

const TRIGGERS: TriggerType[] = ['entered', 'created', 'checklistDone', 'button', 'schedule'];
/** Monday first: the order most people plan a week in. */
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const HOURS = Array.from({ length: 24 }, (_, h) => h);

/** A trigger of the given type, filled with sensible picks from the board. */
function defaultTrigger(type: TriggerType, board: Board): RuleTrigger {
  const columnId = board.columns[0]?.id ?? '';
  switch (type) {
    case 'created':
    case 'entered':
      return { type, columnId };
    case 'checklistDone':
      return { type };
    case 'button':
      return { type, name: '' };
    case 'schedule':
      return { type, every: 'day', weekday: 1, hour: 9, columnId };
  }
}

function defaultAction(type: ActionType, board: Board): RuleAction {
  switch (type) {
    case 'addLabel':
    case 'removeLabel':
      // No labels yet: the empty id keeps the rule from saving until there is one.
      return { type, labelId: board.labels[0]?.id ?? '' };
    case 'moveTo':
      return { type, columnId: board.columns.at(-1)?.id ?? '', place: 'bottom' };
    case 'setDue':
      return { type, days: 1 };
    case 'setPriority':
      return { type, priority: 'high' };
    case 'clearDue':
    case 'checkAll':
    case 'uncheckAll':
      return { type };
  }
}

export interface RuleEditorProps {
  board: Board;
  /** The rule being edited; without it, a new one. */
  rule?: Rule;
  /** A new rule's trigger (from a column's menu). */
  start?: RuleTrigger | null;
  onSave: (rule: Rule) => void;
  onCancel: () => void;
}

export function RuleEditor({ board, rule, start, onSave, onCancel }: RuleEditorProps) {
  const t = useT();
  const id = useId();
  const [trigger, setTrigger] = useState<RuleTrigger>(
    rule?.trigger ?? start ?? defaultTrigger('entered', board),
  );
  const [actions, setActions] = useState<RuleAction[]>(
    rule?.actions ?? [defaultAction(board.labels.length ? 'addLabel' : 'moveTo', board)],
  );
  // Priority only exists on technical boards.
  const actionTypes: ActionType[] = [
    'addLabel',
    'removeLabel',
    'moveTo',
    'setDue',
    'clearDue',
    ...(board.profile === 'technical' ? (['setPriority'] as const) : []),
    'checkAll',
    'uncheckAll',
  ];

  const draft = rule ? { ...rule, trigger, actions } : createRule(trigger, actions);
  const valid = RuleSchema.safeParse(draft).success;
  const setAction = (i: number, action: RuleAction) =>
    setActions((list) => list.map((a, j) => (j === i ? action : a)));

  const columnSelect = (value: string, onChange: (columnId: string) => void, key: string) => (
    <Field label={t('rules.field.column')} htmlFor={`${id}-${key}`}>
      <Select id={`${id}-${key}`} value={value} onChange={(e) => onChange(e.target.value)}>
        {board.columns.map((c) => (
          <option key={c.id} value={c.id}>
            {c.title}
          </option>
        ))}
      </Select>
    </Field>
  );

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave(RuleSchema.parse(draft));
      }}
    >
      <fieldset className="flex flex-col gap-3 rounded-lg border border-line-soft bg-card p-3">
        <legend className="px-1 font-pixel text-sm">{t('rules.when')}</legend>
        <Select
          aria-label={t('rules.when')}
          value={trigger.type}
          onChange={(e) => setTrigger(defaultTrigger(e.target.value as TriggerType, board))}
        >
          {TRIGGERS.map((type) => (
            <option key={type} value={type}>
              {t(`rules.trigger.${type}`)}
            </option>
          ))}
        </Select>
        {(trigger.type === 'created' || trigger.type === 'entered') &&
          columnSelect(trigger.columnId, (columnId) => setTrigger({ ...trigger, columnId }), 'tc')}
        {trigger.type === 'button' && (
          <Field label={t('rules.field.name')} htmlFor={`${id}-name`}>
            <Input
              id={`${id}-name`}
              value={trigger.name}
              maxLength={30}
              spellCheck={false}
              onChange={(e) => setTrigger({ ...trigger, name: e.target.value })}
            />
          </Field>
        )}
        {trigger.type === 'schedule' && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('rules.field.every')} htmlFor={`${id}-every`}>
                <Select
                  id={`${id}-every`}
                  value={trigger.every}
                  onChange={(e) =>
                    setTrigger({ ...trigger, every: e.target.value as 'day' | 'week' })
                  }
                >
                  <option value="day">{t('rules.every.day')}</option>
                  <option value="week">{t('rules.every.week')}</option>
                </Select>
              </Field>
              <Field label={t('rules.field.hour')} htmlFor={`${id}-hour`}>
                <Select
                  id={`${id}-hour`}
                  value={trigger.hour}
                  onChange={(e) => setTrigger({ ...trigger, hour: Number(e.target.value) })}
                >
                  {HOURS.map((h) => (
                    <option key={h} value={h}>
                      {hourText(h)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {trigger.every === 'week' && (
              <Field label={t('rules.field.weekday')} htmlFor={`${id}-day`}>
                <Select
                  id={`${id}-day`}
                  value={trigger.weekday}
                  onChange={(e) => setTrigger({ ...trigger, weekday: Number(e.target.value) })}
                >
                  {WEEKDAYS.map((d) => (
                    <option key={d} value={d}>
                      {weekdayName(d, t.locale)}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {columnSelect(
              trigger.columnId,
              (columnId) => setTrigger({ ...trigger, columnId }),
              'sc',
            )}
            <p className="text-xs text-muted">{t('rules.schedulesNote')}</p>
          </>
        )}
      </fieldset>

      <fieldset className="flex flex-col gap-3 rounded-lg border border-line-soft bg-card p-3">
        <legend className="px-1 font-pixel text-sm">{t('rules.then')}</legend>
        {actions.map((action, i) => (
          <div key={i} className="flex items-end gap-2">
            <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
              <Select
                aria-label={t('rules.field.action')}
                className={
                  'labelId' in action ||
                  'columnId' in action ||
                  'days' in action ||
                  'priority' in action
                    ? ''
                    : 'col-span-2'
                }
                value={action.type}
                onChange={(e) => setAction(i, defaultAction(e.target.value as ActionType, board))}
              >
                {actionTypes.map((type) => (
                  <option key={type} value={type}>
                    {t(`rules.action.${type}`)}
                  </option>
                ))}
              </Select>
              {'labelId' in action && (
                <Select
                  aria-label={t('rules.field.label')}
                  value={action.labelId}
                  onChange={(e) => setAction(i, { ...action, labelId: e.target.value })}
                >
                  {board.labels.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              )}
              {action.type === 'moveTo' && (
                <div className="flex gap-2">
                  <Select
                    aria-label={t('rules.field.column')}
                    value={action.columnId}
                    onChange={(e) => setAction(i, { ...action, columnId: e.target.value })}
                  >
                    {board.columns.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </Select>
                  <Select
                    aria-label={t('rules.field.place')}
                    className="w-auto!"
                    value={action.place}
                    onChange={(e) =>
                      setAction(i, { ...action, place: e.target.value as 'top' | 'bottom' })
                    }
                  >
                    <option value="bottom">{t('rules.place.bottom')}</option>
                    <option value="top">{t('rules.place.top')}</option>
                  </Select>
                </div>
              )}
              {action.type === 'setDue' && (
                <Input
                  type="number"
                  min={0}
                  max={365}
                  aria-label={t('rules.field.days')}
                  title={t('rules.field.days')}
                  value={action.days}
                  onChange={(e) =>
                    setAction(i, {
                      ...action,
                      days: Math.max(0, Math.min(365, Math.trunc(Number(e.target.value) || 0))),
                    })
                  }
                />
              )}
              {action.type === 'setPriority' && (
                <Select
                  aria-label={t('cardDetail.priority')}
                  value={action.priority ?? ''}
                  onChange={(e) =>
                    setAction(i, {
                      ...action,
                      priority: e.target.value ? PrioritySchema.parse(e.target.value) : null,
                    })
                  }
                >
                  {PrioritySchema.options.map((p) => (
                    <option key={p} value={p}>
                      {t(PRIORITY_META[p].label)}
                    </option>
                  ))}
                  <option value="">{t('cardDetail.noPriority')}</option>
                </Select>
              )}
            </div>
            {actions.length > 1 && (
              <IconButton
                icon="close"
                label={t('rules.removeAction')}
                onClick={() => setActions((list) => list.filter((_, j) => j !== i))}
              />
            )}
          </div>
        ))}
        {actions.length < RULE_ACTIONS_SIZE && (
          <Button
            size="sm"
            variant="ghost"
            className="self-start"
            onClick={() => setActions((list) => [...list, defaultAction('moveTo', board)])}
          >
            <PixelIcon name="plus" />
            {t('rules.addAction')}
          </Button>
        )}
      </fieldset>

      {!valid && <p className="text-sm text-muted">{t('rules.invalid')}</p>}
      <footer className="flex justify-end gap-2">
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
        <Button type="submit" variant="primary" disabled={!valid}>
          {t('rules.save')}
        </Button>
      </footer>
    </form>
  );
}
