import { useState } from 'react';
import type { Profile } from '@devbord/shared';
import { Badge, Button, Field, Input, PixelIcon } from '../../design';
import {
  aiProviderId,
  proposeBoard,
  useAiTask,
  type BoardPlan,
} from '../../controllers/aiController';
import { useT } from '../../i18n';

export interface AiBoardPlannerProps {
  profile: Profile;
  /** The proposal under review; null: none yet (or discarded). */
  proposal: BoardPlan | null;
  /** Indexes of `proposal.cards` the person unticked. */
  skipped: Set<number>;
  onProposal: (plan: BoardPlan | null) => void;
  onSkipped: (skipped: Set<number>) => void;
}

/**
 * "O pídeselo a la IA" in the new board form (story 46): describe a goal,
 * get columns and cards, review them (untick what is not wanted) and create
 * the board with the form's usual button. Nothing is created before that.
 */
export function AiBoardPlanner({
  profile,
  proposal,
  skipped,
  onProposal,
  onSkipped,
}: AiBoardPlannerProps) {
  const t = useT();
  const task = useAiTask();
  const [goal, setGoal] = useState('');

  const propose = async () => {
    if (!goal.trim() || task.busy) return;
    const plan = await task.run(() => proposeBoard(goal, profile));
    if (plan) {
      onSkipped(new Set());
      onProposal(plan);
    }
  };

  return (
    <section
      aria-labelledby="ai-board"
      className="flex flex-col gap-3 rounded-sm border border-dashed border-line p-3"
    >
      <h3
        id="ai-board"
        className="flex items-center gap-1 text-xs font-semibold tracking-wide text-muted uppercase"
      >
        <PixelIcon name="sparkle" size={12} />
        {t('ai.board.title')}
      </h3>
      {!proposal ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="flex-1">
            <Field label={t('ai.board.goal')} htmlFor="ai-goal">
              <Input
                id="ai-goal"
                maxLength={200}
                placeholder={t('ai.board.placeholder')}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                onKeyDown={(e) => {
                  // Inside the board form: Enter asks the AI, it does not create the board.
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void propose();
                  }
                }}
              />
            </Field>
          </div>
          <Button disabled={!goal.trim() || task.busy} onClick={() => void propose()}>
            {task.busy ? t('ai.working') : t('ai.board.propose')}
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm">{t('ai.board.review')}</p>
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted">{t('ai.board.columns')}</span>
            <div className="flex flex-wrap gap-1">
              {proposal.columns.map((column) => (
                <Badge key={column}>{column}</Badge>
              ))}
            </div>
          </div>
          <fieldset className="flex max-h-56 flex-col gap-1 overflow-y-auto">
            <legend className="mb-1 text-xs font-semibold text-muted">
              {t('ai.board.stories')}
            </legend>
            {proposal.cards.map((card, i) => (
              <label key={card.title} className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={!skipped.has(i)}
                  onChange={() => {
                    const next = new Set(skipped);
                    if (!next.delete(i)) next.add(i);
                    onSkipped(next);
                  }}
                />
                <span className="min-w-0">
                  {card.title}
                  <span className="ml-1 text-xs text-muted">· {proposal.columns[card.column]}</span>
                </span>
              </label>
            ))}
          </fieldset>
          <div className="flex items-center justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => onProposal(null)}>
              {t('ai.discard')}
            </Button>
          </div>
        </>
      )}
      {task.failed && (
        <p role="alert" className="text-xs text-danger">
          {t('ai.failed')}
        </p>
      )}
      {aiProviderId === 'local' && <p className="text-xs text-faint">{t('ai.local')}</p>}
    </section>
  );
}
