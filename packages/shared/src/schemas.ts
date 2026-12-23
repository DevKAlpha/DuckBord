/**
 * Domain schemas — the single source of truth for DuckBord's data model.
 *
 * Both the web app (IndexedDB persistence) and the API (request validation)
 * validate against these, so a board created offline can later be synced to
 * the server without any mapping layer.
 */
import { z } from 'zod';
import { CardGithubSchema, GithubLinkSchema } from './github';

/** Who the workspace is tuned for. Drives which card fields and wording the UI shows. */
export const ProfileSchema = z.enum(['technical', 'simple']);
export type Profile = z.infer<typeof ProfileSchema>;

/**
 * Who works on the board, chosen once at creation and never changed:
 * personal boards stay private to this browser, team boards sync in real time.
 * Keeping them apart avoids mixing someone's own work with shared work.
 */
export const BoardModeSchema = z.enum(['personal', 'team']);
export type BoardMode = z.infer<typeof BoardModeSchema>;

/**
 * Look of a board. "default" is the app's own dark design; the seasonal skins
 * restyle everything (columns, cards, cursor) with one fixed palette, so they
 * have no light or dark variant.
 */
export const BoardSkinSchema = z.enum(['default', 'halloween', 'christmas']);
export type BoardSkin = z.infer<typeof BoardSkinSchema>;

/** Card categories used by technical boards (hidden for the "simple" profile). */
export const CardTypeSchema = z.enum(['task', 'feature', 'bug']);
export type CardType = z.infer<typeof CardTypeSchema>;

export const PrioritySchema = z.enum(['low', 'medium', 'high']);
export type Priority = z.infer<typeof PrioritySchema>;

/** Soft palette keys; actual colors live in the web design tokens. */
export const LabelColorSchema = z.enum([
  'blue',
  'green',
  'yellow',
  'orange',
  'red',
  'purple',
  'gray',
]);
export type LabelColor = z.infer<typeof LabelColorSchema>;

/**
 * Story points use the modified Fibonacci scale common in Scrum: the gaps grow
 * with size, which reflects how uncertainty grows. 13 is the ceiling: anything
 * bigger is an epic and should be split (small batches, a Lean principle).
 */
/** How many recent column changes a card remembers. */
export const MOVE_LOG_SIZE = 5;

/** How many stops of a card's journey are kept (older ones drop off the start). */
export const TRAIL_SIZE = 50;

/** One stop of a card's journey: it entered `columnId` at `at`. */
export const TrailStepSchema = z.object({
  columnId: z.string().min(1),
  at: z.iso.datetime(),
});
export type TrailStep = z.infer<typeof TrailStepSchema>;

export const STORY_POINTS = [1, 2, 3, 5, 8, 13] as const;
export const StoryPointsSchema = z.literal(STORY_POINTS);
export type StoryPoints = z.infer<typeof StoryPointsSchema>;

/**
 * Longest card title: room for a whole user story sentence (Trello allows far
 * more; at 200, 13 of 126 migrated cards did not fit). Cards clip it to a few
 * lines; the detail shows it whole.
 */
export const CARD_TITLE_MAX = 500;

/** How many files or links a card can hold. */
export const CARD_LINKS_SIZE = 20;

/**
 * A file or page attached to a card by its URL (a Google Doc, an Excel in
 * OneDrive, a Slack thread...). Only http(s): links come from teammates too,
 * and other schemes (javascript:) would run code when clicked.
 */
export const CardLinkSchema = z.object({
  url: z.httpUrl().max(2_000),
  title: z.string().trim().min(1).max(200),
});
export type CardLink = z.infer<typeof CardLinkSchema>;

/** How many subtasks a card's checklist can hold (more means the card should be split). */
export const CHECKLIST_SIZE = 50;

/** One subtask of a card's checklist. */
export const ChecklistItemSchema = z.object({
  id: z.string().min(1),
  text: z.string().trim().min(1).max(300),
  done: z.boolean().default(false),
});
export type ChecklistItem = z.infer<typeof ChecklistItemSchema>;

