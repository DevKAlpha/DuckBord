import { describe, expect, it } from 'vitest';
import { createCard, type Card, type Column } from '@devbord/shared';
import {
  LABEL_MAX,
  LABEL_PAD,
  cardSpan,
  layoutLane,
  timelineRange,
  timelineTicks,
} from './timeline';

const column: Column = {
  id: 'c',
  title: 'Doing',
  description: null,
  wipLimit: null,
  color: null,
  cards: [],
};
const card = (title: string, startDate: string | null, dueDate: string | null): Card => ({
  ...createCard(title),
  startDate,
  dueDate,
});
/** 7px per character, like the pixel font at 12px. */
const measure = (title: string) => title.length * 7;

describe('timeline', () => {
  it('spans a card from its start to its due date, or one day with only one of them', () => {
    expect(cardSpan(card('a', '2026-01-05', '2026-01-09'))).toEqual({
      start: '2026-01-05',
      end: '2026-01-09',
    });
    expect(cardSpan(card('a', null, '2026-01-09'))).toEqual({
      start: '2026-01-09',
      end: '2026-01-09',
    });
    expect(cardSpan(card('a', '2026-01-05', null))).toEqual({
      start: '2026-01-05',
      end: '2026-01-05',
    });
    expect(cardSpan(card('a', null, null))).toBeNull();
  });

  it('shows every bar and today, at least four weeks', () => {
    expect(timelineRange([{ start: '2026-01-10', end: '2026-03-01' }], '2026-01-20')).toEqual({
      from: '2026-01-07',
      to: '2026-03-08',
      days: 61,
    });
    expect(timelineRange([], '2026-01-20').days).toBe(28);
  });

  it('puts overlapping cards in separate rows, each bar where its dates are', () => {
    const lane = layoutLane(
      column,
      [
        card('Larga', '2026-01-01', '2026-01-10'),
        card('Solapa', '2026-01-05', '2026-01-12'),
        card('Después', '2026-01-20', '2026-01-25'),
        card('Sin fecha', null, null),
      ],
      '2026-01-01',
      40,
      measure,
    );
    expect(lane.rows).toBe(2);
    expect(lane.bars.map((b) => [b.card.title, b.row, b.left, b.width])).toEqual([
      ['Larga', 0, 0, 400],
      ['Solapa', 1, 160, 320],
      ['Después', 0, 760, 240],
    ]);
    expect(lane.bars.every((b) => b.inside)).toBe(true);
  });

  it('keeps the title of a one-day card readable beside it, and reserves its room', () => {
    const lane = layoutLane(
      column,
      [
        card('Revisar contrato', '2026-01-02', '2026-01-02'),
        card('Otra', '2026-01-04', '2026-01-06'),
      ],
      '2026-01-01',
      16,
      measure,
    );
    const [short, next] = lane.bars as [(typeof lane.bars)[0], (typeof lane.bars)[0]];
    expect(short.inside).toBe(false);
    expect(short.labelWidth).toBe(16 * 7);
    // The next bar starts under the title, so it goes down a row.
    expect(next.row).toBe(1);
    expect(short.left + short.width + LABEL_PAD + short.labelWidth).toBeGreaterThan(next.left);
  });

  it('cuts very long titles beside a bar to the widest label', () => {
    const lane = layoutLane(
      column,
      [card('x'.repeat(200), '2026-01-01', '2026-01-01')],
      '2026-01-01',
      6,
      measure,
    );
    expect(lane.bars[0]?.labelWidth).toBe(LABEL_MAX);
    expect(layoutLane(column, [], '2026-01-01', 6, measure).rows).toBe(1);
  });
});

describe('timeline ticks', () => {
  it('draws days, week starts or month starts, and names every month', () => {
    // Thu 2026-01-29 to Tue 2026-02-10.
    const days = timelineTicks('2026-01-29', 13, 'days', 1);
    expect(days.lines).toHaveLength(13);
    expect(days.months.map((m) => [m.day, m.left])).toEqual([
      ['2026-01-29', 0],
      ['2026-02-01', 120],
    ]);
    expect(timelineTicks('2026-01-29', 13, 'weeks', 1).lines.map((l) => l.day)).toEqual([
      '2026-02-02',
      '2026-02-09',
    ]);
    expect(timelineTicks('2026-01-29', 13, 'weeks', 0).lines.map((l) => l.day)).toEqual([
      '2026-02-01',
      '2026-02-08',
    ]);
    expect(timelineTicks('2026-01-29', 13, 'months', 1).lines.map((l) => l.day)).toEqual([
      '2026-02-01',
    ]);
  });
});
