import { describe, expect, it } from 'vitest';
import { terminalLink } from './terminalLink';

describe('terminalLink', () => {
  it('names a board and a card', () => {
    expect(terminalLink('3f2a-1', '12')).toBe('terminal-duck://card/3f2a-1/12');
  });

  it('says when the board is the one of the browser', () => {
    expect(terminalLink('3f2a-1', '12', true)).toBe('terminal-duck://web-card/3f2a-1/12');
  });

  it('is nothing with anything but ids', () => {
    for (const bad of [
      '',
      '-x',
      '../a',
      'a/b',
      'a b',
      'a"&calc',
      'a?b',
      'a#b',
      'x'.repeat(65),
      5,
      null,
    ])
      expect([terminalLink('ok', bad), terminalLink(bad, '1')], String(bad)).toEqual([null, null]);
  });
});
