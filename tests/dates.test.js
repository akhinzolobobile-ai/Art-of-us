import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths, isLeapYear, daysInMonth, durationBetween, monthsCompleted, monthlyChapters, ordinalWord,
  monthlyTitle, suggestedStatus, isValidDate, addDays, daysBetween,
} from '../public/js/dates.js';

test('leap years follow the Gregorian rules', () => {
  assert.equal(isLeapYear(2024), true);
  assert.equal(isLeapYear(2025), false);
  assert.equal(isLeapYear(1900), false);
  assert.equal(isLeapYear(2000), true);
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(daysInMonth(2026, 2), 28);
  assert.equal(isValidDate('2025-02-29'), false);
  assert.equal(isValidDate('2024-02-29'), true);
  assert.equal(isValidDate('2025-13-01'), false);
});

test('monthly dates clamp to short months and never drift', () => {
  assert.equal(addMonths('2025-01-31', 1), '2025-02-28');
  assert.equal(addMonths('2024-01-31', 1), '2024-02-29');
  assert.equal(addMonths('2025-01-31', 2), '2025-03-31'); // back to the 31st, no drift
  assert.equal(addMonths('2025-01-31', 3), '2025-04-30');
  assert.equal(addMonths('2025-08-31', 6), '2026-02-28');
  assert.equal(addMonths('2025-12-15', 1), '2026-01-15'); // year rollover
  assert.equal(addMonths('2025-05-10', 0), '2025-05-10');
});

test('a 29 February start gives 28 Feb in normal years and 29 Feb in leap years', () => {
  assert.equal(addMonths('2024-02-29', 12), '2025-02-28');
  assert.equal(addMonths('2024-02-29', 24), '2026-02-28');
  assert.equal(addMonths('2024-02-29', 48), '2028-02-29');
  assert.equal(addMonths('2024-02-29', 1), '2024-03-29');
});

test('monthly chapters run from one monthly date to the next', () => {
  const ch = monthlyChapters('2025-01-31', 4, '2025-03-15');
  assert.deepEqual(ch.map((c) => [c.monthIndex, c.title, c.startDate, c.endDate, c.status]), [
    [1, 'Our First Month', '2025-01-31', '2025-02-28', 'completed'],
    [2, 'Our Second Month', '2025-02-28', '2025-03-31', 'current'],
    [3, 'Our Third Month', '2025-03-31', '2025-04-30', 'upcoming'],
    [4, 'Our Fourth Month', '2025-04-30', '2025-05-31', 'upcoming'],
  ]);
});

test('time together in years, months and days', () => {
  assert.deepEqual(durationBetween('2024-02-29', '2025-02-28'), { years: 1, months: 0, days: 0, totalDays: 365, notStarted: false });
  assert.deepEqual(durationBetween('2025-01-31', '2025-02-28'), { years: 0, months: 1, days: 0, totalDays: 28, notStarted: false });
  assert.deepEqual(durationBetween('2025-01-31', '2025-02-27'), { years: 0, months: 0, days: 27, totalDays: 27, notStarted: false });
  assert.deepEqual(durationBetween('2023-06-15', '2026-12-09'), { years: 3, months: 5, days: 24, totalDays: 1273, notStarted: false });
  assert.equal(durationBetween('2026-12-10', '2026-12-09').notStarted, true);
  assert.equal(monthsCompleted('2025-03-31', '2025-04-30'), 1);
  assert.equal(monthsCompleted('2025-03-31', '2025-04-29'), 0);
});

test('day arithmetic across a leap day', () => {
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(daysBetween('2024-01-01', '2025-01-01'), 366);
  assert.equal(daysBetween('2025-01-01', '2026-01-01'), 365);
});

test('ordinal titles and suggested status', () => {
  assert.equal(ordinalWord(1), 'First');
  assert.equal(ordinalWord(12), 'Twelfth');
  assert.equal(ordinalWord(21), 'Twenty-First');
  assert.equal(ordinalWord(30), 'Thirtieth');
  assert.equal(monthlyTitle(3), 'Our Third Month');
  assert.equal(suggestedStatus('2025-01-01', '2025-02-01', '2025-02-01'), 'current');
  assert.equal(suggestedStatus('2025-01-01', '2025-02-01', '2025-02-02'), 'completed');
  assert.equal(suggestedStatus('2025-03-01', null, '2025-02-02'), 'upcoming');
});
