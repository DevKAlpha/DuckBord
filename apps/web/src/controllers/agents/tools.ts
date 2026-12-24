/**
 * The tools AI agents have in DuckBord, through the MCP server (DuckBord_MCP).
 *
 * Each one runs the same intents a person's click does (boardController), so
 * automations, mirrors, recurring cards and the team follow. Changes come in
 * lists, applied in order and all or nothing: one that fails leaves the board
 * as it was. Descriptions are in English: agents read them, not people.
 *
 * Every input is checked here, whatever the agent's own program checked.
 */
import { z } from 'zod';
import {
  CARD_LINKS_SIZE,
  CARD_TITLE_MAX,
  CHECKLIST_SIZE,
  BoardModeSchema,
  BoardSchema,
  BoardSkinSchema,
  CardLinkSchema,
  CardPatchSchema,
  CardTypeSchema,
  FieldTypeSchema,
  LabelColorSchema,
  PrioritySchema,
  ProfileSchema,
  RecurrenceSchema,
  RuleActionSchema,
  RuleTriggerSchema,
  STORY_POINTS,
  canMirror,
  createRule,
  fieldValueOk,
  newId,
  recurrenceFor,
  type Board,
  type Card,
  type CardPatch,
  type CustomField,
  type FieldValue,
  type StoryPoints,
} from '@devbord/shared';
import { useLocale } from '../../i18n';
import { buildBoardFromTemplate } from '../../templates';
import { duePatch } from '../../views/board/table/tableRows';
import { actingAs, activeBoards, holdGithub, useBoardController } from '../boardController';
import { cardMatches, EMPTY_FILTER } from '../filterController';
import { useTemplates } from '../templatesController';
import {
  boardOf,
  cardOf,
  columnOf,
  current,
  fieldOf,
  fold,
  labelIds,
  pick,
  ToolError,
  whyReadOnly,
} from './refs';
import { boardLine, boardText, cardLine, cardText, quote, ruleText } from './text';
import { beforePublishing, sentToGithub, SERVICE_TOOLS } from './services';
import {
  board,
  cardRef,
  CHANGES_MAX,
  each,
  listed,
  need,
  settle,
  tool,
  type AgentTool,
  type Result,
} from './tool';
import { remember, undoLast } from './undo';
import { WHITEBOARD_TOOLS } from './whiteboard';

const day = z.iso.date();
const position = z.number().int().min(1).max(10_000).describe('1 is the first. Default: last.');

// ─── Changes of cards ───────────────────────────────────────────────────────

const CardChange = z.strictObject({
  do: z
    .enum([
      'create',
      'update',
      'move',
      'trash',
      'restore',
      'comment',
      'delete_comment',
      'check',
      'copy_from',
      'mirror_to',
      'press_button',
    ])
    .describe(
      'create: title, to (column; the first one without it), plus any field. update: card, plus the fields to change. move: card or cards, to, position. trash / restore: card. comment: card, text. delete_comment: card, comment. check: card, item (its text), done. copy_from: from_board, cards, to, move. mirror_to: card, to_board, to. press_button: card, button (an automation of the board).',
    ),
  card: cardRef.optional().describe('"#12" or the id.'),
  cards: z.array(cardRef).min(1).max(100).optional(),
  to: z.string().max(100).optional().describe('Name of the column.'),
  position: position.optional(),
  title: z.string().trim().min(1).max(CARD_TITLE_MAX).optional(),
  description: z.string().max(10_000).optional().describe('Markdown. Replaces the whole text.'),
  labels: z.array(z.string().max(60)).max(30).optional().describe('Names. Replaces the list.'),
  due: day.nullable().optional(),
  start: day.nullable().optional(),
  reminder: z
    .union([z.literal(0), z.literal(1), z.literal(2), z.literal(7)])
    .nullable()
    .optional()
    .describe('Days before the due date.'),
  repeat: RecurrenceSchema.shape.every.nullable().optional().describe('Needs a due date.'),
  type: CardTypeSchema.optional(),
  priority: PrioritySchema.nullable().optional(),
  points: z
    .number()
    .refine((n) => (STORY_POINTS as readonly number[]).includes(n), 'Use 1, 2, 3, 5, 8 or 13')
    .nullable()
    .optional()
    .describe('Story points: 1, 2, 3, 5, 8 or 13.'),
  sprint: z.string().trim().max(30).nullable().optional(),
  links: z.array(CardLinkSchema).max(CARD_LINKS_SIZE).optional().describe('Replaces the list.'),
  checklist: z
    .array(
      z.strictObject({ text: z.string().trim().min(1).max(300), done: z.boolean().optional() }),
    )
    .max(CHECKLIST_SIZE)
    .optional()
    .describe('Subtasks. Replaces the list.'),
  assignees: z.array(z.string().max(60)).max(10).optional().describe('People of a team board.'),
  fields: z
    .record(z.string(), z.union([z.string().max(300), z.number(), z.boolean(), z.null()]))
    .optional()
    .describe('Custom fields by name; null clears one.'),
  text: z.string().trim().min(1).max(2_000).optional(),
  comment: z.string().max(100).optional().describe('Id shown by card_read.'),
  item: z.string().max(300).optional(),
  done: z.boolean().optional(),
  from_board: z.string().max(200).optional(),
  to_board: z.string().max(200).optional(),
  move: z.boolean().optional().describe('copy_from: also take them out of the other board.'),
  button: z.string().max(60).optional(),
});
type CardChange = z.infer<typeof CardChange>;

