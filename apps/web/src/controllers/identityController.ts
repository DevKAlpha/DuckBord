/**
 * Local identity for team boards: a stable id, a visible name and a cursor color.
 *
 * There are no accounts yet, so this lives in localStorage. When GitHub /
 * Google / Microsoft sign-in arrives, the name comes from the account and
 * this store keeps the same API.
 */
import { create } from 'zustand';
import { newId } from '@devbord/shared';
import { keepSetting, watchSetting } from '../models/settings';

const KEY = 'devbord:identity';

/** Cursor colors that read well on light and dark themes. */
export const PEER_COLORS = ['#5e5ce6', '#ff6b3d', '#20a464', '#e5487a', '#2f8fe8', '#c8961b'];

interface Identity {
  /**
   * Who this browser is on team boards (story 39): cards are assigned to it.
   * Made once and kept, so renaming yourself keeps your cards.
   */
  id: string;
  name: string;
  color: string;
}

const save = (identity: Identity) => {
  try {
    keepSetting(KEY, JSON.stringify(identity));
  } catch {
    /* storage blocked: it lasts for this session */
  }
};

const read = (): Identity => {
  const fallback = {
    id: newId(),
    name: '',
    color: PEER_COLORS[Math.floor(Math.random() * PEER_COLORS.length)]!,
  };
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Identity> | null;
    const identity = {
      id: typeof raw?.id === 'string' && raw.id ? raw.id : fallback.id,
      name: typeof raw?.name === 'string' ? raw.name : fallback.name,
      color: typeof raw?.color === 'string' ? raw.color : fallback.color,
    };
    // Saved names from before ids existed get theirs now, kept from then on.
    if (raw && identity.id !== raw.id) save(identity);
    return identity;
  } catch {
    return fallback;
  }
};

interface IdentityState extends Identity {
  setName: (name: string) => void;
}

export const useIdentity = create<IdentityState>((set, get) => ({
  ...read(),
  setName: (name) => {
    const next = { id: get().id, name: name.trim().slice(0, 30), color: get().color };
    save(next);
    set(next);
  },
}));
watchSetting(KEY, () => useIdentity.setState(read()));
