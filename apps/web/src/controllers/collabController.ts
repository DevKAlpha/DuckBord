/**
 * Collaboration controller: real-time sync and presence for team boards.
 *
 * Flow for the open team board:
 *   local edit  → boardController (pure ops, as always) → this controller sees
 *                 the new board → writeBoard() into the Yjs doc → the doc emits
 *                 an update → sent to every peer.
 *   peer update → applied to the doc → readBoard() → boardController.receiveBoard().
 *
 * Only one team board is live at a time (the one on screen). Personal boards
 * never touch this controller.
 *
 * Yjs and the WebRTC stack are loaded on demand (dynamic import), so personal
 * boards never download them.
 */
import type * as Y from 'yjs';
import { create } from 'zustand';
import { newShareKey, type Board } from '@devbord/shared';
import type { CollabChannel, Presence } from '../models/collab';
import { desktop } from '../models/desktop';
import { useBoardController } from './boardController';
import { useIdentity } from './identityController';
import { t } from '../i18n';

/** Lazy-loads the collaboration stack (cached by the bundler after the first call). */
const loadCollab = () => Promise.all([import('../models/collab'), import('yjs')]);

export type CollabStatus = 'idle' | 'connecting' | 'online' | 'alone';
/** How this device enters a team board's room (story 43): editor or observer. */
export type TeamAccess = { shareKey: string } | { viewKey: string };

interface CollabState {
  boardId: string | null;
  status: CollabStatus;
  /** Other people in the room, by peer id. */
  peers: Record<string, Presence>;
  /**
   * The live document of the open team board. The whiteboard stores its
   * strokes and notes in it, so they sync over the same session.
   */
  doc: Y.Doc | null;
  /** Starts syncing a team board (seeded from the local copy if this browser has no history yet). */
  open: (board: Board) => Promise<void>;
  /** Joins a team board from an edit or watch link; the board arrives from a teammate. */
  join: (boardId: string, access: TeamAccess) => Promise<void>;
  /**
   * New links for the open team board (story 43): leaves the room, makes a new
   * secret and joins the new room. Whoever had the old links is left out.
   */
  rotate: (boardId: string) => Promise<void>;
  close: () => void;
  /** Leaves and deletes this browser's copy of a team board's history (on board delete). */
  forget: (boardId: string) => Promise<void>;
  /** Our pointer over the board (content coordinates), or null when it leaves. */
  setCursor: (cursor: Presence['cursor']) => void;
  /** Our pointer over the whiteboard (sheet coordinates), or null when away. */
  setPen: (pen: Presence['pen']) => void;
  /** The whiteboard note we are typing in, or null. */
  setEditingNote: (noteId: string | null) => void;
}

/** If nobody answers in this time, show "solo tú" (peers may still join later). */
const ALONE_AFTER_MS = 6000;
const SAVE_DEBOUNCE_MS = 400;
const CURSOR_INTERVAL_MS = 50;

interface Session {
  boardId: string;
  doc: Y.Doc;
  channel: CollabChannel;
  /** Watching only (story 43): no change of ours goes to the doc or the room. */
  observer: boolean;
  /** Last board read from the doc: the store echo of it must not be written back. */
  lastFromDoc: Board | null;
  cleanups: Array<() => void>;
}

let session: Session | null = null;
/** Bumped by every start/close: a slow start that lost the race must not connect. */
let generation = 0;

