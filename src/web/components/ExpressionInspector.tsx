import { useMemo } from 'react';
import { AlertTriangle, CheckCircle2, Clock, Sparkles } from 'lucide-react';
import {
  EXAMPLE_EXPRESSIONS,
  explainCron,
  formatZonedParts,
  getNextRuns,
  getZonedParts,
  parseCron,
} from '../../core/index.js';

interface Props {
  expression: string;
  onChangeExpression: (expr: string) => void;
  timezone: string;
}

export function ExpressionInspector({ expression, onChangeExpression, timezone }: Props) {
  const parsed = useMemo(() => parseCron(expression), [expression]);

  const nextRuns = useMemo(() => {
    if (!parsed.ok) return [];
    return getNextRuns(parsed.value, { count: 10, timezone });
  }, [parsed, timezone]);

  const fieldList = useMemo(() => {
    if (!parsed.ok) return [];
    const c = parsed.value;
    const base = [c.minute, c.hour, c.dayOfMonth, c.month, c.dayOfWeek];
    return c.format === 'extended-6' ? [c.second, ...base] : base;
  }, [parsed]);

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Sparkles size={16} color="#38bdf8" />
            Expression Inspector
          </h2>
          {parsed.ok ? (
            <span className="badge badge-ok">
              <CheckCircle2 size={11} style={{ verticalAlign: -1, marginRight: 4 }} />
              {parsed.value.format}
            </span>
          ) : (
            <span className="badge badge-crit">invalid</span>
          )}
        </div>

        <input
          className="expr-input"
          value={expression}
          onChange={(e) => onChangeExpression(e.target.value)}
          placeholder="*/15 9-17 * * MON-FRI"
          spellCheck={false}
          aria-label="Cron expression"
        />

        <div className="pill-row">
          {EXAMPLE_EXPRESSIONS.map((item) => (
            <button
              key={item.expr}
              type="button"
              className="pill"
              onClick={() => onChangeExpression(item.expr)}
              title={item.note}
            >
              {item.label}: <span className="mono">{item.expr}</span>
            </button>
          ))}
        </div>

        {parsed.ok ? (
          <>
            <div className="explain-banner">
              {explainCron(parsed.value, timezone)}
            </div>
            {parsed.value.warnings.map((w, i) => (
              <div key={i} className="warn-banner">
                <AlertTriangle size={14} style={{ verticalAlign: -2, marginRight: 6 }} />
                {w}
              </div>
            ))}
            <div className="field-grid">
              {fieldList.map((f) => (
                <div key={f.name} className="field-box">
                  <div className="field-box-name">{f.name}</div>
                  <div className="field-box-raw">{f.raw}</div>
                  <div className="field-box-vals">
                    {f.wildcard
                      ? `all (${f.min}–${f.max})`
                      : f.values.length > 0
                        ? `${f.values.slice(0, 12).join(', ')}${f.values.length > 12 ? ` … (${f.values.length} total)` : ''}`
                        : f.notes.join('; ')}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <div className="error-banner">{parsed.error.message}</div>
        )}
      </div>

      {parsed.ok && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Clock size={16} color="#34d399" />
              Next {nextRuns.length} Scheduled Runs ({timezone})
            </h2>
          </div>
          <table className="table">
            <thead>
              <tr>
                <th>#</th>
                <th>Local Wall-Clock ({timezone})</th>
                <th>UTC ISO-8601</th>
                <th>Delta</th>
              </tr>
            </thead>
            <tbody>
              {nextRuns.map((ts, i) => {
                const prev = i > 0 ? nextRuns[i - 1]! : null;
                const diffMin = prev ? Math.round((ts - prev) / 60_000) : null;
                const deltaLabel =
                  diffMin === null
                    ? '—'
                    : diffMin < 60
                      ? `+${diffMin}m`
                      : diffMin < 1440
                        ? `+${(diffMin / 60).toFixed(1)}h`
                        : `+${(diffMin / 1440).toFixed(1)}d`;
                return (
                  <tr key={ts}>
                    <td className="mono" style={{ color: 'var(--text-dim)' }}>
                      {i + 1}
                    </td>
                    <td className="mono">{formatZonedParts(getZonedParts(ts, timezone))}</td>
                    <td className="mono" style={{ color: 'var(--text-muted)' }}>
                      {new Date(ts).toISOString()}
                    </td>
                    <td className="mono" style={{ color: 'var(--emerald)' }}>
                      {deltaLabel}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