/**
 * Who did something on a board: the person's name on team boards, null on
 * personal boards (only one person works there).
 */
export const ActorSchema = z.string().trim().max(30).nullable().default(null);
export type Actor = z.infer<typeof ActorSchema>;

/** How many people a team board remembers, and how many a card can be assigned to (story 39). */
export const MEMBERS_SIZE = 100;
export const ASSIGNEES_SIZE = 10;

/**
 * A person of a team board (story 39): whoever opened it at least once. The id
 * is the one their browser keeps (identityController); name and color follow
 * their latest choice.
 */
export const MemberSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(30),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
});
export type Member = z.infer<typeof MemberSchema>;

/** How many comments a card keeps (the oldest drop off first). */
/** Reminder choices, in days before the due date (story 38). */
export const REMINDER_DAYS = [0, 1, 2, 7] as const;

export const COMMENTS_SIZE = 200;

/** A comment on a card, with its author and time. */
export const CommentSchema = z.object({
  id: z.string().min(1),
  by: ActorSchema,
  text: z.string().trim().min(1).max(2_000),
  at: z.iso.datetime(),
});
/** Named CardComment: `Comment` is already a DOM type. */
export type CardComment = z.infer<typeof CommentSchema>;

/** How many activity entries a card keeps (the oldest drop off first). */
export const ACTIVITY_SIZE = 50;

/**
 * One line of a card's history: who created, moved, edited or restored it,
 * and when. Columns are ids, so a renamed column shows its new name.
 */
export const ActivitySchema = z.object({
  at: z.iso.datetime(),
  by: ActorSchema,
  kind: z.enum(['created', 'moved', 'edited', 'restored']),
  /** Column the card left (moved). */
  from: z.string().nullable().default(null),
  /** Column the card is in after it (created, moved, restored). */
  to: z.string().nullable().default(null),
  /** Card fields that changed (edited), e.g. ["title", "dueDate"]. */
  fields: z.array(z.string()).default([]),
  /** The automation (Rule.id) that did it (story 36); null: a person did. */
  rule: z.string().nullable().default(null),
  /**
   * Written by the AI assistant (story 46) and accepted by `by` after reviewing
   * it: a card it proposed, or the fields it filled in.
   */
  ai: z.boolean().default(false),
});
export type Activity = z.infer<typeof ActivitySchema>;

export const LabelSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(30),
  color: LabelColorSchema,
});
export type Label = z.infer<typeof LabelSchema>;

/** How many custom fields a board has, and how many options a list field offers (story 42). */
export const CUSTOM_FIELDS_SIZE = 20;
export const FIELD_OPTIONS_SIZE = 20;

/** The kinds of custom field: the same five Trello and GitHub Projects use. */
export const FieldTypeSchema = z.enum(['checkbox', 'date', 'list', 'number', 'text']);
export type FieldType = z.infer<typeof FieldTypeSchema>;

/** One choice of a list field, colored with the label palette (it follows the theme). */
export const FieldOptionSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(30),
  color: LabelColorSchema,
});
export type FieldOption = z.infer<typeof FieldOptionSchema>;

/** A field of the board's own (story 42): every card of the board has it. */
export const CustomFieldSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(30),
  type: FieldTypeSchema,
  /** List fields only. */
  options: z.array(FieldOptionSchema).max(FIELD_OPTIONS_SIZE).default([]),
  /** Shown as a chip on the card when it has a value (otherwise only in the detail). */
  showOnCard: z.boolean().default(true),
});
export type CustomField = z.infer<typeof CustomFieldSchema>;

/**
 * A card's value for a custom field: true/false (checkbox), a number, a
 * YYYY-MM-DD day (date), a FieldOption.id (list) or text.
 */
export const FieldValueSchema = z.union([z.boolean(), z.number(), z.string().max(300)]);
export type FieldValue = z.infer<typeof FieldValueSchema>;

/**
 * How a recurring card repeats (story 47): every day, Monday to Friday, every
 * week, or every month by its date ("el día 15") or by its weekday ("el tercer
 * martes"). Monthly ones keep the anchor taken from the due date when it was
 * set, so a short month does not move it for good (the 31st becomes Feb 28,
 * then Mar 31 again).
 */
