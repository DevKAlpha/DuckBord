/**
 * Colorblind mode (story 49): every label color also carries a pixel pattern
 * (`design/colorblind.css`), so labels and states never depend on color alone.
 *
 * Switched from the top bar and remembered on this device (`devbord:colorblind`):
 * a preference, not board data. It sets `data-colorblind` on <html>.
 */
import { create } from 'zustand';
import { keepSetting } from '../models/settings';

const KEY = 'devbord:colorblind';

const stored = (): boolean => {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
};

const apply = (on: boolean) => {
  if (typeof document === 'undefined') return;
  if (on) document.documentElement.dataset.colorblind = '';
  else delete document.documentElement.dataset.colorblind;
};

interface ColorblindState {
  on: boolean;
  toggle: () => void;
}

export const useColorblind = create<ColorblindState>((set, get) => ({
  on: stored(),
  toggle: () => {
    const on = !get().on;
    try {
      keepSetting(KEY, on ? '1' : null);
    } catch {
      /* storage blocked: lasts for this visit */
    }
    apply(on);
    set({ on });
  },
}));

// The saved choice is on the page from the first paint of the app.
apply(useColorblind.getState().on);
