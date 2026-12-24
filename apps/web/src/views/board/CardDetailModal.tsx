import { useState } from 'react';
import {
  ASSIGNEES_SIZE,
  CARD_TITLE_MAX,
  REMINDER_DAYS,
  RecurrenceSchema,
  recurrenceFor,
  CardTypeSchema,
  GITHUB_TITLE_MAX,
  PrioritySchema,
  STORY_POINTS,
  cleanFieldValues,
  newId,
  StoryPointsSchema,
  type Board,
  type Card,
  type Column,
  type CardPatch,
  type ChecklistItem,
  type Label,
  type ProfileFeatures,
  type Rule,
  type Member,
  type CustomField,
} from '@devbord/shared';
import {
  Badge,
  Button,
  Field,
  Input,
  Modal,
  PixelIcon,
  Select,
  Textarea,
  confirm,
  cx,
} from '../../design';
import { CARD_TYPE_META, PRIORITY_META, recurrenceText } from './cardMeta';
import { CardChecklist } from './CardChecklist';
import { CardAssistant } from './CardAssistant';
import { CardActivity } from './CardActivity';
import { Avatar } from '../team/TeamBar';
import { CardFields } from './fields/CardFields';
import { MirrorSection } from './MirrorSection';
import { SystemNotices } from '../components/ReminderToasts';
import { CardCalendar } from '../connections/CardCalendar';
import { CardLinks } from '../connections/CardLinks';
import { GithubCardPanel } from '../connections/GithubCardPanel';
import { OpenInTerminal } from '../connections/OpenInTerminal';
import { useT } from '../../i18n';

/** Drops subtasks left empty, so the card always saves a valid checklist. */
const cleanChecklist = (items: ChecklistItem[]): ChecklistItem[] =>
  items.map((i) => ({ ...i, text: i.text.trim() })).filter((i) => i.text);

export interface CardDetailModalProps {
  card: Card | null;
  boardId: string;
  columnTitle?: string;
  labels: Label[];
  features: ProfileFeatures;
  onClose: () => void;
  /** `ai`: the fields filled in with the AI assistant, marked so in the activity (story 46). */
  onSave: (cardId: string, patch: CardPatch, ai?: string[]) => void;
  onDelete: (cardId: string) => void;
  /** The board, when it mirrors a GitHub Project: adds the GitHub panel and field rules. */
  board?: Board;
  /** The board's columns, for the activity (the card's column and the names of moves). */
  columns: Column[];
  /** Team board: comments and activity say who. */
  team?: boolean;
  onComment: (cardId: string, text: string) => void;
  onRemoveComment: (cardId: string, commentId: string) => void;
  /** Card buttons (story 36): enabled automations with a button trigger. */
  buttons?: Rule[];
  /** Saves the draft and runs a card button on the card. */
  onButton?: (cardId: string, ruleId: string, patch: CardPatch) => void;
  /** Team boards: the people a card can be assigned to (story 39). Absent elsewhere. */
  members?: Member[];
  /** This person (Member.id), for "Asignarme". */
  me?: string;
  /** The board's custom fields (story 42). Absent on boards linked to GitHub. */
  customFields?: CustomField[];
  /** Opens the board's fields panel. */
  onManageFields?: () => void;
  /** The board's id where cards can be mirrored (story 41): personal boards only. */
  mirrorBoardId?: string;
  /** A watched team board (story 43): the card is shown, nothing in it changes. */
  readOnly?: boolean;
}

/**
 * Card detail editor. Edits a local draft and saves on "Guardar", so the
 * board does not re-render on every keystroke.
 */
export function CardDetailModal({ card, ...rest }: CardDetailModalProps) {
  const t = useT();
  // `key` resets the draft whenever a different card is opened.
  return (
    <Modal open={card !== null} title={t('cardDetail.title')} onClose={rest.onClose}>
      {card && <CardForm key={card.id} card={card} {...rest} />}
    </Modal>
  );
}

