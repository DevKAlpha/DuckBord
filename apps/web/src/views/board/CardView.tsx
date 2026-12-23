import { memo, useEffect, useRef } from 'react';
import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  checklistProgress,
  type Card,
  type Label,
  type Member,
  type CustomField,
  type ProfileFeatures,
} from '@devbord/shared';
import { Badge, PixelIcon, animateFlash, cx } from '../../design';
import {
  CARD_TYPE_META,
  PRIORITY_META,
  SHIFT,
  describeDates,
  recurrenceText,
  previewText,
  shortDay,
} from './cardMeta';
import { fieldChips } from './fields/fieldsText';
import type { CardMood } from './cardMood';
import { MoodDecor } from './MoodDecor';
import { ChecklistBar } from './CardChecklist';
import './frames.css';
import { GithubMeta, GithubRef } from '../connections/GithubCardChips';
import { Avatar } from '../team/TeamBar';
import { useIsSelected } from '../../controllers/selectionController';
import { useT } from '../../i18n';

export interface CardViewProps {
  card: Card;
  labels: Label[];
  features: ProfileFeatures;
  onOpen?: (cardId: string) => void;
  /**
   * Ctrl/Cmd+click toggles the card in the selection; Shift+click selects a
   * range from the last clicked card.
   */
  onSelect?: (cardId: string, mode: 'toggle' | 'range') => void;
  /** Rendered inside the DragOverlay (no sortable wiring, lifted look). */
  overlay?: boolean;
  /** Flow state shown as pixel decorations (cobwebs, flames, frost). */
  mood?: CardMood;
  /** Team boards: the people, to show who the card is assigned to (story 39). */
  members?: Member[];
  /** The board's custom fields: the ones marked "show on the card" with a value become chips (story 42). */
  fields?: CustomField[];
  /** A mirror card's origin, "Marketing / In Progress" (story 41). */
  mirrorOf?: string;
  /** Text version of the mood, for the tooltip and screen readers. */
  moodLabel?: string | null;
}

/**
 * Visual body of a card, shared by the sortable item and the drag overlay.
 * Layout follows the mockups: labels, title, two-line description, then a
 * meta row (type, priority, due date).
 *
 * Memoized: while dragging, dnd-kit re-renders every sortable card (and the
 * overlay) on each pointer move; with stable props React skips the body.
 */
