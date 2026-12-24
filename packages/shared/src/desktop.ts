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
  /** The app's language: the menus and the spellchecker follow it. */
  setLocale(locale: string): void;
  /** Writes to DuckBord's error log (the `logs` folder in the user's data). */
  log(level: 'error' | 'warn' | 'info', message: string, detail?: string): void;
}
