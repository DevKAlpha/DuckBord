/**
 * Custom fields of a board (story 42), pure like board-ops. A field belongs to
 * the board, so every card has it from the moment it is added; a card only
 * keeps the values that were set (Card.fieldValues).
 */
import {
  CUSTOM_FIELDS_SIZE,
  type Board,
  type Card,
  type CustomField,
  type FieldValue,
} from './schemas';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Whether `value` fits the field: its type, and for lists one of its options. */
export function fieldValueOk(field: CustomField, value: unknown): value is FieldValue {
  switch (field.type) {
    case 'checkbox':
      return typeof value === 'boolean';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'date':
      return typeof value === 'string' && DAY.test(value);
    case 'text':
      return typeof value === 'string' && value.trim() !== '' && value.length <= 300;
    case 'list':
      return typeof value === 'string' && field.options.some((o) => o.id === value);
  }
}

/**
 * The values worth keeping: of fields that exist and fitting them. An unset
 * value (empty text, unchecked box, no option) is simply not stored.
 */
export function cleanFieldValues(
  fields: readonly CustomField[],
  values: Readonly<Record<string, unknown>>,
): Record<string, FieldValue> {
  const out: Record<string, FieldValue> = {};
  for (const field of fields) {
    const value = values[field.id];
    if (field.type === 'checkbox' && value === false) continue;
    if (fieldValueOk(field, value)) out[field.id] = value;
  }
  return out;
}

const same = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);

/** Cleans every card's values against `fields`; cards that keep theirs stay the same object. */
function cleanCards(board: Board, fields: readonly CustomField[]): Board['columns'] {
  return board.columns.map((col) => {
    let changed = false;
    const cards = col.cards.map((card): Card => {
      const fieldValues = cleanFieldValues(fields, card.fieldValues);
      if (same(fieldValues, card.fieldValues)) return card;
      changed = true;
      return { ...card, fieldValues };
    });
    return changed ? { ...col, cards } : col;
  });
}

/**
 * Adds a field, or replaces the one with its id. Values that no longer fit
 * (another type, a removed option) are dropped. Past CUSTOM_FIELDS_SIZE
 * nothing is added.
 */
export function saveField(board: Board, field: CustomField): Board {
  const exists = board.fields.some((f) => f.id === field.id);
  if (!exists && board.fields.length >= CUSTOM_FIELDS_SIZE) return board;
  const fields = exists
    ? board.fields.map((f) => (f.id === field.id ? field : f))
    : [...board.fields, field];
  return {
    ...board,
    fields,
    columns: exists ? cleanCards(board, fields) : board.columns,
    updatedAt: new Date().toISOString(),
  };
}

/** Removes a field and its value from every card. */
export function removeField(board: Board, fieldId: string): Board {
  if (!board.fields.some((f) => f.id === fieldId)) return board;
  const fields = board.fields.filter((f) => f.id !== fieldId);
  return {
    ...board,
    fields,
    columns: cleanCards(board, fields),
    updatedAt: new Date().toISOString(),
  };
}
