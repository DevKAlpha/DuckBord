/**
 * The local test provider (story 46): proposals from simple rules, without
 * a model or the network. It lets people try the review, accept and undo
 * flows today; the views say so next to every proposal.
 *
 * Its words come from the i18n catalog (`ai.mock.*`), so it answers in the
 * language the app is in.
 */
import { CHECKLIST_SIZE, type Card } from '@devbord/shared';
import { t } from '../../i18n';
import type { AiProvider, BoardPlan } from './provider';
import { parseEdits } from './editParser';

const MAX_SUBTASKS = 8;
const SUMMARY_CHARS = 220;

/** Lowercase, without accents or extra spaces: for comparing what people type. */
export const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Markdown down to plain words: no fences, headings, bullets, bold or code marks. */
const plain = (markdown: string) =>
  markdown
    .split('\n')
    .filter((line) => !line.trim().startsWith('```'))
    .map((line) =>
      line
        .replace(/^\s*#{1,6}\s*/, '')
        .replace(/^\s*([-*•]|\d+[.)])\s+/, '')
        .replace(/\*\*(.+?)\*\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .trim(),
    )
    .filter(Boolean);

/**
 * What a goal is about, without the words that only frame it: "sprint de una
 * app de reservas" → "una app de reservas".
 */
export function subjectOf(goal: string): string {
  const subject = goal
    .trim()
    .replace(/[.!?。]+$/, '')
    .replace(/^(un |una |a |an )?(sprint|스프린트)\s*(de |para |for |of )?/i, '')
    .replace(/\s*(스프린트|sprint)$/i, '')
    .trim();
  return subject || goal.trim();
}

/** The board for a goal: Scrum-like columns and user stories, or a plain list. */
function planBoard(goal: string, profile: BoardPlan['profile']): BoardPlan {
  const subject = subjectOf(goal);
  const name = goal.trim().charAt(0).toUpperCase() + goal.trim().slice(1);
  if (profile === 'technical') {
    const points = [2, 3, 3, 5, 3, 2] as const;
    return {
      name: name.slice(0, 80),
      profile,
      columns: [
        t('ai.mock.col.backlog'),
        t('ai.mock.col.todo'),
        t('ai.mock.col.doing'),
        t('ai.mock.col.review'),
        t('ai.mock.col.done'),
      ],
      wipLimits: [null, null, 3, 2, null],
      labels: [],
      cards: ([1, 2, 3, 4, 5, 6] as const).map((n, i) => ({
        // The scope comes first, ready to start; the stories wait in the backlog.
        column: i === 0 ? 1 : 0,
        title: t(`ai.mock.t${n}`, { goal: subject }),
        patch: {
          description: t(`ai.mock.d${n}`, { goal: subject }),
          type: n === 1 || n === 6 ? 'task' : 'feature',
          storyPoints: points[i],
        },
      })),
    };
  }
  return {
    name: name.slice(0, 80),
    profile,
    columns: [t('ai.mock.col.todo'), t('ai.mock.col.doing'), t('ai.mock.col.done')],
    labels: [],
    cards: ([1, 2, 3, 4, 5] as const).map((n) => ({
      column: 0,
      title: t(`ai.mock.s${n}`, { goal: subject }),
    })),
  };
}

/** The first sentences of the description, up to about SUMMARY_CHARS. */
export function summarize(card: Pick<Card, 'description'>): string | null {
  const sentences = plain(card.description)
    .join(' ')
    .split(/(?<=[.!?。])\s+/)
    .filter(Boolean);
  let summary = '';
  for (const sentence of sentences) {
    if (summary && summary.length + sentence.length > SUMMARY_CHARS) break;
    summary = summary ? `${summary} ${sentence}` : sentence;
  }
  if (!summary) return null;
  return summary.length > SUMMARY_CHARS ? `${summary.slice(0, SUMMARY_CHARS - 1)}…` : summary;
}

/** Gherkin steps, in the languages DuckBord speaks. */
const STEP = /^(dado|cuando|entonces|y|pero|given|when|then|and|but|만약|조건|그러면|그리고)\b/i;

/**
 * Subtasks from the description: its bullet points, else its Gherkin steps
 * ("Comprobar: …"), else four generic steps. Never one the card already has.
 */
export function subtasks(card: Pick<Card, 'description' | 'checklist'>): string[] {
  const lines = card.description.split('\n').map((line) => line.trim());
  const bullets = lines
    .map((line) => /^([-*•]|\d+[.)])\s+(.+)/.exec(line)?.[2])
    .filter((text): text is string => Boolean(text))
    .map((text) => plain(text).join(' '));
  const steps = lines
    .filter((line) => STEP.test(normalize(line)))
    .map((line) => t('ai.mock.check', { step: line }));
  const proposed = bullets.length
    ? bullets
    : steps.length
      ? steps
      : [t('ai.mock.sub1'), t('ai.mock.sub2'), t('ai.mock.sub3'), t('ai.mock.sub4')];
  const have = new Set(card.checklist.map((item) => normalize(item.text)));
  const room = Math.max(0, CHECKLIST_SIZE - card.checklist.length);
  return [...new Set(proposed.map((text) => text.slice(0, 300)))]
    .filter((text) => text && !have.has(normalize(text)))
    .slice(0, Math.min(MAX_SUBTASKS, room));
}

export const localProvider: AiProvider = {
  id: 'local',
  planBoard: async ({ goal, profile }) => planBoard(goal, profile),
  summarize: async ({ card }) => summarize(card),
  subtasks: async ({ card }) => subtasks(card),
  planEdit: async ({ board, request }) => parseEdits(board, request),
};
