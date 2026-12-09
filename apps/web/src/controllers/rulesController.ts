/**
 * Automations (story 36), the screen side: which board's rules panel is open
 * (it opens from the header and from a column's menu) and the clock that runs
 * scheduled rules while a board is on screen. The rules themselves live in
 * the board and change through boardController.
 */
import { useEffect } from 'react';
import { create } from 'zustand';
import type { RuleTrigger } from '@devbord/shared';
import { useBoardController } from './boardController';

interface RulesPanelState {
  /** Board whose panel is open, or null. */
  boardId: string | null;
  /** Opened from a column: a new rule starts with this trigger. */
  start: RuleTrigger | null;
  open: (boardId: string, start?: RuleTrigger) => void;
  close: () => void;
}

export const useRulesPanel = create<RulesPanelState>()((set) => ({
  boardId: null,
  start: null,
  open: (boardId, start) => set({ boardId, start: start ?? null }),
  close: () => set({ boardId: null, start: null }),
}));

/** How often scheduled rules are checked: they run at whole hours. */
const TICK_MS = 60_000;

/**
 * Runs the board's scheduled rules while it is open: once on opening (a time
 * missed with the app closed runs then, once) and every minute after.
 */
export function useScheduledRules(boardId: string | undefined, enabled: boolean) {
  useEffect(() => {
    if (!boardId || !enabled) return;
    const run = () => useBoardController.getState().runSchedules(boardId);
    run();
    const timer = setInterval(run, TICK_MS);
    return () => clearInterval(timer);
  }, [boardId, enabled]);
}