export const RecurrenceSchema = z.object({
  every: z.enum(['daily', 'weekdays', 'weekly', 'monthly-day', 'monthly-weekday']),
  /** monthly-day: the day of the month, 1–31. */
  day: z.number().int().min(1).max(31).nullable().default(null),
  /** monthly-weekday: which one in the month, 1–4, or 5 for the last. */
  week: z.number().int().min(1).max(5).nullable().default(null),
});
export type Recurrence = z.infer<typeof RecurrenceSchema>;
export type RecurrenceEvery = Recurrence['every'];

export const CardSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(CARD_TITLE_MAX),
  description: z.string().max(10_000).default(''),
  /** References Label.id entries defined on the parent board. */
  labelIds: z.array(z.string()).default([]),
  /** ISO date (YYYY-MM-DD). Date-only on purpose: due dates are not time-zone sensitive. */
  dueDate: z.iso.date().nullable().default(null),
  /** When work on the card starts (YYYY-MM-DD), so it spans "8 dic – 9 dic". Not after dueDate. */
  startDate: z.iso.date().nullable().default(null),
  /**
   * Days before the due date to remind (0: that same day), always at 9:00 local
   * time, as due dates are days. Null: no reminder. One of REMINDER_DAYS.
   */
  reminder: z.number().int().min(0).max(7).nullable().default(null),
  /**
   * Repeats when done (story 47): reaching the last column brings a new card
   * back to the first one, due on the next date. Needs a due date.
   */
  recurrence: RecurrenceSchema.nullable().default(null),
  type: CardTypeSchema.default('task'),
  priority: PrioritySchema.nullable().default(null),
  /** Relative size estimate (Scrum). Null means "not refined yet". */
  storyPoints: StoryPointsSchema.nullable().default(null),
  /** When the card last changed column (null: never moved, use createdAt). Drives the "stale" look. */
  movedAt: z.iso.datetime().nullable().default(null),
  /** Last cross-column moves (newest last, max 5). Drives the "hot" look. */
  moveLog: z.array(z.iso.datetime()).max(MOVE_LOG_SIZE).default([]),
  /**
   * The columns the card went through, oldest first (see cardTrail). Empty on
   * cards from before it existed. Drives the board's "Recorrido" diagram.
   */
  trail: z.array(TrailStepSchema).max(TRAIL_SIZE).default([]),
  /** Files and pages attached to the card (see CardLinkSchema). */
  links: z.array(CardLinkSchema).max(CARD_LINKS_SIZE).default([]),
  /** Subtasks, in order. The card shows the progress ("3/5"). */
  checklist: z.array(ChecklistItemSchema).max(CHECKLIST_SIZE).default([]),
  /** Comments, oldest first. */
  comments: z.array(CommentSchema).max(COMMENTS_SIZE).default([]),
  /** History of the card, oldest first (see ActivitySchema). */
  activity: z.array(ActivitySchema).max(ACTIVITY_SIZE).default([]),
  /** The GitHub issue behind the card, on boards linked to a Project (see github.ts). */
  github: CardGithubSchema.nullable().default(null),
  /** Board-scoped sequential number shown as "#12" (like a GitHub issue). Null on legacy cards. */
  number: z.number().int().positive().nullable().default(null),
  /** Iteration the card is planned for, e.g. "Sprint 1" (GitHub Projects "Iteration"). */
  sprint: z.string().trim().max(30).nullable().default(null),
  /** People of a team board doing the card (Member.id), story 39. Always empty on other boards. */
  assignees: z.array(z.string()).max(ASSIGNEES_SIZE).default([]),
  /** Values of the board's custom fields (CustomField.id → value), story 42. Empty: not set. */
  fieldValues: z.record(z.string(), FieldValueSchema).default({}),
  /**
   * A mirror (story 41): the original card it shows in this board, which may
   * live in another. Null: a card of its own. See mirror.ts.
   */
  mirror: z
    .object({ boardId: z.string().min(1), cardId: z.string().min(1) })
    .nullable()
    .default(null),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Card = z.infer<typeof CardSchema>;

