/**
 * `window.duckbord` for DuckBord inside Terminal_Duck (panel.ts). It runs in
 * the page, before anything of the app: what preload.ts is for the window,
 * with requests instead of Electron's messages.
 */
/// <reference lib="dom" />
import { terminalLink, type DesktopBridge, type ViewChange } from '@devbord/shared';
import type { PanelStart } from './panel';

declare global {
  var __duckbordPanel: PanelStart & { view: string; platform: string };
}

const { view, platform, settings, github } = globalThis.__duckbordPanel;

const post = (at: string, body: object) =>
  fetch(`/~panel/${at}`, { method: 'POST', body: JSON.stringify({ view, ...body }) });

const pack = (value: unknown) => {
  if (!(value instanceof Uint8Array)) return value;
  let text = '';
  // In pieces: a big document has more bytes than a call has arguments.
  for (let i = 0; i < value.length; i += 0x8000)
    text += String.fromCharCode(...value.subarray(i, i + 0x8000));
  return { base64: btoa(text) };
};
const unpack = (value: unknown) => {
  const { base64 } = (value ?? {}) as { base64?: unknown };
  if (typeof base64 !== 'string') return value;
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
};

async function send(name: string, args: unknown[]): Promise<unknown> {
  const response = await post('call', { name, args: args.map(pack) });
  const answer = (await response.json()) as unknown;
  if (response.ok) return unpack(answer);
  throw new Error((answer as { error?: string }).error ?? `DuckBord: ${response.status}`);
}

/** One write after another, in the order they were made: requests can overtake. */
let last: Promise<unknown> = Promise.resolve();
const inOrder = <T>(name: string, ...args: unknown[]): Promise<T> => {
  const next = last.then(() => send(name, args));
  last = next.catch(() => {});
  return next as Promise<T>;
};
const ask = <T>(name: string, ...args: unknown[]) => send(name, args) as Promise<T>;
const tell = (name: string, ...args: unknown[]) => void inOrder(name, ...args).catch(() => {});

const bridge: DesktopBridge = {
  platform,
  boards: {
    list: () => ask('boards:list'),
    get: (id) => ask('boards:get', id),
    save: (board, base) => inOrder('boards:save', board, base),
    remove: (id) => inOrder('boards:remove', id),
  },
  docs: {
    get: (key) => ask('docs:get', key),
    put: (key, state) => inOrder('docs:put', key, state),
    remove: (key) => inOrder('docs:remove', key),
  },
  calendar: {
    get: (boardId) => ask('calendar:get', boardId),
    create: (boardId) => ask('calendar:create', boardId),
    remove: (boardId) => ask('calendar:remove', boardId),
  },
  views: {
    onChange: (run) => void listen(run),
    share: (key, value) => tell('views:share', key, value),
    shareGithub: () => {},
  },
  panel: {
    github,
    errand: (errand) => tell('panel:errand', errand),
    askRemove: (boardId) => ask('panel:ask-remove', boardId),
  },
  agents: {
    // The window answers them.
    background: false,
    onShown: () => {},
    onCall: () => {},
    show: () => tell('panel:errand', { do: 'open', boardId: null }),
    ask: () => Promise.resolve(false),
  },
  terminal: {
    installed: () => Promise.resolve(true),
    // Terminal_Duck, which draws this page, takes the link before it goes anywhere.
    openCard: (boardId, card) => {
      const link = terminalLink(boardId, card);
      if (link) location.assign(link);
    },
  },
  setLocale: () => {},
  log: (level, message, detail) => tell('app:log', level, message, detail),
};

/** Asks what changed, again and again. */
async function listen(run: (change: ViewChange) => void) {
  for (;;) {
    try {
      const response = await post('changes', {});
      if (!response.ok) break;
      for (const change of (await response.json()) as ViewChange[]) run(change);
    } catch {
      break;
    }
  }
  // Something may have been missed: everything is read again.
  setTimeout(() => location.reload(), 1_000);
}

// Like another tab of the same browser: the choices of the person are here.
localStorage.clear();
for (const [key, value] of Object.entries(settings)) localStorage.setItem(key, value);
(globalThis as { duckbord?: DesktopBridge }).duckbord = bridge;
