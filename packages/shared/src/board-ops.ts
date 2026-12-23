/**
 * Pure, immutable board operations.
 *
 * Every function takes a Board and returns a NEW Board (never mutates), so:
 *  - React/Zustand can detect changes by reference,
 *  - the same logic runs on the client and the API,
 *  - undo/redo is trivial to add later (keep previous snapshots).
 *
 * Unknown ids are a no-op (the board is returned unchanged). That keeps
 * stale UI events (e.g. a double click on a deleted card) harmless.
 */
import {
  ACTIVITY_SIZE,
  COMMENTS_SIZE,
  MEMBERS_SIZE,
  MOVE_LOG_SIZE,
  STORY_POINTS,
  TRAIL_SIZE,
  TRASH_SIZE,
  MemberSchema,
  type TrailStep,
} from './schemas';
import type {
  Activity,
  Actor,
  Board,
  BoardMode,
  BoardSkin,
  Card,
  CardPatch,
  Column,
  Label,
  LabelColor,
  Member,
  Priority,
  Profile,
  StoryPoints,
} from './schemas';

/** Collision-safe id. `crypto.randomUUID` exists in modern browsers (secure context) and Node >= 19. */
// Typed locally so this package needs neither DOM nor Node type libs.
const webCrypto = (globalThis as unknown as { crypto: { randomUUID(): string } }).crypto;
export const newId = (): string => webCrypto.randomUUID();

/** Unguessable secret for team invite links (two UUIDs, hyphens removed: 64 hex chars). */
export const newShareKey = (): string =>
  (webCrypto.randomUUID() + webCrypto.randomUUID()).replace(/-/g, '');

const nowIso = (): string => new Date().toISOString();

/** Returns a copy of the board with a fresh `updatedAt`. */
const touch = (board: Board, columns: Column[] = board.columns): Board => ({
  ...board,
  columns,
  updatedAt: nowIso(),
});

/** Clamps an insertion index into [0, length]. */
const clampIndex = (index: number, length: number): number =>
  Math.max(0, Math.min(Number.isFinite(index) ? index : length, length));

export interface NewBoardInput {
  name: string;
  profile: Profile;
  /** Default "personal". Team boards get a random share key. */
  mode?: BoardMode;
  /** Default "default" (the app's own look). */
  skin?: BoardSkin;
  templateId?: string | null;
  columnTitles?: string[];
  /** WIP limit per column, aligned with `columnTitles` (missing = unlimited). */
  wipLimits?: (number | null)[];
  /** Column descriptions, aligned with `columnTitles`. */
  columnDescriptions?: (string | null)[];
  labels?: Omit<Label, 'id'>[];
  cardTemplate?: string | null;
}

export function createBoard(input: NewBoardInput): Board {
  const at = nowIso();
  return {
    id: newId(),
    name: input.name.trim(),
    profile: input.profile,
    mode: input.mode ?? 'personal',
    skin: input.skin ?? 'default',
    shareKey: input.mode === 'team' ? newShareKey() : null,
    viewKey: null,
    templateId: input.templateId ?? null,
    labels: (input.labels ?? []).map((l) => ({ ...l, id: newId() })),
    cardTemplate: input.cardTemplate ?? null,
    nextNumber: 1,
    github: null,
    archivedAt: null,
    trash: [],
    rules: [],
    members: [],
    fields: [],
    sprints: [],
    columns: (input.columnTitles ?? []).map((title, i) => ({
      id: newId(),
      title,
      description: input.columnDescriptions?.[i] ?? null,
      wipLimit: input.wipLimits?.[i] ?? null,
      color: null,
      cards: [],
    })),
    createdAt: at,
    updatedAt: at,
  };
}

