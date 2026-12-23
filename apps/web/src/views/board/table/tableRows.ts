/**
 * Rows of the Table view (story 33) and their order. Pure, so the order is
 * tested without rendering.
 *
 * Every column sorts its own way (priority: high first; columns: board order;
 * sprints: "Sprint 2" before "Sprint 10"). Cards with no value go last in both
 * directions: sorting by due date never starts with a page of undated cards.
 * Ties keep the board order.
 */
import {
  recurrenceFor,
  type Board,
  type Card,
  type CardPatch,
  type Column,
  type CustomField,
  type Label,
} from '@devbord/shared';

/** A built-in column, or `field:<id>` for a custom field (story 42). */
export type SortKey =
  'title' | 'column' | 'labels' | 'priority' | 'points' | 'sprint' | 'due' | `field:${string}`;

export interface TableSort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

export interface TableRow {
  card: Card;
  column: Column;
  /** Position of the card on the board (column by column), for ties and "no order". */
  order: number;
}

/** Every card of the board, column by column, that `include` lets through (the filter). */
export function tableRows(board: Board, include: (card: Card) => boolean = () => true): TableRow[] {
  let order = 0;
  return board.columns.flatMap((column) =>
    column.cards.flatMap((card) => {
      const row = { card, column, order: order++ };
      return include(card) ? [row] : [];
    }),
  );
}

/** Clicking a header: ascending, then descending, then back to the board order. */
export function nextSort(current: TableSort | null, key: SortKey): TableSort | null {
  if (current?.key !== key) return { key, dir: 'asc' };
  return current.dir === 'asc' ? { key, dir: 'desc' } : null;
}

const PRIORITY_RANK = { high: 0, medium: 1, low: 2 } as const;

type Value = string | number | null;

/** What a card is sorted by in a custom field: list options keep their order, checked first. */
function fieldValue(field: CustomField, card: Card): Value {
  const value = card.fieldValues[field.id];
  if (value === undefined || value === '') return null;
  switch (field.type) {
    case 'list': {
      const i = field.options.findIndex((o) => o.id === value);
      return i < 0 ? null : i;
    }
    case 'checkbox':
      return value === true ? 0 : null;
    case 'number':
      return typeof value === 'number' ? value : null;
    default:
      return typeof value === 'string' ? value : null;
  }
}

function valueOf(
  row: TableRow,
  key: SortKey,
  labels: readonly Label[],
  fields: readonly CustomField[],
  columns: readonly Column[],
): Value {
  const { card } = row;
  switch (key) {
    case 'title':
      return card.title;
    case 'column':
      return columns.indexOf(row.column);
    case 'labels': {
      const names = card.labelIds
        .map((id) => labels.find((l) => l.id === id)?.name)
        .filter((n): n is string => Boolean(n))
        .sort();
      return names.length ? names.join(', ') : null;
    }
    case 'priority':
      return card.priority ? PRIORITY_RANK[card.priority] : null;
    case 'points':
      return card.storyPoints;
    case 'sprint':
      return card.sprint;
    case 'due':
      return card.dueDate;
    default: {
      const field = fields.find((f) => `field:${f.id}` === key);
      return field ? fieldValue(field, card) : null;
    }
  }
}

/** The rows in the order of `sort` (a copy); null keeps the board order. */
export function sortRows(
  rows: readonly TableRow[],
  sort: TableSort | null,
  board: Pick<Board, 'labels' | 'fields' | 'columns'>,
  locale: string,
): TableRow[] {
  if (!sort) return [...rows].sort((a, b) => a.order - b.order);
  const text = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  const sign = sort.dir === 'asc' ? 1 : -1;
  const keyed = rows.map((row) => ({
    row,
    value: valueOf(row, sort.key, board.labels, board.fields, board.columns),
  }));
  return keyed
    .sort((a, b) => {
      if (a.value === null || b.value === null) {
        // Empty last, whichever the direction.
        if (a.value !== b.value) return a.value === null ? 1 : -1;
      } else {
        const diff =
          typeof a.value === 'number' && typeof b.value === 'number'
            ? a.value - b.value
            : text.compare(String(a.value), String(b.value));
        if (diff) return diff * sign;
      }
      return a.row.order - b.row.order;
    })
    .map((k) => k.row);
}

/**
 * The change of setting a card's due date from a cell, with the detail's
 * rules: a first due date brings the default reminder (1 day before), a
 * repeating card follows the new date and stops repeating without one, and a
 * start after the new due date moves to it.
 */
export function duePatch(
  card: Pick<Card, 'dueDate' | 'startDate' | 'reminder' | 'recurrence'>,
  dueDate: string | null,
): CardPatch {
  return {
    dueDate,
    recurrence: dueDate && card.recurrence ? recurrenceFor(card.recurrence.every, dueDate) : null,
    ...(dueDate && !card.dueDate && card.reminder == null && { reminder: 1 }),
    ...(dueDate && card.startDate && card.startDate > dueDate && { startDate: dueDate }),
  };
}
