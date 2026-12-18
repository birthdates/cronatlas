import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const cliPath = resolve(process.cwd(), 'dist-cli/cli/index.js');

function runCli(args: string[]): string {
  return execFileSync(process.execPath, [cliPath, ...args], {
    encoding: 'utf8',
  });
}

describe('cronatlas CLI', () => {
  it('explains expressions via CLI', () => {
    const out = runCli(['explain', '*/15 9-17 * * MON-FRI', '--tz', 'America/New_York']);
    expect(out).toContain('America/New_York');
    expect(out).toContain('Monday through Friday');
  });

  it('detects DST hazards via CLI', () => {
    const out = runCli(['dst', '30 2 * * *', '--tz', 'America/New_York', '--year', '2026']);
    expect(out).toContain('[SKIPPED]');
  });

  it('audits and optimizes example crontab via CLI', () => {
    const audit = runCli(['audit', 'examples/production.crontab', '--tz', 'America/New_York']);
    expect(audit).toContain('Peak concurrency');
    expect(audit).toContain('Top Thundering-Herd Spikes');

    const opt = runCli(['optimize', 'examples/production.crontab', '--tz', 'America/New_York']);
    expect(opt).toContain('reduction');
    expect(opt).toContain('Schedule Diff:');
  });
});