export const CardFace = memo(function CardFace({
  card,
  labels,
  features,
  overlay,
  mood = null,
  members,
  fields,
  mirrorOf,
}: Omit<CardViewProps, 'onOpen' | 'onSelect' | 'moodLabel'>) {
  const t = useT();
  const cardLabels = labels.filter((l) => card.labelIds.includes(l.id));
  const due = describeDates(card);
  const showType = features.cardTypes && card.type !== 'task';
  const showPriority = features.priority && card.priority;
  const showPoints = features.agile && card.storyPoints !== null;
  const showSprint = features.agile && card.sprint;
  const showLinks = card.links.length > 0;
  const progress = checklistProgress(card);
  const showChecklist = progress.total > 0;
  const showComments = card.comments.length > 0;
  // Assigned people still in the team (story 39), at most 3 avatars and "+n".
  const assigned = members
    ? card.assignees.flatMap((id) => members.filter((m) => m.id === id))
    : [];
  const chips = fields?.length ? fieldChips(card, fields, t, shortDay) : [];
  const showMeta =
    showType ||
    showPriority ||
    showPoints ||
    showSprint ||
    showLinks ||
    showChecklist ||
    showComments ||
    assigned.length > 0 ||
    chips.length > 0 ||
    due;
  // GitHub-style issue reference ("#12") for technical boards.
  const showRef = features.devVocabulary && card.number !== null;

  return (
    <div
      className={cx(
        'kb-card pixel-box relative flex flex-col gap-2 bg-card p-3 text-left',
        // Hover: lift 1px off the hard pixel shadow painted behind (frames.css);
        // press: sink back. Stepped, like a sprite.
        'transition-transform duration-150 ease-[steps(2,end)] group-hover/card:-translate-y-px group-active/card:translate-y-0',
        mood && `card-mood-${mood}`,
        // Lifted card: tilted and floating, like picking up a paper card.
        overlay && 'scale-[1.02] rotate-[2.5deg]',
      )}
    >
      <MoodDecor mood={mood} />
      {mirrorOf && (
        // A mirror says where its original lives (story 41); the original looks as always.
        <span className="flex min-w-0 items-center gap-1 text-[11px] text-muted">
          <PixelIcon name="mirror" size={12} label={t('mirror.title')} className="shrink-0" />
          <span className="truncate">{mirrorOf}</span>
        </span>
      )}
      {card.github ? (
        <GithubRef github={card.github} />
      ) : (
        showRef && (
          <span className="flex items-center gap-1 text-[11px] text-muted">
            <PixelIcon name="issue" size={12} style={{ color: 'var(--label-green-ink)' }} />#
            {card.number}
          </span>
        )
      )}
      {cardLabels.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {cardLabels.map((l) => (
            <Badge key={l.id} color={l.color}>
              {l.name}
            </Badge>
          ))}
        </div>
      )}
      {/* Titles go up to 500 characters: the card shows 4 lines, the detail the rest. */}
      <p className="line-clamp-4 text-[14px] leading-snug font-semibold break-words">
        {card.title}
      </p>
      {card.description && (
        <p className="line-clamp-2 text-[13px] leading-snug break-words text-muted">
          {previewText(card.description)}
        </p>
      )}
      {card.github && <GithubMeta github={card.github} />}
      {showMeta && (
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-2 text-xs">
          {showPoints && (
            // Pixel "die" with the estimate, the usual place for points in Scrum boards.
            <span
              className="grid h-5 min-w-5 place-items-center rounded-md border border-line px-1 text-[11px] font-semibold text-ink tabular-nums"
              title={t('card.points', { n: card.storyPoints ?? 0 })}
            >
              {card.storyPoints}
            </span>
          )}
          {showType && (
            <Badge color={CARD_TYPE_META[card.type].color}>
              {t(CARD_TYPE_META[card.type].label)}
            </Badge>
          )}
          {showPriority && card.priority && (
            <Badge color={PRIORITY_META[card.priority].color}>
              {t(PRIORITY_META[card.priority].label)}
            </Badge>
          )}
          {showSprint && (
            // Iteration chip, like GitHub Projects ("↻ Sprint 1").
            <span className="inline-flex h-5 items-center gap-1 rounded-full border border-line px-1.5 text-[11px] text-muted">
              <PixelIcon name="iteration" size={10} />
              {card.sprint}
            </span>
          )}
          {/* Custom fields (story 42): list options keep their color, the rest are quiet. */}
          {chips.map((chip) =>
            chip.color ? (
              <Badge key={chip.id} color={chip.color}>
                {chip.text}
              </Badge>
            ) : (
              <span
                key={chip.id}
                className="inline-flex h-5 max-w-40 items-center truncate rounded-full border border-line px-1.5 text-[11px] text-muted"
              >
                {chip.text}
              </span>
            ),
          )}
          {showLinks && (
            <span
              className="inline-flex items-center gap-1 text-muted tabular-nums"
              aria-label={t.n('card.links', card.links.length)}
            >
              <PixelIcon name="link" size={12} />
              {card.links.length}
            </span>
          )}
          {showComments && (
            <span
              className="inline-flex items-center gap-1 text-muted tabular-nums"
              aria-label={t.n('card.comments', card.comments.length)}
            >
              <PixelIcon name="comment" size={12} />
              {card.comments.length}
            </span>
          )}
          {showChecklist && (
            // Checklist progress ("3/5" and a mini bar); green once all are done.
            <span
              className={cx(
                'inline-flex items-center gap-1 tabular-nums',
                progress.percent === 100 ? 'font-semibold' : 'text-muted',
              )}
              style={progress.percent === 100 ? { color: 'var(--label-green-ink)' } : undefined}
            >
              <PixelIcon name="check" size={12} />
              {progress.done}/{progress.total}
              <ChecklistBar
                percent={progress.percent}
                label={t('checklist.progress', { done: progress.done, total: progress.total })}
                className="w-6"
              />
            </span>
          )}
          {due && (
            <span
              className={cx(
                'ml-auto inline-flex items-center gap-1 tabular-nums',
                due.overdue ? 'font-semibold text-danger' : 'text-muted',
              )}
            >
              <PixelIcon name="calendar" size={12} />
              {due.text}
              {card.recurrence && card.dueDate && (
                <PixelIcon
                  name="iteration"
                  size={12}
                  label={t('card.repeats', { rule: recurrenceText(card.recurrence, card.dueDate) })}
                />
              )}
            </span>
          )}
          {assigned.length > 0 && (
            <span
              className="ml-auto inline-flex items-center gap-0.5"
              aria-label={t('card.assignees', {
                names: new Intl.ListFormat(t.locale, { type: 'conjunction' }).format(
                  assigned.map((m) => m.name),
                ),
              })}
            >
              {assigned.slice(0, 3).map((m) => (
                <Avatar key={m.id} name={m.name} color={m.color} small />
              ))}
              {assigned.length > 3 && (
                <span className="text-[11px] text-muted tabular-nums">+{assigned.length - 3}</span>
              )}
            </span>
          )}
        </div>
      )}
    </div>
  );
});

