/**
 * DuckBord inside Terminal_Duck: the same page as the window, with the same
 * boards, drawn in the side panel of the terminal.
 *
 * Terminal_Duck gives the page an address of its own (duckbord.localhost) that
 * exists only inside that panel, and hands every request over to here through
 * the door of the agents (agentDoor.ts). There is no network port, so no other
 * page and no other computer can reach it, and the page is always the one of
 * this DuckBord.
 *
 *   GET  /…                 a file of the app
 *   GET  /~panel/bridge.js  window.duckbord for that page (panelPage.ts)
 *   POST /~panel/call       one call of that bridge
 *   POST /~panel/changes    what the window changed; waits until there is something
 *
 * What never goes to the panel: the accounts (GitHub, Google, Slack…). The
 * panel asks the window to use them (PanelErrand). And it deletes a board only
 * after the person says yes in a dialog of the system.
 */
import type { PanelErrand, ViewChange } from '@devbord/shared';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import type { View, Views } from './views';

/** How long a request for changes waits, well below the limit of the door. */
const WAIT_MS = 25_000;
/** A panel that asked for nothing in this time was closed. */
const GONE_MS = 60_000;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
};

export interface PanelResponse {
  status: number;
  type: string;
  /** The body: as text, or in base64 when it is not text. */
  text?: string;
  base64?: string;
}

/** What the page starts with, taken from the window. */
export interface PanelStart {
  settings: Record<string, string>;
  github: unknown;
}

export interface PanelOptions {
  views: Views;
  /** A file of the web app, or null when there is none. */
  file(name: string): Promise<Buffer | null>;
  /** The code of panelPage.ts, built. */
  script(): string;
  start(): Promise<PanelStart>;
  /** What the bridge offers, by the name of its channel: the same as the window's. */
  calls: Record<string, (view: View, ...args: unknown[]) => unknown>;
  askRemove(boardId: unknown): Promise<boolean>;
  errand(errand: PanelErrand): void;
  log(message: string, detail?: string): void;
  waitMs?: number;
  goneMs?: number;
}

interface PanelView extends View {
  changes: ViewChange[];
  /** Ends the request that waits for changes. */
  wake: () => void;
  gone: NodeJS.Timeout;
  /** Boards the person said yes to delete. */
  removable: Set<string>;
}

const sameSubject = (a: ViewChange, b: ViewChange) =>
  a.kind === b.kind &&
  (a.kind === 'board'
    ? a.id === (b as typeof a).id
    : a.kind === 'github' || a.key === (b as typeof a).key);

/** Bytes do not fit in JSON as they are. */
const pack = (value: unknown) =>
  value instanceof Uint8Array ? { base64: Buffer.from(value).toString('base64') } : value;
const unpack = (value: unknown) => {
  const { base64 } = (value ?? {}) as { base64?: unknown };
  return typeof base64 === 'string' ? new Uint8Array(Buffer.from(base64, 'base64')) : value;
};

/** The board a document belongs to (see docKey and undo.ts in the web app). */
const boardOfDoc = (key: unknown) => String(key).replace(/^(sketch|agent-undo):/, '');

const json = (value: unknown, status = 200): PanelResponse => ({
  status,
  type: 'application/json',
  text: JSON.stringify(value ?? null),
});
const missing: PanelResponse = { status: 404, type: 'text/plain', text: 'Not found' };

