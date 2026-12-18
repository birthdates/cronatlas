import { useState } from 'react';
import type { ConcurrencyBucket } from '../../core/index.js';

interface Props {
  buckets: ConcurrencyBucket[];
  hours: number;
  title: string;
  accentMode?: 'before' | 'after';
}

function heatColor(count: number, maxCount: number, mode: 'before' | 'after'): string {
  if (count <= 0) return '#111927';
  const ratio = Math.min(1, count / Math.max(1, maxCount));
  if (mode === 'after') {
    if (ratio < 0.4) return '#0f766e';
    if (ratio < 0.75) return '#10b981';
    return '#34d399';
  }
  if (ratio < 0.25) return '#0e7490';
  if (ratio < 0.5) return '#38bdf8';
  if (ratio < 0.75) return '#f59e0b';
  return '#fb7185';
}

export function ConcurrencyHeatmap({
  buckets,
  hours,
  title,
  accentMode = 'before',
}: Props) {
  const [hovered, setHovered] = useState<ConcurrencyBucket | null>(null);
  const rows = Math.min(hours, 24);
  const cols = 60;
  const cellW = 12;
  const cellH = 12;
  const gap = 2;
  const labelW = 46;
  const headerH = 20;

  const maxCount = Math.max(1, ...buckets.map((b) => b.count));
  const svgW = labelW + cols * (cellW + gap);
  const svgH = headerH + rows * (cellH + gap);

  return (
    <div>
      <div className="card-header" style={{ marginBottom: 8 }}>
        <span style={{ fontSize: '0.86rem', fontWeight: 600 }}>{title}</span>
        <span style={{ fontSize: '0.76rem', color: 'var(--text-dim)' }} className="mono">
          peak: {maxCount} concurrent
        </span>
      </div>
      <div className="heatmap-wrap">
        <svg width={svgW} height={svgH} role="img" aria-label={title}>
          {[0, 10, 20, 30, 40, 50, 59].map((m) => (
            <text
              key={m}
              x={labelW + m * (cellW + gap) + cellW / 2}
              y={13}
              textAnchor="middle"
              fill="#64748b"
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              :{String(m).padStart(2, '0')}
            </text>
          ))}

          {Array.from({ length: rows }, (_, h) => (
            <g key={h}>
              <text
                x={labelW - 8}
                y={headerH + h * (cellH + gap) + 9}
                textAnchor="end"
                fill="#64748b"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {String(h).padStart(2, '0')}h
              </text>
              {Array.from({ length: cols }, (_, m) => {
                const idx = h * 60 + m;
                const bucket = buckets[idx];
                if (!bucket) return null;
                return (
                  <rect
                    key={m}
                    x={labelW + m * (cellW + gap)}
                    y={headerH + h * (cellH + gap)}
                    width={cellW}
                    height={cellH}
                    rx={2.5}
                    fill={heatColor(bucket.count, maxCount, accentMode)}
                    onMouseEnter={() => setHovered(bucket)}
                    onMouseLeave={() => setHovered(null)}
                    style={{ cursor: 'crosshair' }}
                  />
                );
              })}
            </g>
          ))}
        </svg>
      </div>
      <div className="heatmap-tooltip">
        {hovered
          ? `${hovered.label}  |  ${hovered.count} concurrent (load ${hovered.weightedLoad})  ${
              hovered.jobs.length > 0 ? `→ ${hovered.jobs.join(', ')}` : '— idle'
            }`
          : 'Hover any minute cell to inspect concurrent jobs.'}
      </div>
    </div>
  );
}
