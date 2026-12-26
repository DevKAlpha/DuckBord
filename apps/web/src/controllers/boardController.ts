/**
 * Board controller (the "C" of MVC).
 *
 * Owns the in-memory list of boards and every user intent that changes them.
 * Each intent applies a pure operation from @devbord/shared, updates state
 * optimistically (instant UI), then persists through the BoardRepository.
 *
 * Views call these actions and never touch persistence directly.
 */
import { create } from 'zustand';
import * as ops from '@devbord/shared';
import type {
  Board,
  BoardSkin,
  Card,
  CardPatch,
  CustomField,
  Sprint,
  GithubOp,
  LabelColor,
  NewBoardInput,
  Member,
  Rule,
  Profile,
} from '@devbord/shared';
import { boardRepository, type BoardRepository } from '../models/repositories';
import { announceMove } from './connectionsController';
import { useIdentity } from './identityController';
import { t } from '../i18n';

type Status = 'idle' | 'loading' | 'ready' | 'error';

/** Boards in use (shown on home, editable). */
export const activeBoards = (boards: Board[]) => boards.filter((b) => !b.archivedAt);
/** Archived boards: read-only, download or delete only. */
export const archivedBoards = (boards: Board[]) => boards.filter((b) => b.archivedAt);
/** True while there is room for one more active board. */
export const canAddBoard = (boards: Board[]) => activeBoards(boards).length < ops.MAX_ACTIVE_BOARDS;

/** Thrown when adding a board past MAX_ACTIVE_BOARDS. The message is shown as is. */
export class BoardLimitError extends Error {
  constructor() {
    super(t('errors.boardLimit', { max: ops.MAX_ACTIVE_BOARDS }));
  }
}

/**
 * Receives the GitHub ops of boards linked to a Project (set by
 * githubController, which owns the API calls; a callback avoids an import cycle).
 */
type GithubSink = (board: Board, ops: GithubOp[]) => void;
let githubSink: GithubSink | null = null;
export const setGithubSink = (sink: GithubSink | null) => {
  githubSink = sink;
};

/**
 * Stops telling GitHub about changes, to try out what an AI agent asks for.
 * Returns how to go on, which says how many writes were held.
 */
export function holdGithub(): () => number {
  const real = githubSink;
  let held = 0;
  githubSink = (_board, ops) => {
    held += ops.length;
  };
  return () => {
    githubSink = real;
    return held;
  };
}

/** The AI agent acting right now (see actingAs), or null: the person is. */
let acting: string | null = null;

/**
 * Runs `run` in the name of an AI agent: comments, activity and the trash say
 * who did it. The actions are the ones a person uses, so rules, mirrors and
 * the team work the same. Synchronous on purpose: nothing the person does can
 * slip in between and be signed by the agent.
 */
export function actingAs<T>(agent: string | null, run: () => T): T {
  const before = acting;
  acting = agent;
  try {
    return run();
  } finally {
    acting = before;
  }
}

/**
 * Who is acting, for comments, activity and the trash: the AI agent, if one
 * is; the team name on team boards (null until the person gives one); null on
 * personal boards.
 */
const actor = (board: Board): ops.Actor =>
  acting ?? (board.mode === 'team' ? useIdentity.getState().name.trim() || null : null);

/** A change to a board: from the board as it is to the board as it stays. */
type Change = (board: Board) => Board;

/** Writes on their way to storage (see whenSaved). */
const saving = new Set<Promise<void>>();

/** Resolves when every change made so far is stored: an agent is told "done" only then. */
export const whenSaved = async (): Promise<void> => {
  await Promise.all([...saving]);
};

/** Card fields whose changes show in the card's activity ("Cambió el título"). */
const TRACKED_FIELDS = [
  'title',
  'description',
  'labelIds',
  'dueDate',
  'startDate',
  'type',
  'priority',
  'storyPoints',
  'sprint',
  'links',
  'checklist',
  'assignees',
  'fieldValues',
] as const;

