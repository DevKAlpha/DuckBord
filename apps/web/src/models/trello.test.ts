import { describe, expect, it } from 'vitest';
import { createBoard } from '@devbord/shared';
import { parseBoardFile, serializeBoard } from './boardFile';
import { isTrelloBoard } from './trello';

const LONG = `Como usuario necesito ${'una historia muy larga '.repeat(26)}fin`;

/** A Trello board export, trimmed to the fields the importer reads (plus some it ignores). */
const sample = () => ({
  id: '5f0000000000000000000001',
  name: 'Proyect Three',
  idOrganization: 'org',
  shortLink: 'abc123',
  labels: [
    { id: 'l1', name: 'bug', color: 'red' },
    { id: 'l2', name: '', color: 'sky_dark' },
    { id: 'l3', name: 'Bug', color: 'green' },
  ],
  lists: [
    { id: 'L1', name: 'En curso', closed: false, pos: 2, softLimit: '3' },
    { id: 'L2', name: 'Backlog', closed: false, pos: 1, softLimit: null },
    { id: 'L3', name: 'Viejo', closed: true, pos: 3 },
  ],
  customFields: [
    { id: 'cf1', name: 'Story points', type: 'number' },
    {
      id: 'cf2',
      name: 'Priority',
      type: 'list',
      options: [
        { id: 'o1', value: { text: 'Alta' } },
        { id: 'o2', value: { text: 'Baja' } },
      ],
    },
    {
      id: 'cf3',
      name: 'Riesgo',
      type: 'list',
      display: { cardFront: true },
      options: [
        { id: 'r1', value: { text: 'Alto' }, color: 'red', pos: 1 },
        { id: 'r2', value: { text: 'Bajo' }, color: 'lime', pos: 2 },
      ],
    },
    { id: 'cf4', name: 'Revisado', type: 'checkbox', display: { cardFront: false } },
    { id: 'cf5', name: 'Cliente', type: 'text' },
    { id: 'cf6', name: 'Entrega', type: 'date' },
  ],
  cards: [
    {
      id: 'c1',
      name: 'Login',
      desc: 'Detalle',
      idList: 'L1',
      pos: 2,
      idShort: 12,
      closed: false,
      idLabels: ['l1', 'l2', 'l3'],
      due: '2026-12-10T12:00:00.000Z',
      dueReminder: 1440,
      start: '2026-12-01T12:00:00.000Z',
      customFieldItems: [
        { idCustomField: 'cf1', value: { number: '4' } },
        { idCustomField: 'cf2', idValue: 'o1' },
        { idCustomField: 'cf3', idValue: 'r1' },
        { idCustomField: 'cf4', value: { checked: 'true' } },
        { idCustomField: 'cf5', value: { text: 'ACME' } },
        { idCustomField: 'cf6', value: { date: '2026-12-20T12:00:00.000Z' } },
      ],
      attachments: [
        { name: 'Spec', url: 'https://docs.google.com/document/d/1' },
        { name: 'x', url: 'javascript:alert(1)' },
      ],
      idMembers: ['m1'],
    },
    { id: 'c2', name: LONG, desc: '', idList: 'L1', pos: 1, idShort: 3 },
    { id: 'c3', name: 'Archivada', idList: 'L2', pos: 1, idShort: 4, closed: true },
    { id: 'c4', name: 'En lista archivada', idList: 'L3', pos: 1, idShort: 5 },
    { id: 'c5', name: 'Sin número', idList: 'L2', pos: 2 },
  ],
  checklists: [
    {
      id: 'k2',
      idCard: 'c1',
      name: 'Frontend',
      pos: 2,
      checkItems: [{ name: 'Form', state: 'complete', pos: 1 }],
    },
    {
      id: 'k1',
      idCard: 'c1',
      name: 'Backend',
      pos: 1,
      checkItems: [
        { name: 'API', state: 'complete', pos: 2 },
        { name: 'DB', state: 'incomplete', pos: 1 },
      ],
    },
  ],
  actions: [{ type: 'commentCard', data: { text: 'no se importa' } }],
});

