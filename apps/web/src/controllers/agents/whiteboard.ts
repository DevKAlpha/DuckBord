/**
 * Whiteboards for AI agents: notes, texts and shapes with their place, so an
 * agent can read a sketch and draw a diagram. What it draws shows at once if
 * the whiteboard is on screen, and to the whole team.
 *
 * Changes are made on a copy of the document and brought over in one step:
 * all or nothing, and never over what someone draws meanwhile.
 */
import type * as Y from 'yjs';
import { z } from 'zod';
import { newId, type Board } from '@devbord/shared';
import { docStore } from '../../models/collab/docStore';
import type { SketchModel, SketchSnapshot } from '../../models/sketch/SketchModel';
import {
  FILL_STYLES,
  ICON_IDS,
  INK_COLORS,
  LINE_STYLES,
  MAIN_SHEET,
  NOTE_COLORS,
  NOTE_SIZE,
  NOTE_TEXT_MAX,
  SHEET,
  SHEET_NAME_MAX,
  type InkColor,
  type NoteColor,
  type SheetInfo,
  type Stroke,
} from '../../models/sketch/types';
import { docKey, liveDoc } from './documents';
import { boardOf, pick, ToolError, whyReadOnly } from './refs';
import { quote } from './text';
import { board, CHANGES_MAX, each, listed, need, tool } from './tool';

const load = () =>
  Promise.all([import('../../models/sketch'), import('../../models/collab'), import('yjs')]);

/** The document with the board's whiteboards: a copy the caller may change. */
async function copyOf(b: Board): Promise<Y.Doc> {
  const [, , Yjs] = await load();
  const live = liveDoc(b);
  const state = live ? Yjs.encodeStateAsUpdate(live) : await docStore.get(docKey(b));
  if (!state && b.mode === 'team')
    // Its document is made from the board when it opens; one made here with
    // only drawings would take its place, without the cards.
    throw new ToolError('Open this team board once in DuckBord before using its whiteboard.');
  const doc = new Yjs.Doc();
  if (state) Yjs.applyUpdate(doc, state, 'load');
  return doc;
}

/** Brings a changed copy over to the document, on screen or stored. */
async function bringBack(b: Board, copy: Y.Doc) {
  const [, , Yjs] = await load();
  const live = liveDoc(b);
  if (live)
    Yjs.applyUpdate(live, Yjs.encodeStateAsUpdate(copy, Yjs.encodeStateVector(live)), 'agent');
  else await docStore.put(docKey(b), Yjs.encodeStateAsUpdate(copy));
}

/** The whiteboards of a board; a team has only one, for everyone. */
async function sheetsOf(b: Board, doc: Y.Doc) {
  const [{ SketchBook }] = await load();
  return b.mode === 'team' ? null : new SketchBook(doc, newId);
}

const sheetFor = (sheets: readonly SheetInfo[] | undefined, ref: string | undefined) => {
  if (!sheets) return MAIN_SHEET;
  return ref === undefined ? sheets[0]!.id : pick(sheets, ref, (s) => s.name, 'whiteboard').id;
};

// ─── Reading ────────────────────────────────────────────────────────────────

/** Enough of an id to tell the items of a whiteboard apart. */
const short = (id: string) => id.slice(0, 8);
const at = (points: readonly number[]) =>
  `${Math.round(points[0] ?? 0)},${Math.round(points[1] ?? 0)} to ${Math.round(points[2] ?? 0)},${Math.round(points[3] ?? 0)}`;

function describeItems({ strokes, notes }: SketchSnapshot): string {
  const drawn = strokes.filter((s) => s.tool !== 'pen' && s.tool !== 'marker');
  const free = strokes.length - drawn.length;
  const lines = [
    ...notes.map((n) =>
      n.kind === 'note'
        ? `[${short(n.id)}] note at ${Math.round(n.x)},${Math.round(n.y)} ${n.color}${n.author ? ` by ${n.author}` : ''}: ${n.text}`
        : `[${short(n.id)}] text at ${Math.round(n.x)},${Math.round(n.y)} ${n.ink}: ${n.text}`,
    ),
    ...drawn.map(
      (s) =>
        `[${short(s.id)}] ${s.icon ? `icon ${s.icon}` : s.tool} ${at(s.points)} ${s.color}${s.label ? ` number ${s.label}` : ''}${s.text ? `: ${s.text}` : ''}`,
    ),
    ...(free ? [`${free} freehand strokes, which cannot be described.`] : []),
  ];
  return lines.length ? lines.join('\n') : 'Empty.';
}

// ─── Changing ───────────────────────────────────────────────────────────────

const x = z.number().min(0).max(SHEET.width);
const y = z.number().min(0).max(SHEET.height);

