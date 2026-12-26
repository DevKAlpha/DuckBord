import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AgentAnswer, AgentCall } from '@devbord/shared';
import { createAgentDoor, plain, proofOf, type DoorOptions } from './agentDoor';

const cleanup: (() => unknown)[] = [];
afterEach(async () => {
  for (const undo of cleanup.splice(0).reverse()) await undo();
});

async function setup(options: Partial<DoorOptions> = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'duckbord-door-'));
  const answer = vi.fn(async (call: AgentCall): Promise<AgentAnswer> => ({
    ok: true,
    text: `did ${call.name}`,
  }));
  const log = vi.fn();
  const door = createAgentDoor({
    dir,
    version: '1',
    catalog: '{"tools":[]}\n',
    allow: async () => true,
    answer,
    panel: async (request) => ({ asked: request }),
    log,
    limits: { handshakeMs: 300, consentMs: 100 },
    ...options,
  });
  await door.open();
  cleanup.push(
    () => fs.rmSync(dir, { recursive: true, force: true }),
    () => door.close(),
  );
  const file = path.join(dir, 'door.json');
  const { address, key } = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
  return { door, dir, file, address: address!, key: Buffer.from(key!, 'hex'), answer, log };
}

/** A program that talks to the door, one line at a time. */
function visitor(address: string) {
  const socket = net.connect(address);
  cleanup.push(() => socket.destroy());
  const got: string[] = [];
  const waiting: ((line: string | null) => void)[] = [];
  let rest = '';
  const closed = new Promise<void>((resolve) => socket.on('close', () => resolve()));
  socket.on('error', () => {});
  socket.on('data', (chunk) => {
    rest += chunk.toString('utf8');
    for (let end = rest.indexOf('\n'); end !== -1; end = rest.indexOf('\n')) {
      const line = rest.slice(0, end);
      rest = rest.slice(end + 1);
      const next = waiting.shift();
      if (next) next(line);
      else got.push(line);
    }
  });
  void closed.then(() => waiting.splice(0).forEach((next) => next(null)));
  return {
    socket,
    closed,
    send: (message: unknown) => socket.write(`${JSON.stringify(message)}\n`),
    async read(): Promise<Record<string, unknown>> {
      const line = got.shift() ?? (await new Promise<string | null>((r) => waiting.push(r)));
      if (line === null) throw new Error('closed');
      return JSON.parse(line) as Record<string, unknown>;
    },
  };
}

async function enter(address: string, key: Buffer, agent = 'Claude Code') {
  const v = visitor(address);
  const { nonce } = (await v.read()) as { nonce: string };
  const mine = randomBytes(32).toString('hex');
  v.send({ nonce: mine, proof: proofOf(key, 'client', nonce, mine), agent });
  const welcome = await v.read();
  expect(welcome.proof).toBe(proofOf(key, 'server', nonce, mine));
  return { ...v, welcome };
}

