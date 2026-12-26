/**
 * What the desktop app (apps/desktop, Electron) gives the web app, as
 * `window.duckbord`. It does not exist in a browser.
 *
 * Boards travel as plain objects: the web validates them with BoardSchema,
 * like everything it reads from storage.
 */
/** A board's calendar link; `serving` is false when its port is taken (see the log). */
export interface CalendarLink {
  url: string;
  serving: boolean;
}

/**
 * One request of an AI agent (DuckBord_MCP). `kind` tells a tool the agent
 * chose from the steps the MCP server takes by itself around a backup: an
 * agent can never ask for a step (see apps/web/src/controllers/agents).
 * `panel` is what the side panel of Terminal_Duck needs from the window: only
 * the desktop app makes these calls, they never come through its door.
 */
export interface AgentCall {
  kind: 'tool' | 'step' | 'panel';
  name: string;
  args: unknown;
  /** The agent's name for itself, already cut and cleaned. */
  agent: string;
}

/** What DuckBord answers to an agent. */
export interface AgentAnswer {
  ok: boolean;
  /** What the agent reads. */
  text: string;
  /** For the MCP server only, never shown to the agent. */
  data?: unknown;
}

/** A question only the person can answer, shown in a dialog of the system. */
export interface PersonQuestion {
  message: string;
  detail: string;
  accept: string;
  cancel: string;
}

/**
 * DuckBord on this computer can be on screen twice: in its window and in the
 * side panel of Terminal_Duck, both on the same database. This is what one
 * changed, for the other one.
 */
export type ViewChange =
  /** A board was saved or deleted: read it again. */
  | { kind: 'board'; id: string }
  /** So was a document (a whiteboard, the history of a team board). */
  | { kind: 'doc'; key: string }
  /** A choice of the person (models/settings.ts); null when it was removed. */
  | { kind: 'setting'; key: string; value: string | null }
  /** How the link with GitHub is, which only the window has. */
  | { kind: 'github'; state: unknown };

/** What the panel asks the window to do with the accounts, which never leave it. */
export type PanelErrand =
  /** Opens DuckBord's window, at a board if it says one. */
  | { do: 'open'; boardId: string | null }
  | { do: 'github'; boardId: string; ops: unknown[] }
  /** Keeps a board linked to GitHub up to date while the panel shows it; null stops. */
  | { do: 'watch'; boardId: string | null }
  | { do: 'refresh'; boardId: string }
  /** Cards changed column: the Slack channel of the board, if any, is told. */
  | { do: 'moved'; boardId: string; move: unknown };

export interface DesktopBridge {
  /** Operating system: 'win32', 'darwin' or 'linux'. */
  platform: string;
  /** Boards in the local SQLite database. */
  boards: {
    /** Most recently updated first. */
    list(): Promise<unknown[]>;
    get(id: string): Promise<unknown | null>;
    /**
     * `base`: the `updatedAt` the board had before this change. When the other
     * view changed or deleted it since, nothing is saved and it answers false.
     * Null saves it anyway.
     */
    save(board: unknown, base: string | null): Promise<boolean>;
    remove(id: string): Promise<void>;
  };
  /** Yjs documents (team boards and whiteboards), stored next to the boards. */
  docs: {
    get(key: string): Promise<Uint8Array | null>;
    put(key: string, state: Uint8Array): Promise<void>;
    remove(key: string): Promise<void>;
  };
  /**
   * Subscribable calendar links served by the desktop app on 127.0.0.1
   * (story 50). `create` replaces the board's link: the old one stops working.
   */
  calendar: {
    get(boardId: string): Promise<CalendarLink | null>;
    create(boardId: string): Promise<CalendarLink>;
    remove(boardId: string): Promise<void>;
  };
  /** The other view of DuckBord on this computer, if there is one. */
  views: {
    onChange(run: (change: ViewChange) => void): void;
    /** Tells the other view a choice of the person. */
    share(key: string, value: string | null): void;
    /** From the window: how the link with GitHub is now. */
    shareGithub(state: unknown): void;
  };
  /** Only in the side panel of Terminal_Duck. */
  panel?: {
    /** How the link with GitHub was when the panel opened. */
    github: unknown;
    errand(errand: PanelErrand): void;
    /**
     * Asks the person, in a dialog of the system, whether to delete a board.
     * Without that yes the panel cannot delete it.
     */
    askRemove(boardId: string): Promise<boolean>;
  };
  /** AI agents that reach DuckBord through its MCP server (DuckBord_MCP). */
  agents: {
    /** Started by an agent, with no window: nothing to draw, nobody to greet. */
    background: boolean;
    /** Runs once the window is shown to a person. */
    onShown(run: () => void): void;
    /** Who answers the agents' calls. Set once, when the boards are loaded. */
    onCall(run: (call: AgentCall) => Promise<AgentAnswer>): void;
    /** Brings the window to the front. */
    show(): void;
    /** Asks the person. False when they cancel or close the dialog. */
    ask(question: PersonQuestion): Promise<boolean>;
  };
  /** Terminal_Duck, the terminal that works with DuckBord. */
  terminal: {
    /** Whether this computer has it. */
    installed(): Promise<boolean>;
    /** Opens a card there, by its number or its id. */
    openCard(boardId: string, card: string): void;
  };
  /** The app's language: the menus and the spellchecker follow it. */
  setLocale(locale: string): void;
  /** Writes to DuckBord's error log (the `logs` folder in the user's data). */
  log(level: 'error' | 'warn' | 'info', message: string, detail?: string): void;
}
