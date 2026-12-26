/**
 * DuckBord can be on screen twice: in its window and in the side panel of
 * Terminal_Duck (panel.ts). Each view keeps the boards in memory and saves
 * them whole, so one that missed a change would erase it. Here is what stops
 * that: every write goes through this file, which tells the other views, and
 * refuses a board made from a copy that is no longer the last one.
 */
import type { ViewChange } from '@devbord/shared';
import type { Store } from './store';

export interface View {
  /** Something changed that this view did not do. */
  tell(change: ViewChange): void;
}

export function createViews(store: Store) {
  const views = new Set<View>();
  const tell = (from: View, change: ViewChange) => {
    for (const view of views) if (view !== from) view.tell(change);
  };
  return {
    add: (view: View) => void views.add(view),
    drop: (view: View) => void views.delete(view),
    tell,
    hasBoard: (id: string) => store.boardDate(id) !== null,

    /** False, and nothing is saved, when the board is not as it was at `base`. */
    saveBoard(from: View, board: unknown, base: unknown): boolean {
      const { id } = (board ?? {}) as { id?: unknown };
      if (typeof base === 'string' && store.boardDate(id) !== base) return false;
      store.saveBoard(board);
      tell(from, { kind: 'board', id: String(id) });
      return true;
    },

    removeBoard(from: View, id: unknown) {
      store.removeBoard(id);
      tell(from, { kind: 'board', id: String(id) });
    },

    putDoc(from: View, key: unknown, state: unknown) {
      store.putDoc(key, state);
      tell(from, { kind: 'doc', key: String(key) });
    },
  };
}

export type Views = ReturnType<typeof createViews>;
