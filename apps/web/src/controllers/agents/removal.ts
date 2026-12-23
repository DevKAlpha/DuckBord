/**
 * Deleting or archiving a board when an AI agent asks for it. The agent never
 * decides: it can only start this, and only the person can finish it.
 *
 * 1. `prepare`: the whole board is written down (backup.ts) and handed to the
 *    MCP server, which saves it to disk and reads it back.
 * 2. `ask`: the server says where the copies are and what they contain (their
 *    SHA-256). If any differs from what was handed over, it ends here.
 * 3. The person sees which board, how many cards and where the copy is, in a
 *    dialog no agent can answer. Nothing happens unless they accept.
 *
 * Archiving goes the same way: DuckBord has no way to unarchive a board.
 */
import type { Board } from '@devbord/shared';
import { t } from '../../i18n';
import { useBoardController, whenSaved } from '../boardController';
import { removeBoard } from '../boardLifecycle';
import { backupOf, sha256 } from './backup';
import { answerFor, askPerson, plain } from './person';
import { boardOf, ToolError } from './refs';
import { announce } from './tool';

export type RemovalKind = 'delete' | 'archive';

/** A backup must be used soon: the board could change meanwhile. */
const TICKET_MS = 5 * 60_000;

interface Ticket {
  kind: RemovalKind;
  /** The board object that was written down: any change since makes a new one. */
  board: Board;
  hashes: Set<string>;
  expires: number;
}

const tickets = new Map<string, Ticket>();

const cardsIn = (board: Board) => board.columns.reduce((n, c) => n + c.cards.length, 0);
/** One question per board, whatever was asked about it. */
const keyOf = (board: Board) => `remove:${board.id}`;

export interface Prepared {
  /** Null: nothing to save, the answer already is in `text`. */
  ticket: string | null;
  text: string;
  name?: string;
  copy?: { text: string; sha256: string };
  privateCopy?: { text: string; sha256: string } | null;
}

/** Step 1: the backup, before anything is asked. */
export async function prepare(ref: string | undefined, kind: RemovalKind): Promise<Prepared> {
  const board = boardOf(ref);
  const known = answerFor(keyOf(board));
  if (known) return { ticket: null, text: await known };
  if (kind === 'archive' && board.archivedAt)
    return { ticket: null, text: `"${board.name}" is already archived.` };

  const { text, privateText } = await backupOf(board);
  const copy = { text, sha256: await sha256(text) };
  const privateCopy = privateText ? { text: privateText, sha256: await sha256(privateText) } : null;
  const ticket = crypto.randomUUID();
  for (const [id, old] of tickets) if (old.expires < Date.now()) tickets.delete(id);
  tickets.set(ticket, {
    kind,
    board,
    hashes: new Set([copy.sha256, ...(privateCopy ? [privateCopy.sha256] : [])]),
    expires: Date.now() + TICKET_MS,
  });
  return { ticket, text: '', name: board.name, copy, privateCopy };
}

/** A copy the MCP server wrote and read back from disk. */
export interface SavedCopy {
  path: string;
  sha256: string;
}

const now = (id: string) => useBoardController.getState().boards.find((b) => b.id === id);

/** Steps 2 and 3: checks the copies, asks the person and does what they say. */
export async function ask(id: string, saved: SavedCopy[], agent: string): Promise<string> {
  const ticket = tickets.get(id);
  tickets.delete(id);
  if (!ticket || ticket.expires < Date.now())
    throw new ToolError('The backup is too old. Ask again to make a new one.');
  if (saved.length === 0 || saved.some((s) => !ticket.hashes.has(s.sha256)))
    throw new ToolError('Nothing was asked: the backup on disk is not complete.');
  const { kind, board } = ticket;
  if (now(board.id) !== board)
    throw new ToolError('The board changed while it was backed up. Ask again.');

  const words = { agent: plain(agent, 30), board: plain(board.name, 80), n: cardsIn(board) };
  const lines = { paths: saved.map((s) => plain(s.path)).join('\n') };
  const paths = saved.map((s) => s.path).join(' and ');
  const deleting = kind === 'delete';
  return askPerson(keyOf(board), {
    label: `"${board.name}"`,
    question: {
      message: t(deleting ? 'agents.askDelete' : 'agents.askArchive', words),
      detail: t(deleting ? 'agents.askDeleteDetail' : 'agents.askArchiveDetail', lines),
      accept: t(deleting ? 'agents.delete' : 'agents.archive'),
    },
    onNo: `The person said no: "${board.name}" stays as it was. The backup is kept in ${paths}.`,
    onYes: async () => {
      // The dialog can stay open for hours. What was backed up is what is deleted.
      if (now(board.id) !== board)
        throw new ToolError(
          `"${board.name}" changed while the question was open, so the backup is out of date and nothing was done. Ask again.`,
        );
      if (deleting) {
        await removeBoard(board);
        announce([board]);
        return `The person accepted: "${board.name}" is deleted. To bring it back, use board_restore. Backup: ${paths}.`;
      }
      if (!useBoardController.getState().archiveBoard(board.id))
        throw new ToolError('Not archived: there are too many archived boards. One must go first.');
      await whenSaved();
      announce([board]);
      return `The person accepted: "${board.name}" is archived (read-only). Backup: ${paths}.`;
    },
  });
}
