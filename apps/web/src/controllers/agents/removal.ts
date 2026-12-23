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
import { confirm, isAsking } from '../../design';
import { t } from '../../i18n';
import { desktop } from '../../models/desktop';
import { useBoardController, whenSaved } from '../boardController';
import { removeBoard } from '../boardLifecycle';
import { backupOf, sha256 } from './backup';
import { boardOf, ToolError } from './refs';

export type RemovalKind = 'delete' | 'archive';

/** A backup must be used soon: the board could change meanwhile. */
const TICKET_MS = 5 * 60_000;
/** After a "no", the same question is not asked again for a while. */
export const QUIET_MS = 10 * 60_000;
/** How long one call waits for the person, below the limit of the agents. */
export const ANSWER_MS = 45_000;

interface Ticket {
  kind: RemovalKind;
  boardId: string;
  /** The board object that was written down: any change since makes a new one. */
  board: Board;
  hashes: Set<string>;
  expires: number;
}

const tickets = new Map<string, Ticket>();
/** Boards with the question on screen, and how each one ends. */
const asking = new Map<string, Promise<string>>();
const refused = new Map<string, number>();

const cardsIn = (board: Board) => board.columns.reduce((n, c) => n + c.cards.length, 0);

/**
 * Text for a dialog: one line, without the characters that hide or reorder
 * text, so a board's name or a path cannot disguise what is being asked.
 */
export const plain = (s: string, max = 260) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .slice(0, max);

const waiting = (board: Board) =>
  `The question about "${board.name}" is on the person's screen. Nothing changes until they answer: tell them, and call this again to know what they chose.`;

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
  const open = asking.get(board.id);
  if (open) return { ticket: null, text: await answerOf(board, open) };
  if ((refused.get(board.id) ?? 0) > Date.now())
    return {
      ticket: null,
      text: `The person already said no to this for "${board.name}". Do not ask again unless they bring it up.`,
    };
  if (kind === 'archive' && board.archivedAt)
    return { ticket: null, text: `"${board.name}" is already archived.` };

  const { text, privateText } = await backupOf(board);
  const copy = { text, sha256: await sha256(text) };
  const privateCopy = privateText ? { text: privateText, sha256: await sha256(privateText) } : null;
  const ticket = crypto.randomUUID();
  for (const [id, old] of tickets) if (old.expires < Date.now()) tickets.delete(id);
  tickets.set(ticket, {
    kind,
    boardId: board.id,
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

/** Steps 2 and 3: checks the copies, asks the person and does what they say. */
export async function ask(id: string, saved: SavedCopy[], agent: string): Promise<string> {
  const ticket = tickets.get(id);
  tickets.delete(id);
  if (!ticket || ticket.expires < Date.now())
    throw new ToolError('The backup is too old. Ask again to make a new one.');
  if (saved.length === 0 || saved.some((s) => !ticket.hashes.has(s.sha256)))
    throw new ToolError('Nothing was asked: the backup on disk is not complete.');
  const board = useBoardController.getState().boards.find((b) => b.id === ticket.boardId);
  if (board !== ticket.board)
    throw new ToolError('The board changed while it was backed up. Ask again.');
  if (asking.has(board.id)) return answerOf(board, asking.get(board.id)!);
  if (asking.size > 0 || (!desktop && isAsking()))
    throw new ToolError('Another question is on the screen of the person. Try again later.');

  const outcome = decide(ticket, saved, agent).finally(() => asking.delete(board.id));
  asking.set(board.id, outcome);
  return answerOf(board, outcome);
}

/** The outcome, or that the person has not answered yet. */
const answerOf = (board: Board, outcome: Promise<string>) => {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    outcome,
    new Promise<string>((resolve) => {
      timer = setTimeout(() => resolve(waiting(board)), ANSWER_MS);
    }),
  ]).finally(() => clearTimeout(timer));
};

async function decide(ticket: Ticket, saved: SavedCopy[], agent: string): Promise<string> {
  const { kind, board } = ticket;
  const words = { agent: plain(agent, 30), board: plain(board.name, 80), n: cardsIn(board) };
  const message = t(kind === 'delete' ? 'agents.askDelete' : 'agents.askArchive', words);
  const detail = t(kind === 'delete' ? 'agents.askDeleteDetail' : 'agents.askArchiveDetail', {
    paths: saved.map((s) => plain(s.path)).join('\n'),
  });
  const accept = t(kind === 'delete' ? 'agents.delete' : 'agents.archive');
  const yes = desktop
    ? await desktop.agents.ask({ message, detail, accept, cancel: t('common.cancel') })
    : await confirm(`${message}\n\n${detail}`, {
        confirmLabel: accept,
        danger: true,
        guarded: true,
      });
  const paths = saved.map((s) => s.path).join(' and ');
  if (!yes) {
    refused.set(board.id, Date.now() + QUIET_MS);
    return `The person said no: "${board.name}" stays as it was. The backup is kept in ${paths}.`;
  }
  // The dialog can stay open for hours. What was backed up is what is deleted.
  const now = useBoardController.getState().boards.find((b) => b.id === board.id);
  if (now !== board)
    throw new ToolError(
      `"${board.name}" changed while the question was open, so the backup is out of date and nothing was done. Ask again.`,
    );
  if (kind === 'archive') {
    if (!useBoardController.getState().archiveBoard(board.id))
      throw new ToolError('Not archived: there are too many archived boards. One must go first.');
    await whenSaved();
    return `The person accepted: "${board.name}" is archived (read-only). Backup: ${paths}.`;
  }
  await removeBoard(board);
  return `The person accepted: "${board.name}" is deleted. To bring it back, use board_restore. Backup: ${paths}.`;
}