const indexOf = (at: number | undefined, length: number) => (at === undefined ? length : at - 1);

/** Custom fields by name, turned into the ids and options the card keeps. */
function fieldValues(b: Board, card: Card, wanted: NonNullable<CardChange['fields']>) {
  const values: Record<string, FieldValue> = { ...card.fieldValues };
  for (const [name, raw] of Object.entries(wanted)) {
    const field = fieldOf(b, name);
    if (raw === null) {
      delete values[field.id];
      continue;
    }
    const value =
      field.type === 'list' ? pick(field.options, String(raw), (o) => o.name, 'option').id : raw;
    if (!fieldValueOk(field, value))
      throw new ToolError(`"${field.name}" is a ${field.type} field: ${String(raw)} does not fit.`);
    values[field.id] = value;
  }
  return values;
}

/** The patch of a card for the fields present in `c`, with the rules of the card's form. */
function patchOf(b: Board, card: Card, c: CardChange): CardPatch {
  const patch: CardPatch = {};
  if (c.title !== undefined) patch.title = c.title;
  if (c.description !== undefined) patch.description = c.description;
  if (c.labels) patch.labelIds = [...new Set(labelIds(b, c.labels))];
  if (c.due !== undefined) Object.assign(patch, duePatch(card, c.due));
  if (c.start !== undefined) patch.startDate = c.start;
  if (c.reminder !== undefined) patch.reminder = c.reminder;
  if (c.type) patch.type = c.type;
  if (c.priority !== undefined) patch.priority = c.priority;
  if (c.points !== undefined) patch.storyPoints = c.points as StoryPoints | null;
  if (c.sprint !== undefined) patch.sprint = c.sprint || null;
  if (c.links) patch.links = c.links;
  if (c.checklist)
    patch.checklist = c.checklist.map((i) => ({
      // The same subtask keeps its id, so a teammate checking it at once is not lost.
      id: card.checklist.find((old) => old.text === i.text)?.id ?? newId(),
      text: i.text,
      done: i.done ?? card.checklist.find((old) => old.text === i.text)?.done ?? false,
    }));
  if (c.assignees) {
    if (b.mode !== 'team') throw new ToolError('Only the cards of a team board have people.');
    patch.assignees = c.assignees.map((n) => pick(b.members, n, (m) => m.name, 'person').id);
  }
  if (c.fields) patch.fieldValues = fieldValues(b, card, c.fields);

  const due = patch.dueDate !== undefined ? patch.dueDate : card.dueDate;
  const start = patch.startDate !== undefined ? patch.startDate : card.startDate;
  if (start && due && start > due) throw new ToolError('The card would start after its due date.');
  if (c.repeat !== undefined) {
    if (c.repeat && !due) throw new ToolError('A card needs a due date to repeat.');
    patch.recurrence = c.repeat && due ? recurrenceFor(c.repeat, due) : null;
  }
  if (c.reminder != null && !due) throw new ToolError('A card needs a due date for a reminder.');
  const checked = CardPatchSchema.safeParse(patch);
  if (!checked.success) throw new ToolError(z.prettifyError(checked.error));
  // Not `checked.data`: the schema fills in what is missing with its defaults,
  // and the card would lose its number, labels and comments.
  return patch;
}

/** The fields of a change that belong to the card itself. */
const FIELDS = [
  'description',
  'labels',
  'due',
  'start',
  'reminder',
  'repeat',
  'type',
  'priority',
  'points',
  'sprint',
  'links',
  'checklist',
  'assignees',
  'fields',
] as const satisfies readonly (keyof CardChange)[];

const idsIn = (b: Board) => new Set(b.columns.flatMap((c) => c.cards.map((k) => k.id)));

