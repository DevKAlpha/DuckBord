/**
 * The door of AI agents into the desktop app. The MCP server (DuckBord_MCP,
 * part of Terminal_Duck) comes in here, on this computer only: a named pipe on
 * Windows, a socket file elsewhere. No network port, so no web page and no
 * other computer can reach it.
 *
 * Who may come in:
 * - Only programs of the same person. The name of the pipe and a key, both new
 *   on every start, are in a file of their data folder (door.json).
 * - Both sides prove they have the key by signing the other's random number.
 *   The key itself never goes through the pipe, so a program that takes the
 *   pipe's name learns nothing.
 * - The person says yes once, in a dialog (see main.ts).
 *
 * One JSON message per line:
 *
 *   DuckBord  { duckbord: 1, nonce }
 *   server    { nonce, proof, agent }
 *   DuckBord  { proof, version, catalog: "sha256 of the catalog" }
 *   server    { id, kind: "tool" | "step" | "catalog" | "page", name, args }
 *   DuckBord  { id, ok, text, data? }
 *
 * "page" is a request of DuckBord's page in the side panel of Terminal_Duck
 * (panel.ts). No tool of an agent makes one.
 *
 * The words that are signed are in DuckBord_MCP (src/handshake.rs) too.
 */
import type { AgentAnswer, AgentCall } from '@devbord/shared';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

/** Grows when an old MCP server could no longer talk to this DuckBord. */
const PROTOCOL = 1;
const CONNECTIONS_MAX = 32;
/** Longest line before and after the handshake (a backup travels in one). */
const HELLO_MAX = 4 * 1024;
const LINE_MAX = 96 * 1024 * 1024;
const HEX32 = /^[0-9a-f]{64}$/;

export interface DoorLimits {
  /** Time to finish the handshake. */
  handshakeMs: number;
  /** How long a call waits for the person's yes before it says so. */
  consentMs: number;
}

export interface DoorOptions {
  dir: string;
  version: string;
  /** What agents can do here, for a server that carries an older copy. */
  catalog: string;
  /** Whether the person lets agents in; may ask them. Asked for every call. */
  allow(agent: string): Promise<boolean>;
  answer(call: AgentCall): Promise<AgentAnswer>;
  /** Answers the page in the side panel of Terminal_Duck. */
  panel(request: unknown): Promise<unknown>;
  log(message: string, detail?: string): void;
  limits?: Partial<DoorLimits>;
}

export interface AgentDoor {
  open(): Promise<void>;
  close(): void;
}

/** One line of text for a dialog, without the characters that hide or reorder it. */
export const plain = (s: string, max: number) =>
  s
    .replace(
      /[\p{Cc}\u061c\u180e\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e0fff}]/gu,
      ' ',
    )
    .trim()
    .slice(0, max);

/** What each side signs. The labels keep one proof from working as the other. */
export const proofOf = (
  key: Buffer,
  side: 'client' | 'server',
  serverNonce: string,
  clientNonce: string,
) =>
  createHmac('sha256', key).update(`duckbord-${side}|${serverNonce}|${clientNonce}`).digest('hex');

const same = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Splits what arrives into lines, without joining it again for every piece. */
function lines(socket: net.Socket, max: () => number, onLine: (line: string) => void) {
  let pieces: Buffer[] = [];
  let size = 0;
  socket.on('data', (chunk: Buffer) => {
    let rest = chunk;
    for (let end = rest.indexOf(10); end !== -1 && !socket.destroyed; end = rest.indexOf(10)) {
      if (size + end > max()) return void socket.destroy();
      const line = Buffer.concat([...pieces, rest.subarray(0, end)]).toString('utf8');
      pieces = [];
      size = 0;
      rest = rest.subarray(end + 1);
      onLine(line);
    }
    size += rest.length;
    if (size > max()) return void socket.destroy();
    if (rest.length) pieces.push(rest);
  });
}

