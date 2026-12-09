/**
 * No-code automations (story 36): the rules of a board, run on its cards.
 *
 * Pure, like board-ops. Rules react to what people do (a card created or
 * moved, a checklist completed, a button, a time of day), never to what other
 * rules do: an action that moves a card does not fire the rules of the column
 * it lands in. No chains, no loops, always the same result.
 *
 * Every action is idempotent, so a scheduled rule that two team members run
 * at once (each in their own browser) ends in the same board.
 */
import { findCard, moveCard, newId, recordActivity, recordMoves, updateCard } from './board-ops';
import {
  RULES_SIZE,
  type Actor,
  type Board,
  type Card,
  type CardPatch,
  type Rule,
  type RuleAction,
  type RuleTrigger,
} from './schemas';

/** Today (or `date`) as a local YYYY-MM-DD day, like Card.dueDate. */
export function localDay(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The YYYY-MM-DD day `n` days after `day`. */
const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

// ─── Editing the rules ──────────────────────────────────────────────────────

/** A new rule, enabled, from its trigger and actions. */
export function createRule(trigger: RuleTrigger, actions: RuleAction[]): Rule {
  return {
    id: newId(),
    enabled: true,
    trigger,
    actions,
    lastRunAt: null,
    createdAt: new Date().toISOString(),
  };
}

/** Adds a rule, or replaces the one with its id. Past RULES_SIZE nothing is added. */
export function saveRule(board: Board, rule: Rule): Board {
  const exists = board.rules.some((r) => r.id === rule.id);
  if (!exists && board.rules.length >= RULES_SIZE) return board;
  const rules = exists
    ? board.rules.map((r) => (r.id === rule.id ? rule : r))
    : [...board.rules, rule];
  return { ...board, rules, updatedAt: new Date().toISOString() };
}

export function removeRule(board: Board, ruleId: string): Board {
  if (!board.rules.some((r) => r.id === ruleId)) return board;
  return {
    ...board,
    rules: board.rules.filter((r) => r.id !== ruleId),
    updatedAt: new Date().toISOString(),
  };
}

/** Turns a rule on or off without losing it. */
export function setRuleEnabled(board: Board, ruleId: string, enabled: boolean): Board {
  const rule = board.rules.find((r) => r.id === ruleId);
  if (!rule || rule.enabled === enabled) return board;
  return saveRule(board, { ...rule, enabled });
}

/** The rule points at a column or label that no longer exists (it is skipped there). */
export function ruleIsBroken(rule: Rule, board: Board): boolean {
  const column = (id: string) => board.columns.some((c) => c.id === id);
  const label = (id: string) => board.labels.some((l) => l.id === id);
  const t = rule.trigger;
  if ('columnId' in t && !column(t.columnId)) return true;
  return rule.actions.some(
    (a) => ('columnId' in a && !column(a.columnId)) || ('labelId' in a && !label(a.labelId)),
  );
}

// ─── Running them ───────────────────────────────────────────────────────────

/**
 * Runs `actions` on a card, in order, and notes in its activity that the
 * automation `ruleId` did it. Actions whose column or label is gone, or that
 * would change nothing, are skipped. `today` is the local YYYY-MM-DD day.
 */
export function runActions(
  board: Board,
  cardId: string,
  actions: readonly RuleAction[],
  today: string,
  by: Actor,
  ruleId: string,
): Board {
  let b = board;
  const fields = new Set<string>();
  const patch = (card: Card, p: CardPatch, field: keyof Card) => {
    b = updateCard(b, card.id, p);
    fields.add(field);
  };

  for (const action of actions) {
    const found = findCard(b, cardId);
    if (!found) break;
    const { card, column } = found;
    switch (action.type) {
      case 'addLabel':
        if (
          b.labels.some((l) => l.id === action.labelId) &&
          !card.labelIds.includes(action.labelId)
        )
          patch(card, { labelIds: [...card.labelIds, action.labelId] }, 'labelIds');
        break;
      case 'removeLabel':
        if (card.labelIds.includes(action.labelId))
          patch(
            card,
            { labelIds: card.labelIds.filter((id) => id !== action.labelId) },
            'labelIds',
          );
        break;
      case 'moveTo': {
        const to = b.columns.find((c) => c.id === action.columnId);
        if (!to || to.id === column.id) break;
        const before = b;
        b = moveCard(b, cardId, to.id, action.place === 'top' ? 0 : to.cards.length);
        b = recordMoves(before, b, by, ruleId);
        break;
      }
      case 'setDue': {
        const dueDate = plusDays(today, action.days);
        if (card.dueDate === dueDate) break;
        // A start after the new due date would make no sense: it goes.
        const startDate = card.startDate && card.startDate > dueDate ? null : card.startDate;
        patch(card, { dueDate, startDate }, 'dueDate');
        break;
      }
      case 'clearDue':
        if (card.dueDate) patch(card, { dueDate: null }, 'dueDate');
        break;
      case 'setPriority':
        if (card.priority !== action.priority)
          patch(card, { priority: action.priority }, 'priority');
        break;
      case 'checkAll':
      case 'uncheckAll': {
        const done = action.type === 'checkAll';
        if (card.checklist.some((item) => item.done !== done))
          patch(
            card,
            { checklist: card.checklist.map((item) => ({ ...item, done })) },
            'checklist',
          );
        break;
      }
    }
  }

  return fields.size
    ? recordActivity(b, [cardId], { kind: 'edited', by, fields: [...fields], rule: ruleId })
    : b;
}

/** Something a person did to a card that a rule can react to. */
export interface RuleEvent {
  type: 'created' | 'entered' | 'checklistDone';
  cardId: string;
  columnId: string;
}

const complete = (card: Card) =>
  card.checklist.length > 0 && card.checklist.every((item) => item.done);

/** What changed from `before` to `after`: new cards, cards in a new column, checklists completed. */
export function cardEvents(before: Board, after: Board): RuleEvent[] {
  const was = new Map<string, { card: Card; columnId: string }>();
  for (const col of before.columns) {
    for (const card of col.cards) was.set(card.id, { card, columnId: col.id });
  }
  const events: RuleEvent[] = [];
  for (const col of after.columns) {
    for (const card of col.cards) {
      const prev = was.get(card.id);
      if (!prev) {
        events.push({ type: 'created', cardId: card.id, columnId: col.id });
        continue;
      }
      if (prev.columnId !== col.id)
        events.push({ type: 'entered', cardId: card.id, columnId: col.id });
      if (complete(card) && !complete(prev.card))
        events.push({ type: 'checklistDone', cardId: card.id, columnId: col.id });
    }
  }
  return events;
}

/**
 * Runs the board's rules on what changed from `before` to `after` (a person's
 * edit) and returns the board with their effects. Boards linked to GitHub have
 * no automations: GitHub is their source of truth, with its own workflows.
 */
export function applyRules(before: Board, after: Board, today: string, by: Actor): Board {
  if (after.github || !after.rules.some((r) => r.enabled)) return after;
  let b = after;
  for (const event of cardEvents(before, after)) {
    for (const rule of after.rules) {
      const t = rule.trigger;
      const matches =
        rule.enabled &&
        t.type === event.type &&
        (t.type === 'checklistDone' || ('columnId' in t && t.columnId === event.columnId));
      if (matches) b = runActions(b, event.cardId, rule.actions, today, by, rule.id);
    }
  }
  return b;
}

/** Runs a card button (a rule with a `button` trigger) on a card. */
export function runButton(board: Board, cardId: string, ruleId: string, today: string, by: Actor) {
  const rule = board.rules.find((r) => r.id === ruleId && r.trigger.type === 'button');
  if (!rule || !rule.enabled || board.github) return board;
  return runActions(board, cardId, rule.actions, today, by, rule.id);
}

type ScheduleTrigger = Extract<RuleTrigger, { type: 'schedule' }>;

/** The last time the schedule was due, at or before `now` (local time). */
export function lastOccurrence(trigger: ScheduleTrigger, now: Date): Date {
  const at = new Date(now.getFullYear(), now.getMonth(), now.getDate(), trigger.hour);
  if (trigger.every === 'week')
    at.setDate(at.getDate() - ((at.getDay() - trigger.weekday + 7) % 7));
  if (at > now) at.setDate(at.getDate() - (trigger.every === 'week' ? 7 : 1));
  return at;
}

/**
 * Scheduled rules whose time has come since they last ran (or were created).
 * However many times were missed, each runs once.
 */
export function dueSchedules(board: Board, now: Date): Rule[] {
  if (board.github) return [];
  return board.rules.filter((rule) => {
    if (!rule.enabled || rule.trigger.type !== 'schedule') return false;
    const since = Date.parse(rule.lastRunAt ?? rule.createdAt);
    return lastOccurrence(rule.trigger, now).getTime() > since;
  });
}

/** Runs a scheduled rule on the cards its column has now, and notes when it ran. */
export function runSchedule(board: Board, ruleId: string, now: Date, by: Actor): Board {
  const rule = board.rules.find((r) => r.id === ruleId);
  if (!rule || rule.trigger.type !== 'schedule') return board;
  const { columnId } = rule.trigger;
  const ids = board.columns.find((c) => c.id === columnId)?.cards.map((c) => c.id) ?? [];
  let b = board;
  for (const id of ids) b = runActions(b, id, rule.actions, localDay(now), by, rule.id);
  // Noted even when the column is gone, so it does not try again every minute.
  return {
    ...b,
    rules: b.rules.map((r) => (r.id === ruleId ? { ...r, lastRunAt: now.toISOString() } : r)),
  };
}
