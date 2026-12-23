/**
 * Board changes in words for review (story 48): "Añadir la columna
 * «Bloqueado» después de «In progress»". Pure, so it is tested.
 */
import { applyEdits, type Board, type BoardEdit, type Column } from '@devbord/shared';
import { t } from '../../i18n';

/** Where a column lands among `columns` at `index`: at the start, at the end, or after one. */
const where = (columns: Column[], index: number) =>
  index <= 0
    ? t('ai.edit.atStart')
    : index >= columns.length
      ? t('ai.edit.atEnd')
      : t('ai.edit.after', { name: columns[index - 1]!.title });

/**
 * One line per step. Each is described on the board as the steps before it
 * leave it, so a step can name a column the proposal adds.
 */
export function describeEdits(board: Board, edits: readonly BoardEdit[]): string[] {
  let working = board;
  const lines: string[] = [];
  for (const edit of edits) {
    const name = (id: string) => working.columns.find((c) => c.id === id)?.title ?? '?';
    switch (edit.type) {
      case 'addColumn':
        lines.push(
          t('ai.edit.addColumn', { name: edit.title, where: where(working.columns, edit.index) }),
        );
        break;
      case 'renameColumn':
        lines.push(t('ai.edit.renameColumn', { from: name(edit.columnId), to: edit.title }));
        break;
      case 'removeColumn':
        lines.push(t('ai.edit.removeColumn', { name: name(edit.columnId) }));
        break;
      case 'moveColumn': {
        const rest = working.columns.filter((c) => c.id !== edit.columnId);
        lines.push(
          t('ai.edit.moveColumn', { name: name(edit.columnId), where: where(rest, edit.index) }),
        );
        break;
      }
      case 'setWipLimit':
        lines.push(
          edit.wipLimit === null
            ? t('ai.edit.clearWip', { name: name(edit.columnId) })
            : t('ai.edit.setWip', { name: name(edit.columnId), n: edit.wipLimit }),
        );
        break;
      case 'addCard':
        lines.push(t('ai.edit.addCard', { name: edit.title, column: name(edit.columnId) }));
        break;
      default:
        // Undo steps are never proposed.
        break;
    }
    working = applyEdits(working, [edit]).board;
  }
  return lines;
}
