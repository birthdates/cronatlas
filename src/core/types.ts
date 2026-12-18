export type CronFieldName =
  | 'second'
  | 'minute'
  | 'hour'
  | 'dayOfMonth'
  | 'month'
  | 'dayOfWeek';

export type SpecialToken =
  | { kind: 'lastDayOfMonth' }
  | { kind: 'lastWeekdayOfMonth' }
  | { kind: 'lastDayOfMonthOffset'; offset: number }
  | { kind: 'nearestWeekday'; day: number }
  | { kind: 'lastDayOfWeek'; dayOfWeek: number }
  | { kind: 'nthDayOfWeek'; dayOfWeek: number; nth: number };

export interface ParsedCronField {
  name: CronFieldName;
  raw: string;
  min: number;
  max: number;
  values: number[];
  wildcard: boolean;
  specials: SpecialToken[];
  notes: string[];
}

export interface ParsedCron {
  raw: string;
  normalized: string;
  format: 'standard-5' | 'extended-6' | 'macro';
  macro?: string;
  second: ParsedCronField;
  minute: ParsedCronField;
  hour: ParsedCronField;
  dayOfMonth: ParsedCronField;
  month: ParsedCronField;
  dayOfWeek: ParsedCronField;
  /** Standard Vixie cron uses OR when both DOM and DOW are restricted. */
  domAndDowRestricted: boolean;
  warnings: string[];
}

export interface CronParseError {
  code: string;
  field?: CronFieldName;
  message: string;
}

export type ParseResult =
  | { ok: true; value: ParsedCron }
  | { ok: false; error: CronParseError };

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
  hour: number; // 0-23
  minute: number; // 0-59
  second: number; // 0-59
  dayOfWeek: number; // 0-6 (0 = Sunday)
  offsetMinutes: number; // UTC offset in minutes (e.g. -300 for EST)
}

export interface DstTransition {
  timestampMs: number;
  isoUtc: string;
  localBefore: string;
  localAfter: string;
  offsetBeforeMinutes: number;
  offsetAfterMinutes: number;
  deltaMinutes: number;
  kind: 'spring-forward' | 'fall-back';
}

export interface DstHazard {
  kind: 'skipped' | 'duplicated';
  transition: DstTransition;
  scheduledLocalTime: string;
  occurrencesUtc: string[];
  explanation: string;
  recommendation: string;
}

export interface FleetJob {
  id: string;
  name: string;
  expression: string;
  command: string;
  timezone?: string;
  /** Estimated execution duration in minutes (default 2). */
  durationMinutes: number;
  /** Priority weight for resource contention analysis (1-5). */
  weight: number;
  /** If true, optimizer will not shift this job. */
  pinned?: boolean;
  source?: 'crontab' | 'k8s' | 'github-actions' | 'preset';
  tags?: string[];
}

export interface JobRun {
  jobId: string;
  jobName: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  weight: number;
  minuteBucket: number;
}

export interface ConcurrencyBucket {
  minuteOffset: number;
  timestampMs: number;
  label: string;
  count: number;
  weightedLoad: number;
  jobs: string[];
}

export interface HerdSpike {
  minuteOffset: number;
  label: string;
  concurrency: number;
  weightedLoad: number;
  jobs: string[];
  severity: 'info' | 'warning' | 'critical';
}

export interface FleetAuditReport {
  windowStartMs: number;
  windowHours: number;
  timezone: string;
  totalJobs: number;
  totalRuns: number;
  peakConcurrency: number;
  peakWeightedLoad: number;
  peakTimestampLabel: string;
  averageConcurrency: number;
  /** Fraction of minutes with at least one running job (0-1). */
  activeRatio: number;
  /** Coefficient of variation of active load — lower is smoother. */
  burstinessScore: number;
  /** Top hot minutes sorted by concurrency descending. */
  spikes: HerdSpike[];
  /** Per-minute buckets for heatmaps (length = windowHours * 60). */
  buckets: ConcurrencyBucket[];
  /** Individual job runs inside the window. */
  runs: JobRun[];
  /** Jobs with DST hazards in the target year. */
  dstHazards: Array<{ jobId: string; jobName: string; hazards: DstHazard[] }>;
  /** Jobs whose cron expression failed to parse. */
  invalidJobs: Array<{ jobId: string; jobName: string; expression: string; error: string }>;
}

export interface OptimizedJobChange {
  jobId: string;
  jobName: string;
  originalExpression: string;
  optimizedExpression: string;
  shiftMinutes: number;
  changed: boolean;
  reason: string;
}

export interface OptimizationResult {
  before: FleetAuditReport;
  after: FleetAuditReport;
  changes: OptimizedJobChange[];
  optimizedJobs: FleetJob[];
  peakReductionPercent: number;
  weightedLoadReductionPercent: number;
  burstinessReductionPercent: number;
}

export type ConversionTarget =
  | 'crontab'
  | 'systemd'
  | 'aws-eventbridge'
  | 'k8s-cronjob'
  | 'github-actions';

export interface ConversionResult {
  target: ConversionTarget;
  output: string;
  warnings: string[];
}
