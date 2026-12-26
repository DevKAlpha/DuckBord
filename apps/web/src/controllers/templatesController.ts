/**
 * The person's saved templates (story 45): "Guardar como plantilla" in a
 * board, "Deshacer" right after, and "Mis plantillas" when creating a board.
 */
import { create } from 'zustand';
import type { Board } from '@devbord/shared';
import { watchSetting } from '../models/settings';
import {
  TEMPLATES_KEY,
  USER_TEMPLATES_MAX,
  TemplateStorageError,
  loadUserTemplates,
  storeUserTemplates,
} from '../models/userTemplates';
import { templateFromBoard } from '../templates/fromBoard';
import type { BoardTemplate } from '../templates/model';
import { t } from '../i18n';

interface TemplatesState {
  templates: BoardTemplate[];
  /**
   * Saves a board as a template and returns it. Throws an Error whose message
   * can be shown as is (limit reached, no room on the device).
   */
  save: (board: Board, info: { name: string; description: string }) => BoardTemplate;
  /** Deletes a saved template (also the "Deshacer" right after saving). */
  remove: (templateId: string) => void;
}

export const useTemplates = create<TemplatesState>((set, get) => ({
  templates: loadUserTemplates(),

  save: (board, info) => {
    if (get().templates.length >= USER_TEMPLATES_MAX) {
      throw new Error(t('templates.full', { n: USER_TEMPLATES_MAX }));
    }
    const template = templateFromBoard(board, info);
    const next = [template, ...get().templates];
    try {
      storeUserTemplates(next);
    } catch (e) {
      throw e instanceof TemplateStorageError ? new Error(t('templates.noSpace')) : e;
    }
    set({ templates: next });
    return template;
  },

  remove: (templateId) => {
    const next = get().templates.filter((tpl) => tpl.id !== templateId);
    // Removing frees space, so storing a shorter list cannot run out of room.
    storeUserTemplates(next);
    set({ templates: next });
  },
}));
watchSetting(TEMPLATES_KEY, () => useTemplates.setState({ templates: loadUserTemplates() }));
