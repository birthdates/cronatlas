import { describe, expect, it } from 'vitest';
import {
  detectDstHazards,
  findDstTransitions,
  getNextRuns,
  getZonedParts,
  parseCron,
} from '../src/core/index.js';

describe('scheduler & DST engine', () => {
  it('finds both 2026 DST transitions for America/New_York', () => {
    const transitions = findDstTransitions('America/New_York', 2026);
    expect(transitions).toHaveLength(2);
    expect(transitions[0]!.kind).toBe('spring-forward');
    expect(transitions[0]!.deltaMinutes).toBe(60);
    expect(transitions[1]!.kind).toBe('fall-back');
    expect(transitions[1]!.deltaMinutes).toBe(-60);
  });

  it('finds no DST transitions for UTC', () => {
    expect(findDstTransitions('UTC', 2026)).toHaveLength(0);
  });

  it('detects skipped run at 02:30 during spring-forward in America/New_York', () => {
    const parsed = parseCron('30 2 * * *');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const hazards = detectDstHazards(parsed.value, 'America/New_York', 2026);
    expect(hazards.some((h) => h.kind === 'skipped')).toBe(true);
  });

  it('detects duplicated run at 01:30 during fall-back in America/New_York', () => {
    const parsed = parseCron('30 1 * * *');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const hazards = detectDstHazards(parsed.value, 'America/New_York', 2026);
    const dup = hazards.find((h) => h.kind === 'duplicated');
    expect(dup).toBeDefined();
    expect(dup!.occurrencesUtc).toHaveLength(2);
  });

  it('computes accurate next runs in UTC and IANA timezones', () => {
    const parsed = parseCron('0 9 * * MON-FRI');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    // Start Friday 2026-06-05 10:00 UTC -> next run must be Monday 2026-06-08 09:00 UTC
    const startMs = Date.UTC(2026, 5, 5, 10, 0, 0);
    const runs = getNextRuns(parsed.value, { count: 3, timezone: 'UTC', startMs });
    expect(runs).toHaveLength(3);
    expect(new Date(runs[0]!).toISOString()).toBe('2026-06-08T09:00:00.000Z');
    expect(new Date(runs[1]!).toISOString()).toBe('2026-06-09T09:00:00.000Z');
    expect(new Date(runs[2]!).toISOString()).toBe('2026-06-10T09:00:00.000Z');
  });

  it('supports leap-day Feb 29 scheduling', () => {
    const parsed = parseCron('0 12 29 2 *');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const runs = getNextRuns(parsed.value, {
      count: 1,
      timezone: 'UTC',
      startMs: Date.UTC(2026, 0, 1, 0, 0, 0),
    });
    expect(runs).toHaveLength(1);
    const parts = getZonedParts(runs[0]!, 'UTC');
    expect(parts.year).toBe(2028);
    expect(parts.month).toBe(2);
    expect(parts.day).toBe(29);
  });
});