export function createPanel(options: PanelOptions) {
  const { views, calls, log } = options;
  const waitMs = options.waitMs ?? WAIT_MS;
  const goneMs = options.goneMs ?? GONE_MS;
  const open = new Map<string, PanelView>();

  function close(id: string) {
    const view = open.get(id);
    if (!view) return;
    open.delete(id);
    views.drop(view);
    clearTimeout(view.gone);
    view.wake();
    if (!open.size) options.errand({ do: 'watch', boardId: null });
  }
  const stillThere = (id: string, view: PanelView) => {
    clearTimeout(view.gone);
    view.gone = setTimeout(() => close(id), goneMs);
    view.gone.unref();
  };

  async function bridge(): Promise<PanelResponse> {
    const id = randomBytes(16).toString('hex');
    const view: PanelView = {
      changes: [],
      wake: () => {},
      gone: setTimeout(() => {}, 0),
      removable: new Set(),
      tell(change) {
        // Only the last word on each thing: the page reads it again anyway.
        view.changes = [...view.changes.filter((c) => !sameSubject(c, change)), change];
        view.wake();
      },
    };
    open.set(id, view);
    // Before anything is read: a change from now on is not missed.
    views.add(view);
    stillThere(id, view);
    const start = { view: id, platform: process.platform, ...(await options.start()) };
    // `<` escaped: a setting with "</script>" stays text.
    const data = JSON.stringify(start).replace(/</g, '\\u003c');
    return {
      status: 200,
      type: TYPES['.js']!,
      text: `globalThis.__duckbordPanel=${data};\n${options.script()}`,
    };
  }

  async function changes(view: PanelView): Promise<PanelResponse> {
    if (!view.changes.length)
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, waitMs);
        view.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    view.wake = () => {};
    return json(view.changes.splice(0));
  }

  async function call(view: PanelView, name: unknown, args: unknown): Promise<PanelResponse> {
    const list = Array.isArray(args) ? args.map(unpack) : [];
    try {
      if (name === 'panel:errand') return json(options.errand(list[0] as PanelErrand));
      if (name === 'panel:ask-remove') {
        const yes = await options.askRemove(list[0]);
        if (yes) view.removable.add(String(list[0]));
        return json(yes);
      }
      const run = typeof name === 'string' && Object.hasOwn(calls, name) ? calls[name] : undefined;
      if (!run) return missing;
      const removes = name === 'boards:remove' || name === 'docs:remove';
      const board = name === 'docs:remove' ? boardOfDoc(list[0]) : String(list[0]);
      if (removes && !view.removable.has(board) && views.hasBoard(board))
        return json({ error: 'The person did not say yes to delete it.' }, 403);
      return json(pack(await run(view, ...list)));
    } catch (err) {
      log(`A call of the panel failed: ${String(name)}`, String(err));
      return json({ error: String(err) }, 500);
    }
  }

  async function file(name: string): Promise<PanelResponse> {
    const bytes = await options.file(name);
    if (!bytes) return missing;
    const type = TYPES[path.extname(name)] ?? 'application/octet-stream';
    if (name === 'index.html')
      return {
        status: 200,
        type,
        // First of all: the page reads the settings of the person as it starts.
        text: bytes
          .toString('utf8')
          .replace('<head>', '<head><script src="/~panel/bridge.js"></script>'),
      };
    return /^text\/|json|svg/.test(type)
      ? { status: 200, type, text: bytes.toString('utf8') }
      : { status: 200, type, base64: bytes.toString('base64') };
  }

  return {
    /** Whether Terminal_Duck has DuckBord on screen. */
    inUse: () => open.size > 0,

    async answer(request: unknown): Promise<PanelResponse> {
      const { method, path: at, body } = (request ?? {}) as Record<string, unknown>;
      if (typeof at !== 'string') return missing;
      const { pathname } = new URL(at, 'http://panel');
      if (method === 'GET') {
        if (pathname === '/~panel/bridge.js') return bridge();
        return file(decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html');
      }
      if (method !== 'POST' || typeof body !== 'string') return missing;
      const { view: id, name, args } = JSON.parse(body) as Record<string, unknown>;
      const view = open.get(String(id));
      // Closed for this side: the page starts again, with everything read again.
      if (!view) return json({ error: 'This panel was closed.' }, 410);
      stillThere(String(id), view);
      if (pathname === '/~panel/changes') return changes(view);
      if (pathname === '/~panel/call') return call(view, name, args);
      return missing;
    },
  };
}

export type Panel = ReturnType<typeof createPanel>;
