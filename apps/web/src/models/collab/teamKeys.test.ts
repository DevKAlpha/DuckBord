import { describe, expect, it } from 'vitest';
import { teamKeys, viewKeyOf } from './teamKeys';

const SECRET = 'a'.repeat(32);
const update = new Uint8Array([1, 2, 3, 4, 5]);

describe('team keys (story 43)', () => {
  it('derives the same view key from the same secret, another from another', async () => {
    const view = await viewKeyOf(SECRET);
    expect(view).toBe(await viewKeyOf(SECRET));
    expect(view).toMatch(/^[\w-]{43}$/);
    expect(await viewKeyOf('b'.repeat(32))).not.toBe(view);
    expect((await teamKeys({ shareKey: SECRET })).viewKey).toBe(view);
  });

  it('an observer reads what editors sign and nothing else', async () => {
    const editor = await teamKeys({ shareKey: SECRET });
    const observer = await teamKeys({ viewKey: editor.viewKey });
    expect(observer.seal).toBeUndefined();

    const signed = await editor.seal!(update);
    expect(await observer.open(signed)).toEqual(update);
    expect(await editor.open(signed)).toEqual(update);

    // Unsigned, tampered or signed by someone with other links: dropped.
    expect(await editor.open(update)).toBeNull();
    const tampered = signed.slice();
    const last = tampered.length - 1;
    tampered[last] = tampered[last]! ^ 1;
    expect(await observer.open(tampered)).toBeNull();
    const stranger = await teamKeys({ shareKey: 'b'.repeat(32) });
    expect(await editor.open(await stranger.seal!(update))).toBeNull();
  });
});
