/**
 * Saved templates (story 45), kept on this device in localStorage: they are
 * the person's own starting points, not shared boards. The desktop app keeps
 * localStorage too, so they survive there as well.
 */
import type { BoardTemplate } from '../templates/model';
import { keepSetting } from './settings';

export const TEMPLATES_KEY = 'devbord:templates';

/** Saved templates per device; past it, one must be deleted first. */
export const USER_TEMPLATES_MAX = 10;

/** Thrown when the browser has no room left for the templates. */
export class TemplateStorageError extends Error {}

const isTemplate = (v: unknown): v is BoardTemplate => {
  const t = v as Partial<BoardTemplate> | null;
  return (
    typeof t === 'object' &&
    t !== null &&
    typeof t.id === 'string' &&
    typeof t.name === 'string' &&
    Array.isArray(t.columns) &&
    Array.isArray(t.labels) &&
    Array.isArray(t.cards)
  );
};

/** The saved templates, newest first. Damaged entries are skipped, never fatal. */
export function loadUserTemplates(): BoardTemplate[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(TEMPLATES_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter(isTemplate) : [];
  } catch {
    return [];
  }
}

/** Stores the whole list. Throws TemplateStorageError when it does not fit. */
export function storeUserTemplates(list: readonly BoardTemplate[]): void {
  try {
    keepSetting(TEMPLATES_KEY, JSON.stringify(list));
  } catch (e) {
    throw new TemplateStorageError(e instanceof Error ? e.message : String(e));
  }
}
