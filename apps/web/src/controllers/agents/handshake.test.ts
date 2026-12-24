import { expect, it } from 'vitest';
import { proofs, sameText, sign } from './handshake';

it('signs like the MCP server (tests/proof.txt there has the same number)', async () => {
  const proof = await sign('07'.repeat(32), proofs('aa', 'bb').page);
  expect(proof).toBe('e75596f24ebf80072ee55a3d532446fc33877c6f93e23256a25b088db7e88acc');
});

it('compares whole texts', () => {
  expect(sameText('abc', 'abc')).toBe(true);
  for (const other of ['abd', 'ab', 'abcd', '']) expect(sameText('abc', other)).toBe(false);
});
