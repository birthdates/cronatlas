import { describe, expect, it } from 'vitest';
import {
  FLEET_PRESETS,
  auditFleet,
  exportCrontab,
  optimizeFleet,
  parseCrontab,
  shiftCronMinutes,
} from '../src/core/index.js';

describe('fleet parser, auditor & optimizer', () => {
  it('round-trips annotated crontab files', () => {
    const preset = FLEET_PRESETS[0]!;
    const serialized = exportCrontab(preset.jobs);
    const reparsed = parseCrontab(serialized);
    expect(reparsed).toHaveLength(preset.jobs.length);
    expect(reparsed[0]!.name).toBe(preset.jobs[0]!.name);
    expect(reparsed[0]!.expression).toBe(preset.jobs[0]!.expression);
    expect(reparsed[0]!.durationMinutes).toBe(preset.jobs[0]!.durationMinutes);
    expect(reparsed[0]!.weight).toBe(preset.jobs[0]!.weight);
    const pinnedJob = reparsed.find((j) => j.name === 'digest-mailer');
    expect(pinnedJob?.pinned).toBe(true);
  });

  it('detects thundering-herd spikes and DST risks in production preset', () => {
    const preset = FLEET_PRESETS[0]!;
    const report = auditFleet(preset.jobs, { timezone: preset.timezone, windowHours: 24 });
    expect(report.totalJobs).toBe(preset.jobs.length);
    expect(report.peakConcurrency).toBeGreaterThanOrEqual(5);
    expect(report.spikes.length).toBeGreaterThan(0);
    expect(report.dstHazards.length).toBeGreaterThan(0);
  });

  it('shifts stepped cron expressions cleanly while preserving cadence', () => {
    expect(shiftCronMinutes('0 * * * *', 7)).toBe('7 * * * *');
    expect(shiftCronMinutes('*/15 * * * *', 4)).toBe('4-59/15 * * * *');
    expect(shiftCronMinutes('30 2 * * *', 12)).toBe('42 2 * * *');
  });

  it('reduces peak concurrency and burstiness without moving pinned jobs', () => {
    const preset = FLEET_PRESETS[0]!;
    const result = optimizeFleet(preset.jobs, { timezone: preset.timezone, windowHours: 24 });
    expect(result.after.peakConcurrency).toBeLessThan(result.before.peakConcurrency);
    expect(result.after.peakWeightedLoad).toBeLessThan(result.before.peakWeightedLoad);
    expect(result.peakReductionPercent).toBeGreaterThan(0);

    const pinnedChange = result.changes.find((c) => c.jobName === 'digest-mailer');
    expect(pinnedChange).toBeDefined();
    expect(pinnedChange!.changed).toBe(false);
    expect(pinnedChange!.shiftMinutes).toBe(0);
  });
});