/** Does one change; returns what to tell the agent. */
function changeCard(boardId: string, c: CardChange): string {
  const act = useBoardController.getState();
  const b = current(boardId);
  const name = (id: string) => {
    const { card } = cardOf(current(boardId), id);
    return `#${card.number ?? card.id} ${card.title}`;
  };
  switch (c.do) {
    case 'create': {
      const column = c.to === undefined ? b.columns[0] : columnOf(b, c.to);
      if (!column) throw new ToolError('The board has no columns.');
      const before = idsIn(b);
      act.addCard(boardId, column.id, need(c, 'title'), {
        index: indexOf(c.position, column.cards.length),
      });
      const id = [...idsIn(current(boardId))].find((x) => !before.has(x));
      if (!id) throw new ToolError('The card was not created.');
      if (FIELDS.some((f) => c[f] !== undefined)) {
        const now = current(boardId);
        act.updateCard(boardId, id, patchOf(now, cardOf(now, id).card, { ...c, title: undefined }));
      }
      return `created ${name(id)}`;
    }
    case 'update': {
      const { card } = cardOf(b, need(c, 'card'));
      if (c.title === undefined && !FIELDS.some((f) => c[f] !== undefined))
        throw new ToolError('"update" needs at least one field to change.');
      act.updateCard(boardId, card.id, patchOf(b, card, c));
      return `updated ${name(card.id)}`;
    }
    case 'move': {
      const column = columnOf(b, need(c, 'to'));
      const ids = (c.cards ?? [need(c, 'card')]).map((ref) => cardOf(b, ref).card.id);
      const index = indexOf(c.position, column.cards.length);
      if (ids.length === 1) act.moveCard(boardId, ids[0]!, column.id, index);
      else act.moveCards(boardId, ids, column.id, index);
      return `moved ${ids.map(name).join(', ')} to ${column.title}`;
    }
    case 'trash': {
      const { card } = cardOf(b, need(c, 'card'));
      act.removeCard(boardId, card.id);
      return `moved #${card.number ?? card.id} ${card.title} to the trash`;
    }
    case 'restore': {
      const ref = String(need(c, 'card'));
      const entry = b.trash.find(
        (e) => e.card.id === ref || `#${e.card.number}` === ref || String(e.card.number) === ref,
      );
      if (!entry) throw new ToolError(`No card ${ref} in the trash.`);
      act.restoreCard(boardId, entry.card.id);
      return `restored ${name(entry.card.id)}`;
    }
    case 'comment': {
      const { card } = cardOf(b, need(c, 'card'));
      act.addComment(boardId, card.id, need(c, 'text'));
      return `commented on ${name(card.id)}`;
    }
    case 'delete_comment': {
      const { card } = cardOf(b, need(c, 'card'));
      const ref = need(c, 'comment');
      const found = card.comments.filter((k) => ref.length >= 8 && k.id.startsWith(ref));
      if (found.length !== 1) throw new ToolError(`No comment ${ref} on that card.`);
      act.removeComment(boardId, card.id, found[0]!.id);
      return `deleted a comment of ${name(card.id)}`;
    }
    case 'check': {
      const { card } = cardOf(b, need(c, 'card'));
      const item = pick(card.checklist, need(c, 'item'), (i) => i.text, 'subtask');
      act.updateCard(boardId, card.id, {
        checklist: card.checklist.map((i) =>
          i.id === item.id ? { ...i, done: c.done ?? true } : i,
        ),
      });
      return `${(c.done ?? true) ? 'checked' : 'unchecked'} "${item.text}" on ${name(card.id)}`;
    }
    case 'copy_from': {
      const source = boardOf(need(c, 'from_board'));
      if (source.id === boardId) throw new ToolError('Use "move" inside the same board.');
      if (c.move) {
        const locked = whyReadOnly(source);
        if (locked) throw new ToolError(`Cards cannot leave "${source.name}": ${locked}.`);
      }
      const ids = (c.cards ?? [need(c, 'card')]).map((ref) => cardOf(source, ref).card.id);
      const column = columnOf(b, need(c, 'to'));
      act.importCards({
        boardId,
        columnId: column.id,
        sourceBoardId: source.id,
        cardIds: ids,
        move: c.move ?? false,
      });
      return `${c.move ? 'brought' : 'copied'} ${ids.length} cards from ${source.name} to ${column.title}`;
    }
    case 'mirror_to': {
      const { card } = cardOf(b, need(c, 'card'));
      const target = boardOf(need(c, 'to_board'));
      if (!canMirror(b) || !canMirror(target) || target.id === boardId)
        throw new ToolError('Mirrors only join two personal boards that are not archived.');
      const column = columnOf(target, need(c, 'to'));
      act.mirrorCard(boardId, card.id, target.id, column.id);
      if (current(target.id) === target) throw new ToolError('That card is already there.');
      return `${name(card.id)} also shows in ${target.name} / ${column.title}`;
    }
    case 'press_button': {
      const { card } = cardOf(b, need(c, 'card'));
      const buttons = b.rules.filter((r) => r.enabled && r.trigger.type === 'button');
      const rule = pick(
        buttons,
        need(c, 'button'),
        (r) => (r.trigger.type === 'button' ? r.trigger.name : ''),
        'button',
      );
      act.runButton(boardId, card.id, rule.id);
      return `pressed "${need(c, 'button')}" on ${name(card.id)}`;
    }
  }
}

