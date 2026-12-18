# CronAtlas Architecture

CronAtlas is structured as a layered TypeScript codebase with a **zero-dependency core engine** shared identically by the interactive React web studio and the Node.js CLI.

```
src/
├── core/                  # Pure, deterministic TypeScript engine (zero runtime deps)
│   ├── types.ts           # Domain types for ASTs, DST hazards, audits, optimization
│   ├── parser.ts          # 5/6-field + @macro + Quartz (L/W/#) parser & validator
│   ├── explainer.ts       # Natural-language cron expression explainer
│   ├── timezone.ts        # Intl-based IANA wall-clock engine & binary-search DST finder
│   ├── scheduler.ts       # Jump-accelerated next-run & window execution generator
│   ├── fleet.ts           # Annotated crontab parser/serializer & concurrency auditor
│   ├── optimizer.ts       # Greedy quadratic-penalty minute-offset stagger optimizer
│   ├── converter.ts       # crontab, systemd, EventBridge, K8s CronJob, GHA exporter
│   └── presets.ts         # Production SRE fleet presets & example expressions
├── cli/                   # Thin Node.js CLI wrapping src/core
│   ├── index.ts           # Subcommands: explain, next, dst, audit, optimize, convert
│   └── format.ts          # Unicode sparklines & terminal table formatters
└── web/                   # Interactive React 19 + Vite studio
    ├── App.tsx            # Top-level view shell & shared IANA timezone state
    └── components/
        ├── ExpressionInspector.tsx
        ├── FleetOptimizer.tsx
        ├── ConcurrencyHeatmap.tsx
        ├── DstSimulator.tsx
        └── FormatConverter.tsx
```

## Key Algorithms

### 1. Exact IANA DST Transition Finder (`timezone.ts`)
Instead of relying on static offset tables or third-party tzdata bundles, CronAtlas leverages the host runtime's `Intl.DateTimeFormat` API (backed by ICU/IANA). It scans a target calendar year in 6-hour steps and binary-searches every offset change down to the exact minute.

- **Spring-forward (`deltaMinutes > 0`)**: Iterates every nonexistent wall-clock minute in the gap and checks `matchesCronParts(cron, wall)`. Any match is reported as a **skipped run hazard**.
- **Fall-back (`deltaMinutes < 0`)**: Iterates every repeated wall-clock minute in the overlap window and verifies whether the cron matches. Any match is reported as a **duplicated run hazard**, including both exact UTC firing instants.

### 2. Fleet Concurrency Auditor (`fleet.ts`)
For a configurable audit window (default 24 hours), every job's executions are expanded into minute buckets (`buckets[0..windowMinutes-1]`). Each run adds `1` to `count` and `weight` (1–5) to `weightedLoad` across `[startBucket, startBucket + durationMinutes)`.

Burstiness is measured as the coefficient of variation (σ / μ) of the weighted load curve—lower values indicate a smoother, flatter workload.

### 3. Greedy Phase-Shift Optimizer (`optimizer.ts`)
The optimizer preserves every job's exact firing frequency while staggering minute offsets inside each hour:

1. Pinned jobs (`pinned: true`) are placed first and never moved.
2. Remaining jobs are sorted descending by `weight × durationMinutes` so the heaviest jobs claim open slots first.
3. For each candidate shift, the optimizer minimizes a lexicographic cost:
   - Peak concurrent job count (highest priority)
   - Peak weighted load
   - Sum of squared loads (`Σ load²`) to flatten spikes across the entire window
   - Minimal shift tie-breaker (and a small penalty for staying at `:00`)
