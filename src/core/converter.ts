import type { ConversionResult, ConversionTarget, ParsedCron } from './types.js';

const SYSTEMD_DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const AWS_DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

function compressNumericList(values: number[]): string {
  if (values.length === 0) return '*';
  const sorted = [...values].sort((a, b) => a - b);
  const ranges: string[] = [];
  let start = sorted[0]!;
  let prev = sorted[0]!;

  for (let i = 1; i < sorted.length; i++) {
    const curr = sorted[i]!;
    if (curr === prev + 1) {
      prev = curr;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = curr;
      prev = curr;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(',');
}

function toSystemd(cron: ParsedCron, warnings: string[]): string {
  const sec = cron.second.wildcard
    ? '*'
    : cron.second.values.map((v) => String(v).padStart(2, '0')).join(',');
  const min = cron.minute.wildcard
    ? '*'
    : compressNumericList(cron.minute.values);
  const hour = cron.hour.wildcard
    ? '*'
    : compressNumericList(cron.hour.values);
  const dom = cron.dayOfMonth.wildcard
    ? '*'
    : cron.dayOfMonth.values.length > 0
      ? compressNumericList(cron.dayOfMonth.values)
      : '*';
  const mon = cron.month.wildcard ? '*' : compressNumericList(cron.month.values);

  let dowPrefix = '';
  if (!cron.dayOfWeek.wildcard && cron.dayOfWeek.values.length > 0) {
    dowPrefix = `${cron.dayOfWeek.values.map((d) => SYSTEMD_DOW[d] ?? d).join(',')} `;
  }
  if (cron.dayOfMonth.specials.length > 0 || cron.dayOfWeek.specials.length > 0) {
    warnings.push(
      'systemd OnCalendar does not support Quartz L/W/# tokens directly; review generated expression.',
    );
  }
  if (cron.domAndDowRestricted) {
    warnings.push(
      'systemd treats day-of-week and day-of-month with AND semantics, unlike Vixie cron OR semantics.',
    );
  }

  return `${dowPrefix}*-${mon}-${dom} ${hour}:${min}:${sec}`;
}

function toAwsEventBridge(cron: ParsedCron, warnings: string[]): string {
  const min = cron.minute.wildcard ? '*' : cron.minute.raw;
  const hour = cron.hour.wildcard ? '*' : cron.hour.raw;
  const mon = cron.month.wildcard ? '*' : cron.month.raw;

  let dom = cron.dayOfMonth.raw;
  let dow = cron.dayOfWeek.raw;

  const domRestricted = !cron.dayOfMonth.wildcard || cron.dayOfMonth.specials.length > 0;
  const dowRestricted = !cron.dayOfWeek.wildcard || cron.dayOfWeek.specials.length > 0;

  if (domRestricted && !dowRestricted) {
    dow = '?';
  } else if (!domRestricted && dowRestricted) {
    dom = '?';
  } else if (!domRestricted && !dowRestricted) {
    dow = '?';
  } else {
    dow = '?';
    warnings.push(
      'AWS EventBridge forbids setting both day-of-month and day-of-week. Replaced day-of-week with "?".',
    );
  }

  if (/^\d+(,\d+)*$/.test(dow)) {
    dow = dow
      .split(',')
      .map((n) => AWS_DOW[Number.parseInt(n, 10) % 7] ?? n)
      .join(',');
  }

  return `cron(${min} ${hour} ${dom} ${mon} ${dow} *)`;
}

function toStandard5(cron: ParsedCron, warnings: string[]): string {
  const parts = cron.normalized.split(' ');
  if (parts.length === 6) {
    warnings.push('Dropped leading seconds field for 5-field compatibility.');
    return parts.slice(1).join(' ');
  }
  return cron.normalized;
}

function toK8sCronJob(cron: ParsedCron, jobName: string, command: string, timezone: string, warnings: string[]): string {
  const expr = toStandard5(cron, warnings);
  const safeName = jobName.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '') || 'scheduled-job';
  const args = command.trim() || 'echo "hello"';
  return [
    'apiVersion: batch/v1',
    'kind: CronJob',
    'metadata:',
    `  name: ${safeName}`,
    'spec:',
    `  schedule: "${expr}"`,
    `  timeZone: "${timezone}"`,
    '  concurrencyPolicy: Forbid',
    '  jobTemplate:',
    '    spec:',
    '      template:',
    '        spec:',
    '          restartPolicy: OnFailure',
    '          containers:',
    `            - name: ${safeName}`,
    '              image: alpine:3.20',
    '              command: ["/bin/sh", "-c"]',
    `              args: [${JSON.stringify(args)}]`,
  ].join('\n');
}

function toGitHubActions(cron: ParsedCron, jobName: string, command: string, warnings: string[]): string {
  const expr = toStandard5(cron, warnings);
  warnings.push('GitHub Actions schedules always execute in UTC and have a 5-minute minimum cadence.');
  const safeName = jobName || 'Scheduled Job';
  const cmd = command.trim() || 'echo "Running scheduled task"';
  return [
    `name: ${safeName}`,
    'on:',
    '  schedule:',
    `    - cron: "${expr}"`,
    '  workflow_dispatch:',
    '',
    'jobs:',
    '  run:',
    '    runs-on: ubuntu-latest',
    '    steps:',
    '      - uses: actions/checkout@v4',
    '      - name: Execute scheduled command',
    `        run: ${cmd}`,
  ].join('\n');
}

/**
 * Convert a parsed cron expression to a target platform format.
 */
export function convertCron(
  cron: ParsedCron,
  target: ConversionTarget,
  options: { jobName?: string; command?: string; timezone?: string } = {},
): ConversionResult {
  const warnings: string[] = [];
  const jobName = options.jobName ?? 'cronatlas-job';
  const command = options.command ?? '/usr/local/bin/job.sh';
  const timezone = options.timezone ?? 'UTC';

  switch (target) {
    case 'crontab':
      return {
        target,
        output: `${toStandard5(cron, warnings)} ${command}`,
        warnings,
      };
    case 'systemd': {
      const cal = toSystemd(cron, warnings);
      return {
        target,
        output: [
          '[Unit]',
          `Description=${jobName}`,
          '',
          '[Timer]',
          `OnCalendar=${cal}`,
          'Persistent=true',
          '',
          '[Install]',
          'WantedBy=timers.target',
        ].join('\n'),
        warnings,
      };
    }
    case 'aws-eventbridge':
      return {
        target,
        output: toAwsEventBridge(cron, warnings),
        warnings,
      };
    case 'k8s-cronjob':
      return {
        target,
        output: toK8sCronJob(cron, jobName, command, timezone, warnings),
        warnings,
      };
    case 'github-actions':
      return {
        target,
        output: toGitHubActions(cron, jobName, command, warnings),
        warnings,
      };
  }
}
