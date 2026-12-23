/**
 * What is around the boards: the inbox, templates, settings, the window
 * itself, and the services the person connected (GitHub, Google, Microsoft,
 * Slack). Whatever other people will see is asked to the person first, with
 * the exact text. Tokens and channel addresses never reach an agent.
 */
import { z } from 'zod';
import { GITHUB_API, githubSession } from '../../integrations/github/client';
import { runTool, type ConnectionId } from '../../integrations/connections';
import { readSlack } from '../../integrations/slack';
import { LOCALES, t, useLocale } from '../../i18n';
import { desktop } from '../../models/desktop';
import { activeBoards, useBoardController } from '../boardController';
import { useColorblind } from '../colorblindController';
import { useConnections } from '../connectionsController';
import { githubSent, useGithub } from '../githubController';
import { useInbox } from '../inboxController';
import { useMotion } from '../motionController';
import { useTemplates } from '../templatesController';
import { useThemeController } from '../themeController';
import { plain, type Question } from './person';
import { boardOf, cardOf, columnOf, pick, ToolError, whyReadOnly } from './refs';
import { quote } from './text';
import { board, cardRef, CHANGES_MAX, each, listed, need, settle, tool } from './tool';
import { actingAs } from '../boardController';

const day = z.iso.date();

const InboxChange = z.strictObject({
  do: z
    .enum(['add', 'remove', 'to_board'])
    .describe('add: text. remove: idea. to_board: idea, board, to (column).'),
  text: z.string().trim().min(1).max(256).optional(),
  idea: z.string().max(100).optional().describe('Id shown by inbox_read.'),
  board,
  to: z.string().max(100).optional(),
});

const ServiceUse = z.strictObject({
  do: z
    .enum([
      'github_projects',
      'github_open',
      'github_refresh',
      'github_assign',
      'github_epic',
      'calendar_event',
      'slack_message',
    ])
    .describe(
      'github_projects: lists the Projects. github_open: project, makes its board. github_refresh: board. github_assign: board, card, people (GitHub names). github_epic: board, card, epic (a card, or null). calendar_event: in, title, date, and start, remind_at, details. slack_message: board, text.',
    ),
  board,
  project: z.string().max(200).optional().describe('Title or id of the GitHub Project.'),
  card: cardRef.optional(),
  epic: cardRef.nullable().optional(),
  people: z.array(z.string().max(60)).max(10).optional(),
  in: z.enum(['google', 'microsoft']).optional(),
  title: z.string().trim().min(1).max(200).optional(),
  date: day.optional(),
  start: day.optional(),
  remind_at: z.iso.datetime({ offset: true, local: true }).optional(),
  details: z.string().max(2_000).optional(),
  text: z.string().trim().min(1).max(2_000).optional(),
});
type ServiceUse = z.infer<typeof ServiceUse>;

/** The question before something leaves DuckBord. */
export const beforePublishing = (
  agent: string,
  where: string,
  what: string,
  onYes: () => Promise<string>,
): Question => ({
  label: `what goes to ${where}`,
  question: {
    message: t('agents.askPublish', { agent: plain(agent, 30), where: plain(where, 60) }),
    detail: t('agents.askPublishDetail', {
      what: what
        .split('\n')
        .slice(0, 25)
        .map((line) => plain(line, 200))
        .join('\n'),
    }),
    accept: t('agents.publish'),
  },
  onYes,
  onNo: `The person said no: nothing went to ${where}.`,
});

function githubReady() {
  if (!GITHUB_API) throw new ToolError('This DuckBord was built without the link with GitHub.');
  if (!githubSession())
    throw new ToolError('The person is not signed in to GitHub in DuckBord. Only they can do it.');
}

/** Waits until GitHub has what was sent, and says what it refused. */
export async function sentToGithub(boardId: string, done: string): Promise<string> {
  const refused = await githubSent(boardId);
  if (refused) throw new ToolError(`GitHub did not accept everything: ${refused}`);
  return done;
}

