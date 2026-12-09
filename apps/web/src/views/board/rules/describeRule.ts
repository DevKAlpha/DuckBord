/**
 * An automation in words (story 36): "Cuando una tarjeta llega a Bloqueado"
 * and "añadir etiqueta bug". Used by the rules list and the card activity.
 * Pure: the translator comes in, so it is tested without React.
 */
import type { Board, Rule, RuleAction, RuleTrigger } from '@devbord/shared';
import type { Translator } from '../../../i18n';
import { PRIORITY_META } from '../cardMeta';

/** "09:00". Rules run at whole hours. */
export const hourText = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** Weekday name in the person's language (0 = Sunday). 6 Dec 2026 was a Sunday. */
export const weekdayName = (day: number, locale: string) =>
  new Intl.DateTimeFormat(locale, { weekday: 'long' }).format(new Date(2026, 11, 6 + day));

export function describeTrigger(trigger: RuleTrigger, board: Board, t: Translator): string {
  const column = (id: string) =>
    board.columns.find((c) => c.id === id)?.title ?? t('rules.say.missing');
  switch (trigger.type) {
    case 'created':
      return t('rules.say.created', { column: column(trigger.columnId) });
    case 'entered':
      return t('rules.say.entered', { column: column(trigger.columnId) });
    case 'checklistDone':
      return t('rules.say.checklistDone');
    case 'button':
      return t('rules.say.button', { name: trigger.name });
    case 'schedule':
      return trigger.every === 'day'
        ? t('rules.say.daily', { hour: hourText(trigger.hour), column: column(trigger.columnId) })
        : t('rules.say.weekly', {
            day: weekdayName(trigger.weekday, t.locale),
            hour: hourText(trigger.hour),
            column: column(trigger.columnId),
          });
  }
}

export function describeAction(action: RuleAction, board: Board, t: Translator): string {
  const column = (id: string) =>
    board.columns.find((c) => c.id === id)?.title ?? t('rules.say.missing');
  const label = (id: string) =>
    board.labels.find((l) => l.id === id)?.name ?? t('rules.say.missing');
  switch (action.type) {
    case 'addLabel':
      return t('rules.say.addLabel', { label: label(action.labelId) });
    case 'removeLabel':
      return t('rules.say.removeLabel', { label: label(action.labelId) });
    case 'moveTo':
      return t(action.place === 'top' ? 'rules.say.moveToTop' : 'rules.say.moveTo', {
        column: column(action.columnId),
      });
    case 'setDue':
      return action.days === 0 ? t('rules.say.setDueToday') : t.n('rules.say.setDue', action.days);
    case 'clearDue':
      return t('rules.say.clearDue');
    case 'setPriority':
      return action.priority
        ? t('rules.say.setPriority', {
            priority: t(PRIORITY_META[action.priority].label).toLocaleLowerCase(t.locale),
          })
        : t('rules.say.clearPriority');
    case 'checkAll':
      return t('rules.say.checkAll');
    case 'uncheckAll':
      return t('rules.say.uncheckAll');
  }
}

/** The rule as a sentence in two parts: when, and what it does ("a, b y c"). */
export function describeRule(rule: Rule, board: Board, t: Translator) {
  return {
    when: describeTrigger(rule.trigger, board, t),
    then: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(
      rule.actions.map((a) => describeAction(a, board, t)),
    ),
  };
}

/** The card buttons of a board (enabled rules with a button trigger). None on linked boards. */
export const cardButtons = (board: Board): Rule[] =>
  board.github ? [] : board.rules.filter((r) => r.enabled && r.trigger.type === 'button');
