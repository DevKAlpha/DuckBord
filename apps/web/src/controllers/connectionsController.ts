/**
 * Connections controller: which work accounts are signed in on this tab, the
 * sign-in intents, and the Slack notice sent when cards change column.
 * The provider calls live in `integrations/`; views only use this store.
 */
import { create } from 'zustand';
import type { Board } from '@devbord/shared';
import { getToken, signIn, signOut, type AccountId } from '../integrations/accounts';
import { moveMessage, postToSlack, readSlack } from '../integrations/slack';
import { desktop } from '../models/desktop';
import { t } from '../i18n';

interface ConnectionsState {
  signedIn: Record<AccountId, boolean>;
  /** Account whose sign-in popup is open. */
  busy: AccountId | null;
  error: string | null;
  connect: (id: AccountId) => Promise<void>;
  disconnect: (id: AccountId) => void;
  /** Re-reads the stored tokens (they expire after about an hour). */
  refresh: () => void;
}

const readSignedIn = (): Record<AccountId, boolean> => ({
  google: getToken('google') !== null,
  microsoft: getToken('microsoft') !== null,
});

export const useConnections = create<ConnectionsState>((set) => ({
  signedIn: readSignedIn(),
  busy: null,
  error: null,
  connect: async (id) => {
    set({ busy: id, error: null });
    try {
      await signIn(id);
    } catch (e) {
      set({ error: e instanceof Error ? e.message : t('errors.connect') });
    } finally {
      set({ busy: null, signedIn: readSignedIn() });
    }
  },
  disconnect: (id) => {
    signOut(id);
    set({ signedIn: readSignedIn() });
  },
  refresh: () => set({ signedIn: readSignedIn() }),
}));

/** Cards that changed column, as the notice tells it. */
export type CardsMoved = Parameters<typeof moveMessage>[0];

/**
 * Tells the board's Slack channel, if it has one. Fire-and-forget: a failed
 * notice never blocks the move. The channel is only in DuckBord's window, so
 * the panel of Terminal_Duck leaves it to it.
 */
export function tellSlack(boardId: string, move: CardsMoved) {
  if (desktop?.panel) return desktop.panel.errand({ do: 'moved', boardId, move });
  const config = readSlack(boardId);
  if (!config || (config.notify === 'done' && !move.done)) return;
  void postToSlack(config.webhook, moveMessage(move)).catch(() => undefined);
}

/**
 * Tells the board's Slack channel that cards are about to change column. Takes
 * the board *before* the move, so cards already in the target column are left out.
 */
export function announceMove(board: Board, cardIds: string[], toColumnId: string) {
  const index = board.columns.findIndex((c) => c.id === toColumnId);
  const to = board.columns[index];
  if (!to) return;
  // The last column is "done", the same rule the board uses for its celebration.
  const done = index === board.columns.length - 1;
  const ids = new Set(cardIds);
  const cards = board.columns.flatMap((col) =>
    col.id === toColumnId
      ? []
      : col.cards.filter((c) => ids.has(c.id)).map(({ title, number }) => ({ title, number })),
  );
  if (cards.length === 0) return;
  tellSlack(board.id, { boardName: board.name, cards, to: to.title, done });
}
