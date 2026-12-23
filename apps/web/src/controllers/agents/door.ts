/**
 * Where the calls of AI agents come in. In the desktop app they arrive from
 * the main process (window.duckbord.agents), which already checked who calls
 * and that the person allows it. On the web they come from the MCP server on
 * this computer (webLink.ts), after both sides proved they were paired.
 *
 * One change at a time: agents call in parallel, and two changes of the same
 * board must not cross. Questions to the person wait outside of the line, so
 * they do not stop the rest.
 */
import type { AgentAnswer, AgentCall } from '@devbord/shared';
import { z } from 'zod';
import { desktop } from '../../models/desktop';
import { boardRepository } from '../../models/repositories';
import { BoardLimitError, useBoardController } from '../boardController';
import { backupOf, restoreBackup, sha256 } from './backup';
import { boardOf, ToolError } from './refs';
import { ask, plain, prepare } from './removal';
import { AGENT_TOOLS, setAnnouncer } from './tools';
import { startWebLink } from './webLink';

/** The longest answer to an agent: more would flood its context. */
const TEXT_MAX = 60_000;

let line: Promise<unknown> = Promise.resolve();
const inLine = <T>(run: () => Promise<T>): Promise<T> => {
  const next = line.then(run, run);
  line = next.catch(() => {});
  return next;
};

const Ref = z.strictObject({ board: z.string().max(200).optional() });

/** What the MCP server asks around a backup. Agents cannot name these. */
const STEPS: Record<string, (args: unknown, agent: string) => Promise<AgentAnswer>> = {
  prepare: (args) =>
    inLine(async () => {
      const { board, kind } = Ref.extend({ kind: z.enum(['delete', 'archive']) }).parse(args);
      const { text, ...data } = await prepare(board, kind);
      return { ok: true, text, data };
    }),
  ask: async (args, agent) => {
    const { ticket, saved } = z
      .strictObject({
        ticket: z.string().max(100),
        saved: z
          .array(z.strictObject({ path: z.string().max(1_000), sha256: z.string().length(64) }))
          .min(1)
          .max(4),
      })
      .parse(args);
    return { ok: true, text: await ask(ticket, saved, agent) };
  },
  backup: (args) =>
    inLine(async () => {
      const board = boardOf(Ref.parse(args).board);
      const { text, privateText } = await backupOf(board);
      return {
        ok: true,
        text: '',
        data: {
          name: board.name,
          copy: { text, sha256: await sha256(text) },
          privateCopy: privateText && { text: privateText, sha256: await sha256(privateText) },
        },
      };
    }),
  restore: (args) =>
    inLine(async () => {
      const { text } = z.strictObject({ text: z.string() }).parse(args);
      const { board, copy } = await restoreBackup(text);
      return {
        ok: true,
        text: copy
          ? `The board still exists, so the backup came back as "${board.name}" (id ${board.id}).`
          : `"${board.name}" is back, as it was in the backup (id ${board.id}).`,
      };
    }),
};

async function runTool(name: string, args: unknown, agent: string): Promise<AgentAnswer> {
  const tool = AGENT_TOOLS.find((each) => each.name === name);
  if (!tool?.run) throw new ToolError(`DuckBord has no tool called ${plain(name, 60)}.`);
  const input = tool.input.safeParse(args ?? {});
  if (!input.success) throw new ToolError(z.prettifyError(input.error));
  const run = tool.run as (args: unknown, agent: string) => string | Promise<string>;
  const text = await inLine(async () => run(input.data, agent));
  return {
    ok: true,
    text:
      text.length > TEXT_MAX
        ? `${text.slice(0, TEXT_MAX)}\n(Cut here: it was too long. Read one column, or filter.)`
        : text,
  };
}

/** Answers one call. Never throws: what went wrong is part of the answer. */
export async function answerAgent(call: AgentCall): Promise<AgentAnswer> {
  const agent = plain(call.agent, 30).trim() || 'AI agent';
  try {
    if (useBoardController.getState().status !== 'ready')
      throw new ToolError('DuckBord could not open its boards. The person sees why in the app.');
    if (call.kind === 'tool') return await runTool(call.name, call.args, agent);
    const step = Object.hasOwn(STEPS, call.name) ? STEPS[call.name] : undefined;
    if (!step) throw new ToolError('This DuckBord is older than its MCP server. Update DuckBord.');
    return await step(call.args, agent);
  } catch (e) {
    if (e instanceof ToolError || e instanceof BoardLimitError)
      return { ok: false, text: e.message };
    if (e instanceof z.ZodError) return { ok: false, text: z.prettifyError(e) };
    // The details stay in the log: they may name files or data of the person.
    console.error('[devbord] An agent call failed', e);
    return {
      ok: false,
      text: 'DuckBord failed at that. The error log of the app has the details.',
    };
  }
}

/** Boards an agent changed in another tab of this browser. */
const CHANNEL = 'devbord-agents';

/**
 * Keeps the tabs of a browser in step: each one has the boards in memory and
 * saves them whole, so one that missed an agent's change would erase it.
 */
function watchOtherTabs(): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {};
  const channel = new BroadcastChannel(CHANNEL);
  // One by one, not a reload: the person may be writing in this tab.
  channel.onmessage = async ({ data }: MessageEvent<string[]>) => {
    for (const id of data) {
      const board = await boardRepository.get(id);
      if (board) useBoardController.getState().receiveBoard(board);
    }
  };
  setAnnouncer((boards) => boards.length && channel.postMessage(boards.map((b) => b.id)));
  return () => {
    setAnnouncer(() => {});
    channel.close();
  };
}

/** Opens the door once the boards are loaded. Returns how to close it. */
export function openAgentDoor(): () => void {
  if (desktop) {
    desktop.agents?.onCall(answerAgent);
    return () => {};
  }
  const stopTabs = watchOtherTabs();
  const stopLink = startWebLink(answerAgent);
  return () => {
    stopTabs();
    stopLink();
  };
}
