/**
 * The AI assistant for the views (story 46): asks the provider in the app's
 * language and tracks each request (working, failed). Proposals are only
 * returned; the views show them for review and apply what is accepted
 * through the board controller.
 */
import { useCallback, useState } from 'react';
import type { Card, Profile } from '@devbord/shared';
import { aiProvider, boardFromPlan, type BoardPlan } from '../integrations/ai';
import { useLocale } from '../i18n';

const context = () => ({ locale: useLocale.getState().locale });

/** Who answers: "local" is the test provider, which the views announce. */
export const aiProviderId = aiProvider.id;

/** Columns and stories for a goal, to review before creating the board. */
export const proposeBoard = (goal: string, profile: Profile) =>
  aiProvider.planBoard({ ...context(), goal: goal.trim(), profile });

/** A short summary of the card; null when it has nothing to summarize. */
export const summarizeCard = (card: Card) => aiProvider.summarize({ ...context(), card });

/** New subtasks for the card. */
export const proposeSubtasks = (card: Card) => aiProvider.subtasks({ ...context(), card });

export { boardFromPlan, type BoardPlan };

/**
 * One AI request at a time for a view: `run` starts it and gives its result,
 * or undefined when it failed (then `failed` is true until the next run).
 */
export function useAiTask() {
  const [state, setState] = useState({ busy: false, failed: false });
  const run = useCallback(async <T>(job: () => Promise<T>): Promise<T | undefined> => {
    setState({ busy: true, failed: false });
    try {
      const result = await job();
      setState({ busy: false, failed: false });
      return result;
    } catch (e) {
      console.error('[devbord] AI request failed', e);
      setState({ busy: false, failed: true });
      return undefined;
    }
  }, []);
  return { ...state, run };
}