// ─── Changes of the board ───────────────────────────────────────────────────

const RuleWhen = z
  .strictObject({
    type: z.enum(['created', 'entered', 'checklistDone', 'button', 'schedule']),
    column: z.string().max(100).optional().describe('created, entered, schedule'),
    name: z.string().trim().max(30).optional().describe('button: its text'),
    every: z.enum(['day', 'week']).optional().describe('schedule'),
    weekday: z.number().int().min(0).max(6).optional().describe('schedule by week; 0 is Sunday'),
    hour: z.number().int().min(0).max(23).optional().describe('schedule'),
  })
  .describe('When it runs.');

const RuleDo = z.strictObject({
  type: z.enum([
    'addLabel',
    'removeLabel',
    'moveTo',
    'setDue',
    'clearDue',
    'setPriority',
    'checkAll',
    'uncheckAll',
  ]),
  label: z.string().max(60).optional(),
  column: z.string().max(100).optional(),
  place: z.enum(['top', 'bottom']).optional(),
  days: z.number().int().min(0).max(365).optional().describe('setDue: days from that day'),
  priority: PrioritySchema.nullable().optional(),
});

const BoardChange = z.strictObject({
  do: z
    .enum([
      'rename',
      'set_profile',
      'set_look',
      'add_column',
      'rename_column',
      'move_column',
      'describe_column',
      'color_column',
      'limit_column',
      'remove_column',
      'save_field',
      'remove_field',
      'save_sprint',
      'remove_sprint',
      'add_automation',
      'remove_automation',
      'switch_automation',
    ])
    .describe(
      'rename: name. set_profile: profile. set_look: look. add_column: name, position. rename_column: column, name. move_column: column, position. describe_column: column, text (null clears it). color_column: column, color. limit_column: column, limit. remove_column: column (empty ones only). save_field: name, type, options, on_card (add "field" to change an existing one). remove_field: field. save_sprint: name, start, end. remove_sprint: name. add_automation: when, then. remove_automation / switch_automation: automation (id shown by board_read), on.',
    ),
  name: z.string().trim().min(1).max(80).optional(),
  profile: ProfileSchema.optional(),
  look: BoardSkinSchema.optional(),
  column: z.string().max(100).optional(),
  position: position.optional(),
  text: z.string().trim().max(140).nullable().optional(),
  color: LabelColorSchema.nullable().optional(),
  limit: z.number().int().min(1).max(99).nullable().optional().describe('Cards at once (WIP).'),
  field: z.string().max(100).optional(),
  type: FieldTypeSchema.optional(),
  options: z.array(z.string().trim().min(1).max(30)).max(20).optional().describe('list fields'),
  on_card: z.boolean().optional(),
  start: day.optional(),
  end: day.optional(),
  when: RuleWhen.optional(),
  then: z.array(RuleDo).min(1).max(5).optional(),
  automation: z.string().max(100).optional(),
  on: z.boolean().optional(),
});
type BoardChange = z.infer<typeof BoardChange>;

/** The automation an agent described with names, with the ids the board uses. */
function ruleFrom(b: Board, c: BoardChange) {
  const when = need(c, 'when');
  const where = { ...when, do: `an automation "${when.type}"` };
  const column = () => columnOf(b, need(where, 'column')).id;
  const trigger = RuleTriggerSchema.safeParse({
    type: when.type,
    ...(['created', 'entered', 'schedule'].includes(when.type) && { columnId: column() }),
    ...(when.type === 'button' && { name: need(where, 'name') }),
    ...(when.type === 'schedule' && {
      every: when.every ?? 'day',
      weekday: when.weekday ?? 1,
      hour: need(where, 'hour'),
    }),
  });
  const actions = z.array(RuleActionSchema).safeParse(
    need(c, 'then').map((a) => {
      const from = { ...a, do: `the action "${a.type}"` };
      switch (a.type) {
        case 'addLabel':
        case 'removeLabel':
          return { type: a.type, labelId: labelIds(b, [need(from, 'label')])[0] };
        case 'moveTo':
          return {
            type: a.type,
            columnId: columnOf(b, need(from, 'column')).id,
            place: a.place ?? 'bottom',
          };
        case 'setDue':
          return { type: a.type, days: need(from, 'days') };
        case 'setPriority':
          return { type: a.type, priority: a.priority ?? null };
        default:
          return { type: a.type };
      }
    }),
  );
  if (!trigger.success) throw new ToolError(z.prettifyError(trigger.error));
  if (!actions.success) throw new ToolError(z.prettifyError(actions.error));
  return createRule(trigger.data, actions.data);
}

