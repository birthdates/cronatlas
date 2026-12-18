#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import {
  auditFleet,
  convertCron,
  detectDstHazards,
  explainCron,
  exportCrontab,
  formatZonedParts,
  getNextRuns,
  getZonedParts,
  isValidTimezone,
  optimizeFleet,
  parseCron,
  parseCrontab,
  type ConversionTarget,
} from '../core/index.js';
import { hourlyProfile, padRight, sparkline } from './format.js';

function getFlag(args: string[], name: string, fallback?: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx !== -1 && idx + 1 < args.length) {
    return args[idx + 1];
  }
  const prefixed = args.find((a) => a.startsWith(`${name}=`));
  if (prefixed) return prefixed.slice(name.length + 1);
  return fallback;
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function positionalArgs(args: string[]): string[] {
  const skipNext = new Set(['--tz', '--count', '--year', '--hours', '--to', '--name', '--cmd', '--out']);
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (skipNext.has(a)) {
      i += 1;
      continue;
    }
    if (a.startsWith('--')) continue;
    out.push(a);
  }
  return out;
}

function printHelp(): void {
  console.log(`
CronAtlas CLI v1.0.0 — Cron, DST & Fleet Schedule Analyzer

Usage:
  cronatlas explain <expr> [--tz America/New_York]
  cronatlas next <expr> [--count 10] [--tz UTC]
  cronatlas dst <expr> [--tz America/New_York] [--year 2026]
  cronatlas audit <crontab-file> [--tz UTC] [--hours 24] [--json]
  cronatlas optimize <crontab-file> [--tz UTC] [--hours 24] [--out optimized.crontab]
  cronatlas convert <expr> --to <crontab|systemd|aws-eventbridge|k8s-cronjob|github-actions> [--name my-job] [--cmd "..."] [--tz UTC]

Examples:
  cronatlas explain "*/15 9-17 * * MON-FRI" --tz America/New_York
  cronatlas dst "30 2 * * *" --tz America/New_York --year 2026
  cronatlas audit examples/production.crontab --tz America/New_York
  cronatlas optimize examples/production.crontab --out optimized.crontab
`);
}

