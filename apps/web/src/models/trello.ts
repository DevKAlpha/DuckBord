/**
 * Importer for Trello's board export (story 28). Trello gives it on every plan:
 * board menu → "Print, export and share" → "Export as JSON".
 *
 * Pure: takes the parsed JSON and returns a NEW board (the caller validates it
 * with BoardSchema). Reads the file defensively, field by field: it comes from
 * outside and Trello adds fields over time. What DuckBord has no place for yet
 * is left out: members, comments, stickers, locations, and
 * archived lists and cards (DuckBord has no card archive).
 */
import {
  CARD_LINKS_SIZE,
  CARD_TITLE_MAX,
  CHECKLIST_SIZE,
  CUSTOM_FIELDS_SIZE,
  FIELD_OPTIONS_SIZE,
  FieldTypeSchema,
  REMINDER_DAYS,
  addCard,
  cleanFieldValues,
  createBoard,
  createCard,
  newId,
  priorityOf,
  snapPoints,
  type Board,
  type CardLink,
  type ChecklistItem,
  type CustomField,
  type FieldType,
  type Label,
  type LabelColor,
  type Priority,
  type Profile,
} from '@devbord/shared';
import { t } from '../i18n';

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const objects = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
/** Trello sends some numbers as strings ("5"), e.g. number custom fields. */
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const clip = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);
/** Trello keeps order in a `pos` number per list, card, checklist and item. */
const byPos = (a: Obj, b: Obj) => (num(a.pos) ?? 0) - (num(b.pos) ?? 0);
const isOpen = (o: Obj) => o.closed !== true;

/** Trello's label colors (and their _light/_dark variants) to DuckBord's palette. */
const COLORS: Record<string, LabelColor> = {
  green: 'green',
  lime: 'green',
  yellow: 'yellow',
  orange: 'orange',
  red: 'red',
  purple: 'purple',
  pink: 'purple',
  blue: 'blue',
  sky: 'blue',
  black: 'gray',
};
const colorOf = (color: unknown): LabelColor =>
  COLORS[str(color).replace(/_(light|dark)$/, '')] ?? 'gray';

/** True when parsed JSON looks like a Trello board export (not a DuckBord file). */
export function isTrelloBoard(data: unknown): data is Obj {
  return (
    isObj(data) &&
    !('format' in data) &&
    typeof data.id === 'string' &&
    Array.isArray(data.lists) &&
    Array.isArray(data.cards)
  );
}

/**
 * A Trello title can be longer than DuckBord's: it is cut at a word with "…"
 * and the whole text goes first in the description, so nothing is lost.
 */
