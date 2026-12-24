/**
 * The Yjs documents behind a board, for what agents do while the board is not
 * on screen: a personal board's whiteboards, and a team board's whole history.
 * Yjs loads on demand, like everywhere else.
 */
import type * as Y from 'yjs';
import type { Board } from '@devbord/shared';
import { useCollab } from '../collabController';
import { useSketch } from '../sketchController';

const load = () => Promise.all([import('../../models/collab'), import('yjs')]);

/** Where the board's document is stored: the same keys as models/sketch and collab. */
export const docKey = (board: Pick<Board, 'id' | 'mode'>) =>
  board.mode === 'team' ? board.id : `sketch:${board.id}`;

/** The document as it is on screen, which may be ahead of the stored one. */
export function liveDoc(board: Board): Y.Doc | null {
  if (board.mode === 'team') {
    const { boardId, doc } = useCollab.getState();
    return boardId === board.id ? doc : null;
  }
  const { boardId, book } = useSketch.getState();
  return boardId === board.id ? (book?.doc ?? null) : null;
}

/** The state of the board's document, or null when it has none. */
export async function readDoc(board: Board): Promise<Uint8Array | null> {
  const [{ docStore }, Yjs] = await load();
  const live = liveDoc(board);
  return live ? Yjs.encodeStateAsUpdate(live) : docStore.get(docKey(board));
}

/** Stores a document read from a backup. Throws when it is not one. */
export async function writeDoc(
  board: Pick<Board, 'id' | 'mode'>,
  state: Uint8Array,
): Promise<void> {
  const [{ docStore }, Yjs] = await load();
  const doc = new Yjs.Doc();
  Yjs.applyUpdate(doc, state);
  await docStore.put(docKey(board), Yjs.encodeStateAsUpdate(doc));
  doc.destroy();
}

/**
 * Carries an agent's change into the history of a team board that is not on
 * screen. Without this the change would live only in this device's copy, and
 * the first change of a teammate would bring back the board from before it.
 * The board on screen needs nothing: collabController sees the change.
 */
export async function syncClosedTeamBoard(board: Board): Promise<void> {
  if (board.mode !== 'team' || useCollab.getState().boardId === board.id) return;
  const [{ docStore, writeBoard }, Yjs] = await load();
  const stored = await docStore.get(board.id);
  // Never opened here: the document is made from the board when it opens.
  if (!stored) return;
  const doc = new Yjs.Doc();
  Yjs.applyUpdate(doc, stored, 'load');
  writeBoard(doc, board, 'local');
  await docStore.put(board.id, Yjs.encodeStateAsUpdate(doc));
  doc.destroy();
}