function run(): number {
  const [, , command, ...rest] = process.argv;

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return 0;
  }

  const tz = getFlag(rest, '--tz', 'UTC')!;
  if (!isValidTimezone(tz)) {
    console.error(`Error: Invalid IANA timezone "${tz}".`);
    return 1;
  }

  const pos = positionalArgs(rest);

  switch (command) {
    case 'explain': {
      const expr = pos[0];
      if (!expr) {
        console.error('Error: Missing cron expression.');
        return 1;
      }
      const parsed = parseCron(expr);
      if (!parsed.ok) {
        console.error(`Error: ${parsed.error.message}`);
        return 1;
      }
      console.log(`Expression : ${parsed.value.raw}`);
      console.log(`Normalized : ${parsed.value.normalized} (${parsed.value.format})`);
      console.log(`Schedule   : ${explainCron(parsed.value, tz)}`);
      if (parsed.value.warnings.length > 0) {
        console.log('\nWarnings:');
        for (const w of parsed.value.warnings) {
          console.log(`  ! ${w}`);
        }
      }
      return 0;
    }

    case 'next': {
      const expr = pos[0];
      if (!expr) {
        console.error('Error: Missing cron expression.');
        return 1;
      }
      const parsed = parseCron(expr);
      if (!parsed.ok) {
        console.error(`Error: ${parsed.error.message}`);
        return 1;
      }
      const count = Math.max(1, Number.parseInt(getFlag(rest, '--count', '10')!, 10) || 10);
      const runs = getNextRuns(parsed.value, { count, timezone: tz });
      console.log(`Next ${runs.length} runs for "${expr}" (${tz}):\n`);
      runs.forEach((ts, i) => {
        const local = formatZonedParts(getZonedParts(ts, tz));
        console.log(`  ${String(i + 1).padStart(2, ' ')}. ${local}   (${new Date(ts).toISOString()})`);
      });
      return 0;
    }

    case 'dst': {
      const expr = pos[0];
      if (!expr) {
        console.error('Error: Missing cron expression.');
        return 1;
      }
      const parsed = parseCron(expr);
      if (!parsed.ok) {
        console.error(`Error: ${parsed.error.message}`);
        return 1;
      }
      const year = Number.parseInt(getFlag(rest, '--year', '2026')!, 10) || 2026;
      const hazards = detectDstHazards(parsed.value, tz, year);
      if (hazards.length === 0) {
        console.log(`OK: No DST hazards detected for "${expr}" in ${tz} (${year}).`);
        return 0;
      }
      console.log(`Detected ${hazards.length} DST hazard(s) for "${expr}" in ${tz} (${year}):\n`);
      for (const h of hazards) {
        const badge = h.kind === 'skipped' ? '[SKIPPED]   ' : '[DUPLICATED]';
        console.log(`  ${badge} ${h.scheduledLocalTime} (${h.transition.kind})`);
        console.log(`    ${h.explanation}`);
        if (h.occurrencesUtc.length > 0) {
          console.log(`    UTC fires: ${h.occurrencesUtc.join('  &  ')}`);
        }
        console.log(`    Fix: ${h.recommendation}\n`);
      }
      return 0;
    }

    case 'audit': {
      const file = pos[0];
      if (!file) {
        console.error('Error: Missing crontab file path.');
        return 1;
      }
      const text = readFileSync(file, 'utf8');
      const jobs = parseCrontab(text);
      const hours = Math.max(1, Number.parseInt(getFlag(rest, '--hours', '24')!, 10) || 24);
      const report = auditFleet(jobs, { timezone: tz, windowHours: hours });

      if (hasFlag(rest, '--json')) {
        const { buckets: _b, runs: _r, ...summary } = report;
        console.log(JSON.stringify(summary, null, 2));
        return 0;
      }

      console.log(`CronAtlas Fleet Audit — ${file} (${hours}h window, ${tz})\n`);
      console.log(`  Jobs            : ${report.totalJobs}`);
      console.log(`  Total runs      : ${report.totalRuns}`);
      console.log(`  Peak concurrency: ${report.peakConcurrency} jobs at ${report.peakTimestampLabel}`);
      console.log(`  Peak load score : ${report.peakWeightedLoad}`);
      console.log(`  Burstiness      : ${report.burstinessScore}`);
      console.log(`  DST hazard jobs : ${report.dstHazards.length}`);
      console.log(`\n  Hourly peak profile (00h -> ${String(hours - 1).padStart(2, '0')}h):`);
      console.log(`  |${sparkline(hourlyProfile(report.buckets, hours))}|`);

      if (report.spikes.length > 0) {
        console.log('\n  Top Thundering-Herd Spikes:');
        for (const s of report.spikes.slice(0, 6)) {
          console.log(
            `    [${s.severity.toUpperCase().padEnd(8)}] ${s.label}  ${s.concurrency} concurrent  (${s.jobs.join(', ')})`,
          );
        }
      }
      if (report.dstHazards.length > 0) {
        console.log('\n  DST Hazards:');
        for (const d of report.dstHazards) {
          console.log(`    ! ${d.jobName}: ${d.hazards.map((h) => `${h.kind} @ ${h.scheduledLocalTime}`).join(', ')}`);
        }
      }
      return 0;
    }

    case 'optimize': {
      const file = pos[0];
      if (!file) {
        console.error('Error: Missing crontab file path.');
        return 1;
      }
      const text = readFileSync(file, 'utf8');
      const jobs = parseCrontab(text);
      const hours = Math.max(1, Number.parseInt(getFlag(rest, '--hours', '24')!, 10) || 24);
      const result = optimizeFleet(jobs, { timezone: tz, windowHours: hours });

      console.log(`CronAtlas Fleet Optimizer — ${file} (${hours}h window, ${tz})\n`);
      console.log(
        `  Peak concurrency : ${result.before.peakConcurrency} -> ${result.after.peakConcurrency}  (${result.peakReductionPercent}% reduction)`,
      );
      console.log(
        `  Peak load score  : ${result.before.peakWeightedLoad} -> ${result.after.peakWeightedLoad}  (${result.weightedLoadReductionPercent}% reduction)`,
      );
      console.log(
        `  Burstiness score : ${result.before.burstinessScore} -> ${result.after.burstinessScore}  (${result.burstinessReductionPercent}% reduction)`,
      );
      console.log(`\n  Before |${sparkline(hourlyProfile(result.before.buckets, hours))}|`);
      console.log(`  After  |${sparkline(hourlyProfile(result.after.buckets, hours))}|`);
      console.log('\n  Schedule Diff:');
      for (const ch of result.changes) {
        const marker = ch.changed ? '~' : ' ';
        console.log(
          `    ${marker} ${padRight(ch.jobName, 24)} ${padRight(ch.originalExpression, 16)} -> ${padRight(ch.optimizedExpression, 16)} (${ch.reason})`,
        );
      }

      const outPath = getFlag(rest, '--out');
      if (outPath) {
        writeFileSync(outPath, exportCrontab(result.optimizedJobs), 'utf8');
        console.log(`\n  Wrote optimized crontab to ${outPath}`);
      }
      return 0;
    }

    case 'convert': {
      const expr = pos[0];
      const target = getFlag(rest, '--to') as ConversionTarget | undefined;
      if (!expr || !target) {
        console.error('Error: Usage: cronatlas convert <expr> --to <target>');
        return 1;
      }
      const parsed = parseCron(expr);
      if (!parsed.ok) {
        console.error(`Error: ${parsed.error.message}`);
        return 1;
      }
      const converted = convertCron(parsed.value, target, {
        jobName: getFlag(rest, '--name', 'cronatlas-job'),
        command: getFlag(rest, '--cmd', '/usr/local/bin/job.sh'),
        timezone: tz,
      });
      console.log(converted.output);
      if (converted.warnings.length > 0) {
        console.error('\nWarnings:');
        for (const w of converted.warnings) {
          console.error(`  ! ${w}`);
        }
      }
      return 0;
    }

    default:
      console.error(`Unknown command: "${command}". Run "cronatlas --help" for usage.`);
      return 1;
  }
}

process.exitCode = run();