export const ColumnSchema = z.object({
  id: z.string().min(1),
  title: z.string().trim().min(1).max(60),
  /** One-line purpose shown under the title ("This is actively being worked on"). */
  description: z.string().trim().max(140).nullable().default(null),
  /**
   * Work-in-progress limit (Lean / Kanban). Null means unlimited. The UI
   * warns when a column goes over it: stop starting, start finishing.
   */
  wipLimit: z.number().int().positive().max(99).nullable().default(null),
  /**
   * Tint of the column, from the label palette, so it follows the theme (light,
   * dark, seasonal skins). Null: the plain column.
   */
  color: LabelColorSchema.nullable().default(null),
  /** Ordered: array position is the visual position. */
  cards: z.array(CardSchema),
});
export type Column = z.infer<typeof ColumnSchema>;

/** How many deleted cards the trash keeps (the oldest drop off first). */
export const TRASH_SIZE = 30;

/** A deleted card, kept so it can be restored to the column it was in. */
export const TrashEntrySchema = z.object({
  card: CardSchema,
  columnId: z.string().min(1),
  deletedAt: z.iso.datetime(),
  by: ActorSchema,
});
export type TrashEntry = z.infer<typeof TrashEntrySchema>;

/** How many automations a board keeps, and how many actions each one runs (story 36). */
export const RULES_SIZE = 50;
export const RULE_ACTIONS_SIZE = 5;

/**
 * When an automation runs. Rules react to what people do, never to what
 * other rules do: there are no chains and no loops.
 */
export const RuleTriggerSchema = z.discriminatedUnion('type', [
  /** A card is created in the column. */
  z.object({ type: z.literal('created'), columnId: z.string().min(1) }),
  /** A card is moved into the column. */
  z.object({ type: z.literal('entered'), columnId: z.string().min(1) }),
  /** Every subtask of a card's checklist gets checked. */
  z.object({ type: z.literal('checklistDone') }),
  /** A button in the card detail. */
  z.object({ type: z.literal('button'), name: z.string().trim().min(1).max(30) }),
  /**
   * Every day, or every week on `weekday` (0 = Sunday), at `hour` (local), on
   * the cards of the column. It runs while the board is open; if the time
   * passed with the app closed, it runs once when the board opens.
   */
  z.object({
    type: z.literal('schedule'),
    every: z.enum(['day', 'week']),
    weekday: z.number().int().min(0).max(6).default(1),
    hour: z.number().int().min(0).max(23),
    columnId: z.string().min(1),
  }),
]);
export type RuleTrigger = z.infer<typeof RuleTriggerSchema>;

/** What an automation does to a card. Every action is idempotent: running it twice changes nothing more. */
export const RuleActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('addLabel'), labelId: z.string().min(1) }),
  z.object({ type: z.literal('removeLabel'), labelId: z.string().min(1) }),
  z.object({
    type: z.literal('moveTo'),
    columnId: z.string().min(1),
    place: z.enum(['top', 'bottom']).default('bottom'),
  }),
  /** Due date `days` after the day the rule runs. */
  z.object({ type: z.literal('setDue'), days: z.number().int().min(0).max(365) }),
  z.object({ type: z.literal('clearDue') }),
  z.object({ type: z.literal('setPriority'), priority: PrioritySchema.nullable() }),
  /** Checks every subtask (the card's work is complete). */
  z.object({ type: z.literal('checkAll') }),
  z.object({ type: z.literal('uncheckAll') }),
]);
export type RuleAction = z.infer<typeof RuleActionSchema>;

/** A no-code automation of a board (story 36): when `trigger`, do `actions` in order. */
export const RuleSchema = z.object({
  id: z.string().min(1),
  enabled: z.boolean().default(true),
  trigger: RuleTriggerSchema,
  actions: z.array(RuleActionSchema).min(1).max(RULE_ACTIONS_SIZE),
  /** Scheduled rules: when they last ran, so a missed time runs once, not again and again. */
  lastRunAt: z.iso.datetime().nullable().default(null),
  createdAt: z.iso.datetime(),
});
export type Rule = z.infer<typeof RuleSchema>;

