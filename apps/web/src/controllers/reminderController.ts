/**
 * Due-date reminders (story 38). A static app has no server to wake it up,
 * so reminders go off while DuckBord is open (web or desktop): on load and
 * every minute. Calendar events ("Llevar al calendario") carry the reminder
 * for when the app is closed.
 *
 * Each reminder goes off once per card, due date and choice: the keys are
 * kept in this browser (`devbord:reminded`), so a reload does not repeat it
 * and moving the due date reminds again.
 */
import { create } from 'zustand';
import { findCard, reminderTime, type Board } from '@devbord/shared';
import { t } from '../i18n';

const KEY = 'devbord:reminded';

export interface DueReminder {
  /** `cardId:dueDate:reminder`: what was reminded. */
  key: string;
  boardId: string;
  boardName: string;
  cardId: string;
  title: string;
  dueDate: string;
}

/** Local midnight after the due day: from then on the card is overdue, not "due soon". */
const endOfDay = (dueDate: string) => reminderTime(dueDate, -1).setHours(0, 0, 0, 0);

/**
 * Reminders to show now: cards with a due date and a reminder whose time has
 * come, while the due day has not passed, not finished (last column), on
 * boards that are not archived, and not reminded yet. A family of mirror cards
 * (story 41) warns once: from its original, or while that is gone, from its
 * first mirror. Pure.
 */
export function dueReminders(boards: Board[], now: Date, seen: ReadonlySet<string>): DueReminder[] {
  const out: DueReminder[] = [];
  const live = boards.filter((b) => !b.archivedAt);
  const families = new Set<string>();
  for (const board of boards) {
    if (board.archivedAt) continue;
    const lastId = board.columns.at(-1)?.id;
    for (const column of board.columns) {
      if (column.id === lastId) continue;
      for (const card of column.cards) {
        if (!card.dueDate || card.reminder === null) continue;
        if (card.mirror) {
          const { boardId, cardId } = card.mirror;
          const family = `${boardId}:${cardId}`;
          const original = live.find((b) => b.id === boardId);
          if ((original && findCard(original, cardId)) || families.has(family)) continue;
          families.add(family);
        }
        const key = `${card.id}:${card.dueDate}:${card.reminder}`;
        if (seen.has(key)) continue;
        const at = reminderTime(card.dueDate, card.reminder).getTime();
        if (now.getTime() < at || now.getTime() >= endOfDay(card.dueDate)) continue;
        out.push({
          key,
          boardId: board.id,
          boardName: board.name,
          cardId: card.id,
          title: card.title,
          dueDate: card.dueDate,
        });
      }
    }
  }
  return out;
}

/** "Vence hoy", "Vence mañana" or "Vence el 12 dic". */
export function reminderText(dueDate: string, now = new Date()): string {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const due = reminderTime(dueDate, 0).setHours(0, 0, 0, 0);
  const days = Math.round((due - today) / 86_400_000);
  if (days <= 0) return t('reminder.today');
  if (days === 1) return t('reminder.tomorrow');
  return t('reminder.on', {
    date: new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' }).format(due),
  });
}

/** Reminded keys with their due date, so old ones can be dropped. */
type Seen = Record<string, string>;

const readSeen = (): Seen => {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown;
    return raw && typeof raw === 'object' ? (raw as Seen) : {};
  } catch {
    return {};
  }
};

const saveSeen = (seen: Seen, now: Date) => {
  // Keep only what can still go off: due days that have not passed.
  const kept = Object.fromEntries(
    Object.entries(seen).filter(([, due]) => endOfDay(due) > now.getTime()),
  );
  try {
    localStorage.setItem(KEY, JSON.stringify(kept));
  } catch {
    // Storage full or blocked: this session still remembers them.
  }
  return kept;
};

/** Browser notification permission, or 'unsupported' (old browsers, some webviews). */
export const notificationPermission = (): NotificationPermission | 'unsupported' =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;

interface ReminderState {
  /** Reminders on screen, newest last. */
  shown: DueReminder[];
  /** Shows what is due now (on screen, and through the system when allowed). */
  check: (boards: Board[], now?: Date) => void;
  dismiss: (key: string) => void;
  /** Asks for system notifications (needs a click: browsers require a gesture). */
  allowSystem: () => Promise<NotificationPermission | 'unsupported'>;
}

let seen: Seen = readSeen();

export const useReminders = create<ReminderState>((set, get) => ({
  shown: [],
  check: (boards, now = new Date()) => {
    const due = dueReminders(boards, now, new Set(Object.keys(seen)));
    if (!due.length) return;
    seen = saveSeen({ ...seen, ...Object.fromEntries(due.map((r) => [r.key, r.dueDate])) }, now);
    set({ shown: [...get().shown, ...due] });
    if (notificationPermission() !== 'granted') return;
    for (const r of due) {
      try {
        const n = new Notification(`${reminderText(r.dueDate, now)} · ${r.title}`, {
          body: r.boardName,
          tag: r.key,
        });
        n.onclick = () => {
          window.focus();
          window.location.hash = `#/b/${r.boardId}`;
          get().dismiss(r.key);
        };
      } catch {
        // Some browsers only allow notifications from a service worker: the toast is enough.
      }
    }
  },
  dismiss: (key) => set({ shown: get().shown.filter((r) => r.key !== key) }),
  allowSystem: async () =>
    notificationPermission() === 'default'
      ? Notification.requestPermission()
      : notificationPermission(),
}));
