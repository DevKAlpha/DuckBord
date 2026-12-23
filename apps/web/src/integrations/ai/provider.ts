/**
 * The AI assistant (story 46): what DuckBord asks of a model, whoever answers.
 *
 * Every answer is a proposal. The views show it for review and nothing
 * changes until the person accepts it; what they accept is marked as written
 * with AI (`Activity.ai`).
 *
 * Today only the local test provider exists (`localProvider.ts`: simple
 * rules, no network, no model). A Claude provider will implement the same
 * interface, either calling the API with the person's own key or through
 * `apps/api`, and is chosen in `index.ts`.
 */
import type { Board, Card, Profile } from '@devbord/shared';
import type { EditPlan } from './editParser';
import type { BoardTemplate } from '../../templates/model';
import type { Locale } from '../../i18n';

/**
 * A proposed board: a template the person reviews before creating it.
 * Cards use `column` indexes and `labels` by name, like any template.
 */
export type BoardPlan = Pick<BoardTemplate, 'name' | 'profile' | 'columns' | 'labels' | 'cards'> &
  Pick<BoardTemplate, 'wipLimits' | 'columnDescriptions'>;

/** What every request carries: the language to answer in. */
export interface AiContext {
  locale: Locale;
}

export interface AiProvider {
  /** Who answers, shown next to every proposal ("local": the test provider). */
  readonly id: 'local';
  /** Columns and stories for a goal, e.g. "sprint de una app de reservas". */
  planBoard(input: AiContext & { goal: string; profile: Profile }): Promise<BoardPlan>;
  /** A short summary of a card; null when there is nothing to summarize. */
  summarize(input: AiContext & { card: Card }): Promise<string | null>;
  /** Subtasks for a card, without the ones it already has. */
  subtasks(input: AiContext & { card: Card }): Promise<string[]>;
  /**
   * The steps for a change described in words (story 48), e.g. "agrega una
   * columna Bloqueado después de In progress", resolved against `board`.
   */
  planEdit(input: AiContext & { board: Board; request: string }): Promise<EditPlan>;
}

export type { EditPlan };
