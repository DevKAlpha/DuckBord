/**
 * "Guardar como plantilla" (story 45): a board turned into a template, so the
 * next project starts with the same columns, labels, fields and model cards.
 * Pure: the caller stores the result (controllers/templatesController).
 */
import { newId, type Board } from '@devbord/shared';
import type { BoardTemplate } from './model';

/** Model cards kept per template: enough for a project, without filling storage. */
export const TEMPLATE_CARDS_MAX = 100;

/** Whole days from `today` (local) to a YYYY-MM-DD day; negative when it is before. */
export function daysFrom(today: Date, day: string): number {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const from = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((Date.UTC(y, m - 1, d) - from) / 86_400_000);
}

/**
 * The template of a board. Dates become relative to `today` (a card due in
 * 3 days is due 3 days after each new board is made, unlike Trello, whose
 * templates bring old dates). Subtasks start unchecked. Left out: comments,
 * history, journey, people, mirrors, numbers, the trash and the automations
 * (they point to this board's columns and labels).
 */
export function templateFromBoard(
  board: Board,
  info: { name: string; description: string },
  today = new Date(),
): BoardTemplate {
  const labelName = new Map(board.labels.map((l) => [l.id, l.name]));
  const cards = board.columns
    .flatMap((column, index) => column.cards.map((card) => ({ index, card })))
    .slice(0, TEMPLATE_CARDS_MAX)
    .map(({ index, card }) => ({
      column: index,
      title: card.title,
      labels: card.labelIds.flatMap((id) => labelName.get(id) ?? []),
      ...(card.dueDate ? { dueInDays: daysFrom(today, card.dueDate) } : {}),
      ...(card.startDate ? { startInDays: daysFrom(today, card.startDate) } : {}),
      patch: {
        description: card.description,
        type: card.type,
        priority: card.priority,
        storyPoints: card.storyPoints,
        sprint: card.sprint,
        links: card.links,
        checklist: card.checklist.map((item) => ({ ...item, done: false })),
        reminder: card.dueDate ? card.reminder : null,
        fieldValues: card.fieldValues,
      },
    }));

  return {
    id: `custom-${newId()}`,
    custom: true,
    createdAt: today.toISOString(),
    profile: board.profile,
    name: info.name.trim(),
    description: info.description.trim(),
    // Offered whatever style is picked, and the board keeps the one it was saved with.
    everyone: true,
    lockedProfile: true,
    columns: board.columns.map((c) => c.title),
    wipLimits: board.columns.map((c) => c.wipLimit),
    columnDescriptions: board.columns.map((c) => c.description),
    columnColors: board.columns.map((c) => c.color),
    labels: board.labels.map(({ name, color }) => ({ name, color })),
    fields: board.fields,
    ...(board.cardTemplate ? { cardTemplate: board.cardTemplate } : {}),
    cards,
  };
}
