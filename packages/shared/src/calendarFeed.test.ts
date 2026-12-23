import { describe, expect, it } from 'vitest';
import { addCard, createBoard, createCard } from './board-ops';
import {
  boardCalendar,
  foldLine,
  isCalendarFeed,
  reminderTrigger,
  utf8Length,
} from './calendarFeed';

const board = () => {
  let b = createBoard({
    name: 'Becas, 2027',
    profile: 'simple',
    columnTitles: ['Por hacer', 'Hecho'],
  });
  b = { ...b, labels: [{ id: 'l1', name: 'Urgente', color: 'red' }] };
  const [todo, done] = b.columns.map((c) => c.id) as [string, string];
  b = addCard(b, todo, {
    ...createCard('Enviar solicitud; beca'),
    id: 'c1',
    dueDate: '2027-01-15',
    startDate: '2027-01-12',
    reminder: 1,
    labelIds: ['l1'],
    description: 'Con carta\ny notas',
  });
  b = addCard(b, todo, { ...createCard('Sin fecha'), id: 'c2' });
  b = addCard(b, done, { ...createCard('Entrevista'), id: 'c3', dueDate: '2027-01-10' });
  return { ...b, updatedAt: '2026-12-22T10:00:00.000Z' };
};

describe('calendar feed (story 50)', () => {
  it('Gherkin: the board link lists its due dates as all-day events', () => {
    const ics = boardCalendar(board());
    expect(isCalendarFeed(ics)).toBe(true);
    expect(ics).toContain('X-WR-CALNAME:Becas\\, 2027');
    expect(ics).toContain('REFRESH-INTERVAL;VALUE=DURATION:PT15M');
    // One event per dated card; the undated one stays out.
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).not.toContain('Sin fecha');
    expect(ics).toContain(
      [
        'BEGIN:VEVENT',
        'UID:c1@devbord',
        'DTSTAMP:20261222T100000Z',
        'DTSTART;VALUE=DATE:20270112',
        'DTEND;VALUE=DATE:20270116',
        'SUMMARY:Enviar solicitud\\; beca',
        'DESCRIPTION:Por hacer\\n\\nCon carta\\ny notas',
        'TRANSP:TRANSPARENT',
        'CATEGORIES:Urgente',
        'BEGIN:VALARM',
      ].join('\r\n'),
    );
    // Done cards are marked.
    expect(ics).toContain('SUMMARY:✓ Entrevista');
  });

  it('is the same text while the board does not change', () => {
    expect(boardCalendar(board())).toBe(boardCalendar(board()));
  });

  it('rings at 09:00 the chosen days before the due day, counted from the start', () => {
    expect(reminderTrigger('2027-01-15', '2027-01-15', 0)).toBe('PT9H');
    expect(reminderTrigger('2027-01-15', '2027-01-15', 1)).toBe('-PT15H');
    expect(reminderTrigger('2027-01-15', '2027-01-15', 7)).toBe('-P6DT15H');
    // Starts on the 12th, due the 15th, one day before: the 14th at 09:00.
    expect(reminderTrigger('2027-01-12', '2027-01-15', 1)).toBe('P2DT9H');
  });

  it('folds long lines at 75 octets without splitting a character', () => {
    const line = `SUMMARY:${'ñ'.repeat(60)}`;
    const folded = foldLine(line);
    for (const part of folded.split('\r\n')) expect(utf8Length(part)).toBeLessThanOrEqual(75);
    expect(folded.replaceAll('\r\n ', '')).toBe(line);
  });
});
