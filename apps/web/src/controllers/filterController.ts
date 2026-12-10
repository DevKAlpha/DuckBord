/**
 * Search and filters of a board (story 31). View state: one filter per board,
 * kept in memory for the session (leaving a board and coming back keeps it),
 * never saved in the board.
 *
 * `cardMatches` is pure so the board and the calendar filter the same way.
 */
import { create } from 'zustand';
import type { Card, CardType, CustomField, Label, Priority } from '@devbord/shared';

/** Due date window: overdue, the next 7 days, or no date at all. */
export type DueFilter = 'any' | 'overdue' | 'week' | 'none';

export interface CardFilter {
  text: string;
  labelIds: string[];
  types: CardType[];
  priorities: Priority[];
  due: DueFilter;
  /** Team boards: only the cards assigned to this person (story 39). */
  mine: boolean;
  /** Hide the columns with no matching card (otherwise they are dimmed). */
  hideEmpty: boolean;
}

export const EMPTY_FILTER: CardFilter = {
  text: '',
  labelIds: [],
  types: [],
  priorities: [],
  due: 'any',
  mine: false,
  hideEmpty: false,
};

/** True when the filter hides something (hideEmpty alone filters nothing). */
export const isFilterActive = (f: CardFilter): boolean =>
  f.text.trim() !== '' ||
  f.labelIds.length > 0 ||
  f.types.length > 0 ||
  f.priorities.length > 0 ||
  f.due !== 'any' ||
  f.mine;

/** How many filter options are on, for the "Filtros (n)" button (text not included). */
export const filterCount = (f: CardFilter): number =>
  f.labelIds.length +
  f.types.length +
  f.priorities.length +
  (f.due === 'any' ? 0 : 1) +
  (f.mine ? 1 : 0);

/** Lower case and without accents, so "beca" finds "Beca" and "accion" finds "acción". */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** A date as YYYY-MM-DD in local time (due dates are calendar days). */
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Whether a card passes the filter. Inside one group any option is enough
 * (label A or B); every group used must pass (label A and overdue).
 */
export function cardMatches(
  card: Card,
  f: CardFilter,
  labels: Label[],
  today = new Date(),
  /** This person (Member.id), for "assigned to me". */
  me?: string,
  /** The board's custom fields: text values and list options are searched too (story 42). */
  fields: readonly CustomField[] = [],
) {
  const words = fold(f.text).split(/\s+/).filter(Boolean);
  if (words.length) {
    const names = labels.filter((l) => card.labelIds.includes(l.id)).map((l) => l.name);
    const haystack = fold(
      [
        card.title,
        card.description,
        card.number !== null ? `#${card.number}` : '',
        ...names,
        ...card.checklist.map((i) => i.text),
        ...fields.map((field) => {
          const value = card.fieldValues[field.id];
          if (field.type === 'list') return field.options.find((o) => o.id === value)?.name ?? '';
          return field.type === 'text' && typeof value === 'string' ? value : '';
        }),
      ].join('\n'),
    );
    if (!words.every((w) => haystack.includes(w))) return false;
  }
  if (f.labelIds.length && !f.labelIds.some((id) => card.labelIds.includes(id))) return false;
  if (f.types.length && !f.types.includes(card.type)) return false;
  if (f.mine && !(me && card.assignees.includes(me))) return false;
  if (f.priorities.length && (!card.priority || !f.priorities.includes(card.priority))) {
    return false;
  }
  if (f.due !== 'any') {
    if (f.due === 'none') return card.dueDate === null;
    if (!card.dueDate) return false;
    const start = ymd(today);
    if (f.due === 'overdue') return card.dueDate < start;
    const end = ymd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7));
    return card.dueDate >= start && card.dueDate <= end;
  }
  return true;
}

interface FilterState {
  byBoard: Record<string, CardFilter>;
  /** Changes some fields of a board's filter. */
  update: (boardId: string, patch: Partial<CardFilter>) => void;
  clear: (boardId: string) => void;
}

export const useFilters = create<FilterState>((set, get) => ({
  byBoard: {},
  update: (boardId, patch) =>
    set({
      byBoard: {
        ...get().byBoard,
        [boardId]: { ...(get().byBoard[boardId] ?? EMPTY_FILTER), ...patch },
      },
    }),
  clear: (boardId) => {
    const byBoard = { ...get().byBoard };
    delete byBoard[boardId];
    set({ byBoard });
  },
}));

/** The filter of one board (the empty filter when it has none). */
export const useBoardFilter = (boardId: string): CardFilter =>
  useFilters((s) => s.byBoard[boardId] ?? EMPTY_FILTER);