const Change = z.strictObject({
  do: z
    .enum([
      'add_note',
      'add_text',
      'add_shape',
      'connect',
      'change',
      'remove',
      'add_sheet',
      'rename_sheet',
      'remove_sheet',
    ])
    .describe(
      'add_note: text, x, y, color. add_text: text, x, y, color, size. add_shape: shape, x, y, width, height, text, color, fill, line (line and arrow go from x,y to x+width,y+height). connect: an arrow between two items, from, to. change: item, and text, x, y, color, fill or line. remove: item. add_sheet / rename_sheet: name. remove_sheet: only an empty one.',
    ),
  as: z
    .string()
    .max(30)
    .optional()
    .describe('A name for the new item, to connect it in this call.'),
  item: z.string().max(60).optional().describe('Id shown by whiteboard_read, or its "as".'),
  from: z.string().max(60).optional(),
  to: z.string().max(60).optional(),
  text: z.string().max(NOTE_TEXT_MAX).optional(),
  shape: z.enum(['rect', 'diamond', 'ellipse', 'line', 'arrow', 'icon', 'step']).optional(),
  x: x.optional(),
  y: y.optional(),
  width: z.number().min(-SHEET.width).max(SHEET.width).optional(),
  height: z.number().min(-SHEET.height).max(SHEET.height).optional(),
  color: z.enum([...new Set([...NOTE_COLORS, ...INK_COLORS])] as [string, ...string[]]).optional(),
  size: z.enum(['small', 'medium', 'large']).optional(),
  fill: z.enum(FILL_STYLES).optional(),
  line: z.enum(LINE_STYLES).optional(),
  icon: z.enum(ICON_IDS).optional().describe('shape: icon'),
  number: z.string().max(4).optional().describe('shape: step'),
  name: z.string().trim().min(1).max(SHEET_NAME_MAX).optional(),
});
type Change = z.infer<typeof Change>;

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const boxOf = (points: readonly number[]): Box => ({
  left: Math.min(points[0]!, points[2]!),
  top: Math.min(points[1]!, points[3]!),
  right: Math.max(points[0]!, points[2]!),
  bottom: Math.max(points[1]!, points[3]!),
});

/** Where the line from the middle of `box` to `x,y` leaves it. */
function edge(box: Box, tx: number, ty: number): [number, number] {
  const cx = (box.left + box.right) / 2;
  const cy = (box.top + box.bottom) / 2;
  const dx = tx - cx;
  const dy = ty - cy;
  const scale = Math.min(
    dx ? (box.right - box.left) / 2 / Math.abs(dx) : Infinity,
    dy ? (box.bottom - box.top) / 2 / Math.abs(dy) : Infinity,
    1,
  );
  return [cx + dx * scale, cy + dy * scale];
}

const inkOf = (c: Change, fallback: InkColor = 'ink'): InkColor => {
  if (c.color === undefined) return fallback;
  if (!(INK_COLORS as readonly string[]).includes(c.color))
    throw new ToolError(`Ink colors: ${INK_COLORS.join(', ')}.`);
  return c.color as InkColor;
};
const paperOf = (c: Change, fallback: NoteColor = 'yellow'): NoteColor => {
  if (c.color === undefined) return fallback;
  if (!(NOTE_COLORS as readonly string[]).includes(c.color))
    throw new ToolError(`Note colors: ${NOTE_COLORS.join(', ')}.`);
  return c.color as NoteColor;
};