function changeBoard(boardId: string, c: BoardChange): string {
  const act = useBoardController.getState();
  const b = current(boardId);
  const column = () => columnOf(b, need(c, 'column'));
  /** A name of at most `max`: columns, fields and sprints allow less than a board. */
  const name = (max: number) => {
    const n = need(c, 'name');
    if (n.length > max) throw new ToolError(`That name is too long: ${max} characters at most.`);
    return n;
  };
  const rule = () => {
    const ref = need(c, 'automation');
    const found = b.rules.filter((r) => ref.length >= 8 && r.id.startsWith(ref));
    if (found.length !== 1) throw new ToolError(`No automation ${ref} on this board.`);
    return found[0]!;
  };
  switch (c.do) {
    case 'rename':
      act.renameBoard(boardId, name(80));
      return `renamed the board to "${c.name}"`;
    case 'set_profile':
      act.setProfile(boardId, need(c, 'profile'));
      return `the board is ${c.profile}`;
    case 'set_look':
      act.setSkin(boardId, need(c, 'look'));
      return `the look is ${c.look}`;
    case 'add_column': {
      const title = name(60);
      const before = b.columns.length;
      act.addColumn(boardId, title);
      const added = current(boardId).columns.at(-1)!;
      if (current(boardId).columns.length === before) throw new ToolError('No column was added.');
      if (c.position !== undefined) act.moveColumn(boardId, added.id, c.position - 1);
      return `added the column ${title}`;
    }
    case 'rename_column': {
      const { id, title } = column();
      act.renameColumn(boardId, id, name(60));
      return `renamed ${title} to ${c.name}`;
    }
    case 'move_column': {
      const { id, title } = column();
      act.moveColumn(boardId, id, need(c, 'position') - 1);
      return `moved the column ${title} to place ${c.position}`;
    }
    case 'describe_column':
      act.setColumnDescription(boardId, column().id, c.text || null);
      return `described ${column().title}`;
    case 'color_column':
      act.setColumnColor(boardId, column().id, c.color ?? null);
      return `colored ${column().title}`;
    case 'limit_column':
      act.setWipLimit(boardId, column().id, c.limit ?? null);
      return `limit of ${column().title}: ${c.limit ?? 'none'}`;
    case 'remove_column': {
      const { id, title, cards } = column();
      if (cards.length)
        throw new ToolError(
          `${title} still has ${cards.length} cards, which would be lost. Move them first.`,
        );
      if (b.columns.length === 1) throw new ToolError('A board keeps at least one column.');
      act.removeColumn(boardId, id);
      return `removed the column ${title}`;
    }
    case 'save_field': {
      const old = c.field === undefined ? undefined : fieldOf(b, c.field);
      const type = c.type ?? old?.type;
      if (!type) throw new ToolError('"save_field" needs "type".');
      const title = c.name === undefined && old ? old.name : name(30);
      const options =
        type !== 'list'
          ? []
          : (c.options ?? old?.options.map((o) => o.name) ?? []).map((n, i) => ({
              // The same option keeps its id, so the cards keep their value.
              id: old?.options.find((o) => fold(o.name) === fold(n))?.id ?? newId(),
              name: n,
              color:
                old?.options.find((o) => fold(o.name) === fold(n))?.color ??
                LabelColorSchema.options[i % LabelColorSchema.options.length]!,
            }));
      if (type === 'list' && !options.length) throw new ToolError('A list field needs "options".');
      const field: CustomField = {
        id: old?.id ?? newId(),
        name: title,
        type,
        options,
        showOnCard: c.on_card ?? old?.showOnCard ?? true,
      };
      act.saveField(boardId, field);
      if (!current(boardId).fields.some((f) => f.id === field.id))
        throw new ToolError('The board has no room for another custom field.');
      return `saved the field ${title}`;
    }
    case 'remove_field': {
      const field = fieldOf(b, need(c, 'field'));
      act.removeField(boardId, field.id);
      return `removed the field ${field.name} and its values`;
    }
    case 'save_sprint': {
      const sprint = { name: name(30), start: need(c, 'start'), end: need(c, 'end') };
      if (sprint.start > sprint.end) throw new ToolError('The sprint would end before it starts.');
      act.saveSprint(boardId, sprint);
      if (current(boardId) === b) throw new ToolError('The sprint was not saved: check its dates.');
      return `saved ${sprint.name}: ${sprint.start} to ${sprint.end}`;
    }
    case 'remove_sprint': {
      const sprint = b.sprints.find((s) => fold(s.name) === fold(need(c, 'name')));
      if (!sprint) throw new ToolError(`No sprint called "${c.name}" has saved dates.`);
      act.removeSprint(boardId, sprint.name);
      return `forgot the dates of ${sprint.name}`;
    }
    case 'add_automation': {
      const added = ruleFrom(b, c);
      act.saveRule(boardId, added);
      const now = current(boardId);
      if (now === b) throw new ToolError('The board has no room for another automation.');
      return `added the automation ${ruleText(now, added)}`;
    }
    case 'remove_automation': {
      const old = rule();
      act.removeRule(boardId, old.id);
      return `removed the automation ${ruleText(b, old)}`;
    }
    case 'switch_automation': {
      const old = rule();
      act.toggleRule(boardId, old.id, need(c, 'on'));
      return `the automation is ${c.on ? 'on' : 'off'}`;
    }
  }
}

