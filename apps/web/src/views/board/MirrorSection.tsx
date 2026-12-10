/**
 * The card detail's mirror row (story 41): where a mirror comes from, which
 * other boards show the same card, and "Reflejar en otro tablero" (a board
 * and a column). Mirroring happens at once, like comments, not with "Guardar".
 * Personal boards only: the caller leaves it out elsewhere.
 */
import { useId, useState } from 'react';
import { canMirror, mirrorFamily, originOf, type Card } from '@devbord/shared';
import { Button, Field, PixelIcon, Select } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import { useT } from '../../i18n';
import { mirrorSource } from './mirrorText';

export function MirrorSection({ boardId, card }: { boardId: string; card: Card }) {
  const t = useT();
  const id = useId();
  const boards = useBoardController((s) => s.boards);
  const [open, setOpen] = useState(false);
  const origin = originOf(boardId, card);
  const family = mirrorFamily(boards, origin);
  const inFamily = new Set([origin.boardId, ...family.map((f) => f.board.id)]);
  // The other boards with a mirror; the original's board is named by "Espejo de".
  const elsewhere = family
    .filter((f) => f.board.id !== boardId && f.card.mirror)
    .map((f) => f.board.name);
  const targets = boards.filter((b) => canMirror(b) && !inFamily.has(b.id));
  const [targetId, setTargetId] = useState('');
  const target = targets.find((b) => b.id === targetId) ?? targets[0];
  const [columnId, setColumnId] = useState('');
  const column = target?.columns.find((c) => c.id === columnId) ?? target?.columns[0];

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-1.5">
      <h3
        id={`${id}-title`}
        className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-muted uppercase"
      >
        <PixelIcon name="mirror" size={12} />
        {t('mirror.title')}
      </h3>
      {card.mirror && (
        <p className="text-sm">{t('mirror.of', { source: mirrorSource(boards, card.mirror) })}</p>
      )}
      {elsewhere.length > 0 && (
        <p className="text-sm text-muted">{t('mirror.alsoIn', { boards: elsewhere.join(', ') })}</p>
      )}

      {!open ? (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setOpen(true)}>
          <PixelIcon name="plus" />
          {t('mirror.action')}
        </Button>
      ) : !target || !column ? (
        <p className="text-sm text-muted">{t('mirror.none')}</p>
      ) : (
        <div className="flex flex-col gap-2 rounded-lg border border-line-soft bg-card p-3">
          <p className="text-xs text-muted">{t('mirror.hint')}</p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <Field label={t('mirror.board')} htmlFor={`${id}-board`}>
              <Select
                id={`${id}-board`}
                value={target.id}
                onChange={(e) => {
                  setTargetId(e.target.value);
                  setColumnId('');
                }}
              >
                {targets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('mirror.column')} htmlFor={`${id}-column`}>
              <Select
                id={`${id}-column`}
                value={column.id}
                onChange={(e) => setColumnId(e.target.value)}
              >
                {target.columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Button
              variant="primary"
              onClick={() => {
                useBoardController.getState().mirrorCard(boardId, card.id, target.id, column.id);
                setOpen(false);
                setTargetId('');
                setColumnId('');
              }}
            >
              {t('mirror.submit')}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
