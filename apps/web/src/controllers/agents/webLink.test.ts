import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startWebLink } from './webLink';

/** The sockets the page opened, and whether each one is still open. */
let sockets: { open: boolean }[] = [];
/** How many pages hold the lock: another tab only links when it is free. */
let holding = 0;

beforeEach(() => {
  sockets = [];
  holding = 0;
  localStorage.setItem('devbord:agents:key', 'a'.repeat(64));
  vi.stubGlobal(
    'WebSocket',
    class {
      static OPEN = 1;
      open = true;
      constructor() {
        sockets.push(this);
      }
      // As in a page that is leaving: it never says that it closed.
      close() {
        this.open = false;
      }
    },
  );
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: {
      request: async (_name: string, _options: unknown, run: () => Promise<void>) => {
        holding++;
        await run().finally(() => holding--);
      },
    },
  });
});

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'locks');
});

const go = async (type: 'pagehide' | 'pageshow', persisted: boolean) => {
  dispatchEvent(Object.assign(new Event(type), { persisted }));
  await Promise.resolve();
  await vi.waitFor(() => expect(holding).toBe(type === 'pagehide' ? 0 : 1));
};

it('gives the link up when the person leaves, and takes it again when they come back', async () => {
  const stop = startWebLink(() => Promise.resolve({ ok: true, text: '' }));
  expect([sockets.map((s) => s.open), holding]).toEqual([[true], 1]);
  await go('pagehide', true);
  expect(sockets.map((s) => s.open)).toEqual([false]);
  await go('pageshow', true);
  expect(sockets.map((s) => s.open)).toEqual([false, true]);
  // The first time a page is shown it is not coming back: one link is enough.
  await go('pageshow', false);
  expect(sockets).toHaveLength(2);
  stop();
  await vi.waitFor(() => expect(holding).toBe(0));
  await go('pagehide', true);
  expect(sockets.map((s) => s.open)).toEqual([false, false]);
});
