/**
 * Custom fields (story 42), the screen side: which board's "Campos" panel is
 * open. It opens from the card detail and sits on top of it. The fields
 * themselves live in the board and change through boardController.
 */
import { create } from 'zustand';

interface FieldsPanelState {
  /** Board whose panel is open, or null. */
  boardId: string | null;
  open: (boardId: string) => void;
  close: () => void;
}

export const useFieldsPanel = create<FieldsPanelState>()((set) => ({
  boardId: null,
  open: (boardId) => set({ boardId }),
  close: () => set({ boardId: null }),
}));
