import type { ParsedCron } from './types.js';
import { matchesCronParts, matchesDayOfMonth, matchesDayOfWeek } from './parser.js';
import { getZonedParts } from './timezone.js';

export interface NextRunOptions {
  count?: number;
  timezone?: string;
  startMs?: number;
  maxSearchDays?: number;
}

/**
 * Compute the next `count` execution timestamps (UTC epoch ms) for a parsed cron
 * expression evaluated in the requested IANA timezone.
 */
export function getNextRuns(cron: ParsedCron, options: NextRunOptions = {}): number[] {
  const count = Math.max(0, options.count ?? 10);
  if (count === 0) return [];

  const timezone = options.timezone ?? 'UTC';
  const startMs = options.startMs ?? Date.now();
  const maxSearchDays = options.maxSearchDays ?? 366 * 4;
  const limitMs = startMs + maxSearchDays * 86_400_000;

  const isSecondLevel =
    cron.format === 'extended-6' &&
    !(cron.second.values.length === 1 && cron.second.values[0] === 0);

  const results: number[] = [];
  let cursorMs = isSecondLevel
    ? (Math.floor(startMs / 1000) + 1) * 1000
    : (Math.floor(startMs / 60_000) + 1) * 60_000;

  const domRestricted = !cron.dayOfMonth.wildcard || cron.dayOfMonth.specials.length > 0;
  const dowRestricted = !cron.dayOfWeek.wildcard || cron.dayOfWeek.specials.length > 0;

  while (cursorMs <= limitMs && results.length < count) {
    const parts = getZonedParts(cursorMs, timezone);

    if (!cron.month.values.includes(parts.month)) {
      // Jump ahead by up to 1 day (safe across DST boundaries).
      const remainingHours = Math.max(1, 24 - parts.hour);
      cursorMs += remainingHours * 3600_000;
      cursorMs = Math.floor(cursorMs / 60_000) * 60_000;
      continue;
    }

    const domOk = matchesDayOfMonth(cron.dayOfMonth, parts.year, parts.month, parts.day);
    const dowOk = matchesDayOfWeek(
      cron.dayOfWeek,
      parts.year,
      parts.month,
      parts.day,
      parts.dayOfWeek,
    );
    const dayOk = domRestricted && dowRestricted ? domOk || dowOk : domOk && dowOk;

    if (!dayOk) {
      // Advance by remaining hours in day (at least 1 hour to never overshoot DST).
      const remainingMinutes = Math.max(1, (23 - parts.hour) * 60 + (60 - parts.minute));
      const jumpMinutes = Math.min(remainingMinutes, 23 * 60);
      cursorMs += jumpMinutes * 60_000;
      continue;
    }

    if (!cron.hour.values.includes(parts.hour)) {
      const remainingMinutes = Math.max(1, 60 - parts.minute);
      cursorMs += remainingMinutes * 60_000;
      continue;
    }

    if (!cron.minute.values.includes(parts.minute)) {
      cursorMs += 60_000;
      continue;
    }

    if (isSecondLevel) {
      if (matchesCronParts(cron, parts)) {
        results.push(cursorMs);
      }
      cursorMs += 1000;
    } else {
      if (matchesCronParts(cron, { ...parts, second: 0 })) {
        results.push(cursorMs);
      }
      cursorMs += 60_000;
    }
  }

  return results;
}

/**
 * Returns all execution timestamps (UTC epoch ms) within [startMs, endMs).
 */
export function getRunsInWindow(
  cron: ParsedCron,
  startMs: number,
  endMs: number,
  timezone = 'UTC',
  maxRuns = 2000,
): number[] {
  if (endMs <= startMs) return [];
  const runs: number[] = [];
  let cursor = startMs - 1;

  while (runs.length < maxRuns) {
    const next = getNextRuns(cron, {
      count: 1,
      timezone,
      startMs: cursor,
      maxSearchDays: Math.ceil((endMs - startMs) / 86_400_000) + 2,
    });
    if (next.length === 0) break;
    const ts = next[0]!;
    if (ts >= endMs) break;
    runs.push(ts);
    cursor = ts;
  }
  return runs;
}