/** The tracked fields that `patch` really changes (the form saves every field). */
const changedFields = (card: Card | undefined, patch: CardPatch): string[] =>
  TRACKED_FIELDS.filter(
    (key) => key in patch && JSON.stringify(patch[key]) !== JSON.stringify(card?.[key]),
  );

/** Ops that move `cardIds` to where they are in `next` (after the card above each one). */
function moveOps(next: Board, cardIds: string[]): GithubOp[] {
  return cardIds.flatMap((cardId) => {
    const found = ops.findCard(next, cardId);
    if (!found) return [];
    const above = found.column.cards[found.index - 1];
    return [
      { type: 'moveCard', cardId, columnId: found.column.id, afterCardId: above?.id ?? null },
    ];
  });
}

/**
 * The GitHub part of a card patch, only what really changed: the detail form
 * saves every field, and each one is a separate write on GitHub. Links, type
 * and the rest stay in DuckBord.
 */
function githubPatch(card: Card | undefined, patch: CardPatch) {
  const out: Record<string, unknown> = {};
  for (const key of ops.GITHUB_CARD_FIELDS) {
    if (key in patch && JSON.stringify(patch[key]) !== JSON.stringify(card?.[key])) {
      out[key] = patch[key];
    }
  }
  return Object.keys(out).length ? out : null;
}

export interface BoardState {
  boards: Board[];
  status: Status;
  error: string | null;

  /** Loads boards from storage once (subsequent calls are no-ops unless `force`). */
  load: (force?: boolean) => Promise<void>;
  createBoard: (input: NewBoardInput) => Promise<Board>;
  /**
   * Stores a board that changed elsewhere (a teammate, via the collaboration
   * layer): inserts or replaces it and persists it locally. `again` makes it
   * from the stored board when the other view changed that one meanwhile.
   */
  receiveBoard: (board: Board, again?: (stored: Board) => Board) => void;
  /**
   * The other view of DuckBord on this computer (the window, or the panel of
   * Terminal_Duck) saved or deleted this board: shows it as it is stored now.
   */
  readAgain: (boardId: string) => Promise<void>;
  /**
   * This device's access to a team board (story 43): a new secret after the
   * links are regenerated, an edit link opened by an observer, or a new watch
   * link. Outside the edit path on purpose: an observer may become an editor.
   */
  setTeamKeys: (boardId: string, keys: { shareKey: string | null; viewKey: string | null }) => void;
  /** Adds an already-built board (e.g. one created from a template). */
  addBoard: (board: Board) => Promise<Board>;
  deleteBoard: (boardId: string) => Promise<void>;
  /**
   * Archives a board: it becomes read-only. Returns false (and changes nothing)
   * when MAX_ARCHIVED_BOARDS are already archived: one must be deleted first.
   */
  archiveBoard: (boardId: string) => boolean;
  renameBoard: (boardId: string, name: string) => void;
  setProfile: (boardId: string, profile: Profile) => void;
  /** Seasonal look of the board (columns, cards, cursor, backdrop). */
  setSkin: (boardId: string, skin: BoardSkin) => void;

  addColumn: (boardId: string, title: string) => void;
  renameColumn: (boardId: string, columnId: string, title: string) => void;
  removeColumn: (boardId: string, columnId: string) => void;
  moveColumn: (boardId: string, columnId: string, toIndex: number) => void;
  /** Lean WIP limit for a column; null removes it. */
  setWipLimit: (boardId: string, columnId: string, wipLimit: number | null) => void;
  setColumnDescription: (boardId: string, columnId: string, description: string | null) => void;
  /** Tints a column with a label color (null: plain). */
  setColumnColor: (boardId: string, columnId: string, color: LabelColor | null) => void;

