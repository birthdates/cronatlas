import type { ParsedCron, ParsedCronField, SpecialToken } from './types.js';

const MONTH_LABELS = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const DOW_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const ORDINALS = ['', 'first', 'second', 'third', 'fourth', 'fifth'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function joinList(items: string[]): string {
  if (items.length === 0) return '';
  if (items.length === 1) return items[0]!;
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`;
}

function detectStep(values: number[], min: number, max: number): number | null {
  if (values.length < 3) return null;
  const step = values[1]! - values[0]!;
  if (step <= 1) return null;
  if (values[0] !== min) return null;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! - values[i - 1]! !== step) return null;
  }
  if (values[values.length - 1]! + step <= max) return null;
  return step;
}

function isContiguous(values: number[]): boolean {
  if (values.length <= 1) return true;
  for (let i = 1; i < values.length; i++) {
    if (values[i]! - values[i - 1]! !== 1) return false;
  }
  return true;
}

function formatSpecialDom(token: SpecialToken): string {
  switch (token.kind) {
    case 'lastDayOfMonth':
      return 'the last day of the month';
    case 'lastWeekdayOfMonth':
      return 'the last weekday of the month';
    case 'lastDayOfMonthOffset':
      return `${token.offset} day${token.offset === 1 ? '' : 's'} before the end of the month`;
    case 'nearestWeekday':
      return `the weekday nearest to day ${token.day}`;
    default:
      return '';
  }
}

function formatSpecialDow(token: SpecialToken): string {
  switch (token.kind) {
    case 'lastDayOfWeek':
      return `the last ${DOW_LABELS[token.dayOfWeek] ?? token.dayOfWeek} of the month`;
    case 'nthDayOfWeek':
      return `the ${ORDINALS[token.nth] ?? `${token.nth}th`} ${DOW_LABELS[token.dayOfWeek] ?? token.dayOfWeek} of the month`;
    default:
      return '';
  }
}

function describeDayOfMonth(field: ParsedCronField): string {
  const parts: string[] = [];
  if (field.values.length > 0) {
    if (field.values.length === 1) {
      parts.push(`day ${field.values[0]}`);
    } else if (isContiguous(field.values)) {
      parts.push(`days ${field.values[0]} through ${field.values[field.values.length - 1]}`);
    } else {
      parts.push(`days ${joinList(field.values.map(String))}`);
    }
  }
  for (const s of field.specials) {
    parts.push(formatSpecialDom(s));
  }
  return `on ${joinList(parts)}`;
}

function describeDayOfWeek(field: ParsedCronField): string {
  const parts: string[] = [];
  if (field.values.length > 0) {
    const key = field.values.join(',');
    if (key === '1,2,3,4,5') {
      parts.push('Monday through Friday');
    } else if (key === '0,6') {
      parts.push('Saturday and Sunday');
    } else if (field.values.length >= 3 && isContiguous(field.values)) {
      parts.push(
        `${DOW_LABELS[field.values[0]!]} through ${DOW_LABELS[field.values[field.values.length - 1]!]}`,
      );
    } else {
      parts.push(joinList(field.values.map((v) => DOW_LABELS[v] ?? String(v))));
    }
  }
  for (const s of field.specials) {
    parts.push(formatSpecialDow(s));
  }
  return `on ${joinList(parts)}`;
}

function describeMonth(field: ParsedCronField): string {
  if (field.wildcard) return '';
  const step = detectStep(field.values, 1, 12);
  if (step) return `every ${step} months`;
  if (field.values.length >= 3 && isContiguous(field.values)) {
    return `in ${MONTH_LABELS[field.values[0]!]} through ${MONTH_LABELS[field.values[field.values.length - 1]!]}`;
  }
  return `in ${joinList(field.values.map((m) => MONTH_LABELS[m] ?? String(m)))}`;
}

function describeTime(cron: ParsedCron): string {
  const { second, minute, hour } = cron;
  const hasCustomSec = cron.format === 'extended-6' && !(second.values.length === 1 && second.values[0] === 0);

  if (minute.wildcard && hour.wildcard) {
    if (hasCustomSec) {
      const secStep = detectStep(second.values, 0, 59);
      if (secStep) return `Every ${secStep} seconds`;
      if (second.wildcard) return 'Every second';
      return `At second ${joinList(second.values.map(String))} of every minute`;
    }
    return 'Every minute';
  }

  const minStep = detectStep(minute.values, 0, 59);
  if (minStep && hour.wildcard) {
    return `Every ${minStep} minutes`;
  }

  if (minute.values.length === 1 && hour.values.length === 1 && !hasCustomSec) {
    return `At ${pad2(hour.values[0]!)}:${pad2(minute.values[0]!)}`;
  }

  if (minute.values.length === 1 && hour.wildcard) {
    const m = minute.values[0]!;
    return m === 0 ? 'Every hour on the hour' : `Every hour at minute ${pad2(m)}`;
  }

  const hourStep = detectStep(hour.values, 0, 23);
  if (hourStep && minute.values.length === 1) {
    return `At minute ${pad2(minute.values[0]!)} past every ${hourStep} hours`;
  }

  const secPrefix = hasCustomSec
    ? `At second ${joinList(second.values.map(String))}, `
    : '';

  const minPhrase = minute.wildcard
    ? 'every minute'
    : minStep
      ? `every ${minStep} minutes`
      : `minute ${joinList(minute.values.map(pad2))}`;

  const hourPhrase = hour.wildcard
    ? ''
    : hour.values.length >= 3 && isContiguous(hour.values)
      ? `between ${pad2(hour.values[0]!)}:00 and ${pad2(hour.values[hour.values.length - 1]!)}:59`
      : `past hour ${joinList(hour.values.map(pad2))}`;

  const combined = [secPrefix ? `${secPrefix}${minPhrase}` : `At ${minPhrase}`, hourPhrase]
    .filter(Boolean)
    .join(' ');
  return combined.charAt(0).toUpperCase() + combined.slice(1);
}

/**
 * Produces a concise, human-readable explanation of a parsed cron expression.
 */
export function explainCron(cron: ParsedCron, timezone?: string): string {
  const parts: string[] = [describeTime(cron)];

  const domRestricted = !cron.dayOfMonth.wildcard || cron.dayOfMonth.specials.length > 0;
  const dowRestricted = !cron.dayOfWeek.wildcard || cron.dayOfWeek.specials.length > 0;

  if (domRestricted && dowRestricted) {
    parts.push(`${describeDayOfMonth(cron.dayOfMonth)} or ${describeDayOfWeek(cron.dayOfWeek)}`);
  } else if (domRestricted) {
    parts.push(describeDayOfMonth(cron.dayOfMonth));
  } else if (dowRestricted) {
    parts.push(describeDayOfWeek(cron.dayOfWeek));
  }

  const monthPhrase = describeMonth(cron.month);
  if (monthPhrase) {
    parts.push(monthPhrase);
  }

  if (timezone) {
    parts.push(`(${timezone})`);
  }

  return parts.join(' ');
}
