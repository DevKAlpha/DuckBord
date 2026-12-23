/**
 * The AI provider in use (story 46). Only the local test provider exists
 * today; a Claude provider (the person's own key, or `apps/api`) will be
 * chosen here, as `models/collab/index.ts` chooses the collaboration
 * transport.
 */
import { localProvider } from './localProvider';
import type { AiProvider } from './provider';

export const aiProvider: AiProvider = localProvider;

export { boardFromPlan } from './plan';
export type { AiProvider, BoardPlan, EditPlan } from './provider';
