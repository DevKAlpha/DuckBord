/**
 * Pixel-styled replacement for `window.confirm`.
 *
 * Native confirm dialogs are drawn by the OS (system font, no theme), which
 * breaks the all-pixel look. `confirm()` keeps the same one-line call site but
 * returns a Promise, and <ConfirmHost /> (mounted once in App) renders it.
 */
import { create } from 'zustand';

interface ConfirmRequest {
  message: string;
  /** Undefined: the dialog shows "Aceptar" in the current language. */
  confirmLabel?: string;
  danger: boolean;
  /** Asked by an AI agent: see ConfirmOptions. */
  guarded: boolean;
  resolve: (ok: boolean) => void;
}

export const useConfirmStore = create<{ request: ConfirmRequest | null }>(() => ({
  request: null,
}));

export interface ConfirmOptions {
  /** Text of the accept button. Default "Aceptar" (translated). */
  confirmLabel?: string;
  /** Red accept button, for destructive actions. */
  danger?: boolean;
  /**
   * The question comes from outside (an AI agent), at any moment: the person
   * may be about to click or press Enter for something else. The focus goes to
   * "Cancelar" and the accept button waits GUARD_MS, so nothing is accepted by
   * accident.
   */
  guarded?: boolean;
}

/** How long the accept button of a guarded question waits. */
export const GUARD_MS = 1500;

/** Whether a question is on screen. A guarded one never replaces it. */
export const isAsking = () => useConfirmStore.getState().request !== null;

/** Asks the user to confirm. Resolves true on accept, false on cancel/Escape. */
export function confirm(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  // A pending request is cancelled by a new one, so promises never hang.
  useConfirmStore.getState().request?.resolve(false);
  return new Promise((resolve) => {
    useConfirmStore.setState({
      request: {
        message,
        confirmLabel: options.confirmLabel,
        danger: options.danger ?? false,
        guarded: options.guarded ?? false,
        resolve,
      },
    });
  });
}

export const settle = (ok: boolean) => {
  const { request } = useConfirmStore.getState();
  useConfirmStore.setState({ request: null });
  request?.resolve(ok);
};
