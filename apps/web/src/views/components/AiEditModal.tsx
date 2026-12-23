import { useState } from 'react';
import type { Board } from '@devbord/shared';
import { Button, Field, Modal, PixelIcon, Textarea } from '../../design';
import { useBoardController } from '../../controllers/boardController';
import {
  aiProviderId,
  proposeEdit,
  useAiEdits,
  useAiTask,
  type EditPlan,
} from '../../controllers/aiController';
import { useT } from '../../i18n';
import { describeEdits } from './aiEditText';

export interface AiEditModalProps {
  open: boolean;
  board: Board;
  onClose: () => void;
}

/**
 * "Pedir un cambio" (story 48): describe a change to the board in words,
 * review the steps it will take, apply them as one change, and revert it
 * whenever (the last one stays revertible for the session).
 */
export function AiEditModal({ open, board, onClose }: AiEditModalProps) {
  const t = useT();
  return (
    <Modal open={open} title={t('ai.edit.title')} onClose={onClose}>
      {/* Mounted only while open: every opening starts from a fresh request. */}
      {open && <AiEditForm board={board} onClose={onClose} />}
    </Modal>
  );
}

function AiEditForm({ board, onClose }: Omit<AiEditModalProps, 'open'>) {
  const t = useT();
  const task = useAiTask();
  const last = useAiEdits((s) => s.last[board.id]);
  const [request, setRequest] = useState('');
  const [plan, setPlan] = useState<{ plan: EditPlan; lines: string[] } | null>(null);
  const [status, setStatus] = useState<'applied' | 'reverted' | null>(null);

  const propose = async () => {
    if (!request.trim() || task.busy) return;
    setStatus(null);
    const result = await task.run(() => proposeEdit(board, request));
    if (result) setPlan({ plan: result, lines: describeEdits(board, result.edits) });
  };
  const apply = () => {
    if (!plan) return;
    const undo = useBoardController.getState().editBoard(board.id, plan.plan.edits);
    if (undo) useAiEdits.getState().remember(board.id, { lines: plan.lines, undo });
    setPlan(null);
    setRequest('');
    setStatus('applied');
  };
  const revert = () => {
    if (!last) return;
    useBoardController.getState().editBoard(board.id, last.undo);
    useAiEdits.getState().forget(board.id);
    setStatus('reverted');
  };

  return (
    <div className="flex flex-col gap-4">
      {last && !plan && (
        <section
          aria-live="polite"
          className="flex flex-col gap-2 rounded-sm border border-line bg-surface-2 p-3"
        >
          <p className="text-sm font-semibold">
            {status === 'applied' ? t('ai.edit.applied') : t('ai.edit.last')}
          </p>
          <ul className="list-disc pl-5 text-sm">
            {last.lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="flex justify-end">
            <Button size="sm" onClick={revert}>
              {t('ai.edit.revert')}
            </Button>
          </div>
        </section>
      )}
      {status === 'reverted' && (
        <p role="status" className="text-sm text-muted">
          {t('ai.edit.reverted')}
        </p>
      )}

      {!plan ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void propose();
          }}
        >
          <Field label={t('ai.edit.request')} htmlFor="ai-edit-request">
            <Textarea
              id="ai-edit-request"
              maxLength={500}
              className="min-h-20"
              placeholder={t('ai.edit.placeholder')}
              value={request}
              onChange={(e) => setRequest(e.target.value)}
              onKeyDown={(e) => {
                // Enter proposes; Shift+Enter writes another line (another change).
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void propose();
                }
              }}
            />
          </Field>
          <p className="text-xs text-muted">{t('ai.edit.help')}</p>
          {aiProviderId === 'local' && <p className="text-xs text-faint">{t('ai.local')}</p>}
          {task.failed && (
            <p role="alert" className="text-xs text-danger">
              {t('ai.failed')}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>{t('common.close')}</Button>
            <Button type="submit" variant="primary" disabled={!request.trim() || task.busy}>
              <PixelIcon name="sparkle" />
              {task.busy ? t('ai.working') : t('ai.edit.propose')}
            </Button>
          </div>
        </form>
      ) : (
        <section className="flex flex-col gap-3">
          {plan.lines.length > 0 ? (
            <>
              <p className="text-sm">{t('ai.edit.review')}</p>
              <ul className="list-disc pl-5 text-sm">
                {plan.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : (
            <p className="text-sm">{t('ai.edit.nothing')}</p>
          )}
          {plan.plan.notes.length > 0 && (
            <ul className="flex flex-col gap-1 text-xs text-danger">
              {plan.plan.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}
          <div className="flex justify-end gap-2">
            <Button onClick={() => setPlan(null)}>{t('ai.discard')}</Button>
            {plan.lines.length > 0 && (
              <Button variant="primary" onClick={apply}>
                {t('ai.edit.apply')}
              </Button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
