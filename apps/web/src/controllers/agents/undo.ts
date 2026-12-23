/**
 * The way back from what an AI agent did: before each change the boards it
 * touches are kept as they were, the last UNDO_SIZE times. Stored next to the
 * boards, so it still works after DuckBord closes.
 *
 * Undoing never erases what someone else did later: it only works while the
 * boards are exactly as the agent left them.
 */
import { BoardSchema, type Board } from '@devbord/shared';
import { docStore } from '../../models/collab/docStore';
import { useBoardController, whenSaved } from '../boardController';
import { ToolError } from './refs';

export const UNDO_SIZE = 5;

interface Step {
  agent: string;
  at: string;
  /** What was asked, for the agent that undoes it. */
  what: string;
  before: Board[];
  /** `updatedAt` each board was left with, by id. */
  after: Record<string, string>;
}

const keyOf = (boardId: string) => `agent-undo:${boardId}`;

async function read(boardId: string): Promise<Step[]> {
  const bytes = await docStore.get(keyOf(boardId));
  if (!bytes) return [];
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as Step[];
  } catch {
    return [];
  }
}

const write = (boardId: string, steps: Step[]) =>
  docStore.put(keyOf(boardId), new TextEncoder().encode(JSON.stringify(steps)));

/** Keeps `before` as the way back of a change the agent just made to `boardId`. */
export async function remember(boardId: string, agent: string, what: string, before: Board[]) {
  const { boards } = useBoardController.getState();
  const after = Object.fromEntries(
    before.flatMap(({ id }) => {
      const now = boards.find((b) => b.id === id);
      return now ? [[id, now.updatedAt]] : [];
    }),
  );
  const step: Step = { agent, at: new Date().toISOString(), what, before, after };
  await write(boardId, [...(await read(boardId)), step].slice(-UNDO_SIZE));
}

/** Undoes the last change an agent made to the board. Returns what it was. */
export async function undoLast(boardId: string): Promise<{ what: string; boards: Board[] }> {
  const steps = await read(boardId);
  const last = steps.at(-1);
  if (!last) throw new ToolError('No change of an agent is left to undo on this board.');
  const { boards, putBack } = useBoardController.getState();
  const moved = last.before.filter(
    (b) => boards.find((x) => x.id === b.id)?.updatedAt !== last.after[b.id],
  );
  if (moved.length)
    throw new ToolError(
      `Not undone: ${moved.map((b) => `"${b.name}"`).join(', ')} changed after the agent. Undoing would erase that. Fix it with a new change instead.`,
    );
  // Read back from storage: checked like everything that comes from there.
  const before = last.before.map((b) => BoardSchema.parse(b));
  putBack(before);
  await whenSaved();
  // The step before this one expects the board as this one found it.
  const now = useBoardController.getState().boards;
  const rest = steps.slice(0, -1);
  const previous = rest.at(-1);
  if (previous)
    for (const b of before)
      if (previous.after[b.id] === b.updatedAt)
        previous.after[b.id] = now.find((x) => x.id === b.id)!.updatedAt;
  await write(boardId, rest);
  return { what: last.what, boards: before.flatMap((b) => now.find((x) => x.id === b.id) ?? []) };
}

/** Forgets the board's ways back (it was deleted). */
export const forgetUndo = (boardId: string) => docStore.remove(keyOf(boardId));