async function useService(a: ServiceUse, agent: string) {
  switch (a.do) {
    case 'github_projects': {
      githubReady();
      const { projects } = await useGithub.getState().listProjects();
      return quote(
        projects.map((p) => `${p.title} · ${p.owner} #${p.number} · id ${p.id}`).join('\n') ||
          'No Projects.',
      );
    }
    case 'github_open': {
      githubReady();
      const { projects } = await useGithub.getState().listProjects();
      const project = pick(projects, need(a, 'project'), (p) => p.title, 'GitHub Project');
      const id = await useGithub.getState().openProject(project.id);
      const made = boardOf(id);
      await settle([made]);
      return `"${made.name}" (id ${made.id}) mirrors the Project ${project.title}.`;
    }
    case 'github_refresh': {
      githubReady();
      const b = boardOf(a.board);
      if (!b.github) throw new ToolError(`"${b.name}" is not linked to GitHub.`);
      await useGithub.getState().refresh(b.id);
      return `"${b.name}" is up to date with GitHub.`;
    }
    case 'github_assign':
    case 'github_epic': {
      githubReady();
      const b = boardOf(a.board);
      if (!b.github) throw new ToolError(`"${b.name}" is not linked to GitHub.`);
      const { card } = cardOf(b, need(a, 'card'));
      const name = `#${card.number ?? card.id} ${card.title}`;
      if (a.do === 'github_assign') {
        const people = need(a, 'people');
        return beforePublishing(agent, 'GitHub', `${name}\n→ ${people.join(', ') || '—'}`, () => {
          useGithub.getState().setAssignees(b.id, card.id, people);
          return sentToGithub(b.id, `Assigned ${name} to ${people.join(', ') || 'nobody'}.`);
        });
      }
      if (a.epic === undefined) throw new ToolError('"github_epic" needs "epic" (or null).');
      const epic = a.epic === null ? null : cardOf(b, a.epic).card;
      return beforePublishing(agent, 'GitHub', `${name}\n→ ${epic?.title ?? '—'}`, () => {
        useGithub.getState().setEpic(b.id, card.id, epic?.id ?? null);
        return sentToGithub(b.id, `${name} ${epic ? `is part of ${epic.title}` : 'has no epic'}.`);
      });
    }
    case 'calendar_event': {
      const where = need(a, 'in');
      useConnections.getState().refresh();
      const name = where === 'google' ? 'Google Calendar' : 'Outlook';
      if (!useConnections.getState().signedIn[where])
        throw new ToolError(
          `The person is not signed in to ${name} in DuckBord${desktop ? ' (it is only possible on the web)' : ''}.`,
        );
      const event = {
        title: need(a, 'title'),
        date: need(a, 'date'),
        ...(a.start && { start: a.start }),
        ...(a.remind_at && { remindAt: a.remind_at }),
        ...(a.details && { details: a.details }),
      };
      const what = `${event.title}\n${a.start ? `${a.start} → ` : ''}${event.date}\n${a.details ?? ''}`;
      return beforePublishing(agent, name, what, async () => {
        const link = await runTool(where as ConnectionId, 'create_calendar_event', event);
        return `Added to ${name}. ${link}`;
      });
    }
    case 'slack_message': {
      const b = boardOf(a.board);
      if (!readSlack(b.id))
        throw new ToolError(`"${b.name}" has no Slack channel. The person adds it in DuckBord.`);
      const text = need(a, 'text');
      return beforePublishing(agent, 'Slack', `${b.name}\n${text}`, async () => {
        await runTool('slack', 'post_message', { boardId: b.id, text });
        return 'Sent. Slack does not say whether it arrived.';
      });
    }
  }
}