// ─── Running changes ────────────────────────────────────────────────────────

/** Applies `changes` in order, all or nothing, and keeps the way back. */
async function change<C extends { do: string }>(
  ref: string | undefined,
  changes: readonly C[],
  agent: string,
  run: (boardId: string, change: C) => string,
): Promise<Result> {
  const target = boardOf(ref);
  const locked = whyReadOnly(target);
  if (locked) throw new ToolError(`"${target.name}" cannot be changed: ${locked}.`);
  if (target.github) return changeOnGithub(target, changes, agent, run);
  const done = attempt(target.id, changes, agent, run);
  if (!done.before.length) return NOTHING;
  await keep(done);
  await remember(target.id, agent, done.lines.join('; ').slice(0, 500), done.before, done.after);
  return `Done on "${target.name}":\n${listed(done.lines)}\nboard_undo takes it back.`;
}

const NOTHING = 'Nothing to do: the board already was like that.';

interface Done {
  lines: string[];
  /** The boards that changed: as they were, and as they are. */
  before: Board[];
  after: Board[];
}

/**
 * Runs the changes. When one fails, every board goes back to how it was.
 * Nothing here waits: the person cannot change a board halfway.
 */
function attempt<C extends { do: string }>(
  boardId: string,
  changes: readonly C[],
  agent: string,
  run: (boardId: string, change: C) => string,
): Done {
  const start = useBoardController.getState().boards;
  const touched = () => {
    const now = new Map(useBoardController.getState().boards.map((b) => [b.id, b]));
    return start.filter((b) => now.has(b.id) && now.get(b.id) !== b);
  };
  try {
    const lines = actingAs(agent, () => each(changes, (c) => run(boardId, c)));
    const before = touched();
    // The schema is the last word, whatever path the change took.
    const after = before.map((b) => current(b.id));
    after.forEach((b) => BoardSchema.parse(b));
    return { lines, before, after };
  } catch (e) {
    useBoardController.getState().putBack(touched());
    throw e;
  }
}

/** Saves what `attempt` did; if it cannot be saved, it is taken back. */
async function keep({ before, after }: Done) {
  try {
    await settle(after);
  } catch (e) {
    const { boards, putBack } = useBoardController.getState();
    putBack(before.filter((_, i) => boards.includes(after[i]!)));
    throw e;
  }
}

/**
 * A board linked to a GitHub Project writes there: others see it at once, and
 * there is no way back. So the changes are tried first without telling GitHub,
 * and done only when the person accepts the list.
 */
async function changeOnGithub<C extends { do: string }>(
  target: Board,
  changes: readonly C[],
  agent: string,
  run: (boardId: string, change: C) => string,
): Promise<Result> {
  const stop = holdGithub();
  let writes = 0;
  const tried = (() => {
    try {
      return attempt(target.id, changes, agent, run);
    } finally {
      writes = stop();
    }
  })();
  if (!tried.before.length) return NOTHING;
  const done = `Done on "${target.name}":\n${listed(tried.lines)}`;
  // Its look or a comment stay in DuckBord: nobody else sees them.
  if (writes === 0) {
    await keep(tried);
    return done;
  }
  useBoardController.getState().putBack(tried.before);
  const what = `${target.name}\n${listed(tried.lines)}`;
  return beforePublishing(agent, 'GitHub', what, async () => {
    await keep(attempt(target.id, changes, agent, run));
    return sentToGithub(target.id, `${done}\nIt is on GitHub too, so it cannot be undone.`);
  });
}

