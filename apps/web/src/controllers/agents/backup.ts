/**
 * The complete copy of a board an agent must make before it can ask to delete
 * it. "Exportar JSON" is made to be shared, so it leaves out the trash, the
 * mirrors and the whiteboards; this one leaves out nothing:
 *
 *   { "format": "duckbord.backup", "version": 1, "createdAt": "…",
 *     "from": "desktop" | "web", "board": { … }, "doc": "base64 Yjs" | null }
 *
 * A team board's keys let anyone into its room. They only go in the private
 * copy, kept in the person's own data folder, never in the project's folder.
 */
import { BoardSchema, newId, newShareKey, type Board } from '@devbord/shared';
import { desktop } from '../../models/desktop';
import { canAddBoard, useBoardController, whenSaved } from '../boardController';
import { readDoc, writeDoc } from './documents';
import { ToolError } from './refs';

export const BACKUP_FORMAT = 'duckbord.backup';
export const BACKUP_VERSION = 1;

export interface BackupTexts {
  /** The copy for the project's folder. */
  text: string;
  /** The same with the team keys; null when the board has none. */
  privateText: string | null;
}

const toBase64 = (bytes: Uint8Array) => {
  let binary = '';
  // In pieces: a whole document as arguments of one call overflows the stack.
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
};

const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const sha256 = async (text: string) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

/** The board with nothing that ties it to other people, boards or services. */
const unlink = (board: Board): Board => ({
  ...board,
  shareKey: null,
  viewKey: null,
  github: null,
  columns: board.columns.map((c) => ({
    ...c,
    cards: c.cards.map((k) => ({ ...k, mirror: null, github: null })),
  })),
  trash: board.trash.map((t) => ({ ...t, card: { ...t.card, mirror: null, github: null } })),
});

/** Writes the whole board down, whiteboards included. */
export async function backupOf(board: Board): Promise<BackupTexts> {
  const doc = await readDoc(board);
  const write = (b: Board) =>
    JSON.stringify({
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      createdAt: new Date().toISOString(),
      from: desktop ? 'desktop' : 'web',
      board: b,
      doc: doc && toBase64(doc),
    });
  const secret = board.shareKey !== null || board.viewKey !== null;
  return {
    text: write({ ...board, shareKey: null, viewKey: null }),
    privateText: secret ? write(board) : null,
  };
}

/**
 * Brings a board back from its backup. A deleted board returns as it was, with
 * its id; when the board still exists, the backup comes back as a copy next to
 * it, so nothing is ever replaced.
 *
 * `own`: it was in the person's data folder. A file in the folder of a project
 * may come from anybody, with the room of their team or their GitHub Project in
 * it, and what the person writes would go there. So nothing of that is kept.
 */
export async function restoreBackup(
  text: string,
  own: boolean,
): Promise<{ board: Board; copy: boolean; unlinked: boolean }> {
  let data: { format?: unknown; version?: unknown; board?: unknown; doc?: unknown };
  try {
    data = JSON.parse(text) as typeof data;
  } catch {
    throw new ToolError('The backup is damaged: it is not JSON.');
  }
  if (data?.format !== BACKUP_FORMAT) throw new ToolError('The file is not a DuckBord backup.');
  if (typeof data.version !== 'number' || data.version > BACKUP_VERSION)
    throw new ToolError('The backup comes from a newer DuckBord. Update DuckBord first.');
  const parsed = BoardSchema.safeParse(data.board);
  if (!parsed.success) throw new ToolError('The backup is damaged: its board cannot be read.');

  const { boards, addBoard } = useBoardController.getState();
  const saved = own ? parsed.data : unlink(parsed.data);
  const copy = boards.some((b) => b.id === saved.id);
  if (copy && saved.mode === 'team')
    throw new ToolError('The team board still exists here, so there is nothing to restore.');
  if (!saved.archivedAt && !canAddBoard(boards))
    throw new ToolError('There is no room for another active board. Archive or delete one first.');

  let board = saved;
  // Without its keys (the project's copy) a team board starts a room of its own.
  if (saved.mode === 'team' && !saved.shareKey && !saved.viewKey)
    board = { ...saved, shareKey: newShareKey() };
  if (copy)
    // A copy is a board of its own: not a second mirror, nor a second Project.
    board = { ...unlink(saved), id: newId(), name: `${saved.name.slice(0, 68)} (backup)` };

  if (typeof data.doc === 'string') {
    try {
      await writeDoc(board, fromBase64(data.doc));
    } catch {
      throw new ToolError('The backup is damaged: its whiteboards cannot be read.');
    }
  }
  await addBoard(board);
  await whenSaved();
  return { board, copy, unlinked: !own && parsed.data.github !== null };
}