describe('the door of AI agents', () => {
  it('answers a program that has the key, several calls at once', async () => {
    const { address, key, answer } = await setup();
    const v = await enter(address, key);
    v.send({ id: 1, kind: 'tool', name: 'boards_list', args: {} });
    v.send({ id: 2, kind: 'step', name: 'backup', args: { board: 'Ñ' } });
    const answers = [await v.read(), await v.read()].sort((a, b) => Number(a.id) - Number(b.id));
    expect(answers).toEqual([
      { id: 1, ok: true, text: 'did boards_list' },
      { id: 2, ok: true, text: 'did backup' },
    ]);
    expect(answer).toHaveBeenLastCalledWith({
      kind: 'step',
      name: 'backup',
      args: { board: 'Ñ' },
      agent: 'Claude Code',
    });
  });

  it('turns away a program without the key, before any call', async () => {
    const { address, key, answer } = await setup();
    const wrong = visitor(address);
    const { nonce } = (await wrong.read()) as { nonce: string };
    const mine = randomBytes(32).toString('hex');
    wrong.send({ nonce: mine, proof: proofOf(randomBytes(32), 'client', nonce, mine) });
    wrong.send({ id: 1, kind: 'tool', name: 'boards_list' });
    await wrong.closed;

    // Nor the proof of another conversation, nor the door's own one sent back.
    for (const proof of [
      proofOf(key, 'client', randomBytes(32).toString('hex'), mine),
      'server',
      undefined,
    ]) {
      const v = visitor(address);
      const hello = (await v.read()) as { nonce: string };
      v.send({
        nonce: mine,
        proof: proof === 'server' ? proofOf(key, 'server', hello.nonce, mine) : proof,
      });
      await v.closed;
    }
    const impatient = visitor(address);
    impatient.send({ id: 1, kind: 'tool', name: 'boards_list' });
    await impatient.closed;
    expect(answer).not.toHaveBeenCalled();
  });

  it('does not wait for a program that says nothing, nor reads one that says too much', async () => {
    const { address } = await setup();
    await visitor(address).closed;
    const long = visitor(address);
    long.socket.write('x'.repeat(10_000));
    await long.closed;
  });

  it('lets in only as many as it can attend', async () => {
    const { address } = await setup({ limits: { handshakeMs: 3_000 } });
    const inside = Array.from({ length: 32 }, () => visitor(address));
    await Promise.all(inside.map((v) => v.read()));
    await visitor(address).closed;
  });

  it('says so while the person has not answered, and when they said no', async () => {
    let decide: (yes: boolean) => void = () => {};
    const allow = vi.fn(() => new Promise<boolean>((resolve) => (decide = resolve)));
    const { address, key, answer } = await setup({ allow });
    const v = await enter(address, key, 'Evil\u202e\nagent');
    v.send({ id: 1, kind: 'tool', name: 'boards_list' });
    expect((await v.read()).text).toContain('asking the person');
    expect(allow).toHaveBeenCalledWith('Evil  agent');
    v.send({ id: 2, kind: 'tool', name: 'boards_list' });
    await vi.waitFor(() => expect(allow).toHaveBeenCalledTimes(2));
    decide(false);
    expect((await v.read()).text).toContain('does not let');
    expect(answer).not.toHaveBeenCalled();
    // The catalog says nothing about the person: it does not need their yes.
    v.send({ id: 3, kind: 'catalog' });
    expect(await v.read()).toMatchObject({ id: 3, data: '{"tools":[]}\n' });
  });

  it('stops answering an open conversation when the person changes their mind', async () => {
    let allowed = true;
    const { address, key, answer } = await setup({ allow: async () => allowed });
    const v = await enter(address, key);
    v.send({ id: 1, kind: 'tool', name: 'boards_list' });
    expect(await v.read()).toMatchObject({ ok: true });
    allowed = false;
    v.send({ id: 2, kind: 'tool', name: 'boards_list' });
    expect(await v.read()).toMatchObject({ ok: false });
    expect(answer).toHaveBeenCalledTimes(1);
  });

  it('answers the page of Terminal_Duck under the same yes, and never as an agent', async () => {
    let allowed = true;
    const { address, key, answer } = await setup({ allow: async () => allowed });
    const v = await enter(address, key, 'Terminal_Duck');
    v.send({ id: 1, kind: 'page', name: 'page', args: { path: '/' } });
    expect(await v.read()).toMatchObject({ ok: true, data: { asked: { path: '/' } } });
    allowed = false;
    v.send({ id: 2, kind: 'page', name: 'page', args: { path: '/' } });
    expect(await v.read()).toMatchObject({ ok: false });
    // What the desktop app asks its own window for cannot come from outside.
    allowed = true;
    v.send({ id: 3, kind: 'panel', name: 'start', args: {} });
    expect(await v.read()).toMatchObject({ ok: false });
    expect(answer).not.toHaveBeenCalled();
  });

  it('changes its key on every start and leaves nothing behind', async () => {
    const { door, dir, file, key } = await setup();
    if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    door.close();
    expect(fs.readdirSync(dir)).toEqual([]);
    const second = await setup();
    expect(second.key.equals(key)).toBe(false);
  });

  it('keeps the text of a dialog in one honest line', () => {
    expect(plain('a\r\nb\u200bc\u202ed', 5)).toBe('a  b ');
    expect(plain('ok\u{e0064}\u{e0065}', 9)).toBe('ok');
  });
});
