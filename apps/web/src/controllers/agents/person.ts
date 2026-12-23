/**
 * Questions only the person can answer: deleting or archiving a board, and
 * anything that other people will see outside of DuckBord. The answer comes
 * from a dialog no agent can reach.
 *
 * A call of an agent waits a little for it. If the person takes longer, the
 * agent is told so, and the same call later brings what they chose. A "no" is
 * kept for a while: an agent cannot tire the person out with the same question.
 */
import type { PersonQuestion } from '@devbord/shared';
import { confirm, isAsking } from '../../design';
import { t } from '../../i18n';
import { desktop } from '../../models/desktop';
import { ToolError } from './refs';

/** How long one call waits for the person, below the limit of the agents. */
export const ANSWER_MS = 45_000;
/** After a "no", the same question is not asked again for a while. */
export const QUIET_MS = 10 * 60_000;

interface Asked {
  label: string;
  outcome: Promise<string>;
  over: boolean;
  /** A call left without the outcome: it is kept for the next one. */
  owed: boolean;
}

const asked = new Map<string, Asked>();
const refused = new Map<string, number>();

/**
 * Text for a dialog: one line, without the characters that hide or reorder
 * text, so a board's name or a path cannot disguise what is being asked.
 */
export const plain = (s: string, max = 260) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .slice(0, max);

async function wait(key: string, question: Asked): Promise<string> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ANSWER_MS);
  });
  try {
    const answer = await Promise.race([question.outcome, late]);
    if (answer !== null) return answer;
    question.owed = true;
    return `The question about ${question.label} is on the person's screen. Nothing changes until they answer: tell them, and make the same call again to know what they chose.`;
  } finally {
    clearTimeout(timer!);
    if (question.over) asked.delete(key);
  }
}

/** What there is to say about `key` without asking again, or null. */
export function answerFor(key: string): Promise<string> | null {
  const question = asked.get(key);
  if (question) return wait(key, question);
  if ((refused.get(key) ?? 0) > Date.now())
    return Promise.resolve(
      'The person already said no to this. Do not ask again unless they bring it up.',
    );
  return null;
}

export interface Question {
  /** What it is about, for the agent. */
  label: string;
  question: Omit<PersonQuestion, 'cancel'>;
  onYes: () => Promise<string>;
  /** What the agent hears after a "no". */
  onNo: string;
}

/** Asks the person and does what they say. `key` tells one question from another. */
export function askPerson(key: string, { label, question, onYes, onNo }: Question) {
  const pending = answerFor(key);
  if (pending) return pending;
  if ([...asked.values()].some((q) => !q.over) || (!desktop && isAsking()))
    throw new ToolError('Another question is on the screen of the person. Try again later.');

  const { message, detail, accept } = question;
  const outcome = (async () => {
    const yes = desktop
      ? await desktop.agents.ask({ message, detail, accept, cancel: t('common.cancel') })
      : await confirm(`${message}\n\n${detail}`, {
          confirmLabel: accept,
          danger: true,
          guarded: true,
        });
    if (yes) return onYes();
    refused.set(key, Date.now() + QUIET_MS);
    return onNo;
  })();
  const entry: Asked = { label, outcome, over: false, owed: false };
  asked.set(key, entry);
  const over = () => {
    entry.over = true;
    if (entry.owed) setTimeout(() => asked.delete(key), QUIET_MS);
  };
  outcome.then(over, over);
  return wait(key, entry);
}
