import { describe, expect, it } from 'vitest';
import { addDays, monthDays, shiftMonth, weekDays, weekStartFor } from './calendarGrid';

describe('calendarGrid', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-10', 2)).toBe('2026-12-12');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('starts weeks on Monday in Spanish and on Sunday in English and Korean', () => {
    expect(weekStartFor('es')).toBe(1);
    expect(weekStartFor('en')).toBe(0);
    expect(weekStartFor('ko')).toBe(0);
    // 10 Dec 2026 is a Thursday.
    expect(weekDays('2026-12-10', 1)).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
    ]);
    expect(weekDays('2026-12-10', 0)[0]).toBe('2026-12-06');
  });

  it('lays out six full weeks around the month', () => {
    const days = monthDays('2026-12-10', 1);
    expect(days).toHaveLength(42);
    expect(days[0]).toBe('2026-11-30'); // the Monday before 1 Dec
    expect(days).toContain('2026-12-31');
    expect(shiftMonth('2026-12-10', 1)).toBe('2027-01-01');
    expect(shiftMonth('2026-01-31', -1)).toBe('2025-12-01');
  });
});
