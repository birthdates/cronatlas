import type {
  CronFieldName,
  ParsedCron,
  ParsedCronField,
  ParseResult,
  SpecialToken,
} from './types.js';

const MONTH_NAMES: Record<string, number> = {
  JAN: 1,
  FEB: 2,
  MAR: 3,
  APR: 4,
  MAY: 5,
  JUN: 6,
  JUL: 7,
  AUG: 8,
  SEP: 9,
  OCT: 10,
  NOV: 11,
  DEC: 12,
};

const DOW_NAMES: Record<string, number> = {
  SUN: 0,
  MON: 1,
  TUE: 2,
  WED: 3,
  THU: 4,
  FRI: 5,
  SAT: 6,
};

export const CRON_MACROS: Record<string, string> = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

interface FieldSpec {
  name: CronFieldName;
  min: number;
  max: number;
  names?: Record<string, number>;
  normalize7To0?: boolean;
}

const FIELD_SPECS: Record<CronFieldName, FieldSpec> = {
  second: { name: 'second', min: 0, max: 59 },
  minute: { name: 'minute', min: 0, max: 59 },
  hour: { name: 'hour', min: 0, max: 23 },
  dayOfMonth: { name: 'dayOfMonth', min: 1, max: 31 },
  month: { name: 'month', min: 1, max: 12, names: MONTH_NAMES },
  dayOfWeek: { name: 'dayOfWeek', min: 0, max: 6, names: DOW_NAMES, normalize7To0: true },
};

function parseValue(token: string, spec: FieldSpec): number {
  const upper = token.toUpperCase();
  if (spec.names && upper in spec.names) {
    return spec.names[upper]!;
  }
  if (!/^\d+$/.test(upper)) {
    throw new Error(`Invalid token "${token}" in ${spec.name} field`);
  }
  let num = Number.parseInt(upper, 10);
  if (spec.normalize7To0 && num === 7) {
    num = 0;
  }
  if (num < spec.min || num > spec.max) {
    throw new Error(
      `Value ${num} out of range [${spec.min}-${spec.max}] in ${spec.name} field`,
    );
  }
  return num;
}

