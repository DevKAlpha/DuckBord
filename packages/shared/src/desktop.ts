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
 */
export interface AgentCall {
  kind: 'tool' | 'step';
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

export interface DesktopBridge {
  /** Operating system: 'win32', 'darwin' or 'linux'. */
  platform: string;
  /**
   * True when this build connects to GitHub by itself (story 19): the desktop
   * app runs the GitHub module and answers at duckbord://app/api/github, with
   * sign-in by code (Device Flow). False without a GitHub App client ID.
   */
  github: boolean;
  /** Boards in the local SQLite database. */
  boards: {
    /** Most recently updated first. */
    list(): Promise<unknown[]>;
    get(id: string): Promise<unknown | null>;
    save(board: unknown): Promise<void>;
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