/**
 * A board is stored as one aggregate document (columns + cards nested).
 * Boards are small, and this keeps moves atomic: one write, no ordering
 * fields to rebalance.
 */
/** How many sprints with dates a board remembers (story 35). */
export const SPRINTS_SIZE = 50;

/**
 * The dates of a sprint (story 35), so the dashboard draws its burndown. A
 * card's sprint is still its name (`Card.sprint`); this only adds when that
 * sprint runs. Days are YYYY-MM-DD, both included.
 */
export const SprintSchema = z
  .object({
    name: z.string().trim().min(1).max(30),
    start: z.iso.date(),
    end: z.iso.date(),
  })
  .refine((s) => s.start <= s.end, { message: 'The sprint ends before it starts' });
export type Sprint = z.infer<typeof SprintSchema>;

export const BoardSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(80),
  profile: ProfileSchema,
  mode: BoardModeSchema.default('personal'),
  skin: BoardSkinSchema.default('default'),
  /**
   * Team boards only: the editors' secret, shared through the invite link.
   * The room key and the signing key derive from it (models/collab/teamKeys),
   * so only people with a link can join and only editors can change the
   * board. Kept on this device, never inside the shared document.
   */
  shareKey: z.string().min(16).nullable().default(null),
  /**
   * Observer copy of a team board (story 43): the read-only key from a "watch"
   * link, kept only on this device. Editors leave it null (they derive it from
   * `shareKey`). See `isObserver`.
   */
  viewKey: z.string().min(16).nullable().default(null),
  /** Template the board was created from, kept for analytics / "reset to template". */
  templateId: z.string().nullable().default(null),
  labels: z.array(LabelSchema).default([]),
  /**
   * Description given to every new card on this board, e.g. the Scrum user
   * story template ("Como… Necesito… Para que…" + Gherkin criteria).
   */
  cardTemplate: z.string().max(10_000).nullable().default(null),
  /** Next card number to hand out (#1, #2…). Only grows, so numbers are never reused. */
  nextNumber: z.number().int().positive().default(1),
  /** GitHub Project this board mirrors (Zenhub-style). Null: a DuckBord-only board. */
  github: GithubLinkSchema.nullable().default(null),
  /**
   * When the board was archived. An archived board is read-only: it can only be
   * downloaded (JSON) or deleted. Null: an active board.
   */
  archivedAt: z.iso.datetime().nullable().default(null),
  /** Cards deleted lately, newest last (see TrashEntrySchema). */
  trash: z.array(TrashEntrySchema).max(TRASH_SIZE).default([]),
  /** No-code automations (story 36). Not on boards linked to GitHub. */
  rules: z.array(RuleSchema).max(RULES_SIZE).default([]),
  /** Team boards: the people who opened it (story 39), so cards can be assigned to them. */
  members: z.array(MemberSchema).max(MEMBERS_SIZE).default([]),
  /** Custom fields (story 42). Not on boards linked to GitHub: their Project has its own. */
  fields: z.array(CustomFieldSchema).max(CUSTOM_FIELDS_SIZE).default([]),
  /**
   * Sprint dates (story 35), by sprint name. Boards linked to GitHub take them
   * from the Project iterations instead.
   */
  sprints: z.array(SprintSchema).max(SPRINTS_SIZE).default([]),
  columns: z.array(ColumnSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Board = z.infer<typeof BoardSchema>;

/** Most active boards a person can have (create, import or bring from GitHub). */
export const MAX_ACTIVE_BOARDS = 9;
/** Most archived boards kept; at the limit, one must be deleted to archive another. */
export const MAX_ARCHIVED_BOARDS = 9;

/** Editable card fields (everything except identity and timestamps). */
export const CardPatchSchema = CardSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).partial();
export type CardPatch = z.infer<typeof CardPatchSchema>;
