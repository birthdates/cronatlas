import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe } from 'lucide-react';
import {
  detectDstHazards,
  findDstTransitions,
  parseCron,
} from '../../core/index.js';

interface Props {
  expression: string;
  timezone: string;
}

export function DstSimulator({ expression, timezone }: Props) {
  const [year, setYear] = useState(2026);
  const parsed = useMemo(() => parseCron(expression), [expression]);

  const transitions = useMemo(
    () => findDstTransitions(timezone, year),
    [timezone, year],
  );

  const hazards = useMemo(() => {
    if (!parsed.ok) return [];
    return detectDstHazards(parsed.value, timezone, year);
  }, [parsed, timezone, year]);

  return (
    <div>
      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <Globe size={16} color="#fbbf24" />
            DST Transition & Hazard Simulator — <span className="mono">{timezone}</span>
          </h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }} htmlFor="dst-year">
              Year
            </label>
            <select
              id="dst-year"
              className="select-input"
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
            >
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>

        {transitions.length === 0 ? (
          <div className="explain-banner" style={{ borderColor: 'rgba(52,211,153,0.35)' }}>
            <CheckCircle2 size={15} color="#34d399" style={{ verticalAlign: -2, marginRight: 6 }} />
            <strong>{timezone}</strong> does not observe Daylight Saving Time in {year}.
          </div>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Kind</th>
                <th>Before Transition</th>
                <th>After Transition</th>
                <th>Shift</th>
              </tr>
            </thead>
            <tbody>
              {transitions.map((t) => (
                <tr key={t.isoUtc}>
                  <td>
                    <span className={`badge ${t.kind === 'spring-forward' ? 'badge-warn' : 'badge-crit'}`}>
                      {t.kind}
                    </span>
                  </td>
                  <td className="mono">{t.localBefore}</td>
                  <td className="mono">{t.localAfter}</td>
                  <td className="mono">
                    {t.deltaMinutes > 0 ? `+${t.deltaMinutes}m` : `${t.deltaMinutes}m`}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">
            <AlertTriangle size={16} color={hazards.length > 0 ? '#fb7185' : '#34d399'} />
            Hazard Check for <span className="mono">{expression}</span>
          </h2>
          <span className={`badge ${hazards.length > 0 ? 'badge-crit' : 'badge-ok'}`}>
            {hazards.length} hazard{hazards.length === 1 ? '' : 's'}
          </span>
        </div>

        {!parsed.ok ? (
          <div className="error-banner">{parsed.error.message}</div>
        ) : hazards.length === 0 ? (
          <div className="explain-banner" style={{ borderColor: 'rgba(52,211,153,0.3)' }}>
            No skipped or duplicated wall-clock executions detected in {timezone} during {year}.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {hazards.map((h, i) => (
              <div
                key={i}
                style={{
                  padding: '12px 14px',
                  borderRadius: 'var(--radius-sm)',
                  background:
                    h.kind === 'skipped' ? 'rgba(251,191,36,0.08)' : 'rgba(251,113,133,0.08)',
                  border: `1px solid ${
                    h.kind === 'skipped' ? 'rgba(251,191,36,0.35)' : 'rgba(251,113,133,0.35)'
                  }`,
                }}
              >
                <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 6 }}>
                  <span className={`badge ${h.kind === 'skipped' ? 'badge-warn' : 'badge-crit'}`}>
                    {h.kind}
                  </span>
                  <span className="mono" style={{ fontWeight: 600 }}>
                    {h.scheduledLocalTime}
                  </span>
                </div>
                <p style={{ margin: '0 0 6px', fontSize: '0.86rem', color: 'var(--text)' }}>
                  {h.explanation}
                </p>
                {h.occurrencesUtc.length > 0 && (
                  <p className="mono" style={{ margin: '0 0 6px', fontSize: '0.78rem', color: 'var(--rose)' }}>
                    Fires twice: {h.occurrencesUtc.join('  &  ')}
                  </p>
                )}
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                  Recommendation: {h.recommendation}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