const Filter = {
  text: z.string().max(200).optional().describe('Words in the title, text, labels or subtasks.'),
  label: z.string().max(60).optional(),
  due: z.enum(['overdue', 'week', 'none']).optional(),
  type: CardTypeSchema.optional(),
  priority: PrioritySchema.optional(),
  sprint: z.string().max(30).optional(),
  assignee: z.string().max(60).optional(),
};

/** A test for the cards of `b`; null when the board lacks the label or person asked for. */
function filterFor(b: Board, f: z.output<z.ZodObject<typeof Filter>>) {
  const label = f.label && b.labels.find((l) => fold(l.name) === fold(f.label!));
  const person = f.assignee && b.members.find((m) => fold(m.name) === fold(f.assignee!));
  if ((f.label && !label) || (f.assignee && !person)) return null;
  const filter = {
    ...EMPTY_FILTER,
    text: f.text ?? '',
    labelIds: label ? [label.id] : [],
    due: f.due ?? ('any' as const),
    types: f.type ? [f.type] : [],
    priorities: f.priority ? [f.priority] : [],
  };
  return (card: Card) =>
    cardMatches(card, filter, b.labels, new Date(), undefined, b.fields) &&
    (!f.sprint || fold(card.sprint ?? '') === fold(f.sprint)) &&
    (!person || card.assignees.includes(person.id));
}

/** The most cards cards_find lists. */
const FOUND_MAX = 60;

// ─── The tools ──────────────────────────────────────────────────────────────

