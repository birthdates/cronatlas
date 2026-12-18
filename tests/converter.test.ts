import { describe, expect, it } from 'vitest';
import { convertCron, parseCron } from '../src/core/index.js';

describe('convertCron', () => {
  it('converts to Kubernetes CronJob YAML', () => {
    const parsed = parseCron('0 2 * * *');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const res = convertCron(parsed.value, 'k8s-cronjob', {
      jobName: 'Nightly Backup',
      command: '/opt/backup.sh',
      timezone: 'UTC',
    });
    expect(res.output).toContain('kind: CronJob');
    expect(res.output).toContain('schedule: "0 2 * * *"');
    expect(res.output).toContain('name: nightly-backup');
  });

  it('converts to systemd timer', () => {
    const parsed = parseCron('0 9 * * 1-5');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const res = convertCron(parsed.value, 'systemd', { jobName: 'weekday-report' });
    expect(res.output).toContain('[Timer]');
    expect(res.output).toContain('OnCalendar=Mon,Tue,Wed,Thu,Fri *-*-* 9:0:00');
  });

  it('converts to AWS EventBridge and warns on DOM+DOW conflict', () => {
    const parsed = parseCron('0 9 15 * FRI');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const res = convertCron(parsed.value, 'aws-eventbridge');
    expect(res.output).toMatch(/^cron\(.*\)$/);
    expect(res.warnings.length).toBeGreaterThan(0);
  });

  it('converts to GitHub Actions workflow', () => {
    const parsed = parseCron('*/30 * * * *');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const res = convertCron(parsed.value, 'github-actions', { jobName: 'Sync Job' });
    expect(res.output).toContain('schedule:');
    expect(res.output).toContain('cron: "*/30 * * * *"');
    expect(res.warnings.some((w) => w.includes('UTC'))).toBe(true);
  });
});
