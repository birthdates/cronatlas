import type { DstHazard, DstTransition, ParsedCron, ZonedDateParts } from './types.js';
import { matchesCronParts } from './parser.js';

const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timezone: string): Intl.DateTimeFormat {
  let fmt = formatterCache.get(timezone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    formatterCache.set(timezone, fmt);
  }
  return fmt;
}

export function isValidTimezone(timezone: string): boolean {
  try {
    getFormatter(timezone);
    return true;
  } catch {
    return false;
  }
}

export const COMMON_TIMEZONES = [
  'UTC',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Europe/Zurich',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Australia/Sydney',
  'Pacific/Auckland',
];

/**
 * Convert a UTC epoch millisecond timestamp into wall-clock parts for an IANA timezone.
 */
export function getZonedParts(timestampMs: number, timezone: string): ZonedDateParts {
  const fmt = getFormatter(timezone);
  const parts = fmt.formatToParts(new Date(timestampMs));

  let year = 1970;
  let month = 1;
  let day = 1;
  let hour = 0;
  let minute = 0;
  let second = 0;
  let dayOfWeek = 0;

  for (const part of parts) {
    switch (part.type) {
      case 'year':
        year = Number.parseInt(part.value, 10);
        break;
      case 'month':
        month = Number.parseInt(part.value, 10);
        break;
      case 'day':
        day = Number.parseInt(part.value, 10);
        break;
      case 'hour':
        hour = Number.parseInt(part.value, 10) % 24;
        break;
      case 'minute':
        minute = Number.parseInt(part.value, 10);
        break;
      case 'second':
        second = Number.parseInt(part.value, 10);
        break;
      case 'weekday':
        dayOfWeek = WEEKDAY_MAP[part.value] ?? 0;
        break;
    }
  }

  const wallAsUtcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  const truncatedUtcMs = Math.floor(timestampMs / 1000) * 1000;
  const offsetMinutes = Math.round((wallAsUtcMs - truncatedUtcMs) / 60_000);

  return { year, month, day, hour, minute, second, dayOfWeek, offsetMinutes };
}

export function formatZonedParts(parts: ZonedDateParts): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const sign = parts.offsetMinutes >= 0 ? '+' : '-';
  const abs = Math.abs(parts.offsetMinutes);
  const offH = p(Math.floor(abs / 60));
  const offM = p(abs % 60);
  return `${parts.year}-${p(parts.month)}-${p(parts.day)} ${p(parts.hour)}:${p(parts.minute)}:${p(parts.second)} UTC${sign}${offH}:${offM}`;
}

export function formatShortLabel(timestampMs: number, timezone: string): string {
  const parts = getZonedParts(timestampMs, timezone);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(parts.month)}-${p(parts.day)} ${p(parts.hour)}:${p(parts.minute)}`;
}

export function formatTimeOnly(timestampMs: number, timezone: string): string {
  const parts = getZonedParts(timestampMs, timezone);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(parts.hour)}:${p(parts.minute)}`;
}

/**
 * Find all DST transitions for an IANA timezone in a given calendar year
 * by scanning in 6-hour steps and binary-searching each offset change to the minute.
 */
export function findDstTransitions(timezone: string, year: number): DstTransition[] {
  const transitions: DstTransition[] = [];
  const startMs = Date.UTC(year, 0, 1, 0, 0, 0);
  const endMs = Date.UTC(year + 1, 0, 1, 0, 0, 0);
  const stepMs = 6 * 3600_000;

  let prevMs = startMs;
  let prevOffset = getZonedParts(prevMs, timezone).offsetMinutes;

  for (let t = startMs + stepMs; t <= endMs; t += stepMs) {
    const currOffset = getZonedParts(t, timezone).offsetMinutes;
    if (currOffset !== prevOffset) {
      // Binary search to exact minute of transition.
      let lo = prevMs;
      let hi = t;
      while (hi - lo > 60_000) {
        const mid = Math.floor((lo + hi) / 2 / 60_000) * 60_000;
        if (getZonedParts(mid, timezone).offsetMinutes === prevOffset) {
          lo = mid;
        } else {
          hi = mid;
        }
      }
      const beforeParts = getZonedParts(lo, timezone);
      const afterParts = getZonedParts(hi, timezone);
      const deltaMinutes = afterParts.offsetMinutes - beforeParts.offsetMinutes;

      transitions.push({
        timestampMs: hi,
        isoUtc: new Date(hi).toISOString(),
        localBefore: formatZonedParts(beforeParts),
        localAfter: formatZonedParts(afterParts),
        offsetBeforeMinutes: beforeParts.offsetMinutes,
        offsetAfterMinutes: afterParts.offsetMinutes,
        deltaMinutes,
        kind: deltaMinutes > 0 ? 'spring-forward' : 'fall-back',
      });
    }
    prevMs = t;
    prevOffset = currOffset;
  }

  return transitions;
}