function CardForm({
  card,
  boardId,
  columnTitle,
  labels,
  features,
  onClose,
  onSave,
  onDelete,
  board,
  columns,
  team = false,
  onComment,
  onRemoveComment,
  buttons = [],
  onButton,
  members,
  me,
  customFields,
  onManageFields,
  mirrorBoardId,
  readOnly = false,
}: Omit<CardDetailModalProps, 'card'> & { card: Card }) {
  const t = useT();
  const link = board?.github ?? null;
  /** On linked boards a field only exists if the Project has it. */
  const missing = (has: boolean) => (link && !has ? t('cardDetail.missingField') : undefined);
  const [draft, setDraft] = useState<CardPatch>({
    title: card.title,
    description: card.description,
    labelIds: card.labelIds,
    dueDate: card.dueDate,
    type: card.type,
    priority: card.priority,
    storyPoints: card.storyPoints,
    sprint: card.sprint,
    links: card.links,
    checklist: card.checklist,
    startDate: card.startDate,
    reminder: card.reminder,
    recurrence: card.recurrence,
    assignees: card.assignees,
    fieldValues: card.fieldValues,
  });
  const set = (patch: CardPatch) => setDraft((d) => ({ ...d, ...patch }));
  // Fields where the person accepted something from the AI assistant (story 46).
  const [aiFields, setAiFields] = useState<string[]>([]);
  const assisted = (field: string) =>
    setAiFields((fields) => (fields.includes(field) ? fields : [...fields, field]));
  const labelIds = draft.labelIds ?? [];
  const assignees = draft.assignees ?? [];
  const fieldValues = draft.fieldValues ?? {};
  // Dates are YYYY-MM-DD, so comparing the strings compares the days.
  const startAfterDue = Boolean(
    draft.startDate && draft.dueDate && draft.startDate > draft.dueDate,
  );
  const canSave = Boolean(draft.title?.trim()) && !startAfterDue;
  /** The draft as it is saved: trimmed title, no empty subtasks. */
  const saved = (): CardPatch => ({
    ...draft,
    title: draft.title!.trim(),
    checklist: cleanChecklist(draft.checklist ?? []),
    // Only values of fields that exist and fit them (a field may have changed meanwhile).
    fieldValues: customFields ? cleanFieldValues(customFields, fieldValues) : card.fieldValues,
  });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!canSave || readOnly) return;
        onSave(card.id, saved(), aiFields);
        onClose();
      }}
    >
      {/* `contents`: the fieldset only disables (story 43), it adds no box of its own. */}
      <fieldset disabled={readOnly} className="contents">
        {columnTitle && (
          <p className="-mt-2 text-sm text-muted">
            {t('cardDetail.in')} <strong className="text-ink">{columnTitle}</strong>
          </p>
        )}

        <Field label={t('cardDetail.titleField')} htmlFor="card-title">
          <Input
            id="card-title"
            required
            // A linked board's cards are GitHub issues, with GitHub's shorter title limit.
            maxLength={link ? GITHUB_TITLE_MAX : CARD_TITLE_MAX}
            value={draft.title ?? ''}
            onChange={(e) => set({ title: e.target.value })}
          />
        </Field>

        <Field label={t('cardDetail.description')} htmlFor="card-description">
          <Textarea
            id="card-description"
            placeholder={t('cardDetail.descriptionPlaceholder')}
            className="min-h-52"
            value={draft.description ?? ''}
            onChange={(e) => set({ description: e.target.value })}
          />
        </Field>

        <CardChecklist items={draft.checklist ?? []} onChange={(checklist) => set({ checklist })} />

        {!readOnly && (
          <CardAssistant
            card={{ ...card, ...draft } as Card}
            pending={aiFields.length > 0}
            onSummary={(text) => {
              const description = draft.description?.trim();
              set({
                description: `**${t('ai.card.summaryHeading')}:** ${text}${description ? `\n\n${description}` : ''}`,
              });
              assisted('description');
            }}
            onSubtasks={(items) => {
              set({
                checklist: [
                  ...(draft.checklist ?? []),
                  ...items.map((text) => ({ id: newId(), text, done: false })),
                ],
              });
              assisted('checklist');
            }}
          />
        )}

        {labels.length > 0 && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">
              {t('cardDetail.labels')}
            </legend>
            <div className="flex flex-wrap gap-2">
              {labels.map((l) => {
                const active = labelIds.includes(l.id);
                return (
                  <button
                    key={l.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      set({
                        labelIds: active
                          ? labelIds.filter((id) => id !== l.id)
                          : [...labelIds, l.id],
                      })
                    }
                    className={cx('transition-opacity', !active && 'opacity-45 hover:opacity-80')}
                  >
                    <Badge color={l.color} className={active ? 'ring-1 ring-current' : undefined}>
                      {l.name}
                    </Badge>
                  </button>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Team boards (story 39): who does it. Everyone who opened the board is listed. */}
        {members && (
          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 flex w-full items-center justify-between text-xs font-semibold tracking-wide text-muted uppercase">
              {t('cardDetail.people')}
              {me && members.some((m) => m.id === me) && !assignees.includes(me) && (
                <button
                  type="button"
                  className="text-xs font-medium tracking-normal text-accent normal-case hover:underline"
                  onClick={() => set({ assignees: [...assignees, me] })}
                >
                  {t('cardDetail.assignMe')}
                </button>
              )}
            </legend>
            {members.length === 0 ? (
              <p className="text-sm text-muted">{t('cardDetail.noMembers')}</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {members.map((m) => {
                  const active = assignees.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      aria-pressed={active}
                      disabled={!active && assignees.length >= ASSIGNEES_SIZE}
                      onClick={() =>
                        set({
                          assignees: active
                            ? assignees.filter((id) => id !== m.id)
                            : [...assignees, m.id],
                        })
                      }
                      className={cx(
                        'inline-flex items-center gap-1.5 rounded-lg border py-0.5 pr-2 pl-0.5 text-sm transition-opacity',
                        active
                          ? 'border-accent bg-accent-soft'
                          : 'border-line-soft opacity-60 hover:opacity-100',
                      )}
                    >
                      <Avatar name={m.name} color={m.color} small />
                      {m.name}
                    </button>
                  );
                })}
              </div>
            )}
          </fieldset>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          {/* Start and reminder only live in DuckBord (a GitHub Project has neither). */}
          <Field label={t('cardDetail.start')} htmlFor="card-start">
            <Input
              id="card-start"
              type="date"
              max={draft.dueDate ?? undefined}
              value={draft.startDate ?? ''}
              onChange={(e) => set({ startDate: e.target.value || null })}
            />
          </Field>
          <Field label={t('cardDetail.due')} htmlFor="card-due">
            <Input
              id="card-due"
              type="date"
              min={draft.startDate ?? undefined}
              disabled={Boolean(missing(link?.fields.dueDate ?? true))}
              title={missing(link?.fields.dueDate ?? true)}
              value={draft.dueDate ?? ''}
              onChange={(e) => {
                const dueDate = e.target.value || null;
                // A first due date comes with the default reminder: 1 day before.
                // A repeating card follows the new date (monthly ones re-anchor
                // on it) and stops repeating without one (story 47).
                const recurrence =
                  dueDate && draft.recurrence
                    ? recurrenceFor(draft.recurrence.every, dueDate)
                    : null;
                set(
                  dueDate && !draft.dueDate && draft.reminder == null
                    ? { dueDate, reminder: 1, recurrence }
                    : { dueDate, recurrence },
                );
              }}
            />
          </Field>
          <Field label={t('cardDetail.reminder')} htmlFor="card-reminder">
            <Select
              id="card-reminder"
              disabled={!draft.dueDate}
              value={draft.reminder ?? ''}
              onChange={(e) =>
                set({ reminder: e.target.value === '' ? null : Number(e.target.value) })
              }
            >
              <option value="">{t('reminder.none')}</option>
              {REMINDER_DAYS.map((days) => (
                <option key={days} value={days}>
                  {t(`reminder.d${days}`)}
                </option>
              ))}
            </Select>
            {draft.dueDate && draft.reminder != null && <SystemNotices />}
          </Field>
          {/* Not on linked boards: a new card there would be a new GitHub issue. */}
          {!link && (
            <Field label={t('cardDetail.repeat')} htmlFor="card-repeat">
              <Select
                id="card-repeat"
                disabled={!draft.dueDate}
                title={draft.dueDate ? undefined : t('recurrence.needsDue')}
                value={draft.recurrence?.every ?? ''}
                onChange={(e) =>
                  set({
                    recurrence:
                      e.target.value && draft.dueDate
                        ? recurrenceFor(
                            RecurrenceSchema.shape.every.parse(e.target.value),
                            draft.dueDate,
                          )
                        : null,
                  })
                }
              >
                <option value="">{t('recurrence.none')}</option>
                {draft.dueDate &&
                  RecurrenceSchema.shape.every.options.map((every) => (
                    <option key={every} value={every}>
                      {recurrenceText(recurrenceFor(every, draft.dueDate!), draft.dueDate!)}
                    </option>
                  ))}
              </Select>
              {draft.recurrence && <p className="text-xs text-muted">{t('recurrence.hint')}</p>}
            </Field>
          )}
          {features.cardTypes && (
            <Field label={t('cardDetail.type')} htmlFor="card-type">
              <Select
                id="card-type"
                value={draft.type}
                onChange={(e) => set({ type: CardTypeSchema.parse(e.target.value) })}
              >
                {CardTypeSchema.options.map((type) => (
                  <option key={type} value={type}>
                    {t(CARD_TYPE_META[type].label)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {features.priority && (
            <Field label={t('cardDetail.priority')} htmlFor="card-priority">
              <Select
                id="card-priority"
                disabled={Boolean(missing(link?.fields.priority ?? true))}
                title={missing(link?.fields.priority ?? true)}
                value={draft.priority ?? ''}
                onChange={(e) =>
                  set({ priority: e.target.value ? PrioritySchema.parse(e.target.value) : null })
                }
              >
                <option value="">{t('cardDetail.noPriority')}</option>
                {PrioritySchema.options.map((p) => (
                  <option key={p} value={p}>
                    {t(PRIORITY_META[p].label)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {features.agile && (
            <Field label={t('cardDetail.sprint')} htmlFor="card-sprint">
              {link ? (
                // GitHub: the Project's iterations.
                <Select
                  id="card-sprint"
                  disabled={!link.fields.iteration}
                  title={missing(link.fields.iteration)}
                  value={draft.sprint ?? ''}
                  onChange={(e) => set({ sprint: e.target.value || null })}
                >
                  <option value="">{t('cardDetail.noSprint')}</option>
                  {draft.sprint && !link.iterations.some((i) => i.title === draft.sprint) && (
                    <option value={draft.sprint}>{draft.sprint}</option>
                  )}
                  {link.iterations.map((i) => (
                    <option key={i.id} value={i.title}>
                      {i.title}
                    </option>
                  ))}
                </Select>
              ) : (
                <Input
                  id="card-sprint"
                  maxLength={30}
                  placeholder={t('cardDetail.sprintPlaceholder')}
                  value={draft.sprint ?? ''}
                  onChange={(e) => set({ sprint: e.target.value.trim() ? e.target.value : null })}
                />
              )}
            </Field>
          )}
          {features.agile && (
            <Field label="Story points" htmlFor="card-points">
              <Select
                id="card-points"
                disabled={Boolean(missing(link?.fields.estimate ?? true))}
                title={missing(link?.fields.estimate ?? true)}
                value={draft.storyPoints ?? ''}
                onChange={(e) =>
                  set({
                    storyPoints: e.target.value
                      ? StoryPointsSchema.parse(Number(e.target.value))
                      : null,
                  })
                }
              >
                <option value="">{t('cardDetail.noPoints')}</option>
                {STORY_POINTS.map((p) => (
                  <option key={p} value={p}>
                    {p === 13 ? t('cardDetail.split') : p}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        {startAfterDue && (
          <p role="alert" className="-mt-2 text-sm text-danger">
            {t('cardDetail.startAfterDue')}
          </p>
        )}

        {/* The board's own fields (story 42); none on boards linked to GitHub. */}
        {customFields && onManageFields && (
          <CardFields
            cardId={card.id}
            fields={customFields}
            values={fieldValues}
            onManage={onManageFields}
            onChange={(fieldId, value) => {
              const next = { ...fieldValues };
              if (value === null) delete next[fieldId];
              else next[fieldId] = value;
              set({ fieldValues: next });
            }}
          />
        )}

        {draft.dueDate && (
          <CardCalendar
            cardId={card.id}
            title={draft.title?.trim() || card.title}
            date={draft.dueDate}
            start={draft.startDate ?? null}
            reminder={draft.reminder ?? null}
            description={draft.description ?? ''}
          />
        )}

        {board?.github && <GithubCardPanel board={board} card={card} />}

        <CardLinks links={draft.links ?? []} onChange={(links) => set({ links })} />

        {mirrorBoardId && <MirrorSection boardId={mirrorBoardId} card={card} />}

        {buttons.length > 0 && onButton && (
          <section aria-labelledby={`buttons-${card.id}`} className="flex flex-col gap-1.5">
            <h3
              id={`buttons-${card.id}`}
              className="text-xs font-semibold tracking-wide text-muted uppercase"
            >
              {t('cardDetail.buttons')}
            </h3>
            <div className="flex flex-wrap gap-2">
              {buttons.map((rule) => (
                <Button
                  key={rule.id}
                  size="sm"
                  disabled={!canSave}
                  onClick={() => {
                    // Saves the form too: the button works on what the person sees.
                    onButton(card.id, rule.id, saved());
                    onClose();
                  }}
                >
                  <PixelIcon name="robot" />
                  {rule.trigger.type === 'button' ? rule.trigger.name : ''}
                </Button>
              ))}
            </div>
          </section>
        )}
      </fieldset>

      {readOnly ? (
        <footer className="mt-2 flex justify-end">
          <Button onClick={onClose}>{t('common.close')}</Button>
        </footer>
      ) : (
        <footer className="mt-2 flex items-center justify-between gap-2">
          <Button
            variant="ghost"
            className="text-danger hover:text-danger"
            onClick={() => {
              // Linked boards delete the GitHub item for good; the rest keep a trash.
              void confirm(t(link ? 'cardDetail.deleteConfirm' : 'cardDetail.trashConfirm'), {
                confirmLabel: link ? t('common.delete') : t('cardDetail.toTrash'),
                danger: Boolean(link),
              }).then((ok) => {
                if (!ok) return;
                onDelete(card.id);
                onClose();
              });
            }}
          >
            {t('common.delete')}
          </Button>
          <div className="flex flex-wrap justify-end gap-2">
            <OpenInTerminal boardId={boardId} card={card} />
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" disabled={!canSave}>
              {t('common.save')}
            </Button>
          </div>
        </footer>
      )}

      {/* Below the form's buttons: comments save at once, not with "Guardar". */}
      <CardActivity
        card={card}
        columns={columns}
        team={team}
        onComment={readOnly ? undefined : (text) => onComment(card.id, text)}
        onRemoveComment={readOnly ? undefined : (commentId) => onRemoveComment(card.id, commentId)}
      />
    </form>
  );
}