function splitTitle(name: string): { title: string; full: string | null } {
  if (!name) return { title: t('file.untitled'), full: null };
  if (name.length <= CARD_TITLE_MAX) return { title: name, full: null };
  const cut = name.slice(0, CARD_TITLE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  const head = space > CARD_TITLE_MAX / 2 ? cut.slice(0, space) : cut;
  return { title: `${head.trimEnd()}…`, full: name };
}

/** A Trello due date (an instant) as the calendar day it falls on here. */
function localDate(value: unknown): string | null {
  const date = new Date(str(value));
  if (!str(value) || Number.isNaN(date.getTime())) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Trello's due reminder (minutes before the due instant, -1: none) as the
 * closest DuckBord choice, in days (story 38). DuckBord reminds at 9:00.
 */
function reminderOf(minutes: unknown): number | null {
  if (typeof minutes !== 'number' || minutes < 0) return null;
  const days = minutes / 1440;
  return REMINDER_DAYS.reduce((best, d) => (Math.abs(d - days) < Math.abs(best - days) ? d : best));
}

/**
 * Builds a DuckBord board from a Trello export. `profile` is the person's
 * preferred one; a board with story point or priority fields is technical,
 * since only that profile shows them.
 */
export function fromTrello(data: Obj, profile: Profile): Board {
  // Custom fields DuckBord has a place for, found by name (any language).
  const fields = objects(data.customFields);
  const pointsField = fields.find(
    (f) => f.type === 'number' && /point|punto|estimat|size|tamañ/i.test(str(f.name)),
  );
  const priorityField = fields.find(
    (f) => f.type === 'list' && /priorit|prioridad/i.test(str(f.name)),
  );
  const priorityByOption = new Map<string, Priority | null>(
    objects(priorityField?.options).map((o) => [
      str(o.id),
      priorityOf(str(isObj(o.value) ? o.value.text : '')),
    ]),
  );

  // Trello's other custom fields become the board's own (story 42): the same
  // five types. Lists keep their options and colors; a list with none is left out.
  const optionIds = new Map<string, string>();
  const extraFields = fields
    .filter(
      (f) =>
        f !== pointsField &&
        f !== priorityField &&
        str(f.name) &&
        FieldTypeSchema.safeParse(f.type).success,
    )
    .map((raw) => {
      const type = raw.type as FieldType;
      const options =
        type === 'list'
          ? objects(raw.options)
              .sort(byPos)
              .slice(0, FIELD_OPTIONS_SIZE)
              .flatMap((o) => {
                const name = clip(str(isObj(o.value) ? o.value.text : ''), 30).trim();
                if (!name) return [];
                const id = newId();
                optionIds.set(str(o.id), id);
                return [{ id, name, color: colorOf(o.color) }];
              })
          : [];
      const field: CustomField = {
        id: newId(),
        name: clip(str(raw.name), 30).trim(),
        type,
        options,
        // Trello's "show on the front of the card".
        showOnCard:
          isObj(raw.display) && typeof raw.display.cardFront === 'boolean'
            ? raw.display.cardFront
            : true,
      };
      return { raw, field };
    })
    .filter(({ field }) => field.type !== 'list' || field.options.length > 0)
    .slice(0, CUSTOM_FIELDS_SIZE);
  const customFields = extraFields.map((e) => e.field);

  // Labels: one per name (Trello allows repeats), unnamed ones take their color's name.
  const labels: Label[] = [];
  const labelIds = new Map<string, string>();
  for (const raw of objects(data.labels)) {
    const color = colorOf(raw.color);
    const name = clip(str(raw.name) || t(`labelColor.${color}`), 30).trim();
    let label = labels.find((l) => l.name.toLowerCase() === name.toLowerCase());
    if (!label) {
      label = { id: newId(), name, color };
      labels.push(label);
    }
    labelIds.set(str(raw.id), label.id);
  }

  const lists = objects(data.lists).filter(isOpen).sort(byPos);
  const softLimit = (list: Obj) => {
    const n = num(list.softLimit);
    return n !== null && Number.isInteger(n) && n >= 1 && n <= 99 ? n : null;
  };
  let board = createBoard({
    name: clip(str(data.name), 80).trim() || t('file.untitled'),
    profile: pointsField || priorityField ? 'technical' : profile,
    columnTitles: lists.map((l) => clip(str(l.name), 60).trim() || t('file.untitled')),
    wipLimits: lists.map(softLimit),
  });
  board = { ...board, labels, fields: customFields };
  const columnOf = new Map(lists.map((l, i) => [str(l.id), board.columns[i]!.id]));

  // Checklists by card, in order.
  const checklists = new Map<string, Obj[]>();
  for (const list of objects(data.checklists).sort(byPos)) {
    const card = str(list.idCard);
    checklists.set(card, [...(checklists.get(card) ?? []), list]);
  }

  const cards = objects(data.cards)
    .filter((c) => isOpen(c) && columnOf.has(str(c.idList)))
    .sort(byPos);
  for (const raw of cards) {
    const { title, full } = splitTitle(str(raw.name));
    const fieldItems = objects(raw.customFieldItems);
    const fieldItem = (field: Obj | undefined) =>
      field && fieldItems.find((i) => i.idCustomField === field.id);
    const points = fieldItem(pointsField);
    const priority = fieldItem(priorityField);
    // Trello keeps a value as text ("true", "3", an ISO time) or as a list option id.
    const fieldValues = cleanFieldValues(
      customFields,
      Object.fromEntries(
        extraFields.map(({ raw: f, field }) => {
          const item = fieldItem(f);
          const v = item && isObj(item.value) ? item.value : {};
          const value =
            field.type === 'checkbox'
              ? v.checked === 'true' || v.checked === true
              : field.type === 'number'
                ? num(v.number)
                : field.type === 'date'
                  ? localDate(v.date)
                  : field.type === 'text'
                    ? clip(str(v.text), 300)
                    : optionIds.get(str(item?.idValue));
          return [field.id, value];
        }),
      ),
    );

    // Several Trello checklists become one list: each item says which one it came from.
    const groups = checklists.get(str(raw.id)) ?? [];
    const items: ChecklistItem[] = groups.flatMap((group) =>
      objects(group.checkItems)
        .sort(byPos)
        .map((item) => ({
          id: newId(),
          text: clip(
            groups.length > 1 ? `${str(group.name)}: ${str(item.name)}` : str(item.name),
            300,
          ).trim(),
          done: item.state === 'complete',
        }))
        .filter((item) => item.text),
    );
    // Past DuckBord's checklist size, the rest stays readable in the description.
    const extra = items
      .slice(CHECKLIST_SIZE)
      .map((i) => `- [${i.done ? 'x' : ' '}] ${i.text}`)
      .join('\n');

    const links: CardLink[] = [];
    for (const a of objects(raw.attachments)) {
      const url = str(a.url);
      if (!/^https?:\/\//i.test(url) || url.length > 2_000) continue;
      if (links.length >= CARD_LINKS_SIZE || links.some((l) => l.url === url)) continue;
      links.push({ url, title: clip(str(a.name) || url, 200).trim() });
    }

    const description = [full, str(raw.desc), extra].filter(Boolean).join('\n\n');
    const idShort = num(raw.idShort);
    const card = createCard(title, {
      description: clip(description, 10_000),
      labelIds: [
        ...new Set(
          (Array.isArray(raw.idLabels) ? raw.idLabels : []).flatMap((id) => {
            const mapped = labelIds.get(str(id));
            return mapped ? [mapped] : [];
          }),
        ),
      ],
      dueDate: localDate(raw.due),
      startDate: localDate(raw.start),
      reminder: localDate(raw.due) ? reminderOf(raw.dueReminder) : null,
      storyPoints:
        points && isObj(points.value) ? snapPoints(num(points.value.number) ?? undefined) : null,
      priority: priority ? (priorityByOption.get(str(priority.idValue)) ?? null) : null,
      checklist: items.slice(0, CHECKLIST_SIZE),
      links,
      fieldValues,
      // Trello's own card number ("#12" in its URLs), so references keep working.
      number: idShort !== null && Number.isInteger(idShort) && idShort > 0 ? idShort : null,
    });
    board = addCard(board, columnOf.get(str(raw.idList))!, card);
  }

  // Cards without a Trello number get the next ones, after the highest.
  const all = board.columns.flatMap((c) => c.cards);
  let next = Math.max(0, ...all.map((c) => c.number ?? 0)) + 1;
  const columns = board.columns.map((col) => ({
    ...col,
    cards: col.cards.map((c) => (c.number === null ? { ...c, number: next++ } : c)),
  }));
  return { ...board, columns, nextNumber: next };
}
