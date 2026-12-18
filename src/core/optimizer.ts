import type {
  FleetJob,
  OptimizationResult,
  OptimizedJobChange,
} from './types.js';
import { parseCron } from './parser.js';
import { auditFleet, type AuditOptions } from './fleet.js';

/**
 * Shift a cron expression's minute field by `shiftMinutes` (modulo 60) while
 * preserving step cadence (e.g. every 15m starting at :00 -> 4,19,34,49 or 4-59/15).
 */
export function shiftCronMinutes(expression: string, shiftMinutes: number): string | null {
  const parsed = parseCron(expression);
  if (!parsed.ok) return null;
  const cron = parsed.value;
  if (cron.format === 'extended-6') return null;

  const minValues = cron.minute.values;
  if (cron.minute.wildcard || minValues.length === 0 || minValues.length >= 60) {
    return null;
  }

  const shifted = minValues
    .map((m) => (m + shiftMinutes + 60) % 60)
    .sort((a, b) => a - b);

  // Format cleanly: single value or stepped range if uniform
  let newMinField: string;
  if (shifted.length === 1) {
    newMinField = String(shifted[0]!);
  } else {
    const step = shifted[1]! - shifted[0]!;
    let uniform = step > 1;
    for (let i = 1; i < shifted.length; i++) {
      if (shifted[i]! - shifted[i - 1]! !== step) {
        uniform = false;
        break;
      }
    }
    if (uniform && shifted[shifted.length - 1]! + step >= 60) {
      newMinField = `${shifted[0]}-59/${step}`;
    } else {
      newMinField = shifted.join(',');
    }
  }

  const parts = cron.normalized.split(' ');
  parts[0] = newMinField;
  return parts.join(' ');
}

function getCandidateShifts(expression: string): number[] {
  const parsed = parseCron(expression);
  if (!parsed.ok) return [0];
  const vals = parsed.value.minute.values;
  if (vals.length <= 1) {
    // Prefer shifting within 0..59 (avoid extreme jumps first, check full hour).
    const shifts: number[] = [0];
    for (let i = 1; i < 60; i++) shifts.push(i);
    return shifts;
  }
  // For stepped jobs like */15, shifting past the cadence repeats the same pattern.
  const step = vals.length >= 2 ? vals[1]! - vals[0]! : 60;
  const limit = Math.max(1, Math.min(60, step));
  const shifts: number[] = [];
  for (let i = 0; i < limit; i++) shifts.push(i);
  return shifts;
}

/**
 * Computes a de-conflicted fleet schedule using greedy load-spreading phase shifts
 * on minute offsets. Keeps job frequencies identical while drastically reducing
 * peak concurrency, weighted load, and burstiness.
 */
