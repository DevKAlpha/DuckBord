/** What every tool for AI agents is made of. The tools are in tools.ts. */
import { z } from 'zod';
import type { Board } from '@devbord/shared';
import { useBoardController, whenSaved } from '../boardController';
import { syncClosedTeamBoard } from './documents';
import type { Question } from './person';
import { ToolError } from './refs';

/** The answer for the agent, or a question for the person that must come first. */
export type Result = string | Question;

export interface AgentTool {
  name: string;
  title: string;
  description: string;
  input: z.ZodType;
  /** Only reads: the agent's program may run it without asking. */
  reads?: boolean;
  /** Can lose something: the agent's program should ask first. */
  destroys?: boolean;
  /** Reaches other services. */
  world?: boolean;
  /**
   * Answered by the MCP server, which takes the steps around it (backups,
   * guides). It is listed here so the catalog stays in one place.
   */
  server?: boolean;
  run?: (args: never, agent: string) => Result | Promise<Result>;
}

/** Keeps the type of the arguments between `input` and `run`. */
export const tool = <S extends z.ZodType>(
  def: Omit<AgentTool, 'input' | 'run'> & {
    input: S;
    run?: (args: z.output<S>, agent: string) => Result | Promise<Result>;
  },
): AgentTool => def;

export const board = z
  .string()
  .max(200)
  .optional()
  .describe('Name or id of the board. Omit it in a project linked to a board.');
export const cardRef = z.union([z.string().max(100), z.number().int()]);

/** Most changes in one call. */
export const CHANGES_MAX = 50;

/** The value of an argument this change cannot go without. */
export function need<T extends { do: string }, K extends keyof T>(
  change: T,
  key: K,
): NonNullable<T[K]> {
  const value = change[key];
  if (value === undefined || value === null)
    throw new ToolError(`"${change.do}" needs "${String(key)}".`);
  return value;
}

/** Runs each change; says which one failed when there are several. */
export function each<C extends { do: string }>(
  changes: readonly C[],
  run: (change: C) => string,
): string[] {
  return changes.map((c, i) => {
    try {
      return run(c);
    } catch (e) {
      if (!(e instanceof ToolError) || changes.length === 1) throw e;
      throw new ToolError(`Nothing was changed: number ${i + 1} (${c.do}) failed. ${e.message}`);
    }
  });
}

export const listed = (lines: readonly string[]) => lines.map((l) => `- ${l}`).join('\n');

/** Tells DuckBord's other tabs what an agent changed (see door.ts). */
let announcer: (boards: Board[]) => void = () => {};
export const setAnnouncer = (run: typeof announcer) => {
  announcer = run;
};
export const announce = (boards: Board[]) => announcer(boards);

/** Stores and shares boards an agent just changed. */
export async function settle(changed: Board[]) {
  await whenSaved();
  if (useBoardController.getState().error)
    throw new ToolError('DuckBord could not save. The person sees the error in the app.');
  for (const b of changed) await syncClosedTeamBoard(b);
  announce(changed);
}
