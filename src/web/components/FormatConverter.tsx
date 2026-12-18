import { useMemo, useState } from 'react';
import { ArrowLeftRight, Check, Copy } from 'lucide-react';
import {
  convertCron,
  parseCron,
  type ConversionTarget,
} from '../../core/index.js';

interface Props {
  expression: string;
  timezone: string;
}

const TARGETS: Array<{ id: ConversionTarget; label: string }> = [
  { id: 'k8s-cronjob', label: 'Kubernetes CronJob' },
  { id: 'github-actions', label: 'GitHub Actions' },
  { id: 'systemd', label: 'systemd Timer' },
  { id: 'aws-eventbridge', label: 'AWS EventBridge' },
  { id: 'crontab', label: 'Standard Crontab' },
];

export function FormatConverter({ expression, timezone }: Props) {
  const [target, setTarget] = useState<ConversionTarget>('k8s-cronjob');
  const [jobName, setJobName] = useState('nightly-backup');
  const [command, setCommand] = useState('/opt/ops/pg-snapshot.sh --compress');
  const [copied, setCopied] = useState(false);

  const parsed = useMemo(() => parseCron(expression), [expression]);
  const converted = useMemo(() => {
    if (!parsed.ok) return null;
    return convertCron(parsed.value, target, { jobName, command, timezone });
  }, [parsed, target, jobName, command, timezone]);

  const handleCopy = async () => {
    if (!converted) return;
    await navigator.clipboard.writeText(converted.output);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="card">
      <div className="card-header">
        <h2 className="card-title">
          <ArrowLeftRight size={16} color="#a78bfa" />
          Cross-Platform Format Converter
        </h2>
        <button type="button" className="btn" onClick={handleCopy} disabled={!converted}>
          {copied ? <Check size={14} /> : <Copy size={14} />}
          {copied ? 'Copied!' : 'Copy Output'}
        </button>
      </div>

      <div className="grid-2" style={{ marginBottom: 14 }}>
        <div>
          <label
            htmlFor="conv-name"
            style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 4 }}
          >
            Job Name
          </label>
          <input
            id="conv-name"
            className="text-input"
            style={{ width: '100%' }}
            value={jobName}
            onChange={(e) => setJobName(e.target.value)}
          />
        </div>
        <div>
          <label
            htmlFor="conv-cmd"
            style={{ display: 'block', fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 4 }}
          >
            Command
          </label>
          <input
            id="conv-cmd"
            className="text-input mono"
            style={{ width: '100%' }}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
          />
        </div>
      </div>

      <div className="tabs" style={{ marginBottom: 12 }}>
        {TARGETS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-btn ${target === t.id ? 'active' : ''}`}
            onClick={() => setTarget(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {!parsed.ok ? (
        <div className="error-banner">{parsed.error.message}</div>
      ) : (
        converted && (
          <>
            <pre className="code-block">{converted.output}</pre>
            {converted.warnings.map((w, i) => (
              <div key={i} className="warn-banner">
                {w}
              </div>
            ))}
          </>
        )
      )}
    </div>
  );
}
