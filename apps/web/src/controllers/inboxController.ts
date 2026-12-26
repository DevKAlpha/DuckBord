/**
 * Inbox (story 44): loose ideas jotted down fast, to sort into the right
 * board later. Private on purpose: kept in this device's localStorage, never
 * inside a board, so a team board never sees them.
 *
 * The panel is drawn by AppShell, except on a board's canvas, which hosts it
 * inside its drag context so ideas can be dropped into columns (`hosted`).
 */
import { create } from 'zustand';
import { GITHUB_TITLE_MAX, newId } from '@devbord/shared';
import { keepSetting, watchSetting } from '../models/settings';
import { useBoardController } from './boardController';

/** Ideas kept at most. */
export const INBOX_SIZE = 100;
/** Characters per idea: the shortest card title (GitHub's), so it fits any board. */
export const IDEA_MAX = GITHUB_TITLE_MAX;

export interface Idea {
  id: string;
  text: string;
  /** ISO time it was jotted down. */
  createdAt: string;
}

const KEY = 'devbord:inbox';

/** Adds an idea first (newest on top). Same list when empty or full. */
export function addIdea(ideas: readonly Idea[], text: string, at = new Date()): readonly Idea[] {
  const clean = text.trim().slice(0, IDEA_MAX).trim();
  if (!clean || ideas.length >= INBOX_SIZE) return ideas;
  return [{ id: newId(), text: clean, createdAt: at.toISOString() }, ...ideas];
}

export const removeIdea = (ideas: readonly Idea[], id: string): readonly Idea[] =>
  ideas.some((i) => i.id === id) ? ideas.filter((i) => i.id !== id) : ideas;

const isIdea = (v: unknown): v is Idea => {
  const i = v as Partial<Idea> | null;
  return (
    typeof i === 'object' && i !== null && typeof i.id === 'string' && typeof i.text === 'string'
  );
};

function load(): readonly Idea[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(isIdea).slice(0, INBOX_SIZE) : [];
  } catch {
    return [];
  }
}

function store(ideas: readonly Idea[]) {
  try {
    keepSetting(KEY, JSON.stringify(ideas));
  } catch {
    /* storage blocked or full: the ideas last for this visit */
  }
}

interface InboxState {
  ideas: readonly Idea[];
  open: boolean;
  /** The board on screen (BoardPage sets it): ideas can go to its columns. */
  boardId: string | null;
  /** A board canvas draws the panel (with dragging); AppShell does not. */
  hosted: boolean;
  /** Returns false when the idea was empty or the inbox is full. */
  add: (text: string) => boolean;
  remove: (id: string) => void;
  /** Turns an idea into a card of `columnId` (at `index`, default last) and takes it out. */
  send: (ideaId: string, boardId: string, columnId: string, index?: number) => void;
  toggle: () => void;
  close: () => void;
  setBoard: (boardId: string | null) => void;
  setHosted: (hosted: boolean) => void;
}

export const useInbox = create<InboxState>((set, get) => {
  const save = (ideas: readonly Idea[]) => {
    if (ideas === get().ideas) return;
    store(ideas);
    set({ ideas });
  };
  return {
    ideas: load(),
    open: false,
    boardId: null,
    hosted: false,

    add: (text) => {
      const before = get().ideas;
      const next = addIdea(before, text);
      save(next);
      return next !== before;
    },
    remove: (id) => save(removeIdea(get().ideas, id)),
    send: (ideaId, boardId, columnId, index) => {
      const idea = get().ideas.find((i) => i.id === ideaId);
      if (!idea) return;
      const boards = () => useBoardController.getState().boards;
      const before = boards().find((b) => b.id === boardId);
      // Like typing it in the column: number, activity and automations included.
      useBoardController.getState().addCard(boardId, columnId, idea.text, { index });
      // A board that refused it (archived, read-only) keeps the idea in the inbox.
      if (boards().find((b) => b.id === boardId) !== before) save(removeIdea(get().ideas, ideaId));
    },
    toggle: () => set({ open: !get().open }),
    close: () => set({ open: false }),
    setBoard: (boardId) => set({ boardId }),
    setHosted: (hosted) => set({ hosted }),
  };
});
// Ideas jotted down in another tab or view: kept, not written over.
watchSetting(KEY, () => useInbox.setState({ ideas: load() }));