  /**
   * `extra.dueDate`: the calendar creates cards on a day (not offered on linked boards).
   * `extra.index`: where in the column (the inbox drops ideas there, story 44); default last.
   */
  addCard: (
    boardId: string,
    columnId: string,
    title: string,
    extra?: Pick<CardPatch, 'dueDate' | 'reminder'> & { index?: number },
  ) => void;
  /**
   * Edits a card. `ai`: fields the person filled in with the AI assistant
   * (story 46); the activity marks them apart from their own edits.
   */
  updateCard: (boardId: string, cardId: string, patch: CardPatch, ai?: string[]) => void;
  /** Sends the card to the board's trash (deletes it for good on linked boards). */
  removeCard: (boardId: string, cardId: string) => void;
  /** Takes a card out of the trash, back into its column. */
  restoreCard: (boardId: string, cardId: string) => void;
  /** Deletes every card in the trash for good. */
  emptyTrash: (boardId: string) => void;
  /** Adds a comment, saved at once (not with the card form). */
  addComment: (boardId: string, cardId: string, text: string) => void;
  removeComment: (boardId: string, cardId: string, commentId: string) => void;
  moveCard: (boardId: string, cardId: string, toColumnId: string, toIndex: number) => void;
  /** Moves several selected cards as a block (see ops.moveCards). */
  moveCards: (boardId: string, cardIds: string[], toColumnId: string, toIndex: number) => void;
  /**
   * Brings cards from another board into `columnId`. `move` also removes the
   * originals from the source board; otherwise they are copied.
   */
  importCards: (input: {
    boardId: string;
    columnId: string;
    sourceBoardId: string;
    cardIds: string[];
    move: boolean;
  }) => void;

  /** Adds or replaces an automation (story 36). Not on boards linked to GitHub. */
  saveRule: (boardId: string, rule: Rule) => void;
  removeRule: (boardId: string, ruleId: string) => void;
  /** Team boards: adds this person to the members, or updates their name and color (story 39). */
  joinTeam: (boardId: string, member: Member) => void;
  /** Adds or changes a custom field (story 42). Not on boards linked to GitHub. */
  saveField: (boardId: string, field: CustomField) => void;
  removeField: (boardId: string, fieldId: string) => void;
  /** Saves the dates of a sprint (story 35); linked boards use their GitHub iterations. */
  saveSprint: (boardId: string, sprint: Sprint) => void;
  /** Forgets them: the dashboard works them out from the cards again. */
  removeSprint: (boardId: string, name: string) => void;
  /**
   * Shows a card of `sourceBoardId` also in a column of `targetBoardId` (story 41):
   * a mirror, edited from either board. Personal boards only.
   */
  mirrorCard: (
    sourceBoardId: string,
    cardId: string,
    targetBoardId: string,
    columnId: string,
  ) => void;
  toggleRule: (boardId: string, ruleId: string, enabled: boolean) => void;
  /** A card button: saves the detail's edits (`patch`), then runs the rule on the card. */
  runButton: (boardId: string, cardId: string, ruleId: string, patch?: CardPatch) => void;
  /** Runs the scheduled automations whose time has come (once each). */
  runSchedules: (boardId: string) => void;
  /**
   * Applies a change described in words (story 48) as one step. Returns the
   * steps that revert it, or null when nothing changed or the board takes no
   * structure edits (linked to GitHub, archived, watched).
   */
  editBoard: (boardId: string, edits: ops.BoardEdit[]) => ops.BoardEdit[] | null;
  /**
   * Puts boards back as they were, to undo what an AI agent did (its caller
   * checks that nobody changed them since). Only boards that still exist.
   */
  putBack: (boards: Board[]) => void;
}

/**
 * Factory so tests can inject an isolated repository.
 * The app uses the default `useBoardController` instance below.
 */