function drawer(model: SketchModel, seedOf: (id: string) => number, author: string | null) {
  /** Names given in this call. */
  const names = new Map<string, string>();
  const find = (ref: string) => {
    const { strokes, notes } = model.getSnapshot();
    const id = names.get(ref);
    const is = (item: { id: string }) =>
      id !== undefined ? item.id === id : ref.length >= 6 && item.id.startsWith(ref);
    const note = notes.find(is);
    const stroke = strokes.find(is);
    if (!note && !stroke) throw new ToolError(`No item ${ref} on this whiteboard.`);
    return { note, stroke };
  };
  const named = (c: Change, id: string, what: string) => {
    if (c.as) names.set(c.as, id);
    return `added ${what} [${short(id)}]`;
  };
  const stroke = (id: string, s: Partial<Stroke> & Pick<Stroke, 'tool' | 'points'>): Stroke => ({
    id,
    color: 'ink',
    size: 3,
    fill: 'none',
    dash: 'solid',
    rough: 1,
    seed: seedOf(id),
    ...s,
  });

  return (c: Change): string => {
    const id = newId();
    switch (c.do) {
      case 'add_note':
      case 'add_text': {
        const note = c.do === 'add_note';
        model.addNote({
          id,
          kind: note ? 'note' : 'text',
          x: need(c, 'x'),
          y: need(c, 'y'),
          text: need(c, 'text'),
          color: note ? paperOf(c) : 'yellow',
          ink: note ? 'ink' : inkOf(c),
          fontStep: c.size === 'small' ? 0 : c.size === 'large' ? 2 : 1,
          author,
          authorColor: null,
        });
        return named(c, id, note ? 'a note' : 'a text');
      }
      case 'add_shape': {
        const shape = need(c, 'shape');
        const [left, top] = [need(c, 'x'), need(c, 'y')];
        const side = shape === 'icon' ? 88 : shape === 'step' ? 56 : undefined;
        const right = left + (c.width ?? side ?? 240);
        const bottom =
          top + (c.height ?? side ?? (shape === 'line' || shape === 'arrow' ? 0 : 120));
        if (right < 0 || bottom < 0 || right > SHEET.width || bottom > SHEET.height)
          throw new ToolError(`It does not fit: the sheet is ${SHEET.width} x ${SHEET.height}.`);
        if (shape === 'icon' && !c.icon) throw new ToolError('An icon needs "icon".');
        model.addStrokes([
          stroke(id, {
            tool: shape,
            points: [left, top, right, bottom],
            color: inkOf(c),
            fill: c.fill ?? 'none',
            dash: c.line ?? 'solid',
            ...(c.icon && shape === 'icon' && { icon: c.icon }),
            ...(shape === 'step' && { label: c.number ?? '1' }),
            ...(c.text && ['rect', 'diamond', 'ellipse'].includes(shape) && { text: c.text }),
          }),
        ]);
        return named(c, id, `a ${shape}`);
      }
      case 'connect': {
        const box = (ref: string) => {
          const { note, stroke: s } = find(ref);
          if (s) return boxOf(s.points);
          return {
            left: note!.x,
            top: note!.y,
            right: note!.x + NOTE_SIZE.width,
            bottom: note!.y + (note!.kind === 'note' ? NOTE_SIZE.height : 60),
          };
        };
        const [a, b] = [box(need(c, 'from')), box(need(c, 'to'))];
        const start = edge(a, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
        const end = edge(b, (a.left + a.right) / 2, (a.top + a.bottom) / 2);
        model.addStrokes([
          stroke(id, {
            tool: 'arrow',
            points: [...start, ...end],
            color: inkOf(c),
            dash: c.line ?? 'solid',
          }),
        ]);
        return named(c, id, 'an arrow');
      }
      case 'change': {
        const { note, stroke: s } = find(need(c, 'item'));
        if (note) {
          model.updateNote(note.id, {
            ...(c.text !== undefined && { text: c.text }),
            ...(c.x !== undefined && { x: c.x }),
            ...(c.y !== undefined && { y: c.y }),
            ...(note.kind === 'note'
              ? { color: paperOf(c, note.color) }
              : { ink: inkOf(c, note.ink) }),
          });
          return `changed [${short(note.id)}]`;
        }
        const one = new Set([s!.id]);
        if (c.text !== undefined) model.setStrokeText(s!.id, c.text);
        if (c.x !== undefined || c.y !== undefined) {
          const { left, top } = boxOf(s!.points);
          const move = [c.x === undefined ? 0 : c.x - left, c.y === undefined ? 0 : c.y - top];
          model.setStrokePoints(new Map([[s!.id, s!.points.map((p, i) => p + move[i % 2]!)]]));
        }
        model.restyleStrokes(one, { color: inkOf(c, s!.color), fill: c.fill, dash: c.line });
        return `changed [${short(s!.id)}]`;
      }
      case 'remove': {
        const { note, stroke: s } = find(need(c, 'item'));
        if (note) model.removeNote(note.id);
        else model.removeStrokes(new Set([s!.id]));
        return `removed [${short((note ?? s)!.id)}]`;
      }
      default:
        throw new ToolError(`"${c.do}" goes alone, in a call of its own.`);
    }
  };
}

// ─── The way back ───────────────────────────────────────────────────────────

type Drawing = Pick<SketchSnapshot, 'strokes' | 'notes'>;
const undoKey = (b: Board, sheet: string) => `agent-undo:${b.id}:${sheet}`;
const drawing = ({ strokes, notes }: SketchSnapshot): Drawing => ({ strokes, notes });

/** Puts a sheet back as it was, touching only what is different. */
function restore(model: SketchModel, before: Drawing) {
  const now = model.getSnapshot();
  const differs = <T extends { id: string }>(list: readonly T[], other: readonly T[]) =>
    list.filter((i) => JSON.stringify(other.find((o) => o.id === i.id)) !== JSON.stringify(i));
  model.removeStrokes(new Set(differs(now.strokes, before.strokes).map((s) => s.id)));
  for (const n of differs(now.notes, before.notes)) model.removeNote(n.id);
  const left = model.getSnapshot();
  model.addStrokes(differs(before.strokes, left.strokes));
  for (const n of differs(before.notes, left.notes)) {
    model.addNote(n);
    model.updateNote(n.id, { z: n.z });
  }
}

// ─── The tools ──────────────────────────────────────────────────────────────

export const WHITEBOARD_TOOLS = [
  tool({
    name: 'whiteboard_read',
    title: 'Read a whiteboard',
    description:
      'The notes, texts and shapes of a whiteboard of the board, with their place. The sheet is 1600 wide and 1000 high.',
    input: z.strictObject({ board, sheet: z.string().max(100).optional().describe('Its name.') }),
    reads: true,
    run: async (a) => {
      const b = boardOf(a.board);
      const doc = await copyOf(b);
      const [{ sketchOnDoc }] = await load();
      const book = await sheetsOf(b, doc);
      const sheets = book?.getSheets();
      const id = sheetFor(sheets, a.sheet);
      const model = sketchOnDoc(doc, id);
      const names = sheets ? `Whiteboards: ${sheets.map((s) => s.name).join(', ')}.\n` : '';
      const current = sheets?.find((s) => s.id === id)?.name ?? 'the whiteboard of the team';
      return quote(`${names}On ${current}:\n${describeItems(model.getSnapshot())}`);
    },
  }),
  tool({
    name: 'whiteboard_edit',
    title: 'Draw on a whiteboard',
    description:
      'Adds and changes notes, texts, shapes and arrows. The sheet is 1600 x 1000 and a note is 300 x 240: leave room between items. For a diagram, name each shape with "as" and use connect. All or nothing.',
    input: z.strictObject({
      board,
      sheet: z.string().max(100).optional().describe('Its name. Default: the first.'),
      changes: z.array(Change).min(1).max(CHANGES_MAX),
    }),
    run: async (a, agent) => {
      const b = boardOf(a.board);
      const locked = whyReadOnly(b);
      if (locked) throw new ToolError(`"${b.name}" cannot be changed: ${locked}.`);
      const doc = await copyOf(b);
      const [{ sketchOnDoc, seedOf }] = await load();
      const book = await sheetsOf(b, doc);
      const sheet = sheetFor(book?.getSheets(), a.sheet);
      const model = sketchOnDoc(doc, sheet);

      const only = a.changes[0]!;
      if (a.changes.length === 1 && only.do.endsWith('_sheet')) {
        if (!book) throw new ToolError('A team shares one whiteboard: there are no others.');
        if (only.do === 'add_sheet') book.add(need(only, 'name'));
        else if (only.do === 'rename_sheet') book.rename(sheet, need(only, 'name'));
        else {
          const { strokes, notes } = model.getSnapshot();
          if (strokes.length || notes.length)
            throw new ToolError('That whiteboard is not empty. Only the person can delete it.');
          if (book.getSheets().length === 1) throw new ToolError('A board keeps one whiteboard.');
          book.remove(sheet);
        }
        await bringBack(b, doc);
        return `Whiteboards of "${b.name}": ${book
          .getSheets()
          .map((s) => s.name)
          .join(', ')}.`;
      }

      const before = drawing(model.getSnapshot());
      const author = b.mode === 'team' ? agent : null;
      const lines = each(a.changes, drawer(model, seedOf, author));
      const after = drawing(model.getSnapshot());
      await bringBack(b, doc);
      await docStore.put(
        undoKey(b, sheet),
        new TextEncoder().encode(JSON.stringify({ before, after })),
      );
      return `Done on the whiteboard of "${b.name}":\n${listed(lines)}\nwhiteboard_undo takes it back.`;
    },
  }),
  tool({
    name: 'whiteboard_undo',
    title: 'Undo a drawing',
    description:
      'Takes back the last whiteboard_edit on that sheet. Refuses when someone drew on it since.',
    input: z.strictObject({ board, sheet: z.string().max(100).optional() }),
    run: async (a) => {
      const b = boardOf(a.board);
      const doc = await copyOf(b);
      const [{ sketchOnDoc }] = await load();
      const sheet = sheetFor((await sheetsOf(b, doc))?.getSheets(), a.sheet);
      const saved = await docStore.get(undoKey(b, sheet));
      if (!saved) throw new ToolError('No drawing of an agent is left to undo there.');
      const { before, after } = JSON.parse(new TextDecoder().decode(saved)) as Record<
        'before' | 'after',
        Drawing
      >;
      const model = sketchOnDoc(doc, sheet);
      if (JSON.stringify(drawing(model.getSnapshot())) !== JSON.stringify(after))
        throw new ToolError('Not undone: someone drew on it after the agent. Use whiteboard_edit.');
      restore(model, before);
      await bringBack(b, doc);
      await docStore.remove(undoKey(b, sheet));
      return `The whiteboard of "${b.name}" is as it was.`;
    },
  }),
];