function parseField(rawInput: string, spec: FieldSpec): ParsedCronField {
  const raw = rawInput.trim();
  if (!raw) {
    throw new Error(`Empty ${spec.name} field`);
  }

  const valuesSet = new Set<number>();
  const specials: SpecialToken[] = [];
  const notes: string[] = [];

  let effectiveRaw = raw;
  if (effectiveRaw === '?' && (spec.name === 'dayOfMonth' || spec.name === 'dayOfWeek')) {
    effectiveRaw = '*';
    notes.push('Uses "?" unspecified wildcard');
  }

  const wildcard = effectiveRaw === '*';
  const parts = effectiveRaw.split(',');

  for (const part of parts) {
    if (!part) {
      throw new Error(`Empty list item in ${spec.name} field "${raw}"`);
    }
    const upper = part.toUpperCase();

    // Special day-of-month tokens: L, LW, L-n, nW
    if (spec.name === 'dayOfMonth') {
      if (upper === 'L') {
        specials.push({ kind: 'lastDayOfMonth' });
        notes.push('Matches last day of month');
        continue;
      }
      if (upper === 'LW') {
        specials.push({ kind: 'lastWeekdayOfMonth' });
        notes.push('Matches last weekday of month');
        continue;
      }
      const lOffsetMatch = /^L-(\d+)$/.exec(upper);
      if (lOffsetMatch) {
        const offset = Number.parseInt(lOffsetMatch[1]!, 10);
        if (offset < 1 || offset > 30) {
          throw new Error(`Invalid L-${offset} offset in dayOfMonth field`);
        }
        specials.push({ kind: 'lastDayOfMonthOffset', offset });
        notes.push(`Matches ${offset} day(s) before month end`);
        continue;
      }
      const weekdayMatch = /^(\d+)W$/.exec(upper);
      if (weekdayMatch) {
        const day = Number.parseInt(weekdayMatch[1]!, 10);
        if (day < 1 || day > 31) {
          throw new Error(`Invalid weekday target "${part}" in dayOfMonth field`);
        }
        specials.push({ kind: 'nearestWeekday', day });
        notes.push(`Matches nearest weekday to day ${day}`);
        continue;
      }
    }

    // Special day-of-week tokens: nL, n#m
    if (spec.name === 'dayOfWeek') {
      const lastDowMatch = /^([0-7A-Z]+)L$/.exec(upper);
      if (lastDowMatch) {
        const dow = parseValue(lastDowMatch[1]!, spec);
        specials.push({ kind: 'lastDayOfWeek', dayOfWeek: dow });
        notes.push(`Matches last occurrence of weekday ${dow} in month`);
        continue;
      }
      const nthMatch = /^([0-7A-Z]+)#([1-5])$/.exec(upper);
      if (nthMatch) {
        const dow = parseValue(nthMatch[1]!, spec);
        const nth = Number.parseInt(nthMatch[2]!, 10);
        specials.push({ kind: 'nthDayOfWeek', dayOfWeek: dow, nth });
        notes.push(`Matches #${nth} occurrence of weekday ${dow} in month`);
        continue;
      }
    }

    const stepSplit = part.split('/');
    if (stepSplit.length > 2) {
      throw new Error(`Invalid step syntax "${part}" in ${spec.name} field`);
    }

    const rangePart = stepSplit[0]!;
    const stepStr = stepSplit[1];
    let step = 1;
    if (stepStr !== undefined) {
      if (!/^\d+$/.test(stepStr)) {
        throw new Error(`Invalid step "${stepStr}" in ${spec.name} field`);
      }
      step = Number.parseInt(stepStr, 10);
      if (step <= 0 || step > spec.max - spec.min + 1) {
        throw new Error(
          `Step ${step} out of range [1-${spec.max - spec.min + 1}] in ${spec.name} field`,
        );
      }
    }

    let start: number;
    let end: number;

    if (rangePart === '*' || rangePart === '?') {
      start = spec.min;
      end = spec.max;
    } else if (rangePart.includes('-')) {
      const bounds = rangePart.split('-');
      if (bounds.length !== 2 || !bounds[0] || !bounds[1]) {
        throw new Error(`Invalid range "${rangePart}" in ${spec.name} field`);
      }
      start = parseValue(bounds[0], spec);
      end = parseValue(bounds[1], spec);
      if (start > end) {
        // Wrap-around ranges like FRI-MON or 22-4 are supported.
        for (let v = start; v <= spec.max; v += step) {
          valuesSet.add(v);
        }
        const offset = (spec.max - start + 1) % step;
        const wrapStart = spec.min + (offset === 0 ? 0 : step - offset);
        for (let v = wrapStart; v <= end; v += step) {
          valuesSet.add(v);
        }
        notes.push(`Wrap-around range ${bounds[0]}-${bounds[1]}`);
        continue;
      }
    } else {
      start = parseValue(rangePart, spec);
      end = stepStr !== undefined ? spec.max : start;
    }

    for (let v = start; v <= end; v += step) {
      valuesSet.add(v);
    }
  }

  const values = Array.from(valuesSet).sort((a, b) => a - b);
  if (values.length === 0 && specials.length === 0) {
    throw new Error(`No values matched in ${spec.name} field "${raw}"`);
  }

  return {
    name: spec.name,
    raw,
    min: spec.min,
    max: spec.max,
    values,
    wildcard: wildcard && specials.length === 0,
    specials,
    notes,
  };
}

/**
 * Parse a 5-field standard cron expression, a 6-field extended expression (with seconds),
 * or an @macro (@hourly, @daily, @weekly, @monthly, @yearly, @annually, @midnight).
 */
