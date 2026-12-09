import { describe, expect, it } from 'vitest';
import { describeDates } from './cardMeta';

const today = new Date(2026, 11, 8); // 8 Dec 2026

describe('describeDates', () => {
  it('shows a start and a due date as a range (story 38)', () => {
    expect(describeDates({ startDate: '2026-12-08', dueDate: '2026-12-09' }, today)).toEqual({
      text: '8 dic – 9 dic',
      overdue: false,
    });
  });

  it('shows only the start, only the due date, or nothing', () => {
    expect(describeDates({ startDate: '2026-12-08', dueDate: null }, today)?.text).toBe(
      'Desde 8 dic',
    );
    expect(describeDates({ startDate: null, dueDate: '2026-12-07' }, today)).toEqual({
      text: '7 dic',
      overdue: true,
    });
    expect(describeDates({ startDate: null, dueDate: null }, today)).toBeNull();
  });
});