export const useCollab = create<CollabState>((set, get) => {
  const me = (): Presence => {
    const { name, color } = useIdentity.getState();
    const viewer = session?.observer || undefined;
    return { name: name || t('common.guest'), color, cursor, pen, editingNote, viewer };
  };
  let cursor: Presence['cursor'] = null;
  let pen: Presence['pen'] = null;
  let editingNote: string | null = null;
  let lastCursorSent = 0;
  let cursorTimer: ReturnType<typeof setTimeout> | undefined;

  const start = async (boardId: string, access: TeamAccess, seed: Board | null) => {
    if (session?.boardId === boardId) return;
    get().close();
    const mine = ++generation;

    const [
      { collabTransport, docStore, forgetSecrets, membersOf, readBoard, teamKeys, writeBoard },
      Y,
    ] = await loadCollab();
    const [stored, keys] = await Promise.all([docStore.get(boardId), teamKeys(access)]);
    if (mine !== generation) return; // closed or replaced while loading
    // Observers (story 43) only take what editors sign: they never write to the doc.
    const observer = !keys.seal;
    const doc = new Y.Doc();
    if (stored) Y.applyUpdate(doc, stored, 'load');
    // An observer never seeds: its own copy would compete with the editors' one.
    else if (seed && !observer) writeBoard(doc, seed, 'load');
    if (!observer) forgetSecrets(doc);
    // The session's keys, never the document's: it holds no secret (story 43).
    const withKeys = (board: Board): Board => ({
      ...board,
      shareKey: 'shareKey' in access ? access.shareKey : null,
      viewKey: observer ? keys.viewKey : null,
    });

    // The room comes from the view key: new links (rotate) mean a new room,
    // where people with the old ones never meet the team again.
    const channel = collabTransport.join(`${boardId}:${keys.viewKey.slice(0, 8)}`, keys.viewKey);
    const current: Session = { boardId, doc, channel, observer, lastFromDoc: null, cleanups: [] };
    session = current;
    set({ boardId, status: 'connecting', peers: {}, doc });

    /** Sends a change signed as an editor; observers send none. */
    const send = (update: Uint8Array, peerId?: string) =>
      void keys.seal?.(update).then((message) => {
        if (session === current) channel.sendUpdate(message, peerId);
      });

    // Doc → network, storage and (for remote changes) the app.
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    // Typed as the generic parent type: Yjs keys transaction maps by AbstractType.
    const boardRoot = doc.getMap('board') as unknown as Parameters<
      Y.Transaction['changed']['has']
    >[0];
    const membersRoot = membersOf(doc) as unknown as typeof boardRoot;
    const onDocUpdate = (update: Uint8Array, origin: unknown, _doc: Y.Doc, tr: Y.Transaction) => {
      if (origin !== 'remote' && origin !== 'load') send(update);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(
        () => void docStore.put(boardId, Y.encodeStateAsUpdate(doc)),
        SAVE_DEBOUNCE_MS,
      );
      // Whiteboard-only updates leave the board untouched: skip the re-read.
      const touchesBoard =
        tr.changed.has(boardRoot) ||
        tr.changedParentTypes.has(boardRoot) ||
        tr.changed.has(membersRoot);
      // 'view': from the other view of DuckBord on this computer (viewsController).
      if ((origin === 'remote' || origin === 'view') && touchesBoard) {
        const read = readBoard(doc);
        const board = read && withKeys(read);
        if (board) {
          current.lastFromDoc = board;
          useBoardController.getState().receiveBoard(board);
        }
      }
    };
    doc.on('update', onDocUpdate);
    if (!stored && seed) void docStore.put(boardId, Y.encodeStateAsUpdate(doc));

    // App → doc: any change to this board that did not come from the doc.
    // Never for an observer: nothing of theirs may reach the doc (story 43).
    const unsubscribe = useBoardController.subscribe((state) => {
      const board = state.boards.find((b) => b.id === boardId);
      if (observer || !board || board === current.lastFromDoc) return;
      current.lastFromDoc = board;
      writeBoard(doc, board, 'local');
    });

    // Only changes signed by an editor are applied (story 43).
    channel.onUpdate(
      (message) =>
        void keys.open(message).then((update) => {
          if (update && session === current) Y.applyUpdate(doc, update, 'remote');
        }),
    );
    channel.onPeerJoin((peerId) => {
      // Send everything we have; Yjs ignores what the peer already knows.
      send(Y.encodeStateAsUpdate(doc), peerId);
      channel.sendPresence(me(), peerId);
      set({ status: 'online' });
    });
    channel.onPeerLeave((peerId) => {
      const peers = { ...get().peers };
      delete peers[peerId];
      set({ peers, status: Object.keys(peers).length ? 'online' : 'alone' });
    });
    channel.onPresence((presence, peerId) =>
      set({ peers: { ...get().peers, [peerId]: presence }, status: 'online' }),
    );

    // Renaming yourself updates everyone's view of you.
    const unsubIdentity = useIdentity.subscribe(() => channel.sendPresence(me()));
    const aloneTimer = setTimeout(() => {
      if (get().status === 'connecting') set({ status: 'alone' });
    }, ALONE_AFTER_MS);

    current.cleanups.push(
      () => doc.off('update', onDocUpdate),
      unsubscribe,
      unsubIdentity,
      () => clearTimeout(aloneTimer),
      () => {
        // Flush the latest state before leaving.
        clearTimeout(saveTimer);
        void docStore.put(boardId, Y.encodeStateAsUpdate(doc));
      },
    );
  };

  return {
    boardId: null,
    status: 'idle',
    peers: {},
    doc: null,

    open: (board) => {
      if (board.mode !== 'team') return Promise.resolve();
      if (board.shareKey) return start(board.id, { shareKey: board.shareKey }, board);
      if (board.viewKey) return start(board.id, { viewKey: board.viewKey }, board);
      return Promise.resolve();
    },

    join: (boardId, access) => start(boardId, access, null),

    rotate: async (boardId) => {
      // Leave first: the new secret must never go through the old room.
      get().close();
      const shareKey = newShareKey();
      useBoardController.getState().setTeamKeys(boardId, { shareKey, viewKey: null });
      const board = useBoardController.getState().boards.find((b) => b.id === boardId);
      if (board?.shareKey === shareKey) await start(boardId, { shareKey }, board);
    },

    close: () => {
      generation++;
      if (!session) return;
      const { channel, doc, cleanups } = session;
      session = null;
      cleanups.forEach((fn) => fn());
      clearTimeout(cursorTimer);
      channel.leave();
      doc.destroy();
      set({ boardId: null, status: 'idle', peers: {}, doc: null });
    },

    forget: async (boardId) => {
      if (session?.boardId === boardId) get().close();
      const [{ docStore }] = await loadCollab();
      await docStore.remove(boardId);
    },

    setCursor: (next) => {
      cursor = next;
      sendPresenceSoon();
    },

    setPen: (next) => {
      pen = next;
      sendPresenceSoon();
    },

    setEditingNote: (noteId) => {
      if (editingNote === noteId) return;
      editingNote = noteId;
      sendPresenceSoon();
    },
  };

  /** Throttled presence: at most one message every CURSOR_INTERVAL_MS. */
  function sendPresenceSoon() {
    if (!session) return;
    // Throttle: at most one cursor message every CURSOR_INTERVAL_MS.
    const wait = CURSOR_INTERVAL_MS - (Date.now() - lastCursorSent);
    clearTimeout(cursorTimer);
    const send = () => {
      lastCursorSent = Date.now();
      session?.channel.sendPresence(me());
    };
    if (wait <= 0) send();
    else cursorTimer = setTimeout(send, wait);
  }
});

/** Where anyone can open DuckBord: the desktop app has an address only this computer knows. */
const publicPage = () =>
  desktop ? 'https://devkalpha.github.io/DuckBord/' : `${location.origin}${location.pathname}`;

/** Edit link for a team board (the secret travels in the URL fragment, never to a server). */
export const inviteLink = (board: Board) => `${publicPage()}#/join/${board.id}/${board.shareKey}`;

/** Read-only link (story 43): carries the view key, which can read but not sign. */
export const watchLink = async (board: Board) => {
  const { viewKeyOf } = await import('../models/collab');
  const viewKey = board.viewKey ?? (board.shareKey ? await viewKeyOf(board.shareKey) : null);
  return viewKey ? `${publicPage()}#/watch/${board.id}/${viewKey}` : null;
};
