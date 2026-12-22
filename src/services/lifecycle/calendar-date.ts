/**
 * @fileoverview Checks and moves `YYYY-MM-DD` calendar dates.
 * @module services/lifecycle/calendar-date
 */

const LAST_DAY = '9999-12-31';

/** Whether the text is a day that exists, as `2027-02-30` is not. */
export function isCalendarDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  // Some engines roll the 30th of February over to March instead of refusing it.
  return !Number.isNaN(time) && toDay(time) === text;
}

/** The day a number of days after another. */
export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  return toDay(date.setUTCDate(date.getUTCDate() + count));
}

/** Days past the year 9999 have a longer form that no longer compares as text, so they stop there. */
function toDay(time: number): string {
  const day = new Date(time).toISOString();
  return day.startsWith('+') ? LAST_DAY : day.slice(0, 10);
}
