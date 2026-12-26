/**
 * The person's choices on this device, kept in localStorage. In a browser every
 * tab has the same ones; the desktop app has two views that do not share
 * storage (its window, and the side panel of Terminal_Duck), so they tell each
 * other through here.
 *
 * Only what is in SHARED goes from one to the other: never the accounts (the
 * session of GitHub, the webhooks of Slack), which stay in the window.
 */
import { desktop } from './desktop';

const SHARED = [
  'devbord:lang',
  'devbord:theme',
  'devbord:motion',
  'devbord:colorblind',
  'devbord:prefs',
  'devbord:identity',
  'devbord:folded',
  'devbord:inbox',
  'devbord:templates',
  'devbord:spell',
  'devbord:spell-skip',
] as const;
export type SettingKey = (typeof SHARED)[number];

const isShared = (key: string | null): key is SettingKey =>
  (SHARED as readonly (string | null)[]).includes(key);

const put = (key: SettingKey, value: string | null) => {
  if (value === null) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
};

/** Keeps a choice (null forgets it). Throws like localStorage when there is no room. */
export function keepSetting(key: SettingKey, value: string | null): void {
  put(key, value);
  desktop?.views.share(key, value);
}

const watchers = new Map<SettingKey, () => void>();

/** Runs `run` when another tab or view changed `key`, already in localStorage. */
export const watchSetting = (key: SettingKey, run: () => void) => void watchers.set(key, run);

if (typeof addEventListener === 'function')
  addEventListener('storage', ({ key }) => isShared(key) && watchers.get(key)?.());

/** A choice made in the other view of the desktop app. */
export function receiveSetting(key: string, value: string | null) {
  if (!isShared(key)) return;
  try {
    put(key, value);
  } catch {
    return; // no room: this view keeps its own
  }
  watchers.get(key)?.();
}

/** Every choice, for a view that opens. */
export const allSettings = (): Record<string, string> =>
  Object.fromEntries(
    SHARED.flatMap((key) => {
      const value = localStorage.getItem(key);
      return value === null ? [] : [[key, value]];
    }),
  );