export function createBoardController(repo: BoardRepository) {
  return create<BoardState>((set, get) => {
    const boardNow = (id: string) => get().boards.find((b) => b.id === id);
    const show = (board: Board) =>
      set({ boards: get().boards.map((b) => (b.id === board.id ? board : b)) });

    /**
     * What each board still has to save: the changes themselves, to make them
     * again if the other view of DuckBord changed the board first (see
     * makeAgain). `busy` while that happens; `stale` when the other view
     * changed it and this one has yet to read it.
     */
    interface Unsaved {
      changes: Change[];
      busy: boolean;
      stale: boolean;
    }
    const unsaved = new Map<string, Unsaved>();
    const unsavedOf = (id: string): Unsaved => {
      let entry = unsaved.get(id);
      if (!entry) unsaved.set(id, (entry = { changes: [], busy: false, stale: false }));
      return entry;
    };

    /**
     * The other view got there first: the pending changes are made again on the
     * board it left, so both stay. A board it deleted stays deleted.
     */
    const makeAgain = async (id: string, entry: Unsaved): Promise<void> => {
      entry.busy = true;
      try {
        for (;;) {
          entry.stale = false;
          const stored = await repo.get(id);
          if (!stored) {
            entry.changes = [];
            set({ boards: get().boards.filter((b) => b.id !== id) });
            return;
          }
          const count = entry.changes.length;
          const next = entry.changes.reduce((board, change) => change(board), stored);
          show(next);
          if (next !== stored && !(await repo.save(next, stored.updatedAt))) continue;
          entry.changes.splice(0, count);
          if (!entry.changes.length && !entry.stale) return;
        }
      } finally {
        entry.busy = false;
      }
    };

    /**
     * Persists a board. Failures are surfaced in state but never lose the optimistic update.
     * `base` is the board before the change, and `change` how to make it again on another one.
     */
    const persist = (board: Board, base?: Board, change: Change = () => board) => {
      const entry = unsavedOf(board.id);
      entry.changes.push(change);
      // makeAgain takes this one too.
      if (entry.busy) return Promise.resolve();
      const save = async () => {
        const saved = await repo.save(board, base?.updatedAt);
        // An earlier change was refused, and this one was made again with it.
        if (entry.busy || !entry.changes.includes(change)) return;
        if (!saved) return makeAgain(board.id, entry);
        // With the ones before it: this board has them all, even one that failed to save.
        entry.changes.splice(0, entry.changes.indexOf(change) + 1);
        if (!entry.changes.length && entry.stale) await makeAgain(board.id, entry);
      };
      const write = save().catch((e: unknown) => {
        console.error('[devbord] Failed to save board', e);
        set({ error: t('errors.save') });
      });
      saving.add(write);
      return write.finally(() => saving.delete(write));
    };

    /** Applies a pure operation to one board, then persists it if it changed. */
    const mutate = (
      boardId: string,
      op: (board: Board) => Board,
      /** For boards linked to GitHub: what to write to the Project. */
      toGithub?: (next: Board) => GithubOp[],
    ) => {
      const current = boardNow(boardId);
      // Archived boards are read-only, and so are watched team boards (story 43):
      // every edit stops here.
      if (!current || current.archivedAt || ops.isObserver(current)) return;
      // Recurring cards (story 47) come back when any change takes them to the
      // last column: a drag, the keyboard, an automation or a card button.
      const by = acting;
      const change: Change = (board) =>
        board.archivedAt
          ? board
          : actingAs(by, () => ops.applyRecurrence(board, op(board), ops.localDay(), actor(board)));
      const next = change(current);
      if (next === current) return; // no-op operations return the same reference
      show(next);
      void persist(next, current, change);
      // Mirror cards (story 41): the family in other boards follows the change.
      for (const other of ops.syncMirrors(get().boards, current, next)) {
        const before = boardNow(other.id);
        show(other);
        void persist(other, before, (board) => ops.syncMirrors([board], current, next)[0] ?? board);
      }
      if (next.github && toGithub && githubSink) {
        const out = toGithub(next);
        if (out.length) githubSink(next, out);
      }
    };
    /** Tells the board's Slack channel, once, before the cards move. */
    const tellMove = (boardId: string, cardIds: string[], toColumnId: string) => {
      const board = boardNow(boardId);
      if (board && !board.archivedAt && !ops.isObserver(board))
        announceMove(board, cardIds, toColumnId);
    };
    /**
     * Column structure of a linked board is the Project's Status field, edited
     * on GitHub. Cards from other boards would need new issues: not offered.
     */
    const linked = (boardId: string) => Boolean(get().boards.find((b) => b.id === boardId)?.github);
    /**
     * Runs the board's automations on what a person just did (story 36). Their
     * effects go in the same change, so they persist and sync with it.
     */
    const automate = (before: Board, after: Board) =>
      after === before ? after : ops.applyRules(before, after, ops.localDay(), actor(after));

    return {
      boards: [],
      status: 'idle',
      error: null,

      load: async (force = false) => {
        const { status } = get();
        if (!force && (status === 'loading' || status === 'ready')) return;
        set({ status: 'loading', error: null });
        try {
          set({ boards: await repo.list(), status: 'ready' });
        } catch (e) {
          console.error('[devbord] Failed to load boards', e);
          set({ status: 'error', error: t('errors.load') });
        }
      },

      createBoard: (input) => get().addBoard(ops.createBoard(input)),

      addBoard: async (board) => {
        if (!canAddBoard(get().boards)) throw new BoardLimitError();
        set({ boards: [board, ...get().boards] });
        await persist(board);
        return board;
      },

      receiveBoard: (board, again) => {
        const local = boardNow(board.id);
        // Archived: nothing from a teammate or GitHub changes it any more.
        if (local?.archivedAt) return;
        // A new board (team invite) needs room under MAX_ACTIVE_BOARDS.
        if (!local && !canAddBoard(get().boards)) return;
        if (local) show(board);
        else set({ boards: [board, ...get().boards] });
        void persist(board, local, again);
      },

      readAgain: async (boardId) => {
        const entry = unsavedOf(boardId);
        entry.stale = true;
        // With changes on their way, it is read after them (see persist).
        if (entry.busy || entry.changes.length) return;
        const stored = await repo.get(boardId);
        if (entry.busy || entry.changes.length) return;
        entry.stale = false;
        const local = boardNow(boardId);
        if (!stored) set({ boards: get().boards.filter((b) => b.id !== boardId) });
        else if (!local) set({ boards: [stored, ...get().boards] });
        else if (local.updatedAt !== stored.updatedAt || local.shareKey !== stored.shareKey)
          show(stored);
      },

      setTeamKeys: (boardId, keys) => {
        const local = get().boards.find((b) => b.id === boardId);
        if (!local || local.mode !== 'team' || local.archivedAt) return;
        if (local.shareKey === keys.shareKey && local.viewKey === keys.viewKey) return;
        const next = { ...local, ...keys };
        show(next);
        void persist(next, local, (board) => ({ ...board, ...keys }));
      },

      deleteBoard: async (boardId) => {
        set({ boards: get().boards.filter((b) => b.id !== boardId) });
        unsaved.delete(boardId);
        await repo.remove(boardId);
      },

      archiveBoard: (boardId) => {
        if (archivedBoards(get().boards).length >= ops.MAX_ARCHIVED_BOARDS) return false;
        mutate(boardId, ops.archiveBoard);
        return true;
      },

      renameBoard: (id, name) =>
        name.trim() &&
        mutate(
          id,
          (b) => ops.renameBoard(b, name),
          () => [{ type: 'renameBoard', name: name.trim() }],
        ),
      setProfile: (id, profile) => mutate(id, (b) => ops.setBoardProfile(b, profile)),
      setSkin: (id, skin) => mutate(id, (b) => ops.setBoardSkin(b, skin)),

      addColumn: (id, title) =>
        title.trim() && !linked(id) && mutate(id, (b) => ops.addColumn(b, title)),
      renameColumn: (id, columnId, title) =>
        title.trim() && !linked(id) && mutate(id, (b) => ops.renameColumn(b, columnId, title)),
      removeColumn: (id, columnId) =>
        !linked(id) && mutate(id, (b) => ops.removeColumn(b, columnId)),
      moveColumn: (id, columnId, toIndex) =>
        !linked(id) && mutate(id, (b) => ops.moveColumn(b, columnId, toIndex)),
      setColumnDescription: (id, columnId, description) =>
        mutate(id, (b) => ops.setColumnDescription(b, columnId, description)),
      setWipLimit: (id, columnId, wipLimit) =>
        mutate(id, (b) => ops.setColumnWipLimit(b, columnId, wipLimit)),
      setColumnColor: (id, columnId, color) =>
        mutate(id, (b) => ops.setColumnColor(b, columnId, color)),

      addCard: (id, columnId, title, { index, ...extra } = {}) => {
        if (!title.trim()) return;
        const cardId = ops.newId();
        mutate(
          id,
          (b) => {
            // New cards start from the board template (e.g. the Scrum user story).
            const card = {
              ...ops.createCard(title, { description: b.cardTemplate ?? '', ...extra }),
              id: cardId,
            };
            // GitHub places new items last, so a linked board does too.
            const placed = ops.addNewCard(b, columnId, card, b.github ? undefined : index);
            const created = ops.recordActivity(placed, [card.id], {
              kind: 'created',
              at: card.createdAt,
              by: actor(b),
              to: columnId,
            });
            return automate(b, created);
          },
          (b) => [
            {
              type: 'createCard',
              columnId,
              title: title.trim(),
              description: b.cardTemplate ?? '',
            },
          ],
        );
      },
      updateCard: (id, cardId, patch, ai = []) => {
        const board = get().boards.find((b) => b.id === id);
        const before = board ? ops.findCard(board, cardId)?.card : undefined;
        mutate(
          id,
          (b) => {
            const next = ops.updateCard(b, cardId, patch);
            const fields = changedFields(before, patch);
            const own = fields.filter((f) => !ai.includes(f));
            const assisted = fields.filter((f) => ai.includes(f));
            let edited = next;
            if (own.length)
              edited = ops.recordActivity(edited, [cardId], {
                kind: 'edited',
                by: actor(b),
                fields: own,
              });
            if (assisted.length)
              edited = ops.recordActivity(edited, [cardId], {
                kind: 'edited',
                by: actor(b),
                fields: assisted,
                ai: true,
              });
            return automate(b, edited);
          },
          () => {
            const out = githubPatch(before, patch);
            return out ? [{ type: 'updateCard', cardId, patch: out }] : [];
          },
        );
      },
      removeCard: (id, cardId) =>
        mutate(
          id,
          // Into the trash, except on linked boards: there it deletes the GitHub
          // item, and bringing it back would need a new issue.
          (b) => (b.github ? ops.removeCard(b, cardId) : ops.trashCard(b, cardId, actor(b))),
          () => [{ type: 'removeCard', cardId }],
        ),
      restoreCard: (id, cardId) => mutate(id, (b) => ops.restoreCard(b, cardId, actor(b))),
      emptyTrash: (id) => mutate(id, ops.emptyTrash),
      addComment: (id, cardId, text) =>
        mutate(id, (b) => ops.addComment(b, cardId, text, actor(b))),
      removeComment: (id, cardId, commentId) =>
        mutate(id, (b) => ops.removeComment(b, cardId, commentId)),
      moveCard: (id, cardId, toColumnId, toIndex) => {
        tellMove(id, [cardId], toColumnId);
        mutate(
          id,
          (b) =>
            automate(b, ops.recordMoves(b, ops.moveCard(b, cardId, toColumnId, toIndex), actor(b))),
          (next) => moveOps(next, [cardId]),
        );
      },
      moveCards: (id, cardIds, toColumnId, toIndex) => {
        tellMove(id, cardIds, toColumnId);
        mutate(
          id,
          (b) =>
            automate(
              b,
              ops.recordMoves(b, ops.moveCards(b, cardIds, toColumnId, toIndex), actor(b)),
            ),
          // Board order, so each card lands after the one placed before it.
          (next) =>
            moveOps(
              next,
              next.columns
                .flatMap((c) => c.cards.map((card) => card.id))
                .filter((cid) => cardIds.includes(cid)),
            ),
        );
      },
      importCards: ({ boardId, columnId, sourceBoardId, cardIds, move }) => {
        const source = get().boards.find((b) => b.id === sourceBoardId);
        if (!source || sourceBoardId === boardId || linked(boardId)) return;
        mutate(boardId, (b) => automate(b, ops.copyCardsInto(b, columnId, source, cardIds)));
        if (move) {
          mutate(sourceBoardId, (b) => cardIds.reduce((acc, id) => ops.removeCard(acc, id), b));
        }
      },

      saveRule: (id, rule) => !linked(id) && mutate(id, (b) => ops.saveRule(b, rule)),
      removeRule: (id, ruleId) => mutate(id, (b) => ops.removeRule(b, ruleId)),
      saveField: (id, field) => !linked(id) && mutate(id, (b) => ops.saveField(b, field)),
      removeField: (id, fieldId) => mutate(id, (b) => ops.removeField(b, fieldId)),
      saveSprint: (id, sprint) => !linked(id) && mutate(id, (b) => ops.saveSprint(b, sprint)),
      removeSprint: (id, name) => mutate(id, (b) => ops.removeSprint(b, name)),
      mirrorCard: (sourceBoardId, cardId, targetBoardId, columnId) => {
        const source = get().boards.find((b) => b.id === sourceBoardId);
        if (source) mutate(targetBoardId, (b) => ops.mirrorInto(b, columnId, source, cardId));
      },
      joinTeam: (id, member) =>
        mutate(id, (b) => (b.mode === 'team' ? ops.upsertMember(b, member) : b)),
      toggleRule: (id, ruleId, enabled) =>
        mutate(id, (b) => ops.setRuleEnabled(b, ruleId, enabled)),
      runButton: (id, cardId, ruleId, patch) => {
        // The detail's unsaved edits first, so the button works on what the person sees.
        if (patch) get().updateCard(id, cardId, patch);
        mutate(id, (b) => ops.runButton(b, cardId, ruleId, ops.localDay(), actor(b)));
      },
      editBoard: (id, edits) => {
        // A linked board's columns are the Project's Status field, edited on GitHub.
        if (linked(id)) return null;
        let undo: ops.BoardEdit[] | null = null;
        mutate(id, (b) => {
          const result = ops.applyEdits(b, edits, actor(b));
          if (result.board === b) return b;
          undo = result.undo;
          return automate(b, result.board);
        });
        return undo;
      },
      putBack: (before) => {
        for (const board of before) {
          const current = get().boards.find((b) => b.id === board.id);
          if (!current || current.archivedAt || ops.isObserver(current)) continue;
          // A new date: teammates and other tabs take it as the latest change.
          const next = { ...board, updatedAt: new Date().toISOString() };
          show(next);
          // What is undone must not come back if the other view changed the board
          // meanwhile: then the board stays as that view left it.
          unsavedOf(board.id).changes = [];
          void persist(next, current, (stored) => stored);
        }
      },
      runSchedules: (id) =>
        mutate(id, (b) => {
          const now = new Date();
          return ops
            .dueSchedules(b, now)
            .reduce((acc, rule) => ops.runSchedule(acc, rule.id, now, actor(acc)), b);
        }),
    };
  });
}

export const useBoardController = createBoardController(boardRepository);

/** Selector hook: one board by id (undefined while loading or if missing). */
export const useBoard = (boardId: string | undefined) =>
  useBoardController((s) => s.boards.find((b) => b.id === boardId));
