/**
 * `terminal-duck://card/<board>/<card>`: asks Terminal_Duck to work on a card.
 * `web-card` instead of `card` when the board is the browser's: a board taken
 * from the app to the browser keeps its id, and they are two different boards.
 * It only names two ids. Terminal_Duck opens the project linked to the board and
 * writes the command itself; nothing runs until the person presses Enter.
 */
export const TERMINAL_SCHEME = 'terminal-duck';

const ID = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/;

/** The link of a card, by its number or its id; null when one of them is not an id. */
export function terminalLink(boardId: unknown, card: unknown, web = false): string | null {
  if (typeof boardId !== 'string' || !ID.test(boardId)) return null;
  if (typeof card !== 'string' || !ID.test(card)) return null;
  return `${TERMINAL_SCHEME}://${web ? 'web-card' : 'card'}/${boardId}/${card}`;
}