export function createCard(title: string, patch: CardPatch = {}): Card {
  const at = nowIso();
  return {
    description: '',
    labelIds: [],
    dueDate: null,
    startDate: null,
    reminder: null,
    recurrence: null,
    assignees: [],
    fieldValues: {},
    mirror: null,
    type: 'task',
    priority: null,
    storyPoints: null,
    movedAt: null,
    moveLog: [],
    trail: [],
    links: [],
    checklist: [],
    comments: [],
    activity: [],
    github: null,
    number: null,
    sprint: null,
    ...patch,
    id: newId(),
    title: title.trim(),
    createdAt: at,
    updatedAt: at,
  };
}

export function renameBoard(board: Board, name: string): Board {
  return { ...touch(board), name: name.trim() };
}

export function setBoardProfile(board: Board, profile: Profile): Board {
  return { ...touch(board), profile };
}

export function setBoardSkin(board: Board, skin: BoardSkin): Board {
  return { ...touch(board), skin };
}

/** Archives a board: from now on it is read-only (download or delete only). */
export function archiveBoard(board: Board): Board {
  if (board.archivedAt) return board;
  const at = nowIso();
  return { ...board, archivedAt: at, updatedAt: at };
}

// ─── Columns ────────────────────────────────────────────────────────────────

export function addColumn(board: Board, title: string, index = board.columns.length): Board {
  const columns = [...board.columns];
  columns.splice(clampIndex(index, columns.length), 0, {
    id: newId(),
    title: title.trim(),
    description: null,
    wipLimit: null,
    color: null,
    cards: [],
  });
  return touch(board, columns);
}

/** Sets (or clears with null) a column's WIP limit. */
export function setColumnWipLimit(board: Board, columnId: string, wipLimit: number | null): Board {
  if (!board.columns.some((c) => c.id === columnId)) return board;
  return touch(
    board,
    board.columns.map((c) => (c.id === columnId ? { ...c, wipLimit } : c)),
  );
}

/** Paints a column with a label color, or clears it with null. */
export function setColumnColor(board: Board, columnId: string, color: LabelColor | null): Board {
  const column = board.columns.find((c) => c.id === columnId);
  if (!column || column.color === color) return board;
  return touch(
    board,
    board.columns.map((c) => (c.id === columnId ? { ...c, color } : c)),
  );
}

/** Sets (or clears with null/empty) a column's one-line description. */
export function setColumnDescription(
  board: Board,
  columnId: string,
  description: string | null,
): Board {
  if (!board.columns.some((c) => c.id === columnId)) return board;
  const value = description?.trim() || null;
  return touch(
    board,
    board.columns.map((c) => (c.id === columnId ? { ...c, description: value } : c)),
  );
}

/** True when a column holds more cards than its WIP limit allows. */
export const isOverWip = (column: Column): boolean =>
  column.wipLimit !== null && column.cards.length > column.wipLimit;

export function renameColumn(board: Board, columnId: string, title: string): Board {
  if (!board.columns.some((c) => c.id === columnId)) return board;
  return touch(
    board,
    board.columns.map((c) => (c.id === columnId ? { ...c, title: title.trim() } : c)),
  );
}

/** Removes a column AND its cards. The UI is expected to confirm first. */
export function removeColumn(board: Board, columnId: string): Board {
  if (!board.columns.some((c) => c.id === columnId)) return board;
  return touch(
    board,
    board.columns.filter((c) => c.id !== columnId),
  );
}

export function moveColumn(board: Board, columnId: string, toIndex: number): Board {
  const from = board.columns.findIndex((c) => c.id === columnId);
  if (from === -1) return board;
  const columns = [...board.columns];
  const [moved] = columns.splice(from, 1);
  columns.splice(clampIndex(toIndex, columns.length), 0, moved!);
  return touch(board, columns);
}

// ─── Cards ──────────────────────────────────────────────────────────────────

/** Locates a card. Returns null when it does not exist. */
export function findCard(
  board: Board,
  cardId: string,
): { card: Card; column: Column; index: number } | null {
  for (const column of board.columns) {
    const index = column.cards.findIndex((c) => c.id === cardId);
    if (index !== -1) return { card: column.cards[index]!, column, index };
  }
  return null;
}

/** Hour of the day (local) when reminders go off: due dates are days, not instants. */
export const REMINDER_HOUR = 9;

