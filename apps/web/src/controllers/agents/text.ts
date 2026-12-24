/**
 * What an agent reads about a board: plain lines instead of the whole JSON,
 * several times shorter, and only what is listed here. Nothing secret can slip
 * in by accident (a team board's keys, the calendar links): what is not
 * written below is never sent.
 *
 * Titles, descriptions and comments come from teammates, GitHub or a file
 * someone shared. They are marked as the content of the board, so an agent
 * does not take a sentence in a card for an order of its person.
 */
import {
  checklistProgress,
  isObserver,
  localDay,
  type Board,
  type Card,
  type Column,
} from '@devbord/shared';
import { columnKind } from '../../views/board/columnKind';
import { whyReadOnly } from './refs';

const OPEN = '<board-content>';
const CLOSE = '</board-content>';

/** Wraps what people wrote; a card cannot close the mark by itself. */
export const quote = (text: string) =>
  `${OPEN}\n${text.replace(/<(\/?)board-content/gi, '‹$1board-content')}\n${CLOSE}`;

/** One line: a title with a line break cannot pretend to be another card. */
const line = (s: string) => s.replace(/\s+/g, ' ').trim();

const nameById = (board: Board) => new Map(board.members.map((m) => [m.id, m.name]));

/** The values of the custom fields, by name. */
function fieldTexts(board: Board, card: Card): string[] {
  return board.fields.flatMap((field) => {
    const value = card.fieldValues[field.id];
    if (value === undefined) return [];
    const shown =
      field.type === 'list' ? (field.options.find((o) => o.id === value)?.name ?? '?') : value;
    return [`${line(field.name)}: ${line(String(shown))}`];
  });
}

/** A card in one line: "#12 Fix login · bug · high · due 2026-01-10 (overdue)". */
export function cardLine(board: Board, card: Card, done: boolean): string {
  const people = nameById(board);
  const list = checklistProgress(card);
  const parts = [
    `#${card.number ?? card.id} ${line(card.title)}`,
    card.type !== 'task' && card.type,
    card.priority && `${card.priority} priority`,
    card.storyPoints && `${card.storyPoints} pts`,
    card.sprint && line(card.sprint),
    card.startDate && `from ${card.startDate}`,
    card.dueDate && `due ${card.dueDate}${!done && card.dueDate < localDay() ? ' (overdue)' : ''}`,
    card.labelIds.length > 0 &&
      `[${card.labelIds
        .flatMap((id) => board.labels.find((l) => l.id === id)?.name ?? [])
        .map(line)
        .join(', ')}]`,
    list.total > 0 && `${list.done}/${list.total} subtasks`,
    card.assignees.length > 0 &&
      `@${card.assignees.map((id) => line(people.get(id) ?? '?')).join(', @')}`,
    card.comments.length > 0 && `${card.comments.length} comments`,
    ...fieldTexts(board, card),
    card.mirror && 'mirror',
  ];
  return parts.filter(Boolean).join(' · ');
}

const isDone = (board: Board, column: Column) => board.columns.at(-1) === column;

