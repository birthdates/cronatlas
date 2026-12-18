import { useMemo, useState } from 'react';
import { Copy, Check, Zap } from 'lucide-react';
import {
  FLEET_PRESETS,
  exportCrontab,
  optimizeFleet,
  parseCrontab,
} from '../../core/index.js';
import { ConcurrencyHeatmap } from './ConcurrencyHeatmap';

interface Props {
  timezone: string;
}

export function FleetOptimizer({ timezone }: Props) {
  const [crontabText, setCrontabText] = useState(() => exportCrontab(FLEET_PRESETS[0]!.jobs));
  const [showOptimized, setShowOptimized] = useState(true);
  const [copied, setCopied] = useState(false);

  const jobs = useMemo(() => parseCrontab(crontabText), [crontabText]);
  const result = useMemo(
    () => optimizeFleet(jobs, { timezone, windowHours: 24 }),
    [jobs, timezone],
  );

  const handleCopyOptimized = async () => {
    await navigator.clipboard.writeText(exportCrontab(result.optimizedJobs));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Zap size={16} color="#34d399" />
            Fleet Thundering-Herd Auditor & Auto-Stagger Optimizer
          </h2>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {FLEET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                className="btn"
                onClick={() => setCrontabText(exportCrontab(preset.jobs))}
              >
                {preset.name}
              </button>
            ))}
            <button type="button" className="btn btn-primary" onClick={handleCopyOptimized}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              {copied ? 'Copied!' : 'Copy Optimized Crontab'}
            </button>
          </div>
        </div>

        <textarea
          className="textarea-input"
          value={crontabText}
          onChange={(e) => setCrontabText(e.target.value)}
          spellCheck={false}
          aria-label="Crontab input"
        />

        <div className="grid-4" style={{ marginTop: 14 }}>
          <div className="kpi">
            <div className="kpi-label">Peak Concurrency</div>
            <div className="kpi-value">
              <span style={{ color: 'var(--rose)' }}>{result.before.peakConcurrency}</span>
              <span style={{ color: 'var(--text-dim)', margin: '0 6px' }}>→</span>
              <span style={{ color: 'var(--emerald)' }}>{result.after.peakConcurrency}</span>
            </div>
            <div className="kpi-sub">−{result.peakReductionPercent}% peak jobs</div>
          </div>

          <div className="kpi">
            <div className="kpi-label">Peak Load Score</div>
            <div className="kpi-value">
              <span style={{ color: 'var(--amber)' }}>{result.before.peakWeightedLoad}</span>
              <span style={{ color: 'var(--text-dim)', margin: '0 6px' }}>→</span>
              <span style={{ color: 'var(--emerald)' }}>{result.after.peakWeightedLoad}</span>
            </div>
            <div className="kpi-sub">−{result.weightedLoadReductionPercent}% contention</div>
          </div>

          <div className="kpi">
            <div className="kpi-label">Burstiness Index</div>
            <div className="kpi-value">
              {result.before.burstinessScore}
              <span style={{ color: 'var(--text-dim)', margin: '0 6px' }}>→</span>
              <span style={{ color: 'var(--accent)' }}>{result.after.burstinessScore}</span>
            </div>
            <div className="kpi-sub">−{result.burstinessReductionPercent}% variance</div>
          </div>

          <div className="kpi">
            <div className="kpi-label">DST Risk Jobs</div>
            <div
              className="kpi-value"
              style={{
                color: result.before.dstHazards.length > 0 ? 'var(--amber)' : 'var(--emerald)',
              }}
            >
              {result.before.dstHazards.length}
            </div>
            <div className="kpi-sub">{result.before.totalRuns} total runs / 24h</div>
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">24-Hour Minute-by-Minute Concurrency Heatmap</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`tab-btn ${!showOptimized ? 'active' : ''}`}
              onClick={() => setShowOptimized(false)}
            >
              Before
            </button>
            <button
              type="button"
              className={`tab-btn ${showOptimized ? 'active' : ''}`}
              onClick={() => setShowOptimized(true)}
            >
              After (Optimized)
            </button>
          </div>
        </div>

        <ConcurrencyHeatmap
          buckets={showOptimized ? result.after.buckets : result.before.buckets}
          hours={24}
          title={
            showOptimized
              ? 'Optimized Schedule (Auto-Staggered)'
              : 'Original Schedule (Thundering Herd)'
          }
          accentMode={showOptimized ? 'after' : 'before'}
        />
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Optimization Diff</h2>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Job</th>
              <th>Original</th>
              <th>Optimized</th>
              <th>Shift</th>
              <th>Reason</th>
            </tr>
          </thead>
          <tbody>
            {result.changes.map((c) => (
              <tr key={c.jobId}>
                <td className="mono">{c.jobName}</td>
                <td className="mono" style={{ color: c.changed ? 'var(--rose)' : 'var(--text-muted)' }}>
                  {c.originalExpression}
                </td>
                <td className="mono" style={{ color: c.changed ? 'var(--emerald)' : 'var(--text-muted)' }}>
                  {c.optimizedExpression}
                </td>
                <td className="mono">{c.shiftMinutes > 0 ? `+${c.shiftMinutes}m` : '0m'}</td>
                <td style={{ color: 'var(--text-muted)' }}>{c.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
