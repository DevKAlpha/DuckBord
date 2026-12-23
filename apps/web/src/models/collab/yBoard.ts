/**
 * Board <-> Yjs document mapping for team boards.
 *
 * Why a CRDT: two people editing at the same time (like Figma) must never
 * overwrite each other. Yjs merges concurrent edits field by field, in any
 * order, and every peer ends with the same board.
 *
 * Document shape (root map "board"):
 *   meta fields (id, name, profile, …)   plain values
 *   labels                               JSON array (small, last writer wins)
 *   columns: Y.Array<Y.Map>              id, title, wipLimit, cards
 *     cards: Y.Array<Y.Map>              one map per card, one key per field
 *       comments: Y.Array<Y.Map>         one map per comment, so two people
 *                                        commenting at once both keep theirs
 *
 * Root map "members" (story 39): one key per person (Member.id). A root map of
 * its own, so two people opening the board at once both join: a map created
 * inside "board" by both would keep only one of them. Never deleted from.
 *
 * Never in the document: the editors' secret (`shareKey`, story 43). Everyone
 * in the room gets the document, observers too, so the secret stays on each
 * device; `forgetSecrets` removes it from documents written before.
 *
 * The app keeps using its pure board operations. `writeBoard` reconciles the
 * document to the new board with a minimal diff, so the rest of the code does
 * not know Yjs exists.
 */
import * as Y from 'yjs';
import { BoardSchema, MemberSchema, type Board, type Card, type Column } from '@devbord/shared';

const META_KEYS = [
  'id',
  'name',
  'profile',
  'mode',
  'skin',
  'templateId',
  'cardTemplate',
  'nextNumber',
  // Deleted cards: one JSON value, last writer wins (two deletes at once are rare).
  'trash',
  // Automations (story 36): one value too. Scheduled ones note `lastRunAt` here, so
  // the team runs each time once (and their actions are idempotent anyway).
  'rules',
  // Custom fields (story 42): one value, like the labels.
  'fields',
  // Sprint dates (story 35): one value too.
  'sprints',
  'createdAt',
  'updatedAt',
] as const;

type Plain = Record<string, unknown>;
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Sets only the keys whose value changed (unchanged keys create no CRDT ops). */
function patchMap(map: Y.Map<unknown>, values: Plain, skip: readonly string[] = []) {
  for (const [key, value] of Object.entries(values)) {
    if (skip.includes(key)) continue;
    if (!same(map.get(key), value)) map.set(key, value);
  }
}

/**
 * Makes `arr` match `items` (by id, in order). Changed fields are patched in
 * place; moves are delete + insert, which is the simple, safe option in Yjs.
 */
function reconcile<T extends { id: string }>(
  arr: Y.Array<Y.Map<unknown>>,
  items: readonly T[],
  build: (item: T) => Y.Map<unknown>,
  update: (map: Y.Map<unknown>, item: T) => void,
) {
  const wanted = new Set(items.map((i) => i.id));
  for (let i = arr.length - 1; i >= 0; i--) {
    if (!wanted.has(arr.get(i).get('id') as string)) arr.delete(i, 1);
  }
  items.forEach((item, i) => {
    const current = i < arr.length ? arr.get(i) : undefined;
    if (current?.get('id') === item.id) {
      update(current, item);
      return;
    }
    // Item exists further down (it moved): remove the old copy first.
    for (let j = i + 1; j < arr.length; j++) {
      if (arr.get(j).get('id') === item.id) {
        arr.delete(j, 1);
        break;
      }
    }
    arr.insert(i, [build(item)]);
  });
}

const buildComment = (comment: Plain & { id: string }) => {
  const map = new Y.Map<unknown>();
  patchMap(map, comment);
  return map;
};

/** Writes a card's fields into its map; comments go in their own array. */
function patchCard(map: Y.Map<unknown>, card: Card) {
  patchMap(map, card as unknown as Plain, ['comments']);
  let comments = map.get('comments');
  if (!(comments instanceof Y.Array)) {
    comments = new Y.Array<Y.Map<unknown>>();
    map.set('comments', comments);
  }
  reconcile(comments as Y.Array<Y.Map<unknown>>, card.comments, buildComment, (m, c) =>
    patchMap(m, c),
  );
}