/** One line per board for the list. */
export function boardLine(board: Board): string {
  const cards = board.columns.reduce((n, c) => n + c.cards.length, 0);
  return [
    line(board.name),
    `id ${board.id}`,
    board.profile,
    board.mode,
    board.templateId && `template ${board.templateId}`,
    `${cards} cards`,
    board.github && 'GitHub Project',
    board.archivedAt && 'archived',
    isObserver(board) && 'watching only',
    `updated ${board.updatedAt.slice(0, 10)}`,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The most cards a reading lists; the rest are counted, never silently left out. */
export const CARDS_SHOWN = 200;

/**
 * A whole board: how it is set up, then its columns with the cards that pass
 * `shown`.
 */
export function boardText(board: Board, shown: (card: Card, column: Column) => boolean): string {
  const locked = whyReadOnly(board);
  const head = [
    boardLine(board),
    locked && `You cannot change it: ${locked}.`,
    board.labels.length > 0 && `Labels: ${board.labels.map((l) => line(l.name)).join(', ')}`,
    board.fields.length > 0 &&
      `Custom fields: ${board.fields
        .map(
          (f) =>
            `${line(f.name)} (${f.type}${f.type === 'list' ? `: ${f.options.map((o) => line(o.name)).join(' | ')}` : ''})`,
        )
        .join(', ')}`,
    board.members.length > 0 && `People: ${board.members.map((m) => line(m.name)).join(', ')}`,
    board.sprints.length > 0 &&
      `Sprints: ${board.sprints.map((s) => `${line(s.name)} ${s.start}..${s.end}`).join(', ')}`,
    board.rules.length > 0 &&
      `Automations: ${board.rules.map((r) => ruleText(board, r)).join('; ')}`,
    board.cardTemplate && 'New cards start from a template (read it with card_template: true).',
    board.trash.length > 0 && `Trash: ${board.trash.length} cards`,
  ].filter(Boolean);

  let left = CARDS_SHOWN;
  let hidden = 0;
  const columns = board.columns.map((column, i) => {
    const matching = column.cards.filter((c) => shown(c, column));
    const listed = matching.slice(0, left);
    left -= listed.length;
    hidden += matching.length - listed.length;
    const kind = columnKind(column.title, i === board.columns.length - 1);
    const limit =
      column.wipLimit === null
        ? ''
        : ` · limit ${column.wipLimit}${column.cards.length > column.wipLimit ? ' (over)' : ''}`;
    return [
      `${i + 1}. ${line(column.title)} (${kind}) · ${column.cards.length} cards${limit}${column.description ? ` · ${line(column.description)}` : ''}`,
      ...listed.map((c) => `   ${cardLine(board, c, isDone(board, column))}`),
    ].join('\n');
  });
  return quote(
    [
      ...head,
      '',
      ...columns,
      ...(hidden ? [`(${hidden} more cards not listed: read one column, or filter)`] : []),
    ].join('\n'),
  );
}

/** An automation in words, with the names of the board. */
export function ruleText(board: Board, rule: Board['rules'][number]): string {
  const column = (id: string) => line(board.columns.find((c) => c.id === id)?.title ?? '(deleted)');
  const label = (id: string) => line(board.labels.find((l) => l.id === id)?.name ?? '(deleted)');
  const { trigger } = rule;
  const when =
    trigger.type === 'created'
      ? `created in ${column(trigger.columnId)}`
      : trigger.type === 'entered'
        ? `moved to ${column(trigger.columnId)}`
        : trigger.type === 'checklistDone'
          ? 'subtasks done'
          : trigger.type === 'button'
            ? `button "${line(trigger.name)}"`
            : `every ${trigger.every} at ${trigger.hour}:00 on ${column(trigger.columnId)}`;
  const then = rule.actions.map((a) => {
    switch (a.type) {
      case 'addLabel':
      case 'removeLabel':
        return `${a.type} ${label(a.labelId)}`;
      case 'moveTo':
        return `moveTo ${column(a.columnId)}`;
      case 'setDue':
        return `setDue +${a.days}d`;
      case 'setPriority':
        return `setPriority ${a.priority ?? 'none'}`;
      default:
        return a.type;
    }
  });
  return `[${rule.id.slice(0, 8)}${rule.enabled ? '' : ', off'}] ${when} → ${then.join(', ')}`;
}

/** Everything about one card. */
export function cardText(board: Board, card: Card, column: Column): string {
  const at = (iso: string) => iso.slice(0, 16).replace('T', ' ');
  const title = (id: string | null) => line(board.columns.find((c) => c.id === id)?.title ?? '?');
  return quote(
    [
      cardLine(board, card, isDone(board, column)),
      `Column: ${line(column.title)} · id ${card.id}`,
      card.recurrence && `Repeats: ${card.recurrence.every}`,
      card.description.trim() && `\nDescription:\n${card.description.trim()}`,
      card.checklist.length > 0 &&
        `\nSubtasks:\n${card.checklist.map((i) => `[${i.done ? 'x' : ' '}] ${line(i.text)}`).join('\n')}`,
      card.links.length > 0 &&
        `\nLinks:\n${card.links.map((l) => `${line(l.title)}: ${l.url}`).join('\n')}`,
      card.comments.length > 0 &&
        `\nComments:\n${card.comments
          .map(
            (c) => `[${c.id.slice(0, 8)}] ${at(c.at)} ${c.by ? line(c.by) : 'person'}: ${c.text}`,
          )
          .join('\n')}`,
      card.activity.length > 0 &&
        `\nLast changes:\n${card.activity
          .slice(-8)
          .map((a) =>
            [
              at(a.at),
              a.by ? line(a.by) : 'person',
              a.kind,
              a.kind === 'moved' && `${title(a.from)} → ${title(a.to)}`,
              a.fields.length > 0 && a.fields.join(', '),
            ]
              .filter(Boolean)
              .join(' '),
          )
          .join('\n')}`,
    ]
      .filter(Boolean)
      .join('\n'),
  );
}
