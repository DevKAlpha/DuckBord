/**
 * Board file format for import / export (JSON).
 *
 * The file wraps the board with a format tag and a version, so future
 * changes can migrate old files instead of rejecting them:
 *
 *   { "format": "devbord.board", "version": 1, "exportedAt": "...", "board": { ... } }
 *
 * Validation uses the shared BoardSchema, the same one IndexedDB and the API use.
 */
import { BoardSchema, newId, newShareKey, type Board, type Profile } from '@devbord/shared';
import { t } from '../i18n';
import { fromTrello, isTrelloBoard } from './trello';

export const BOARD_FILE_FORMAT = 'devbord.board';
export const BOARD_FILE_VERSION = 1;

/** Serializes a board to the pretty-printed JSON file content. */
export function serializeBoard(board: Board): string {
  return JSON.stringify(
    {
      format: BOARD_FILE_FORMAT,
      version: BOARD_FILE_VERSION,
      exportedAt: new Date().toISOString(),
      // Never export the team keys: a shared file must not grant room access.
      // Nor the trash: a shared file should not carry cards that were deleted.
      // Nor mirror links (story 41): they point to boards the reader does not have.
      board: {
        ...board,
        shareKey: null,
        viewKey: null,
        trash: [],
        columns: board.columns.map((c) => ({
          ...c,
          cards: c.cards.map((card) => ({ ...card, mirror: null })),
        })),
      },
    },
    null,
    2,
  );
}

/** Error with a message that can be shown to the user as is. */
export class BoardFileError extends Error {}

/**
 * Parses an exported file (or a bare board object, or a Trello board export)
 * into a NEW board. `profile` is only used for Trello boards, which have none:
 * pass the person's preferred one.
 *
 * The board gets a fresh id, so importing never overwrites an existing board,
 * and importing the same file twice gives two independent copies.
 */
export function parseBoardFile(text: string, profile: Profile = 'simple'): Board {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BoardFileError(t('file.notJson'));
  }

  const wrapped =
    typeof data === 'object' && data !== null && 'format' in data
      ? (data as { format: unknown; version?: unknown; board?: unknown })
      : null;
  if (wrapped && wrapped.format !== BOARD_FILE_FORMAT) {
    throw new BoardFileError(t('file.notBoard'));
  }
  if (wrapped && typeof wrapped.version === 'number' && wrapped.version > BOARD_FILE_VERSION) {
    throw new BoardFileError(t('file.newer'));
  }

  const result = BoardSchema.safeParse(
    isTrelloBoard(data) ? fromTrello(data, profile) : wrapped ? wrapped.board : data,
  );
  if (!result.success) {
    throw new BoardFileError(t('file.damaged'));
  }
  const now = new Date().toISOString();
  const board = result.data;
  return {
    ...board,
    id: newId(),
    // An imported team board starts its own room (new link), it never joins the original one.
    shareKey: board.mode === 'team' ? newShareKey() : null,
    viewKey: null,
    // A downloaded archived board comes back as a new, editable board.
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

/** File name for a board export: "mi-tablero.duckbord.json". */
export const boardFileName = (board: Board, extension: 'json' | 'png') => {
  const slug =
    board.name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tablero';
  return extension === 'json' ? `${slug}.duckbord.json` : `${slug}.png`;
};