/**
 * Sortable card. The whole card is the drag handle for pointer users.
 * Keyboard: Space starts dragging (dnd-kit), Enter opens the detail.
 */
export const CardView = memo(function CardView({
  card,
  labels,
  features,
  onOpen,
  onSelect,
  mood = null,
  moodLabel = null,
  members,
  fields,
  mirrorOf,
}: CardViewProps) {
  const selected = useIsSelected(card.id);
  const t = useT();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: card.id,
    data: { type: 'card' },
    transition: SHIFT,
  });

  // Flash when the card's content changes (local edit or a teammate's), not on mount.
  const faceRef = useRef<HTMLDivElement>(null);
  const lastUpdate = useRef(card.updatedAt);
  useEffect(() => {
    if (lastUpdate.current === card.updatedAt) return;
    lastUpdate.current = card.updatedAt;
    animateFlash(faceRef.current?.firstElementChild);
  }, [card.updatedAt]);

  return (
    <li
      ref={setNodeRef}
      data-flip-id={card.id}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className="group/card list-none"
    >
      <div
        {...attributes}
        {...listeners}
        aria-roledescription={t('card.role')}
        aria-label={moodLabel ? `${card.title}. ${moodLabel}` : card.title}
        aria-selected={selected}
        // Shown by the pixel cursor as a pixel tooltip (native titles use the system font).
        data-cursor-hint={moodLabel ?? undefined}
        onClick={(e) => {
          if (isDragging) return;
          if (e.ctrlKey || e.metaKey) onSelect?.(card.id, 'toggle');
          else if (e.shiftKey) onSelect?.(card.id, 'range');
          else onOpen?.(card.id);
        }}
        onKeyDown={(e) => {
          // Enter also drops a keyboard drag; only open when not dragging.
          if (e.key === 'Enter') {
            if (!isDragging) onOpen?.(card.id);
          } else listeners?.onKeyDown?.(e);
        }}
        className={cx(
          'kb-card-slot relative cursor-grab touch-manipulation',
          // The hard shadow belongs to the card, not to the gap it leaves.
          !isDragging && 'pixel-box-shadow',
          // Selected: accent ring around the card, like a selected file in Finder.
          selected && 'card-selected',
        )}
      >
        {/* While lifted, the slot shows an empty "drop here" shape of the same size. */}
        <div ref={faceRef} className={cx(isDragging && 'invisible')}>
          <CardFace
            card={card}
            labels={labels}
            features={features}
            mood={mood}
            members={members}
            fields={fields}
            mirrorOf={mirrorOf}
          />
        </div>
        {isDragging && <div aria-hidden className="kb-card-gap" />}
      </div>
    </li>
  );
});
