import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  FLEET_PRESETS,
  optimizeFleet,
  detectDstHazards,
  parseCron,
} from '../dist-cli/core/index.js';

const outDir = resolve(process.cwd(), 'docs/assets');
mkdirSync(outDir, { recursive: true });

function heatColor(count, maxCount, mode) {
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

function renderHeatmapPanel(buckets, maxCount, mode, offsetX, offsetY, title, subtitle) {
  const cellW = 7;
  const cellH = 8;
  const gap = 1;
  const labelW = 30;
  const lines = [];

  lines.push(`<text x="${offsetX}" y="${offsetY - 22}" fill="#e6edf7" font-size="13" font-weight="600" font-family="Inter, -apple-system, sans-serif">${title}</text>`);
  lines.push(`<text x="${offsetX}" y="${offsetY - 6}" fill="#93a4bd" font-size="10.5" font-family="JetBrains Mono, monospace">${subtitle}</text>`);

  for (let h = 0; h < 24; h++) {
    if (h % 3 === 0) {
      lines.push(`<text x="${offsetX + labelW - 6}" y="${offsetY + h * (cellH + gap) + 7}" text-anchor="end" fill="#64748b" font-size="9" font-family="JetBrains Mono, monospace">${String(h).padStart(2, '0')}h</text>`);
    }
    for (let m = 0; m < 60; m++) {
      const b = buckets[h * 60 + m];
      const fill = heatColor(b.count, maxCount, mode);
      lines.push(`<rect x="${offsetX + labelW + m * (cellW + gap)}" y="${offsetY + h * (cellH + gap)}" width="${cellW}" height="${cellH}" rx="1.5" fill="${fill}"/>`);
    }
  }
  return lines.join('\n');
}

const preset = FLEET_PRESETS[0];
const result = optimizeFleet(preset.jobs, { timezone: preset.timezone, windowHours: 24 });
const sharedMax = Math.max(1, result.before.peakConcurrency, result.after.peakConcurrency);

const heatmapSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1120" height="335" viewBox="0 0 1120 335">
  <rect width="1120" height="335" rx="14" fill="#0b0f17"/>
  <rect x="1" y="1" width="1118" height="333" rx="13" fill="none" stroke="#243047"/>
  <text x="28" y="34" fill="#e6edf7" font-size="17" font-weight="700" font-family="Inter, -apple-system, sans-serif">CronAtlas — 24-Hour Concurrency Heatmap (Before vs. After Auto-Stagger)</text>
  <text x="28" y="54" fill="#93a4bd" font-size="11.5" font-family="JetBrains Mono, monospace">Peak: ${result.before.peakConcurrency} -&gt; ${result.after.peakConcurrency} concurrent (-${result.peakReductionPercent}%)  |  Load Score: ${result.before.peakWeightedLoad} -&gt; ${result.after.peakWeightedLoad} (-${result.weightedLoadReductionPercent}%)  |  Burstiness: ${result.before.burstinessScore} -&gt; ${result.after.burstinessScore} (-${result.burstinessReductionPercent}%)</text>
  ${renderHeatmapPanel(
    result.before.buckets,
    sharedMax,
    'before',
    28,
    102,
    'Before Optimization (Thundering Herd)',
    `peak ${result.before.peakConcurrency} jobs colliding at ${result.before.peakTimestampLabel}`,
  )}
  ${renderHeatmapPanel(
    result.after.buckets,
    sharedMax,
    'after',
    576,
    102,
    'After Optimization (Auto-Staggered)',
    `peak ${result.after.peakConcurrency} jobs • identical frequencies preserved`,
  )}
</svg>`;

writeFileSync(resolve(outDir, 'heatmap-before-after.svg'), heatmapSvg, 'utf8');

const springExpr = parseCron('30 2 * * *');
const fallExpr = parseCron('30 1 * * *');
const springHazards = springExpr.ok ? detectDstHazards(springExpr.value, 'America/New_York', 2026) : [];
const fallHazards = fallExpr.ok ? detectDstHazards(fallExpr.value, 'America/New_York', 2026) : [];

const dstSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="230" viewBox="0 0 960 230">
  <rect width="960" height="230" rx="14" fill="#0b0f17"/>
  <rect x="1" y="1" width="958" height="228" rx="13" fill="none" stroke="#243047"/>
  <text x="28" y="34" fill="#e6edf7" font-size="16" font-weight="700" font-family="Inter, -apple-system, sans-serif">CronAtlas DST Hazard Simulator — America/New_York (2026)</text>

  <rect x="28" y="58" width="438" height="142" rx="10" fill="#151d2e" stroke="rgba(251,191,36,0.45)"/>
  <text x="46" y="84" fill="#fbbf24" font-size="12" font-weight="700" font-family="JetBrains Mono, monospace">SKIPPED RUN  •  SPRING-FORWARD (+60m)</text>
  <text x="46" y="108" fill="#e6edf7" font-size="13" font-family="JetBrains Mono, monospace">cron: 30 2 * * *   (${springHazards[0]?.scheduledLocalTime ?? '2026-03-08 02:30'})</text>
  <line x1="46" y1="138" x2="446" y2="138" stroke="#334566" stroke-width="3"/>
  <rect x="180" y="128" width="130" height="20" rx="4" fill="rgba(251,191,36,0.2)" stroke="#fbbf24" stroke-dasharray="4 3"/>
  <text x="245" y="142" text-anchor="middle" fill="#fbbf24" font-size="10" font-family="JetBrains Mono, monospace">02:00-02:59 GAP</text>
  <text x="46" y="176" fill="#93a4bd" font-size="11" font-family="Inter, sans-serif">Clock jumps 01:59 → 03:00; 02:30 never exists and is skipped.</text>

  <rect x="494" y="58" width="438" height="142" rx="10" fill="#151d2e" stroke="rgba(251,113,133,0.45)"/>
  <text x="512" y="84" fill="#fb7185" font-size="12" font-weight="700" font-family="JetBrains Mono, monospace">DUPLICATED RUN  •  FALL-BACK (-60m)</text>
  <text x="512" y="108" fill="#e6edf7" font-size="13" font-family="JetBrains Mono, monospace">cron: 30 1 * * *   (${fallHazards[0]?.scheduledLocalTime ?? '2026-11-01 01:30'})</text>
  <line x1="512" y1="138" x2="912" y2="138" stroke="#334566" stroke-width="3"/>
  <circle cx="655" cy="138" r="8" fill="#fb7185"/>
  <text x="655" y="124" text-anchor="middle" fill="#fb7185" font-size="9.5" font-family="JetBrains Mono, monospace">05:30Z</text>
  <circle cx="775" cy="138" r="8" fill="#fb7185"/>
  <text x="775" y="124" text-anchor="middle" fill="#fb7185" font-size="9.5" font-family="JetBrains Mono, monospace">06:30Z</text>
  <text x="512" y="176" fill="#93a4bd" font-size="11" font-family="Inter, sans-serif">01:30 occurs twice (EDT &amp; EST); job risks double execution.</text>
</svg>`;

writeFileSync(resolve(outDir, 'dst-hazards.svg'), dstSvg, 'utf8');
console.log('Generated docs/assets/heatmap-before-after.svg and docs/assets/dst-hazards.svg');
