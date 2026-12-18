import { describe, expect, it } from 'vitest';
import { daysInMonth, isLeapYear, matchesCronParts, parseCron } from '../src/core/index.js';

describe('parseCron', () => {
  it('parses standard 5-field expressions', () => {
    const res = parseCron('*/15 9-17 * * 1-5');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.format).toBe('standard-5');
    expect(res.value.minute.values).toEqual([0, 15, 30, 45]);
    expect(res.value.hour.values).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(res.value.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);
    expect(res.value.domAndDowRestricted).toBe(false);
  });

  it('parses extended 6-field expressions with seconds', () => {
    const res = parseCron('*/20 0 12 * * *');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.format).toBe('extended-6');
    expect(res.value.second.values).toEqual([0, 20, 40]);
    expect(res.value.minute.values).toEqual([0]);
    expect(res.value.hour.values).toEqual([12]);
  });

  it('expands macros', () => {
    const daily = parseCron('@daily');
    expect(daily.ok).toBe(true);
    if (daily.ok) {
      expect(daily.value.format).toBe('macro');
      expect(daily.value.normalized).toBe('0 0 * * *');
    }
    const hourly = parseCron('@hourly');
    expect(hourly.ok).toBe(true);
    if (hourly.ok) {
      expect(hourly.value.normalized).toBe('0 * * * *');
    }
  });

  it('supports month and day-of-week names and normalizes 7 -> 0', () => {
    const res = parseCron('0 9 * JAN,JUN MON-FRI');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.month.values).toEqual([1, 6]);
    expect(res.value.dayOfWeek.values).toEqual([1, 2, 3, 4, 5]);

    const sun = parseCron('0 0 * * 7');
    expect(sun.ok).toBe(true);
    if (sun.ok) {
      expect(sun.value.dayOfWeek.values).toEqual([0]);
    }
  });

  it('supports wrap-around ranges like FRI-MON', () => {
    const res = parseCron('0 8 * * FRI-MON');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.dayOfWeek.values).toEqual([0, 1, 5, 6]);
  });

  it('supports Quartz special tokens L, LW, L-n, nW, nL, n#m', () => {
    const lw = parseCron('0 18 LW * *');
    expect(lw.ok).toBe(true);
    if (lw.ok) {
      expect(lw.value.dayOfMonth.specials).toEqual([{ kind: 'lastWeekdayOfMonth' }]);
      // Jan 2026 ends on Saturday Jan 31 -> last weekday is Friday Jan 30
      expect(
        matchesCronParts(lw.value, {
          year: 2026,
          month: 1,
          day: 30,
          hour: 18,
          minute: 0,
          second: 0,
          dayOfWeek: 5,
        }),
      ).toBe(true);
      expect(
        matchesCronParts(lw.value, {
          year: 2026,
          month: 1,
          day: 31,
          hour: 18,
          minute: 0,
          second: 0,
          dayOfWeek: 6,
        }),
      ).toBe(false);
    }

    const nth = parseCron('0 10 * * TUE#2');
    expect(nth.ok).toBe(true);
    if (nth.ok) {
      // June 2026: 1st is Mon, 2nd is Tue (#1), 9th is Tue (#2)
      expect(
        matchesCronParts(nth.value, {
          year: 2026,
          month: 6,
          day: 9,
          hour: 10,
          minute: 0,
          second: 0,
          dayOfWeek: 2,
        }),
      ).toBe(true);
    }
  });

  it('warns on DOM + DOW OR semantics and top-of-hour anchoring', () => {
    const res = parseCron('0 9 15 * FRI');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.domAndDowRestricted).toBe(true);
    expect(res.value.warnings.some((w) => w.includes('OR logic'))).toBe(true);
    expect(res.value.warnings.some((w) => w.includes(':00'))).toBe(true);
  });

  it('rejects malformed expressions', () => {
    expect(parseCron('').ok).toBe(false);
    expect(parseCron('@bogus').ok).toBe(false);
    expect(parseCron('0 0 * *').ok).toBe(false);
    expect(parseCron('60 * * * *').ok).toBe(false);
    expect(parseCron('0 25 * * *').ok).toBe(false);
    expect(parseCron('0 0 0 * *').ok).toBe(false);
    expect(parseCron('*/0 * * * *').ok).toBe(false);
    expect(parseCron('abc * * * *').ok).toBe(false);
  });

  it('computes leap years and days in month accurately', () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(isLeapYear(1900)).toBe(false);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
  });
});
