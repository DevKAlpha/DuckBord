import { useState } from 'react';
import type { Card } from '@devbord/shared';
import { Button, PixelIcon } from '../../design';
import {
  aiProviderId,
  proposeSubtasks,
  summarizeCard,
  useAiTask,
} from '../../controllers/aiController';
import { useT } from '../../i18n';

/** What the assistant last proposed, waiting for the person to accept or discard it. */
type Proposal =
  | { kind: 'summary'; text: string | null }
  | { kind: 'subtasks'; items: string[]; skipped: Set<number> };

export interface CardAssistantProps {
  /** The card as it is in the open detail (the draft), so it works on what is shown. */
  card: Card;
  /** Accepts a summary: it goes into the description draft. */
  onSummary: (text: string) => void;
  /** Accepts subtasks: they go into the checklist draft. */
  onSubtasks: (items: string[]) => void;
  /** Something was accepted and not saved yet. */
  pending: boolean;
}

/**
 * "Asistente IA" in the card detail (story 46): summarize the card or propose
 * subtasks. Every answer is shown for review first; what is accepted goes
 * into the draft and is saved with the card, marked as written with AI.
 */
export function CardAssistant({ card, onSummary, onSubtasks, pending }: CardAssistantProps) {
  const t = useT();
  const task = useAiTask();
  const [proposal, setProposal] = useState<Proposal | null>(null);

  const summarize = async () => {
    const text = await task.run(() => summarizeCard(card));
    if (text !== undefined) setProposal({ kind: 'summary', text });
  };
  const subtasks = async () => {
    const items = await task.run(() => proposeSubtasks(card));
    if (items) setProposal({ kind: 'subtasks', items, skipped: new Set() });
  };
  const chosen =
    proposal?.kind === 'subtasks' ? proposal.items.filter((_, i) => !proposal.skipped.has(i)) : [];

  return (
    <section aria-labelledby="card-ai" className="flex flex-col gap-2">
      <h3
        id="card-ai"
        className="flex items-center gap-1 text-xs font-semibold tracking-wide text-muted uppercase"
      >
        <PixelIcon name="sparkle" size={12} />
        {t('ai.card.title')}
      </h3>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" disabled={task.busy} onClick={() => void summarize()}>
          {t('ai.card.summarize')}
        </Button>
        <Button size="sm" disabled={task.busy} onClick={() => void subtasks()}>
          {t('ai.card.subtasks')}
        </Button>
        {task.busy && (
          <span role="status" className="text-xs text-muted">
            {t('ai.working')}
          </span>
        )}
      </div>
      {task.failed && (
        <p role="alert" className="text-xs text-danger">
          {t('ai.failed')}
        </p>
      )}

      {proposal && (
        <div className="flex flex-col gap-2 rounded-sm border border-dashed border-line bg-surface-2 p-3">
          {proposal.kind === 'summary' ? (
            proposal.text ? (
              <>
                <p className="text-xs font-semibold text-muted">{t('ai.card.summary')}</p>
                <p className="text-sm">{proposal.text}</p>
              </>
            ) : (
              <p className="text-sm text-muted">{t('ai.card.nothing')}</p>
            )
          ) : proposal.items.length ? (
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-xs font-semibold text-muted">
                {t('ai.card.proposed')}
              </legend>
              {proposal.items.map((item, i) => (
                <label key={item} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={!proposal.skipped.has(i)}
                    onChange={() => {
                      const skipped = new Set(proposal.skipped);
                      if (!skipped.delete(i)) skipped.add(i);
                      setProposal({ ...proposal, skipped });
                    }}
                  />
                  {item}
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="text-sm text-muted">{t('ai.card.none')}</p>
          )}
          {aiProviderId === 'local' && <p className="text-xs text-faint">{t('ai.local')}</p>}
          <div className="flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setProposal(null)}>
              {t('ai.discard')}
            </Button>
            {proposal.kind === 'summary' && proposal.text && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onSummary(proposal.text!);
                  setProposal(null);
                }}
              >
                {t('ai.card.useSummary')}
              </Button>
            )}
            {proposal.kind === 'subtasks' && chosen.length > 0 && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  onSubtasks(chosen);
                  setProposal(null);
                }}
              >
                {t.n('ai.card.add', chosen.length)}
              </Button>
            )}
          </div>
        </div>
      )}
      {pending && !proposal && <p className="text-xs text-muted">{t('ai.card.pending')}</p>}
    </section>
  );
}