export function optimizeFleet(
  jobs: FleetJob[],
  options: AuditOptions = {},
): OptimizationResult {
  const before = auditFleet(jobs, options);
  const windowMinutes = before.windowHours * 60;
  const loadArray = new Float64Array(windowMinutes);
  const countArray = new Int32Array(windowMinutes);

  // Order: pinned jobs first (fixed), then highest weight * duration jobs.
  const indexed = jobs.map((job, idx) => ({ job, idx }));
  indexed.sort((a, b) => {
    if (Boolean(a.job.pinned) !== Boolean(b.job.pinned)) {
      return a.job.pinned ? -1 : 1;
    }
    const scoreA = a.job.weight * a.job.durationMinutes;
    const scoreB = b.job.weight * b.job.durationMinutes;
    return scoreB - scoreA;
  });

  // Precompute baseline minute offsets for each job from `before.runs`
  const jobRunsMap = new Map<string, number[]>();
  for (const run of before.runs) {
    const list = jobRunsMap.get(run.jobId);
    if (list) list.push(run.minuteBucket);
    else jobRunsMap.set(run.jobId, [run.minuteBucket]);
  }

  const changesByIndex = new Array<OptimizedJobChange>(jobs.length);
  const optimizedJobs = new Array<FleetJob>(jobs.length);

  for (const { job, idx } of indexed) {
    const baseMinutes = jobRunsMap.get(job.id) ?? [];
    const dur = Math.max(1, Math.round(job.durationMinutes));
    const weight = Math.max(1, Math.min(5, job.weight));

    const place = (shift: number) => {
      for (const m of baseMinutes) {
        const start = m + shift;
        if (start < 0 || start >= windowMinutes) continue;
        const end = Math.min(windowMinutes, start + dur);
        for (let b = start; b < end; b++) {
          loadArray[b] = loadArray[b]! + weight;
          countArray[b] = countArray[b]! + 1;
        }
      }
    };

    if (job.pinned || baseMinutes.length === 0) {
      place(0);
      optimizedJobs[idx] = { ...job };
      changesByIndex[idx] = {
        jobId: job.id,
        jobName: job.name,
        originalExpression: job.expression,
        optimizedExpression: job.expression,
        shiftMinutes: 0,
        changed: false,
        reason: job.pinned ? 'Pinned by operator' : 'No runs in audit window',
      };
      continue;
    }

    const candidates = getCandidateShifts(job.expression);
    const parsed = parseCron(job.expression);
    const minVals = parsed.ok ? parsed.value.minute.values : [];
    const isTopOfHour = minVals.length === 1 && minVals[0] === 0;

    // For a job anchored at :00, test shifts inside [0..59] preserving hour semantics.
    // We wrap inside the same hour when base minute is shifted from minute m to (m+shift)%60.
    let bestShift = 0;
    let bestCost = Number.POSITIVE_INFINITY;

    for (const shift of candidates) {
      const shiftedExpr = shift === 0 ? job.expression : shiftCronMinutes(job.expression, shift);
      if (shift !== 0 && !shiftedExpr) continue;

      let localPeakCount = 0;
      let localPeakLoad = 0;
      let overlapSum = 0;

      for (const m of baseMinutes) {
        const hourBase = Math.floor(m / 60) * 60;
        const minInHour = m % 60;
        const newMin = (minInHour + shift) % 60;
        const start = hourBase + newMin;
        if (start < 0 || start >= windowMinutes) continue;
        const end = Math.min(windowMinutes, start + dur);
        for (let b = start; b < end; b++) {
          const nextCount = countArray[b]! + 1;
          const nextLoad = loadArray[b]! + weight;
          if (nextCount > localPeakCount) localPeakCount = nextCount;
          if (nextLoad > localPeakLoad) localPeakLoad = nextLoad;
          // Quadratic penalty strongly prefers flat concurrency over spikes.
          overlapSum += nextLoad * nextLoad;
        }
      }

      // Slight tie-breaker preferring smaller shifts and avoiding :00 on crowded fleets.
      const topOfHourPenalty = isTopOfHour && shift === 0 ? 0.5 : 0;
      const cost =
        localPeakCount * 1_000_000 +
        localPeakLoad * 10_000 +
        overlapSum +
        shift * 0.01 +
        topOfHourPenalty;

      if (cost < bestCost) {
        bestCost = cost;
        bestShift = shift;
      }
    }

    // Commit chosen shift into load arrays.
    for (const m of baseMinutes) {
      const hourBase = Math.floor(m / 60) * 60;
      const minInHour = m % 60;
      const newMin = (minInHour + bestShift) % 60;
      const start = hourBase + newMin;
      if (start < 0 || start >= windowMinutes) continue;
      const end = Math.min(windowMinutes, start + dur);
      for (let b = start; b < end; b++) {
        loadArray[b] = loadArray[b]! + weight;
        countArray[b] = countArray[b]! + 1;
      }
    }

    const optimizedExpression =
      bestShift === 0
        ? job.expression
        : (shiftCronMinutes(job.expression, bestShift) ?? job.expression);

    optimizedJobs[idx] = { ...job, expression: optimizedExpression };
    changesByIndex[idx] = {
      jobId: job.id,
      jobName: job.name,
      originalExpression: job.expression,
      optimizedExpression,
      shiftMinutes: bestShift,
      changed: bestShift !== 0 && optimizedExpression !== job.expression,
      reason:
        bestShift === 0
          ? 'Already optimally placed'
          : `Shifted +${bestShift}m to avoid overlap spike`,
    };
  }

  const after = auditFleet(optimizedJobs, options);

  const pct = (b: number, a: number) =>
    b > 0 ? Number((((b - a) / b) * 100).toFixed(1)) : 0;

  return {
    before,
    after,
    changes: changesByIndex,
    optimizedJobs,
    peakReductionPercent: pct(before.peakConcurrency, after.peakConcurrency),
    weightedLoadReductionPercent: pct(before.peakWeightedLoad, after.peakWeightedLoad),
    burstinessReductionPercent: pct(before.burstinessScore, after.burstinessScore),
  };
}