export const SERVICE_TOOLS = [
  tool({
    name: 'inbox_read',
    title: 'Read the inbox',
    description: 'Loose ideas the person jotted down, not on any board yet.',
    input: z.strictObject({}),
    reads: true,
    run: () => {
      const { ideas } = useInbox.getState();
      if (!ideas.length) return 'The inbox is empty.';
      return quote(ideas.map((i) => `[${i.id}] ${i.createdAt.slice(0, 10)} ${i.text}`).join('\n'));
    },
  }),
  tool({
    name: 'inbox_edit',
    title: 'Change the inbox',
    description: 'Adds ideas, takes them out, or turns them into cards of a board.',
    input: z.strictObject({ changes: z.array(InboxChange).min(1).max(CHANGES_MAX) }),
    run: async ({ changes }, agent) => {
      const inbox = useInbox.getState();
      const idea = (c: z.infer<typeof InboxChange>) => {
        const found = inbox.ideas.find((i) => i.id === need(c, 'idea'));
        if (!found) throw new ToolError(`No idea ${c.idea} in the inbox.`);
        return found;
      };
      // Checked first, so nothing is half done.
      const steps: { line: string; run: () => void; board?: string }[] = [];
      each(changes, (c) => {
        if (c.do === 'add') {
          const text = need(c, 'text');
          steps.push({ line: `added "${text}"`, run: () => void inbox.add(text) });
        } else if (c.do === 'remove') {
          const { id, text } = idea(c);
          steps.push({ line: `took out "${text}"`, run: () => inbox.remove(id) });
        } else {
          const { id, text } = idea(c);
          const b = boardOf(c.board);
          const locked =
            whyReadOnly(b) ?? (b.github ? 'it writes on GitHub: use cards_edit' : null);
          if (locked) throw new ToolError(`"${b.name}" cannot take it: ${locked}.`);
          const column = columnOf(b, need(c, 'to'));
          steps.push({
            line: `"${text}" is a card in ${b.name} / ${column.title}`,
            run: () => inbox.send(id, b.id, column.id),
            board: b.id,
          });
        }
        return '';
      });
      actingAs(agent, () => steps.forEach((s) => s.run()));
      const touched = new Set(steps.flatMap((s) => s.board ?? []));
      await settle(useBoardController.getState().boards.filter((b) => touched.has(b.id)));
      return `Done:\n${listed(steps.map((s) => s.line))}`;
    },
  }),
  tool({
    name: 'templates_list',
    title: 'List templates',
    description: 'The templates a board can start from, the ones of the person included.',
    input: z.strictObject({}),
    reads: true,
    run: () => {
      const line = (own: boolean) => (x: (typeof builtIn)[number]) =>
        `${x.name} · id ${x.id}${own ? ' · saved by the person' : ''} · ${x.profile} · ${x.columns.join(' > ')}`;
      const builtIn = useLocale.getState().templates;
      const own = useTemplates.getState().templates;
      return quote([...builtIn.map(line(false)), ...own.map(line(true))].join('\n'));
    },
  }),
  tool({
    name: 'template_save',
    title: 'Save a template',
    description: 'Saves the columns, fields, labels and automations of a board as a new template.',
    input: z.strictObject({
      board,
      name: z.string().trim().min(1).max(60),
      description: z.string().trim().max(200).optional(),
    }),
    run: (a) => {
      try {
        const saved = useTemplates
          .getState()
          .save(boardOf(a.board), { name: a.name, description: a.description ?? '' });
        return `Saved the template "${saved.name}" (id ${saved.id}).`;
      } catch (e) {
        if (e instanceof ToolError) throw e;
        // Its message is written to be shown as is.
        throw new ToolError(e instanceof Error ? e.message : String(e));
      }
    },
  }),
  tool({
    name: 'app_open',
    title: 'Show DuckBord',
    description:
      'Brings DuckBord to the front of the screen of the person, at a board if you say which. Only when they ask to see it.',
    input: z.strictObject({ board }),
    run: (a) => {
      const b = a.board === undefined ? null : boardOf(a.board);
      location.hash = b ? `#/b/${b.id}` : '#/';
      if (desktop) desktop.agents.show();
      else window.focus();
      return b ? `"${b.name}" is on the screen.` : 'DuckBord is on the screen.';
    },
  }),
  tool({
    name: 'app_settings',
    title: 'Settings of DuckBord',
    description: 'Reads the settings of the app, and changes the ones you give.',
    input: z.strictObject({
      language: z.enum(LOCALES).optional(),
      theme: z.enum(['light', 'dark']).optional(),
      colorblind: z.boolean().optional().describe('Patterns besides colors.'),
      less_motion: z.boolean().optional(),
    }),
    run: async (a) => {
      if (a.language) await useLocale.getState().setLocale(a.language);
      const theme = useThemeController.getState();
      if (a.theme && a.theme !== theme.mode) theme.toggleMode();
      const colorblind = useColorblind.getState();
      if (a.colorblind !== undefined && a.colorblind !== colorblind.on) colorblind.toggle();
      const motion = useMotion.getState();
      if (a.less_motion !== undefined && a.less_motion !== motion.lite) motion.toggle();
      return `Language ${useLocale.getState().locale}, theme ${useThemeController.getState().mode}, colorblind ${useColorblind.getState().on}, less motion ${useMotion.getState().lite}.`;
    },
  }),
  tool({
    name: 'services_read',
    title: 'Connected services',
    description:
      'Which services the person connected to DuckBord: GitHub, Google, Microsoft, Slack.',
    input: z.strictObject({}),
    reads: true,
    run: async () => {
      await useGithub.getState().init();
      useConnections.getState().refresh();
      const { configured, user } = useGithub.getState();
      const { signedIn } = useConnections.getState();
      const boards = activeBoards(useBoardController.getState().boards);
      const slack = boards.filter((b) => readSlack(b.id)).map((b) => b.name);
      const linked = boards.filter((b) => b.github).map((b) => b.name);
      const calendar = (on: boolean) =>
        on ? 'signed in' : desktop ? 'only on the web' : 'not signed in';
      return quote(
        [
          `GitHub: ${user ? `signed in as ${user.login}` : configured ? 'not signed in' : 'not in this build'}. Linked boards: ${linked.join(', ') || 'none'}.`,
          `Google Calendar: ${calendar(signedIn.google)}.`,
          `Outlook: ${calendar(signedIn.microsoft)}.`,
          `Slack: ${slack.length ? `boards with a channel: ${slack.join(', ')}` : 'no board has a channel'}.`,
        ].join('\n'),
      );
    },
  }),
  tool({
    name: 'services_use',
    title: 'Use a connected service',
    description:
      'GitHub Projects, calendar events and Slack messages. The person sees and accepts everything that others will see, so tell them to look at DuckBord. Signing in is only for them.',
    input: ServiceUse,
    destroys: true,
    world: true,
    run: useService,
  }),
];