/**
 * When a card's reminder goes off: `days` before its due date, at 9:00 local
 * time (story 38). `dueDate` is YYYY-MM-DD.
 */
export function reminderTime(dueDate: string, days: number): Date {
  const [y, m, d] = dueDate.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d - days, REMINDER_HOUR);
}

/** How far a card's checklist is: done and total subtasks, and the rounded percent. */
export function checklistProgress(card: Pick<Card, 'checklist'>) {
  const total = card.checklist.length;
  const done = card.checklist.filter((item) => item.done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/**
 * A card's journey, oldest stop first. Cards from before the trail existed (or
 * built straight into a column, like template cards) get their known part: the
 * column they are in now, since they entered it.
 */
export function cardTrail(card: Card, columnId: string): TrailStep[] {
  return card.trail.length > 0 ? card.trail : [{ columnId, at: card.movedAt ?? card.createdAt }];
}

/** The card after entering `to` from `from`: a new stop at the end of its trail. */
function enter(card: Card, fromColumnId: string, toColumnId: string, at: string): Card {
  return {
    ...card,
    movedAt: at,
    moveLog: [...card.moveLog, at].slice(-MOVE_LOG_SIZE),
    trail: [...cardTrail(card, fromColumnId), { columnId: toColumnId, at }].slice(-TRAIL_SIZE),
  };
}

export function addCard(board: Board, columnId: string, card: Card, index?: number): Board {
  if (!board.columns.some((c) => c.id === columnId)) return board;
  // The first stop of the journey: where the card was created.
  const placed: Card =
    card.trail.length > 0 ? card : { ...card, trail: [{ columnId, at: card.createdAt }] };
  return touch(
    board,
    board.columns.map((c) => {
      if (c.id !== columnId) return c;
      const cards = [...c.cards];
      cards.splice(clampIndex(index ?? cards.length, cards.length), 0, placed);
      return { ...c, cards };
    }),
  );
}

/**
 * Adds a NEW card and gives it the board's next number (#1, #2…).
 * Use this for cards the user creates; `addCard` places an existing card as is.
 */
export function addNewCard(board: Board, columnId: string, card: Card, index?: number): Board {
  const next = addCard(board, columnId, { ...card, number: board.nextNumber }, index);
  return next === board ? board : { ...next, nextNumber: board.nextNumber + 1 };
}

export function updateCard(board: Board, cardId: string, patch: CardPatch): Board {
  if (!findCard(board, cardId)) return board;
  const at = nowIso();
  return touch(
    board,
    board.columns.map((col) => ({
      ...col,
      cards: col.cards.map((card) =>
        card.id === cardId ? { ...card, ...patch, updatedAt: at } : card,
      ),
    })),
  );
}

export function removeCard(board: Board, cardId: string): Board {
  if (!findCard(board, cardId)) return board;
  return touch(
    board,
    board.columns.map((col) => ({ ...col, cards: col.cards.filter((c) => c.id !== cardId) })),
  );
}

/**
 * Moves a card to `toColumnId` at `toIndex`.
 * `toIndex` is interpreted AFTER the card is removed from its source, which
 * matches how drag & drop libraries report the drop position.
 */
export function moveCard(board: Board, cardId: string, toColumnId: string, toIndex: number): Board {
  const found = findCard(board, cardId);
  if (!found || !board.columns.some((c) => c.id === toColumnId)) return board;
  if (found.column.id === toColumnId && found.index === toIndex) return board;

  const without = board.columns.map((col) =>
    col.id === found.column.id ? { ...col, cards: col.cards.filter((c) => c.id !== cardId) } : col,
  );
  const columns = without.map((col) => {
    if (col.id !== toColumnId) return col;
    const cards = [...col.cards];
    // Changing column is "progress": record it (reordering inside a column is not).
    const card =
      found.column.id === toColumnId
        ? found.card
        : enter(found.card, found.column.id, toColumnId, nowIso());
    cards.splice(clampIndex(toIndex, cards.length), 0, card);
    return { ...col, cards };
  });
  return touch(board, columns);
}

/**
 * Moves several cards at once (multi-select) into one column, as a block, in
 * the order they appear on the board. `toIndex` is the position in the
 * target column once the moved cards are taken out of it. Cards that change
 * column record the move, like moveCard.
 */
export function moveCards(
  board: Board,
  cardIds: readonly string[],
  toColumnId: string,
  toIndex: number,
): Board {
  const wanted = new Set(cardIds);
  if (wanted.size === 0 || !board.columns.some((c) => c.id === toColumnId)) return board;

  const at = nowIso();
  const moving: Card[] = [];
  const without = board.columns.map((col) => {
    const keep: Card[] = [];
    for (const card of col.cards) {
      if (!wanted.has(card.id)) keep.push(card);
      else if (col.id === toColumnId) moving.push(card);
      else moving.push(enter(card, col.id, toColumnId, at));
    }
    return keep.length === col.cards.length ? col : { ...col, cards: keep };
  });
  if (moving.length === 0) return board;

  const columns = without.map((col) => {
    if (col.id !== toColumnId) return col;
    const cards = [...col.cards];
    cards.splice(clampIndex(toIndex, cards.length), 0, ...moving);
    return { ...col, cards };
  });
  return touch(board, columns);
}

// ─── Comments, activity and trash ───────────────────────────────────────────

/** What an activity entry says; `at` defaults to now. */
export type ActivityInput = Pick<Activity, 'kind' | 'by'> &
  Partial<Pick<Activity, 'at' | 'from' | 'to' | 'fields' | 'rule' | 'ai'>>;

/** Adds an entry to the history of the given cards (the last ACTIVITY_SIZE are kept). */
export function recordActivity(
  board: Board,
  cardIds: readonly string[],
  input: ActivityInput,
): Board {
  const ids = new Set(cardIds);
  const entry: Activity = {
    from: null,
    to: null,
    fields: [],
    rule: null,
    ai: false,
    at: nowIso(),
    ...input,
  };
  if (!board.columns.some((c) => c.cards.some((card) => ids.has(card.id)))) return board;
  return {
    ...board,
    columns: board.columns.map((col) =>
      col.cards.some((card) => ids.has(card.id))
        ? {
            ...col,
            cards: col.cards.map((card) =>
              ids.has(card.id)
                ? { ...card, activity: [...card.activity, entry].slice(-ACTIVITY_SIZE) }
                : card,
            ),
          }
        : col,
    ),
  };
}

/**
 * Records a "moved" entry for every card that is in another column in `after`
 * than in `before` (one card or a multi-select block).
 */
export function recordMoves(
  before: Board,
  after: Board,
  by: Actor,
  /** The automation that moved them (story 36). */
  rule: string | null = null,
): Board {
  const columnOf = new Map(before.columns.flatMap((c) => c.cards.map((card) => [card.id, c.id])));
  let next = after;
  const at = nowIso();
  for (const col of after.columns) {
    for (const card of col.cards) {
      const from = columnOf.get(card.id);
      if (from && from !== col.id) {
        // Same time as the trail step the move added, so both tell one story.
        next = recordActivity(next, [card.id], {
          kind: 'moved',
          by,
          at: card.movedAt ?? at,
          from,
          to: col.id,
          rule,
        });
      }
    }
  }
  return next;
}

/** Adds a comment at the end of a card's comments. Empty text is a no-op. */
export function addComment(board: Board, cardId: string, text: string, by: Actor): Board {
  const found = findCard(board, cardId);
  const clean = text.trim();
  if (!found || !clean) return board;
  const comment = { id: newId(), by, text: clean.slice(0, 2_000), at: nowIso() };
  return updateCard(board, cardId, {
    comments: [...found.card.comments, comment].slice(-COMMENTS_SIZE),
  });
}

export function removeComment(board: Board, cardId: string, commentId: string): Board {
  const found = findCard(board, cardId);
  if (!found?.card.comments.some((c) => c.id === commentId)) return board;
  return updateCard(board, cardId, {
    comments: found.card.comments.filter((c) => c.id !== commentId),
  });
}

/** Deletes a card into the board's trash (the last TRASH_SIZE are kept). */
export function trashCard(board: Board, cardId: string, by: Actor): Board {
  const found = findCard(board, cardId);
  if (!found) return board;
  const entry = { card: found.card, columnId: found.column.id, deletedAt: nowIso(), by };
  return { ...removeCard(board, cardId), trash: [...board.trash, entry].slice(-TRASH_SIZE) };
}

/**
 * Takes a card out of the trash and puts it back at the end of its column (or
 * of the first one, if its column was deleted). It keeps its number.
 */
export function restoreCard(board: Board, cardId: string, by: Actor): Board {
  const entry = board.trash.find((e) => e.card.id === cardId);
  const first = board.columns[0];
  if (!entry || !first) return board;
  const columnId = board.columns.some((c) => c.id === entry.columnId) ? entry.columnId : first.id;
  const trash = board.trash.filter((e) => e !== entry);
  // Already back (two people restored it at once): just tidy the trash.
  if (findCard(board, cardId)) return { ...touch(board), trash };
  const restored = recordActivity(addCard(board, columnId, entry.card), [cardId], {
    kind: 'restored',
    by,
    to: columnId,
  });
  return { ...restored, trash };
}

/** Deletes every card in the trash for good. */
export function emptyTrash(board: Board): Board {
  return board.trash.length ? { ...touch(board), trash: [] } : board;
}

// ─── Fields from other tools ────────────────────────────────────────────────

/**
 * Estimates from other tools (GitHub, Trello) are free numbers; DuckBord uses
 * Fibonacci. Rounds up to the scale.
 */
export function snapPoints(value: number | undefined): StoryPoints | null {
  if (value === undefined || !(value > 0)) return null;
  return STORY_POINTS.find((p) => p >= value) ?? 13;
}

/** "High", "P0", "Alta"… to DuckBord's priority. Unknown names: no priority. */
export function priorityOf(name: string): Priority | null {
  const n = name.trim().toLowerCase();
  if (/^(p0|urgent|critical|high|alta|urgente)/.test(n)) return 'high';
  if (/^(p1|medium|media|normal)/.test(n)) return 'medium';
  if (/^(p2|p3|low|baja)/.test(n)) return 'low';
  return null;
}

// ─── Cross-board ────────────────────────────────────────────────────────────

/**
 * Copies cards from `source` into a column of `target` (appended, in source
 * order). Works between any boards, whatever their profile or template.
 *
 * - Copies get new ids and timestamps; the source board is not touched
 *   (callers that "move" remove the originals with `removeCard`).
 * - Labels are matched by name (case-insensitive). A missing label is
 *   created on the target with the source color, so no tag is lost.
 */
export function copyCardsInto(
  target: Board,
  columnId: string,
  source: Board,
  cardIds: readonly string[],
): Board {
  if (!target.columns.some((c) => c.id === columnId)) return target;
  const wanted = new Set(cardIds);
  const picked = source.columns.flatMap((c) => c.cards).filter((c) => wanted.has(c.id));
  if (picked.length === 0) return target;

  const labels = [...target.labels];
  const byName = new Map(labels.map((l) => [l.name.toLowerCase(), l.id]));
  const sourceLabels = new Map(source.labels.map((l) => [l.id, l]));
  const mapLabel = (sourceId: string): string[] => {
    const label = sourceLabels.get(sourceId);
    if (!label) return [];
    const key = label.name.toLowerCase();
    let id = byName.get(key);
    if (!id) {
      id = newId();
      labels.push({ id, name: label.name, color: label.color });
      byName.set(key, id);
    }
    return [id];
  };

  const at = nowIso();
  const copies: Card[] = picked.map((card, i) => ({
    ...card,
    id: newId(),
    // Copies are new items on the target board: they take its next numbers.
    number: target.nextNumber + i,
    labelIds: card.labelIds.flatMap(mapLabel),
    // A copy is a card of its own: not a mirror (story 41), and the custom fields
    // (story 42) are the source board's, so their values stay behind.
    mirror: null,
    fieldValues: {},
    // A copy starts fresh on the target board: no inherited "stale" or "hot" state.
    movedAt: null,
    moveLog: [],
    trail: [{ columnId, at }],
    // Its history names columns of the other board: it starts a new one here.
    activity: [],
    createdAt: at,
    updatedAt: at,
  }));

  return {
    ...touch(
      target,
      target.columns.map((c) => (c.id === columnId ? { ...c, cards: [...c.cards, ...copies] } : c)),
    ),
    labels,
    nextNumber: target.nextNumber + copies.length,
  };
}

/**
 * Applies a GitHub Project snapshot to a linked board (see github.ts).
 *
 * GitHub is the source of truth for columns, cards and their fields; DuckBord
 * keeps what GitHub has no place for: the board's look and settings, column
 * WIP limits and descriptions, and each card's links, type and journey. A card
 * that shows up in another column than before (someone moved it on GitHub)
 * gets that move recorded, so "Recorrido" and the card moods see it too.
 */
export function mergeSnapshot(local: Board | undefined, remote: Board): Board {
  if (!local) return remote;
  const at = nowIso();
  const localColumns = new Map(local.columns.map((c) => [c.id, c]));
  const localCards = new Map<string, { card: Card; columnId: string }>();
  for (const col of local.columns) {
    for (const card of col.cards) localCards.set(card.id, { card, columnId: col.id });
  }

  const columns = remote.columns.map((col) => {
    const before = localColumns.get(col.id);
    return {
      ...col,
      wipLimit: before?.wipLimit ?? col.wipLimit,
      color: before?.color ?? col.color,
      description: before?.description ?? col.description,
      cards: col.cards.map((card) => {
        const prev = localCards.get(card.id);
        if (!prev) return { ...card, trail: [{ columnId: col.id, at: card.createdAt }] };
        const kept: Card = {
          ...card,
          type: prev.card.type,
          links: prev.card.links,
          startDate: prev.card.startDate,
          reminder: prev.card.reminder,
          checklist: prev.card.checklist,
          comments: prev.card.comments,
          activity: prev.card.activity,
          movedAt: prev.card.movedAt,
          moveLog: prev.card.moveLog,
          trail: prev.card.trail,
        };
        return prev.columnId === col.id ? kept : enter(kept, prev.columnId, col.id, at);
      }),
    };
  });

  return {
    ...remote,
    id: local.id,
    profile: local.profile,
    mode: local.mode,
    skin: local.skin,
    shareKey: local.shareKey,
    viewKey: local.viewKey,
    templateId: local.templateId,
    cardTemplate: local.cardTemplate,
    createdAt: local.createdAt,
    columns,
  };
}

// ─── Team members (story 39) ────────────────────────────────────────────────

/**
 * Adds a person to a team board's members, or updates their name and color.
 * Returns the same board when nothing changes, so opening a board writes nothing.
 */
export function upsertMember(board: Board, member: Member): Board {
  if (!MemberSchema.safeParse(member).success) return board; // e.g. no name yet
  const current = board.members.find((m) => m.id === member.id);
  if (current && current.name === member.name && current.color === member.color) return board;
  if (!current && board.members.length >= MEMBERS_SIZE) return board;
  const members = current
    ? board.members.map((m) => (m.id === member.id ? member : m))
    : [...board.members, member];
  return { ...board, members, updatedAt: nowIso() };
}

/**
 * A team board this person only watches (story 43): they opened a read-only
 * link, so they have the view key but not the editors' secret. Nothing they
 * do changes the board; their app never sends changes to the team.
 */
export const isObserver = (board: Pick<Board, 'mode' | 'shareKey' | 'viewKey'>) =>
  board.mode === 'team' && board.shareKey === null && board.viewKey !== null;
