/**
 * DuckBord on the web, linked to the MCP server of this computer.
 *
 * The page calls the server, never the other way: a WebSocket to 127.0.0.1,
 * only after the person paired this browser (`duckbord web pair` opens
 * DuckBord with a key in the address, after the #, which no server receives)
 * and said yes in the page. From then on both sides prove they have the key
 * before anything else is said (handshake.ts).
 *
 * One tab at a time holds the link (Web Locks), so an agent never talks to two
 * copies of the same boards.
 */
import type { AgentAnswer, AgentCall } from '@devbord/shared';
import { z } from 'zod';
import { isHex32, proofs, randomHex, sameText, sign } from './handshake';

/** The port of the MCP server for the web. The same in DuckBord_MCP. */
export const WEB_PORT = 47824;
const KEY = 'devbord:agents:key';
/** The key of a pairing link that was accepted and not used yet. */
const PAIRING = 'devbord:agents:pairing';
const LOCK = 'devbord-agents-link';
/** Sent in this tab when the browser is paired or unpaired. */
export const PAIRED_EVENT = 'devbord-agents-paired';

const RETRY_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

const read = (key: string) => {
  try {
    const value = localStorage.getItem(key);
    return isHex32(value) ? value : null;
  } catch {
    return null; // storage blocked: this browser cannot stay paired
  }
};

/** Starts a pairing the person accepted; the link uses it on its next try. */
export function acceptPairing(key: string) {
  localStorage.setItem(PAIRING, key);
  dispatchEvent(new Event(PAIRED_EVENT));
}

export const isPaired = () => read(KEY) !== null || read(PAIRING) !== null;

/** Ends it: this browser no longer answers agents. */
export function unpair() {
  localStorage.removeItem(KEY);
  localStorage.removeItem(PAIRING);
  dispatchEvent(new Event(PAIRED_EVENT));
}

const Hello = z.object({ nonce: z.string().regex(/^[0-9a-f]{64}$/) });
const Welcome = z.object({ proof: z.string().length(64) });
const Call = z.object({
  id: z.number().int(),
  kind: z.enum(['tool', 'step']),
  name: z.string().max(60),
  args: z.unknown(),
  agent: z.string().max(100),
});

type Answer = (call: AgentCall) => Promise<AgentAnswer>;

/**
 * One connection, from its opening to its end. Resolves when it closes; true
 * when it got to be linked.
 */
export function connect(
  key: string,
  pairing: boolean,
  answer: Answer,
  signal: AbortSignal,
  url = `ws://127.0.0.1:${WEB_PORT}/page`,
): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    let linked = false;
    let step: 'hello' | 'welcome' | 'open' = 'hello';
    let serverNonce = '';
    const pageNonce = randomHex();
    const stop = () => socket.close();
    // Does not wait for the socket to say it closed: a page that is leaving
    // may never hear it, and it would keep the link.
    const abort = () => {
      stop();
      resolve(linked);
    };
    signal.addEventListener('abort', abort, { once: true });

    const receive = async (raw: unknown) => {
      if (typeof raw !== 'string') return stop();
      const message: unknown = JSON.parse(raw);
      if (step === 'hello') {
        serverNonce = Hello.parse(message).nonce;
        step = 'welcome';
        const proof = await sign(key, proofs(serverNonce, pageNonce).page);
        socket.send(JSON.stringify({ nonce: pageNonce, proof, pairing }));
        return;
      }
      if (step === 'welcome') {
        const { proof } = Welcome.parse(message);
        const words = proofs(serverNonce, pageNonce);
        // Not our server: another program took its port. It gets nothing.
        if (!sameText(proof, await sign(key, words.server))) return stop();
        if (pairing) {
          localStorage.setItem(KEY, await sign(key, words.key));
          localStorage.removeItem(PAIRING);
        }
        step = 'open';
        linked = true;
        return;
      }
      const { id, ...call } = Call.parse(message);
      // Not awaited: a question to the person must not stop the other calls.
      void answer({ ...call, args: call.args }).then((a) => {
        if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ id, ...a }));
      });
    };

    // In order: a message waits until the one before it was checked.
    let last = Promise.resolve();
    socket.onmessage = (event) => {
      last = last.then(() => receive(event.data)).catch(stop);
    };
    socket.onclose = () => {
      signal.removeEventListener('abort', abort);
      resolve(linked);
    };
  });
}

/**
 * Keeps the link while this browser is paired. Returns how to end it.
 *
 * A page someone leaves in the same tab is not closed: the browser keeps it
 * frozen, to go back to it. It gives the link up, or agents would wait for a
 * page that cannot answer, and takes it again if the person comes back.
 */
export function startWebLink(answer: Answer): () => void {
  let stop = holdLink(answer);
  const leave = () => stop();
  const back = (event: PageTransitionEvent) => {
    if (event.persisted) stop = holdLink(answer);
  };
  addEventListener('pagehide', leave);
  addEventListener('pageshow', back);
  return () => {
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', back);
    stop();
  };
}

function holdLink(answer: Answer): () => void {
  const end = new AbortController();
  let wake = () => {};
  let connection = new AbortController();
  const changed = () => {
    connection.abort();
    wake();
  };
  addEventListener(PAIRED_EVENT, changed);

  const wait = (ms: number | null) =>
    new Promise<void>((resolve) => {
      const timer = ms === null ? undefined : setTimeout(resolve, ms);
      wake = () => {
        clearTimeout(timer);
        resolve();
      };
    });

  const run = async () => {
    let failures = 0;
    while (!end.signal.aborted) {
      const pairing = read(PAIRING);
      const key = pairing ?? read(KEY);
      if (!key) {
        await wait(null);
        continue;
      }
      connection = new AbortController();
      const linked = await connect(key, pairing !== null, answer, connection.signal);
      if (end.signal.aborted) return;
      failures = linked ? 0 : failures + 1;
      // A pairing link works once and for a short time: a stale one is dropped.
      if (pairing && !linked && failures >= 3) localStorage.removeItem(PAIRING);
      await wait(RETRY_MS[Math.min(failures, RETRY_MS.length - 1)]!);
    }
  };
  // Without Web Locks (old browsers) every tab would link: better none.
  if ('locks' in navigator)
    void navigator.locks.request(LOCK, { signal: end.signal }, run).catch(() => {});

  return () => {
    removeEventListener(PAIRED_EVENT, changed);
    connection.abort();
    end.abort();
    wake();
  };
}