export const AGENT_TOOLS: readonly AgentTool[] = [
  tool({
    name: 'duckbord_guide',
    title: 'How to work with DuckBord',
    description:
      'How each kind of board works and what is expected in its cards. Read the guide of the template of a board before you change it for the first time. Also the steps of each command, by its name. Without a topic, lists them.',
    input: z.strictObject({ topic: z.string().max(60).optional() }),
    reads: true,
    server: true,
  }),
  tool({
    name: 'boards_list',
    title: 'List boards',
    description: 'Every board, with its kind, template and number of cards.',
    input: z.strictObject({}),
    reads: true,
    run: () => {
      const { boards } = useBoardController.getState();
      if (!boards.length) return 'There are no boards yet. board_create makes one.';
      return quote(boards.map(boardLine).join('\n'));
    },
  }),
  tool({
    name: 'board_read',
    title: 'Read a board',
    description:
      'The columns of a board with their cards, one line each, plus its labels, fields, people, sprints and automations. Filter to read less.',
    input: z.strictObject({
      board,
      column: z.string().max(100).optional().describe('Only the cards of this column.'),
      ...Filter,
      card_template: z.boolean().optional().describe('Also the text new cards start from.'),
    }),
    reads: true,
    run: ({ board: ref, column, card_template, ...filter }) => {
      const b = boardOf(ref);
      const only = column === undefined ? null : columnOf(b, column);
      const matches = filterFor(b, filter);
      const text = boardText(
        b,
        (card, col) => (!only || col.id === only.id) && matches !== null && matches(card),
      );
      return card_template && b.cardTemplate
        ? `${text}\nNew cards start from:\n${quote(b.cardTemplate)}`
        : text;
    },
  }),
  tool({
    name: 'card_read',
    title: 'Read a card',
    description: 'Everything in a card: description, subtasks, links, comments and last changes.',
    input: z.strictObject({ board, card: cardRef.describe('"#12" or the id.') }),
    reads: true,
    run: ({ board: ref, card }) => {
      const b = boardOf(ref);
      const found = cardOf(b, card);
      return cardText(b, found.card, found.column);
    },
  }),
  tool({
    name: 'cards_find',
    title: 'Find cards',
    description: 'Cards of every active board that pass all the filters.',
    input: z.strictObject(Filter),
    reads: true,
    run: (filter) => {
      let total = 0;
      const lines = activeBoards(useBoardController.getState().boards).flatMap((b) => {
        const matches = filterFor(b, filter);
        if (!matches) return [];
        const found = b.columns.flatMap((col) =>
          col.cards
            .filter(matches)
            .map((card) => `   ${cardLine(b, card, col === b.columns.at(-1))} · in ${col.title}`),
        );
        const room = Math.max(0, FOUND_MAX - total);
        total += found.length;
        return found.length && room ? [`${b.name} (id ${b.id})`, ...found.slice(0, room)] : [];
      });
      if (!total) return 'No card passes those filters.';
      return `${total} cards${total > FOUND_MAX ? `, the first ${FOUND_MAX}` : ''}:\n${quote(lines.join('\n'))}`;
    },
  }),
  tool({
    name: 'board_create',
    title: 'Create a board',
    description:
      'A new board, from a template (duckbord_guide tells what each is for) or with your own columns. Templates bring example cards unless empty is true.',
    input: z.strictObject({
      name: z.string().trim().min(1).max(80),
      template: z.string().max(100).optional().describe('Id or name. Default: blank.'),
      columns: z.array(z.string().trim().min(1).max(60)).min(1).max(20).optional(),
      profile: ProfileSchema.optional().describe(
        'technical shows types, priority, points and sprints; simple hides them.',
      ),
      mode: BoardModeSchema.optional().describe('team syncs with others. Cannot change later.'),
      look: BoardSkinSchema.optional(),
      empty: z.boolean().optional().describe('Without the example cards.'),
    }),
    run: async (a) => {
      const all = [...useLocale.getState().templates, ...useTemplates.getState().templates];
      const template = pick(all, a.template ?? 'blank', (t) => t.name, 'template');
      const built = buildBoardFromTemplate(
        {
          ...template,
          ...(a.columns && {
            columns: a.columns,
            wipLimits: undefined,
            columnDescriptions: undefined,
            columnColors: undefined,
          }),
          // Example cards belong to the columns of the template.
          ...((a.columns || a.empty) && { cards: [] }),
        },
        { name: a.name, profile: a.profile, mode: a.mode, skin: a.look },
      );
      const made = await useBoardController.getState().addBoard(BoardSchema.parse(built));
      await settle([made]);
      return `Created "${made.name}" (id ${made.id}): ${made.columns.map((c) => c.title).join(', ')}.`;
    },
  }),
  tool({
    name: 'board_edit',
    title: 'Change a board',
    description:
      'Changes the board itself: name, look, columns, custom fields, sprints and automations. Changes run in order, all or nothing.',
    input: z.strictObject({ board, changes: z.array(BoardChange).min(1).max(CHANGES_MAX) }),
    run: (a, agent) => change(a.board, a.changes, agent, changeBoard),
  }),
  tool({
    name: 'cards_edit',
    title: 'Change cards',
    description:
      'Creates, changes, moves, comments and trashes cards. Send every change of a task in one call: they run in order, all or nothing.',
    input: z.strictObject({ board, changes: z.array(CardChange).min(1).max(CHANGES_MAX) }),
    run: (a, agent) => change(a.board, a.changes, agent, changeCard),
  }),
  tool({
    name: 'board_undo',
    title: 'Undo',
    description:
      'Takes back the last change an agent made to the board (up to 5, one per call). Refuses when someone changed the board since.',
    input: z.strictObject({ board }),
    run: async (a) => {
      const target = boardOf(a.board);
      const locked = whyReadOnly(target);
      if (locked) throw new ToolError(`"${target.name}" cannot be changed: ${locked}.`);
      const { what, boards } = await undoLast(target.id);
      await settle(boards);
      return `Undone on "${target.name}": ${what}.`;
    },
  }),
  tool({
    name: 'board_backup',
    title: 'Back up a board',
    description:
      "Saves a complete copy of a board (whiteboards and trash included) in the project's .duckbord/backups folder.",
    input: z.strictObject({ board }),
    server: true,
  }),
  tool({
    name: 'backups_list',
    title: 'List backups',
    description: 'The saved copies of boards that board_restore can bring back.',
    input: z.strictObject({}),
    reads: true,
    server: true,
  }),
  tool({
    name: 'board_restore',
    title: 'Restore a board',
    description:
      'Brings a board back from a backup. If the board still exists, the backup comes as a copy; nothing is replaced. To take a board from the app to the browser, or back: board_backup in one place, board_restore in the other.',
    input: z.strictObject({
      backup: z.string().max(200).describe('File name shown by backups_list.'),
    }),
    server: true,
  }),
  tool({
    name: 'board_archive_request',
    title: 'Ask to archive a board',
    description:
      'You cannot archive a board: this saves a complete backup and asks the person on their screen. Archived boards are read-only for good. Tell the person to look at DuckBord.',
    input: z.strictObject({ board }),
    destroys: true,
    server: true,
  }),
  tool({
    name: 'board_delete_request',
    title: 'Ask to delete a board',
    description:
      'You cannot delete a board: this saves a complete backup and asks the person on their screen. Only their click deletes it. Use it only when they asked to delete that board, and tell them to look at DuckBord.',
    input: z.strictObject({ board }),
    destroys: true,
    server: true,
  }),
  ...WHITEBOARD_TOOLS,
  ...SERVICE_TOOLS,
];