/**
 * Analyze whether a cron expression suffers from skipped (spring-forward) or
 * duplicated (fall-back) wall-clock executions during DST transitions.
 */
export function detectDstHazards(
  cron: ParsedCron,
  timezone: string,
  year: number,
): DstHazard[] {
  const transitions = findDstTransitions(timezone, year);
  const hazards: DstHazard[] = [];
  const p = (n: number) => String(n).padStart(2, '0');

  for (const tr of transitions) {
    const beforeParts = getZonedParts(tr.timestampMs - 60_000, timezone);
    const afterParts = getZonedParts(tr.timestampMs, timezone);

    if (tr.kind === 'spring-forward') {
      // Check every wall-clock minute skipped during spring-forward.
      const gapStartUtc =
        Date.UTC(
          beforeParts.year,
          beforeParts.month - 1,
          beforeParts.day,
          beforeParts.hour,
          beforeParts.minute,
          0,
        ) + 60_000;
      const gapEndUtc = Date.UTC(
        afterParts.year,
        afterParts.month - 1,
        afterParts.day,
        afterParts.hour,
        afterParts.minute,
        0,
      );

      for (let fakeUtc = gapStartUtc; fakeUtc < gapEndUtc; fakeUtc += 60_000) {
        const d = new Date(fakeUtc);
        const wall = {
          year: d.getUTCFullYear(),
          month: d.getUTCMonth() + 1,
          day: d.getUTCDate(),
          hour: d.getUTCHours(),
          minute: d.getUTCMinutes(),
          second: 0,
          dayOfWeek: d.getUTCDay(),
        };
        if (matchesCronParts(cron, wall)) {
          const scheduledLocalTime = `${wall.year}-${p(wall.month)}-${p(wall.day)} ${p(wall.hour)}:${p(wall.minute)}`;
          hazards.push({
            kind: 'skipped',
            transition: tr,
            scheduledLocalTime,
            occurrencesUtc: [],
            explanation: `Clock jumps from ${p(beforeParts.hour)}:${p(beforeParts.minute)} to ${p(afterParts.hour)}:${p(afterParts.minute)} on ${wall.year}-${p(wall.month)}-${p(wall.day)}. Local time ${p(wall.hour)}:${p(wall.minute)} never exists, so this run is silently skipped by most cron daemons.`,
            recommendation:
              'Schedule this job in UTC or shift it outside the 02:00–03:59 DST transition window.',
          });
          // Report up to 3 skipped minutes per transition to avoid flooding for * * * * *.
          if (hazards.filter((h) => h.transition.timestampMs === tr.timestampMs).length >= 3) {
            break;
          }
        }
      }
    } else {
      // Fall-back: wall-clock minutes repeat twice within |deltaMinutes|.
      const windowMinutes = Math.abs(tr.deltaMinutes);
      for (let m = 0; m < windowMinutes; m++) {
        const secondOccMs = tr.timestampMs + m * 60_000;
        const firstOccMs = secondOccMs - windowMinutes * 60_000;
        const wall = getZonedParts(firstOccMs, timezone);
        if (matchesCronParts(cron, { ...wall, second: 0 })) {
          const scheduledLocalTime = `${wall.year}-${p(wall.month)}-${p(wall.day)} ${p(wall.hour)}:${p(wall.minute)}`;
          hazards.push({
            kind: 'duplicated',
            transition: tr,
            scheduledLocalTime,
            occurrencesUtc: [
              new Date(firstOccMs).toISOString(),
              new Date(secondOccMs).toISOString(),
            ],
            explanation: `Local time ${p(wall.hour)}:${p(wall.minute)} occurs twice on ${wall.year}-${p(wall.month)}-${p(wall.day)} due to the ${tr.deltaMinutes}m fall-back. Without idempotency guards, this job can execute twice.`,
            recommendation:
              'Run critical batch/billing jobs in UTC, or ensure idempotency keys / distributed locks prevent duplicate execution.',
          });
          if (hazards.filter((h) => h.transition.timestampMs === tr.timestampMs).length >= 3) {
            break;
          }
        }
      }
    }
  }

  return hazards;
}
