/**
 * @fileoverview Tests for checking and moving calendar dates.
 * @module tests/services/lifecycle/calendar-date.test
 */

import { describe, expect, it } from 'vitest';
import { addDays, isCalendarDate } from '@/services/lifecycle/calendar-date.js';

describe('isCalendarDate', () => {
  it.each(['2026-12-22', '2027-01-31', '2027-02-28', '2028-02-29', '2000-02-29', '9999-12-31'])(
    'accepts %s',
    (text) => {
      expect(isCalendarDate(text)).toBe(true);
    },
  );

  it.each([
    ['the 29th of February outside a leap year', '2027-02-29'],
    ['the 29th of February in a century that is no leap year', '2100-02-29'],
    ['the 30th of February', '2028-02-30'],
    ['the 31st of a short month', '2027-04-31'],
    ['the 32nd', '2027-01-32'],
    ['a day zero', '2027-01-00'],
    ['a month zero', '2027-00-10'],
    ['a 13th month', '2027-13-01'],
    ['a date without padding', '2027-1-1'],
    ['a date without hyphens', '20270101'],
    ['another order', '01-02-2027'],
    ['a two-digit year', '27-01-01'],
    ['a five-digit year', '12027-01-01'],
    ['a time after the date', '2027-01-01T00:00:00Z'],
    ['space around it', ' 2027-01-01 '],
    ['a line break after it', '2027-01-01\n'],
    ['digits of another script', '٢٠٢٧-01-01'],
    ['a word', 'today'],
    ['nothing', ''],
  ])('refuses %s', (_, text) => {
    expect(isCalendarDate(text)).toBe(false);
  });
});

describe('addDays', () => {
  it.each([
    ['ninety days across a year', '2026-12-22', 90, '2027-03-22'],
    ['over the end of February', '2027-02-28', 1, '2027-03-01'],
    ['onto a leap day', '2028-02-28', 1, '2028-02-29'],
    ['over a leap day', '2028-02-28', 2, '2028-03-01'],
    ['into the next year', '2026-12-31', 1, '2027-01-01'],
    ['over a clock change', '2027-03-13', 2, '2027-03-15'],
    ['nowhere', '2026-12-22', 0, '2026-12-22'],
    ['back', '2027-01-01', -1, '2026-12-31'],
  ])('moves %s', (_, day, count, expected) => {
    expect(addDays(day, count)).toBe(expected);
  });

  it('stops at the last day that still compares as text', () => {
    expect(addDays('9999-12-31', 1)).toBe('9999-12-31');
    expect(addDays('9999-12-01', 90)).toBe('9999-12-31');
  });
});
