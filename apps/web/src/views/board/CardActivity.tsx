/**
 * "Comentarios y actividad" of a card (story 32): a comment box that saves at
 * once (not with the card form, like Trello) and the card's timeline, newest
 * first. On team boards each line says who; personal boards have one person.
 */
import { useMemo, useState } from 'react';
import type { Activity, Card, Column } from '@devbord/shared';
import { Button, IconButton, PixelIcon, Textarea, confirm } from '../../design';
import { dateFormat, useT, type MessageKey } from '../../i18n';
import { cardTimeline } from './activity';

/** Wording of each card field in "Cambió título y fecha límite". */
const FIELD_LABEL: Record<string, MessageKey> = {
  title: 'cardDetail.titleField',
  description: 'cardDetail.description',
  labelIds: 'cardDetail.labels',
  dueDate: 'cardDetail.due',
  startDate: 'activity.start',
  type: 'cardDetail.type',
  priority: 'cardDetail.priority',
  storyPoints: 'activity.points',
  sprint: 'cardDetail.sprint',
  links: 'links.title',
  checklist: 'checklist.title',
  assignees: 'cardDetail.people',
  fieldValues: 'fields.title',
};

const when = (at: string) =>
  dateFormat({ day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(
    new Date(at),
  );

export interface CardActivityProps {
  card: Card;
  /** The board's columns: the card's own one, and names for the moves. */
  columns: Column[];
  team: boolean;
  /** Missing on a watched board (story 43): no comment box, no removing. */
  onComment?: (text: string) => void;
  onRemoveComment?: (commentId: string) => void;
}

export function CardActivity({
  card,
  columns,
  team,
  onComment,
  onRemoveComment,
}: CardActivityProps) {
  const t = useT();
  const [text, setText] = useState('');
  const [details, setDetails] = useState(true);
  const columnId = columns.find((c) => c.cards.some((x) => x.id === card.id))?.id ?? '';
  const items = useMemo(() => cardTimeline(card, columnId), [card, columnId]);
  const shown = details ? items : items.filter((i) => i.type === 'comment');

  const column = (id: string | null) =>
    columns.find((c) => c.id === id)?.title ?? t('activity.goneColumn');
  /** Who, on team boards; null when nobody else could have done it. */
  const who = (by: string | null) => (team ? (by ?? t('activity.someone')) : null);

  const describe = (e: Activity) => {
    if (e.kind === 'moved') return t('activity.moved', { from: column(e.from), to: column(e.to) });
    if (e.kind === 'edited') {
      const names = e.fields.map((f) =>
        FIELD_LABEL[f] ? t(FIELD_LABEL[f]).toLocaleLowerCase(t.locale) : f,
      );
      const list = new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(names);
      return t('activity.edited', { fields: list });
    }
    return t(e.kind === 'created' ? 'activity.created' : 'activity.restored', {
      to: column(e.to),
    });
  };

  const send = () => {
    if (!text.trim() || !onComment) return;
    onComment(text);
    setText('');
  };

  return (
    <section
      aria-labelledby={`activity-${card.id}`}
      className="flex flex-col gap-3 border-t border-line-soft pt-4"
    >
      <header className="flex items-center justify-between gap-2">
        <h3
          id={`activity-${card.id}`}
          className="text-xs font-semibold tracking-wide text-muted uppercase"
        >
          {t('activity.title')}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => setDetails((d) => !d)}>
          {details ? t('activity.hideDetails') : t('activity.showDetails')}
        </Button>
      </header>

      {onComment && (
        <div className="flex flex-col gap-2">
          <Textarea
            aria-label={t('comments.placeholder')}
            placeholder={t('comments.placeholder')}
            rows={2}
            maxLength={2_000}
            className="min-h-16"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                send();
              }
            }}
          />
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" disabled={!text.trim()} onClick={send}>
              {t('comments.send')}
            </Button>
            <span className="text-xs text-faint">{t('comments.hint')}</span>
          </div>
        </div>
      )}

      {shown.length === 0 ? (
        <p className="text-sm text-muted">{t('activity.empty')}</p>
      ) : (
        <ol className="flex flex-col gap-2.5">
          {shown.map((item) =>
            item.type === 'comment' ? (
              <li
                key={item.comment.id}
                className="flex flex-col gap-1 rounded-lg border border-line-soft bg-card p-2.5"
              >
                <div className="flex items-center gap-2 text-xs">
                  <PixelIcon name="comment" size={12} className="text-muted" />
                  <strong className="text-ink">{who(item.comment.by) ?? t('activity.you')}</strong>
                  <span className="text-faint">{when(item.comment.at)}</span>
                  <span className="flex-1" />
                  {onRemoveComment && (
                    <IconButton
                      icon="trash"
                      label={t('comments.remove')}
                      onClick={() =>
                        void confirm(t('comments.removeConfirm'), {
                          confirmLabel: t('common.delete'),
                          danger: true,
                        }).then((ok) => ok && onRemoveComment(item.comment.id))
                      }
                    />
                  )}
                </div>
                <p className="text-sm break-words whitespace-pre-wrap">{item.comment.text}</p>
              </li>
            ) : (
              <li
                key={`${item.entry.kind}-${item.at}-${item.entry.rule ?? ''}-${item.entry.ai}`}
                className="flex items-baseline gap-2 px-1 text-xs text-muted"
              >
                <span aria-hidden className="size-1.5 shrink-0 translate-y-[-1px] bg-line" />
                <span className="min-w-0 flex-1">
                  {/* An automation did it (story 36): said instead of who. */}
                  {item.entry.rule ? (
                    <strong className="text-ink">{t('rules.actor')} · </strong>
                  ) : (
                    who(item.entry.by) && (
                      <strong className="text-ink">{who(item.entry.by)} · </strong>
                    )
                  )}
                  {/* Written with the AI assistant and accepted after review (story 46). */}
                  {item.entry.ai && (
                    <strong className="text-ink">
                      <PixelIcon name="sparkle" size={10} className="mr-0.5 inline-block" />
                      {t('ai.actor')} ·{' '}
                    </strong>
                  )}
                  {describe(item.entry)}
                </span>
                <time dateTime={item.at} className="shrink-0 text-faint">
                  {when(item.at)}
                </time>
              </li>
            ),
          )}
        </ol>
      )}
    </section>
  );
}