export function createAgentDoor(options: DoorOptions): AgentDoor {
  const { dir, version, catalog, log } = options;
  const limits: DoorLimits = { handshakeMs: 5_000, consentMs: 45_000, ...options.limits };
  const file = path.join(dir, 'door.json');
  const key = randomBytes(32);
  const catalogHash = createHash('sha256').update(catalog).digest('hex');
  const open = new Set<net.Socket>();

  const denied: AgentAnswer = {
    ok: false,
    text: 'The person does not let AI agents use DuckBord. Only they can change it, in the File menu of DuckBord (press Alt to see it). Do not insist.',
  };
  const waiting: AgentAnswer = {
    ok: false,
    text: 'DuckBord is asking the person, in a dialog on their screen, whether AI agents may use it. Tell them, and try again when they have answered.',
  };

  async function reply(message: Record<string, unknown>, agent: string): Promise<AgentAnswer> {
    const { kind, name, args } = message;
    if (kind === 'catalog') return { ok: true, text: '', data: catalog };
    if ((kind !== 'tool' && kind !== 'step' && kind !== 'page') || typeof name !== 'string')
      return { ok: false, text: 'DuckBord does not understand its MCP server. Update both.' };
    let timer: NodeJS.Timeout | undefined;
    const permission = await Promise.race([
      options.allow(agent),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), limits.consentMs);
      }),
    ]).finally(() => clearTimeout(timer));
    if (permission === null) return waiting;
    if (!permission) return denied;
    if (kind === 'page') return { ok: true, text: '', data: await options.panel(args) };
    return options.answer({ kind, name, args, agent });
  }

  function welcome(socket: net.Socket) {
    if (open.size >= CONNECTIONS_MAX) return void socket.destroy();
    open.add(socket);
    const nonce = randomBytes(32).toString('hex');
    /** Null until the other side proved who it is. */
    let agent: string | null = null;
    const late = setTimeout(() => socket.destroy(), limits.handshakeMs);
    const send = (message: unknown) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
    };

    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      clearTimeout(late);
      open.delete(socket);
    });
    lines(
      socket,
      () => (agent === null ? HELLO_MAX : LINE_MAX),
      (line) => {
        let message: Record<string, unknown>;
        try {
          message = JSON.parse(line) as Record<string, unknown>;
          if (typeof message !== 'object' || message === null) throw new Error();
        } catch {
          return void socket.destroy();
        }
        if (agent === null) {
          const { nonce: theirs, proof, agent: name } = message;
          if (
            typeof theirs !== 'string' ||
            typeof proof !== 'string' ||
            !HEX32.test(theirs) ||
            !same(proof, proofOf(key, 'client', nonce, theirs))
          ) {
            log('A program without the key was turned away');
            return void socket.destroy();
          }
          clearTimeout(late);
          agent = plain(typeof name === 'string' ? name : '', 30) || 'AI';
          const mine = proofOf(key, 'server', nonce, theirs);
          return send({ proof: mine, version, catalog: catalogHash });
        }
        const { id } = message;
        if (typeof id !== 'number') return void socket.destroy();
        void reply(message, agent).then(
          (answer) => send({ id, ...answer }),
          (err: unknown) => {
            log('A call of an agent failed', String(err));
            send({ id, ok: false, text: 'DuckBord failed at that. Its error log says why.' });
          },
        );
      },
    );
    send({ duckbord: PROTOCOL, nonce });
  }

  const server = net.createServer(welcome);
  server.on('error', (err) => log('The door for AI agents could not open', err.message));

  return {
    async open() {
      const id = randomBytes(16).toString('hex');
      const address =
        process.platform === 'win32'
          ? `\\\\.\\pipe\\duckbord-${id}`
          : path.join(dir, `${id.slice(0, 12)}.sock`);
      try {
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        // What a DuckBord that crashed left behind.
        for (const old of fs.readdirSync(dir))
          if (old === 'door.json' || old.startsWith('door.json.') || old.endsWith('.sock'))
            fs.rmSync(path.join(dir, old), { force: true });
        await new Promise<void>((resolve, reject) => {
          server.once('error', reject);
          server.listen(address, () => {
            server.off('error', reject);
            resolve();
          });
        });
        // Whole or not at all: the server may be looking for it right now.
        const draft = `${file}.${id}`;
        fs.writeFileSync(
          draft,
          JSON.stringify({ duckbord: PROTOCOL, address, key: key.toString('hex') }),
          { mode: 0o600, flag: 'wx' },
        );
        fs.renameSync(draft, file);
      } catch (err) {
        log('AI agents cannot reach DuckBord', String(err));
      }
    },
    close() {
      server.close();
      for (const socket of open) socket.destroy();
      fs.rmSync(file, { force: true });
    },
  };
}