const importSample = () => parseBoardFile(JSON.stringify(sample()), 'simple');

describe('Trello import', () => {
  it('tells a Trello export from a DuckBord file', () => {
    expect(isTrelloBoard(sample())).toBe(true);
    const own = createBoard({ name: 'x', profile: 'simple', columnTitles: ['A'] });
    expect(isTrelloBoard(JSON.parse(serializeBoard(own)))).toBe(false);
    expect(isTrelloBoard(own)).toBe(false);
  });

  it('brings its lists, cards, labels, dates and checklists with their numbers', () => {
    const board = importSample();
    expect(board.name).toBe('Proyect Three');
    // Open lists only, in Trello's order, with the soft limit as WIP.
    expect(board.columns.map((c) => [c.title, c.wipLimit])).toEqual([
      ['Backlog', null],
      ['En curso', 3],
    ]);
    const doing = board.columns[1];
    expect(doing!.cards.map((c) => c.number)).toEqual([3, 12]);

    const login = doing!.cards[1]!;
    expect(login.title).toBe('Login');
    expect(login.description).toBe('Detalle');
    expect(login.dueDate).toBe('2026-12-10');
    // Story 38: the start and the reminder (1440 minutes = 1 day before) come along.
    expect(login.startDate).toBe('2026-12-01');
    expect(login.reminder).toBe(1);
    // Same-named labels merge; a color-only label takes its color's name.
    expect(board.labels.map((l) => [l.name, l.color])).toEqual([
      ['bug', 'red'],
      ['Azul', 'blue'],
    ]);
    expect(login.labelIds).toEqual(board.labels.map((l) => l.id));
    expect(login.checklist.map((i) => [i.text, i.done])).toEqual([
      ['Backend: DB', false],
      ['Backend: API', true],
      ['Frontend: Form', true],
    ]);
    // Only web links: a javascript: URL would run code when clicked.
    expect(login.links).toEqual([{ url: 'https://docs.google.com/document/d/1', title: 'Spec' }]);
  });

  it('maps story points and priority fields, and then the board is technical', () => {
    const board = importSample();
    expect(board.profile).toBe('technical');
    const login = board.columns[1]!.cards[1]!;
    expect(login.storyPoints).toBe(5);
    expect(login.priority).toBe('high');

    const plain = sample();
    plain.customFields = [];
    expect(parseBoardFile(JSON.stringify(plain), 'simple').profile).toBe('simple');
  });

  it('brings the other custom fields as the board fields, with their values (story 42)', () => {
    const board = importSample();
    expect(board.fields.map((f) => [f.name, f.type, f.showOnCard])).toEqual([
      ['Riesgo', 'list', true],
      ['Revisado', 'checkbox', false],
      ['Cliente', 'text', true],
      ['Entrega', 'date', true],
    ]);
    const [risk, checked, client, delivery] = board.fields;
    expect(risk!.options.map((o) => [o.name, o.color])).toEqual([
      ['Alto', 'red'],
      ['Bajo', 'green'],
    ]);
    const login = board.columns[1]!.cards[1]!;
    expect(login.fieldValues).toEqual({
      [risk!.id]: risk!.options[0]!.id,
      [checked!.id]: true,
      [client!.id]: 'ACME',
      [delivery!.id]: '2026-12-20',
    });
  });

  it('keeps a long title whole in the description', () => {
    const card = importSample().columns[1]!.cards[0]!;
    expect(LONG.length).toBeGreaterThan(500);
    expect(card.title.length).toBeLessThanOrEqual(500);
    expect(card.title.endsWith('…')).toBe(true);
    expect(card.description).toBe(LONG);
  });

  it('leaves archived cards out and numbers cards that had none', () => {
    const board = importSample();
    const titles = board.columns.flatMap((c) => c.cards.map((card) => card.title));
    expect(titles).not.toContain('Archivada');
    expect(titles).not.toContain('En lista archivada');
    expect(board.columns[0]!.cards.map((c) => [c.title, c.number])).toEqual([['Sin número', 13]]);
    expect(board.nextNumber).toBe(14);
    expect(board.mode).toBe('personal');
  });
});
