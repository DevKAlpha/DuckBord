/**
 * Folded columns (story 37): a personal way of looking at a board, so it lives
 * in this browser and not in the board. On a team board, folding a column
 * must not hide it for everyone else.
 */
import { create } from 'zustand';
import { keepSetting, watchSetting } from '../models/settings';

const KEY = 'devbord:folded';

/** Folded column ids per board. */
export type FoldMap = Record<string, string[]>;

const read = (): FoldMap => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as FoldMap) : {};
  } catch {
    return {}; // storage blocked or damaged: start unfolded
  }
};

/** Folds or unfolds one column. Pure. */
export function toggleFold(map: FoldMap, boardId: string, columnId: string): FoldMap {
  const ids = map[boardId] ?? [];
  const next = ids.includes(columnId) ? ids.filter((id) => id !== columnId) : [...ids, columnId];
  return { ...map, [boardId]: next };
}

interface FoldState {
  folded: FoldMap;
  toggle: (boardId: string, columnId: string) => void;
  /** Folds exactly these columns of the board (empty: unfolds them all). */
  setAll: (boardId: string, columnIds: string[]) => void;
}

const save = (folded: FoldMap) => {
  try {
    keepSetting(KEY, JSON.stringify(folded));
  } catch {
    // Storage full or blocked: folding still works for this session.
  }
};

export const useColumnFold = create<FoldState>((set, get) => ({
  folded: read(),
  toggle: (boardId, columnId) => {
    const folded = toggleFold(get().folded, boardId, columnId);
    save(folded);
    set({ folded });
  },
  setAll: (boardId, columnIds) => {
    const folded = { ...get().folded, [boardId]: columnIds };
    if (!columnIds.length) delete folded[boardId];
    save(folded);
    set({ folded });
  },
}));

watchSetting(KEY, () => useColumnFold.setState({ folded: read() }));

const NONE: string[] = [];

/** Ids of the board's folded columns (ids of deleted columns are simply never matched). */
export const useFoldedColumns = (boardId: string) =>
  useColumnFold((s) => s.folded[boardId] ?? NONE);