export function parseCron(input: string): ParseResult {
  const raw = input.trim();
  if (!raw) {
    return {
      ok: false,
      error: { code: 'EMPTY', message: 'Cron expression cannot be empty.' },
    };
  }

  let format: ParsedCron['format'] = 'standard-5';
  let macro: string | undefined;
  let normalized = raw.replace(/\s+/g, ' ');

  if (raw.startsWith('@')) {
    const key = raw.toLowerCase();
    const expanded = CRON_MACROS[key];
    if (!expanded) {
      return {
        ok: false,
        error: {
          code: 'UNKNOWN_MACRO',
          message: `Unknown macro "${raw}". Supported: ${Object.keys(CRON_MACROS).join(', ')}`,
        },
      };
    }
    format = 'macro';
    macro = key;
    normalized = expanded;
  }

  const fields = normalized.split(' ');
  if (fields.length !== 5 && fields.length !== 6) {
    return {
      ok: false,
      error: {
        code: 'FIELD_COUNT',
        message: `Expected 5 fields (min hour dom mon dow) or 6 fields (sec min hour dom mon dow), got ${fields.length}.`,
      },
    };
  }

  if (fields.length === 6) {
    format = 'extended-6';
  }

  const warnings: string[] = [];

  try {
    const hasSeconds = fields.length === 6;
    const second = hasSeconds
      ? parseField(fields[0]!, FIELD_SPECS.second)
      : {
          name: 'second' as const,
          raw: '0',
          min: 0,
          max: 59,
          values: [0],
          wildcard: false,
          specials: [],
          notes: [],
        };
    const offset = hasSeconds ? 1 : 0;
    const minute = parseField(fields[offset]!, FIELD_SPECS.minute);
    const hour = parseField(fields[offset + 1]!, FIELD_SPECS.hour);
    const dayOfMonth = parseField(fields[offset + 2]!, FIELD_SPECS.dayOfMonth);
    const month = parseField(fields[offset + 3]!, FIELD_SPECS.month);
    const dayOfWeek = parseField(fields[offset + 4]!, FIELD_SPECS.dayOfWeek);

    const domRestricted = !dayOfMonth.wildcard || dayOfMonth.specials.length > 0;
    const dowRestricted = !dayOfWeek.wildcard || dayOfWeek.specials.length > 0;
    const domAndDowRestricted = domRestricted && dowRestricted;

    if (domAndDowRestricted) {
      warnings.push(
        'Both day-of-month and day-of-week are restricted. In standard Vixie cron they combine with OR logic, which may fire more often than expected.',
      );
    }

    if (
      minute.wildcard &&
      hour.wildcard &&
      !dayOfMonth.wildcard &&
      dayOfMonth.values.length > 0
    ) {
      warnings.push(
        'This job fires every single minute of the selected day(s) — verify this is intentional.',
      );
    }

    if (minute.values.length === 1 && minute.values[0] === 0 && !hour.wildcard) {
      warnings.push(
        'Scheduled exactly at :00 (top of the hour). Consider staggering minutes to avoid thundering-herd spikes.',
      );
    }

    return {
      ok: true,
      value: {
        raw,
        normalized,
        format,
        macro,
        second,
        minute,
        hour,
        dayOfMonth,
        month,
        dayOfWeek,
        domAndDowRestricted,
        warnings,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: {
        code: 'INVALID_FIELD',
        message: err instanceof Error ? err.message : 'Failed to parse cron expression.',
      },
    };
  }
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

function getDayOfWeekUtc(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function matchesDayOfMonth(
  field: ParsedCronField,
  year: number,
  month: number,
  day: number,
): boolean {
  if (field.wildcard && field.specials.length === 0) return true;
  if (field.values.includes(day)) return true;

  const lastDay = daysInMonth(year, month);
  for (const token of field.specials) {
    if (token.kind === 'lastDayOfMonth' && day === lastDay) {
      return true;
    }
    if (token.kind === 'lastDayOfMonthOffset' && day === lastDay - token.offset) {
      return true;
    }
    if (token.kind === 'lastWeekdayOfMonth') {
      let target = lastDay;
      const dow = getDayOfWeekUtc(year, month, target);
      if (dow === 6) target -= 1; // Saturday -> Friday
      else if (dow === 0) target -= 2; // Sunday -> Friday
      if (day === target) return true;
    }
    if (token.kind === 'nearestWeekday') {
      const clamped = Math.min(token.day, lastDay);
      const dow = getDayOfWeekUtc(year, month, clamped);
      let target = clamped;
      if (dow === 6) {
        target = clamped === 1 ? 3 : clamped - 1;
      } else if (dow === 0) {
        target = clamped === lastDay ? lastDay - 2 : clamped + 1;
      }
      if (day === target) return true;
    }
  }
  return false;
}

export function matchesDayOfWeek(
  field: ParsedCronField,
  year: number,
  month: number,
  day: number,
  dayOfWeek: number,
): boolean {
  if (field.wildcard && field.specials.length === 0) return true;
  if (field.values.includes(dayOfWeek)) return true;

  const lastDay = daysInMonth(year, month);
  for (const token of field.specials) {
    if (token.kind === 'lastDayOfWeek' && dayOfWeek === token.dayOfWeek) {
      if (day + 7 > lastDay) return true;
    }
    if (token.kind === 'nthDayOfWeek' && dayOfWeek === token.dayOfWeek) {
      const occurrence = Math.floor((day - 1) / 7) + 1;
      if (occurrence === token.nth) return true;
    }
  }
  return false;
}

/**
 * Checks whether a wall-clock date/time matches a parsed cron expression.
 */
export function matchesCronParts(
  cron: ParsedCron,
  parts: {
    year: number;
    month: number;
    day: number;
    hour: number;
    minute: number;
    second: number;
    dayOfWeek: number;
  },
): boolean {
  if (!cron.second.values.includes(parts.second)) return false;
  if (!cron.minute.values.includes(parts.minute)) return false;
  if (!cron.hour.values.includes(parts.hour)) return false;
  if (!cron.month.values.includes(parts.month)) return false;

  const domMatch = matchesDayOfMonth(cron.dayOfMonth, parts.year, parts.month, parts.day);
  const dowMatch = matchesDayOfWeek(
    cron.dayOfWeek,
    parts.year,
    parts.month,
    parts.day,
    parts.dayOfWeek,
  );

  if (cron.domAndDowRestricted) {
    return domMatch || dowMatch;
  }
  return domMatch && dowMatch;
}