/** A new card map, built whole: an array cannot be read before it joins the document. */
const buildCard = (card: Card) => {
  const map = new Y.Map<unknown>();
  patchMap(map, card as unknown as Plain, ['comments']);
  const comments = new Y.Array<Y.Map<unknown>>();
  comments.insert(0, card.comments.map(buildComment));
  map.set('comments', comments);
  return map;
};

const buildColumn = (column: Column) => {
  const map = new Y.Map<unknown>();
  patchMap(map, column as unknown as Plain, ['cards']);
  const cards = new Y.Array<Y.Map<unknown>>();
  cards.insert(0, column.cards.map(buildCard));
  map.set('cards', cards);
  return map;
};

const rootOf = (doc: Y.Doc) => doc.getMap<unknown>('board');
/** The team's people (story 39), see the note at the top. */
export const membersOf = (doc: Y.Doc) => doc.getMap<unknown>('members');

/** Writes `board` into the document as one transaction tagged with `origin`. */
export function writeBoard(doc: Y.Doc, board: Board, origin: unknown = 'local') {
  doc.transact(() => {
    const root = rootOf(doc);
    patchMap(root, Object.fromEntries(META_KEYS.map((k) => [k, board[k]])));
    if (!same(root.get('labels'), board.labels)) root.set('labels', board.labels);
    const members = membersOf(doc);
    for (const m of board.members) if (!same(members.get(m.id), m)) members.set(m.id, m);

    let columns = root.get('columns') as Y.Array<Y.Map<unknown>> | undefined;
    if (!columns) {
      columns = new Y.Array();
      root.set('columns', columns);
    }
    reconcile(columns, board.columns, buildColumn, (map, column) => {
      patchMap(map, column as unknown as Plain, ['cards']);
      reconcile(map.get('cards') as Y.Array<Y.Map<unknown>>, column.cards, buildCard, (cm, card) =>
        patchCard(cm, card),
      );
    });
  }, origin);
}

/**
 * Reads the board out of the document. Returns null while the document is
 * still empty (e.g. a teammate joining before the first sync) or invalid.
 */
export function readBoard(doc: Y.Doc): Board | null {
  const root = rootOf(doc);
  if (!root.has('id')) return null;

  // Two people moving the same card at once can leave two copies of it:
  // keep the first one, so a card is never shown twice.
  const seen = new Set<string>();
  const columns = ((root.get('columns') as Y.Array<Y.Map<unknown>> | undefined)?.toArray() ?? [])
    .map((col) => {
      const json = col.toJSON() as Plain;
      return {
        ...json,
        id: json.id as string,
        cards: ((col.get('cards') as Y.Array<Y.Map<unknown>>)?.toArray() ?? [])
          .map((c) => c.toJSON() as Plain)
          .filter((c) => !seen.has(c.id as string) && seen.add(c.id as string)),
      };
    })
    .filter((col) => !seen.has(`col:${col.id as string}`) && seen.add(`col:${col.id as string}`));

  const raw = {
    ...Object.fromEntries(META_KEYS.map((k) => [k, root.get(k)])),
    labels: root.get('labels') ?? [],
    // By name: map keys have no shared order, and every peer must read the same board.
    // A broken entry is left out rather than making the whole board unreadable.
    members: (Object.values(membersOf(doc).toJSON()) as Plain[])
      .filter((m) => MemberSchema.safeParse(m).success)
      .sort(
        (a, b) =>
          String(a.name).localeCompare(String(b.name)) || String(a.id).localeCompare(String(b.id)),
      ),
    columns,
  };
  const parsed = BoardSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

/**
 * Removes what must never travel to the room (story 43): the editors' secret,
 * which older versions kept among the board's values. Deleted map values are
 * garbage collected, so the state sent to peers no longer holds it.
 */
export function forgetSecrets(doc: Y.Doc, origin: unknown = 'load') {
  const root = rootOf(doc);
  if (root.has('shareKey')) doc.transact(() => root.delete('shareKey'), origin);
}
