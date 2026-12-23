/**
 * The local test provider's reading of a requested board change (story 48),
 * e.g. "agrega una lista Bloqueado después de In progress". Pure.
 *
 * It understands a few sentence shapes in Spanish and English (and Korean
 * with quoted names): add, rename, move or remove a column, set or clear a
 * WIP limit, and add a card. Several changes go in one request separated by
 * ";", a new line, ". " or "y luego" / "and then". What it cannot do comes
 * back as notes, so the person sees it before applying anything.
 */
import { applyEdits, newId, type Board, type BoardEdit } from '@devbord/shared';
import { t } from '../../i18n';

export interface EditPlan {
  edits: BoardEdit[];
  /** Parts of the request it could not do, said in the app's language. */
  notes: string[];
}

/** Lowercase without accents, one character per character, so match indexes fit the original. */
const fold = (text: string) =>
  [...text]
    .map((ch) => {
      const base = ch
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase();
      return base.length === 1 ? base : ch.toLowerCase().slice(0, 1) || ch;
    })
    .join('');

/** A name as typed, without quotes, articles or the final period. */
const cleanName = (raw: string) =>
  raw
    .trim()
    .replace(/[.!?。]+$/, '')
    .replace(/^["'“”«»‘’]+|["'“”«»‘’]+$/g, '')
    .trim();

/** The column a person means by `ref`: same name, then the start of a name, then part of one. */
export function findColumn(board: Board, ref: string) {
  const wanted = fold(cleanName(ref));
  if (!wanted) return undefined;
  const named = board.columns.map((c) => ({ c, name: fold(c.title) }));
  return (
    named.find((n) => n.name === wanted) ??
    named.find((n) => n.name.startsWith(wanted) || wanted.startsWith(n.name)) ??
    named.find((n) => n.name.includes(wanted))
  )?.c;
}

const ART = String.raw`(?:(?:la|el|los|las|una|un|the|a|an)\s+)?`;
const COL = String.raw`(?:(?:columna|lista|column|list)\s+)?`;
const POS = String.raw`(?<pos>despues de|antes de|tras|detras de|after|before)`;
const EDGE = String.raw`(?<edge>al (?:principio|inicio|comienzo|final)|(?:at|to) the (?:start|beginning|end)|first|last)`;

const ADD_COLUMN = new RegExp(
  String.raw`^(?:agrega|agregar|anade|anadir|crea|crear|pon|poner|inserta|insertar|add|create|insert)\s+${ART}(?:nueva\s+|new\s+)?(?:columna|lista|column|list)\s+(?:(?:llamada|que se llame|called|named)\s+)?(?<name>.+?)(?:\s+${POS}\s+${ART}${COL}(?<ref>.+?)|\s+${EDGE})?$`,
  'd',
);
const RENAME = new RegExp(
  String.raw`^(?:renombra|renombrar|rename|cambia el nombre de|cambia el nombre a|change the name of)\s+${ART}${COL}(?<ref>.+?)\s+(?:a|por|como|to|as)\s+(?<name>.+)$`,
  'd',
);
const CLEAR_WIP = new RegExp(
  String.raw`^(?:quita|quitar|elimina|eliminar|remove|clear)\s+${ART}(?:limite(?: wip)?|wip(?: limit)?|limit)\s+(?:de |del |of |from |on |en )?${ART}${COL}(?<ref>.+)$`,
  'd',
);
const SET_WIP = new RegExp(
  String.raw`^(?:(?:pon|poner|cambia|fija|set|change)\s+)?${ART}(?:limite(?: wip)?|wip(?: limit)?|limit)\s+(?:de |del |of |for |en |on )?${ART}${COL}(?<ref>.+?)\s+(?:a|en|to|=|:)\s+(?<n>\d+)$`,
  'd',
);
const REMOVE_COLUMN = new RegExp(
  String.raw`^(?:borra|borrar|elimina|eliminar|quita|quitar|remove|delete)\s+${ART}(?:columna|lista|column|list)\s+(?<ref>.+)$`,
  'd',
);
const MOVE_COLUMN = new RegExp(
  String.raw`^(?:mueve|mover|move|pasa|pasar)\s+${ART}${COL}(?<ref>.+?)\s+(?:${POS}\s+${ART}${COL}(?<target>.+)|${EDGE})$`,
  'd',
);
const ADD_CARD = new RegExp(
  String.raw`^(?:agrega|agregar|anade|anadir|crea|crear|pon|poner|add|create)\s+${ART}(?:nueva\s+|new\s+)?(?:tarjeta|tarea|card|task)\s+(?:(?:llamada|called|named)\s+)?(?<rest>.+)$`,
  'd',
);

/** Requests are split into sentences; each is read on its own. */
const SPLIT = /\s*(?:[;\n]+|\.\s+|,?\s+(?:y luego|y despues|and then|then)\s+)\s*/;

/** The piece of `original` a named group matched in its folded copy. */
const group = (original: string, match: RegExpExecArray, name: string) => {
  const span = match.indices?.groups?.[name];
  return span ? original.slice(span[0], span[1]) : undefined;
};

/** Where an "after X" / "before X" / edge lands, as an index of the columns it is put among. */
function placeAt(board: Board, pos?: string, ref?: string, edge?: string, notes?: string[]) {
  const cols = board.columns;
  if (edge) return /principio|inicio|comienzo|start|beginning|first/.test(edge) ? 0 : cols.length;
  if (pos && ref) {
    const column = findColumn(board, ref);
    if (!column) {
      notes?.push(t('ai.edit.notFound', { name: cleanName(ref) }));
      return undefined;
    }
    const index = cols.indexOf(column);
    return /antes|before/.test(pos) ? index : index + 1;
  }
  // No place said: before the last column, so "Done" stays last.
  return cols.length >= 2 ? cols.length - 1 : cols.length;
}

/** One sentence in Spanish or English, against the board as the earlier steps leave it. */
function readSentence(board: Board, sentence: string, notes: string[]): BoardEdit | null {
  const text = fold(sentence).replace(/[.!?。]+$/, '');
  const original = sentence.slice(0, text.length);
  let m: RegExpExecArray | null;
  const need = (ref: string | undefined) => {
    const column = ref ? findColumn(board, ref) : undefined;
    if (!column && ref) notes.push(t('ai.edit.notFound', { name: cleanName(ref) }));
    return column;
  };

  if ((m = ADD_COLUMN.exec(text))) {
    const name = cleanName(group(original, m, 'name') ?? '');
    const index = placeAt(board, m.groups?.pos, group(original, m, 'ref'), m.groups?.edge, notes);
    return index === undefined || !name
      ? null
      : { type: 'addColumn', id: newId(), title: name, index };
  }
  if ((m = RENAME.exec(text))) {
    const column = need(group(original, m, 'ref'));
    const name = cleanName(group(original, m, 'name') ?? '');
    return column && name ? { type: 'renameColumn', columnId: column.id, title: name } : null;
  }
  if ((m = CLEAR_WIP.exec(text))) {
    const column = need(group(original, m, 'ref'));
    return column ? { type: 'setWipLimit', columnId: column.id, wipLimit: null } : null;
  }
  if ((m = SET_WIP.exec(text))) {
    const column = need(group(original, m, 'ref'));
    const n = Number(m.groups?.n);
    return column ? { type: 'setWipLimit', columnId: column.id, wipLimit: n > 0 ? n : null } : null;
  }
  if ((m = REMOVE_COLUMN.exec(text))) {
    const column = need(group(original, m, 'ref'));
    if (!column) return null;
    if (column.cards.length > 0) {
      // Removing a column takes its cards: the assistant leaves that to the person.
      notes.push(t.n('ai.edit.notEmpty', column.cards.length, { name: column.title }));
      return null;
    }
    return { type: 'removeColumn', columnId: column.id };
  }
  if ((m = MOVE_COLUMN.exec(text))) {
    const column = need(group(original, m, 'ref'));
    if (!column) return null;
    const rest = { ...board, columns: board.columns.filter((c) => c !== column) };
    const index = placeAt(rest, m.groups?.pos, group(original, m, 'target'), m.groups?.edge, notes);
    return index === undefined ? null : { type: 'moveColumn', columnId: column.id, index };
  }
  if ((m = ADD_CARD.exec(text))) {
    const rest = group(original, m, 'rest') ?? '';
    const folded = fold(rest);
    // "X en Backlog": try each " en " / " to " from the right until the rest names a column.
    const splits = [
      ...folded.matchAll(
        /\s(?:en|a|to|in|into)\s+(?:la\s+|el\s+|the\s+)?(?:columna\s+|lista\s+|column\s+|list\s+)?/g,
      ),
    ];
    for (const split of splits.reverse()) {
      const column = findColumn(board, rest.slice(split.index! + split[0].length));
      const title = cleanName(rest.slice(0, split.index));
      if (column && title) return { type: 'addCard', id: newId(), columnId: column.id, title };
    }
    const first = board.columns[0];
    const title = cleanName(rest);
    return first && title ? { type: 'addCard', id: newId(), columnId: first.id, title } : null;
  }
  notes.push(t('ai.edit.unknown', { text: sentence.trim() }));
  return null;
}

/** Korean, with the names in quotes: '보류' 열을 '진행 중' 뒤에 추가해 줘. */
function readKorean(board: Board, sentence: string, notes: string[]): BoardEdit | null {
  const quoted = [...sentence.matchAll(/["'“”«»‘’]([^"'“”«»‘’]+)["'“”«»‘’]/g)].map((q) =>
    q[1]!.trim(),
  );
  const [first, second] = quoted;
  const need = (ref?: string) => {
    const column = ref ? findColumn(board, ref) : undefined;
    if (!column && ref) notes.push(t('ai.edit.notFound', { name: ref }));
    return column;
  };
  const isCard = /카드|작업/.test(sentence);
  if (first && /추가|만들|넣/.test(sentence) && isCard) {
    const column = (second && need(second)) || board.columns[0];
    return column ? { type: 'addCard', id: newId(), columnId: column.id, title: first } : null;
  }
  if (first && /추가|만들|넣/.test(sentence)) {
    const pos = /뒤|다음|오른쪽/.test(sentence)
      ? 'after'
      : /앞|왼쪽/.test(sentence)
        ? 'before'
        : undefined;
    const edge = /처음|맨 앞/.test(sentence)
      ? 'first'
      : /마지막|맨 뒤|끝/.test(sentence)
        ? 'last'
        : undefined;
    const index = placeAt(board, second ? pos : undefined, second, edge, notes);
    return index === undefined ? null : { type: 'addColumn', id: newId(), title: first, index };
  }
  if (first && second && /이름/.test(sentence)) {
    const column = need(first);
    return column ? { type: 'renameColumn', columnId: column.id, title: second } : null;
  }
  if (first && /삭제|지워|지우|빼/.test(sentence)) {
    const column = need(first);
    if (!column) return null;
    if (column.cards.length > 0) {
      notes.push(t.n('ai.edit.notEmpty', column.cards.length, { name: column.title }));
      return null;
    }
    return { type: 'removeColumn', columnId: column.id };
  }
  const n = /(\d+)/.exec(sentence)?.[1];
  if (first && n && /wip|제한/i.test(sentence)) {
    const column = need(first);
    return column
      ? { type: 'setWipLimit', columnId: column.id, wipLimit: Number(n) || null }
      : null;
  }
  notes.push(t('ai.edit.unknown', { text: sentence.trim() }));
  return null;
}

/**
 * The steps for a request. Each sentence is read against the board as the
 * steps before it leave it, so "agrega X; mueve X al principio" works.
 */
export function parseEdits(board: Board, request: string): EditPlan {
  const edits: BoardEdit[] = [];
  const notes: string[] = [];
  let working = board;
  for (const sentence of request
    .split(SPLIT)
    .map((s) => s.trim())
    .filter(Boolean)) {
    const korean = /[\uac00-\ud7a3]/.test(sentence);
    const edit = korean
      ? readKorean(working, sentence, notes)
      : readSentence(working, sentence, notes);
    if (!edit) continue;
    edits.push(edit);
    working = applyEdits(working, [edit]).board;
  }
  return { edits, notes };
}
