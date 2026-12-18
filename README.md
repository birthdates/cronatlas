# CronAtlas

[![CI](https://github.com/birthdates/cronatlas/actions/workflows/ci.yml/badge.svg)](https://github.com/birthdates/cronatlas/actions/workflows/ci.yml)
[![License: GPL v3](https://img.shields.io/badge/License-GPLv3-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933.svg)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)](tsconfig.json)

**CronAtlas** is an interactive cron expression analyzer, IANA Daylight Saving Time (DST) hazard simulator, thundering-herd fleet auditor, auto-stagger schedule optimizer, and cross-platform format converter — available as both a **modern React web studio** and a **fast Node.js CLI**, powered by a single zero-dependency TypeScript core engine.

## Visual Previews

### 24-Hour Fleet Concurrency Heatmap (Before vs. After Auto-Stagger)
Generated directly from `examples/production.crontab` using `node scripts/generate-previews.mjs`:

![CronAtlas 24-hour concurrency heatmap before and after optimization](docs/assets/heatmap-before-after.svg)

### DST Transition & Hazard Detection (`America/New_York`, 2026)

![CronAtlas DST hazard simulator showing skipped and duplicated runs](docs/assets/dst-hazards.svg)

## Why CronAtlas?

Production schedulers fail in the same three predictable ways:
1. **Thundering herds at `:00`** — dozens of cron jobs fire at `0 * * * *` or `0 2 * * *`, saturating databases, CPU, and network egress.
2. **Silent DST bugs** — spring-forward silently *skips* jobs scheduled at `02:30`; fall-back *double-fires* jobs scheduled at `01:30` without idempotency guards.
3. **Dialect drift** — standard Vixie cron uses OR semantics when both day-of-month and day-of-week are set, whereas systemd uses AND, AWS EventBridge requires `?`, and GitHub Actions forces UTC.

CronAtlas catches all three before they hit production.

## Features

- **Full Cron Parser & Validator** — 5-field standard, 6-field extended (seconds), `@hourly`/`@daily`/`@weekly`/`@monthly`/`@yearly` macros, month/weekday names, wrap-around ranges (`FRI-MON`), and Quartz specials (`L`, `LW`, `L-n`, `nW`, `nL`, `n#m`).
- **Natural-Language Explainer** — instant human-readable breakdown plus semantic pitfall warnings (e.g., DOM+DOW `OR` behavior, top-of-hour pileups).
- **Exact IANA Timezone & DST Simulator** — uses ICU-backed `Intl.DateTimeFormat` with binary-search transition detection down to the exact minute. Flags **skipped** and **duplicated** runs with both UTC firing instants.
- **Fleet Thundering-Herd Auditor** — parses annotated crontabs (`# name=... duration=8m weight=5 pinned=true`), expands every execution over a configurable window, and computes peak concurrency, weighted load, burstiness (σ / μ), and hot spikes.
- **Auto-Stagger Schedule Optimizer** — greedy phase-shift optimization preserves exact firing frequencies and pinned jobs while flattening peak concurrency and contention.
- **Cross-Platform Converter** — exports any expression to `crontab`, `systemd` (`OnCalendar=`), `AWS EventBridge` (`cron(...)`), `Kubernetes CronJob` YAML, or `GitHub Actions` workflow YAML with dialect warnings.

## Quickstart

```bash
git clone https://github.com/birthdates/cronatlas.git
cd cronatlas
npm install
npm run build
```

### Launch the Interactive Web Studio

```bash
npm run dev
```

Open the local Vite URL printed in your terminal to explore the **Fleet Optimizer**, **Expression Inspector**, **DST Hazards**, and **Format Converter** tabs.

### Use the CLI

```bash
# Explain a cron expression in any IANA timezone
node dist-cli/cli/index.js explain "*/15 9-17 * * MON-FRI" --tz America/New_York

# Preview next 10 executions
node dist-cli/cli/index.js next "0 9 * * MON-FRI" --count 10 --tz Europe/London

# Detect DST skipped/duplicated runs for a year
node dist-cli/cli/index.js dst "30 2 * * *" --tz America/New_York --year 2026

# Audit a production crontab
node dist-cli/cli/index.js audit examples/production.crontab --tz America/New_York

# Auto-stagger and write an optimized crontab
node dist-cli/cli/index.js optimize examples/production.crontab --tz America/New_York --out optimized.crontab

# Convert to Kubernetes CronJob, systemd, AWS EventBridge, or GitHub Actions
node dist-cli/cli/index.js convert "0 2 * * *" --to k8s-cronjob --name pg-backup --cmd "/opt/backup.sh"
```

## Example Terminal Output

### `cronatlas optimize examples/production.crontab --tz America/New_York`

```text
CronAtlas Fleet Optimizer — examples/production.crontab (24h window, America/New_York)

  Peak concurrency : 7 -> 2  (71.4% reduction)
  Peak load score  : 23 -> 8  (65.2% reduction)
  Burstiness score : 1.32 -> 0.75  (43.2% reduction)

  Before |▆▆▆▆▇▆█▆▆▆▆▆▇▆▆▆▆▆▆▆▆▆▆▆|
  After  |████████████████████████|

  Schedule Diff:
    ~ postgres-snapshot        0 2 * * *        -> 1 2 * * *        (Shifted +1m to avoid overlap spike)
      billing-reconcile        30 2 * * *       -> 30 2 * * *       (Already optimally placed)
    ~ warehouse-etl-hourly     0 * * * *        -> 9 * * * *        (Shifted +9m to avoid overlap spike)
    ~ search-index-refresh     */15 * * * *     -> 9-59/15 * * * *  (Shifted +9m to avoid overlap spike)
    ~ edge-cache-warmer        */10 * * * *     -> 5-59/10 * * * *  (Shifted +5m to avoid overlap spike)
    ~ metrics-rollup           */5 * * * *      -> 2-59/5 * * * *   (Shifted +2m to avoid overlap spike)
    ~ log-ship-and-prune       0 0 * * *        -> 1 0 * * *        (Shifted +1m to avoid overlap spike)
    ~ tls-cert-audit           0 2 * * *        -> 19 2 * * *       (Shifted +19m to avoid overlap spike)
    ~ fraud-batch-score        0 * * * *        -> 14 * * * *       (Shifted +14m to avoid overlap spike)
      digest-mailer            0 8 * * 1-5      -> 0 8 * * 1-5      (Pinned by operator)
```

### `cronatlas dst "30 2 * * *" --tz America/New_York --year 2026`

```text
Detected 1 DST hazard(s) for "30 2 * * *" in America/New_York (2026):

  [SKIPPED]    2026-03-08 02:30 (spring-forward)
    Clock jumps from 01:59 to 03:00 on 2026-03-08. Local time 02:30 never exists, so this run is silently skipped by most cron daemons.
    Fix: Schedule this job in UTC or shift it outside the 02:00–03:59 DST transition window.
```

## Development & Verification

```bash
npm run typecheck    # Strict TypeScript check
npm run build        # Build web studio (dist/) and CLI (dist-cli/)
npm test             # Run Vitest unit & CLI integration suite
node scripts/generate-previews.mjs  # Regenerate README SVG previews
```

See [docs/architecture.md](docs/architecture.md) for module layout and algorithm details.

## License

This project is licensed under the **GNU General Public License v3.0 (GPL-3.0)**. See [LICENSE](LICENSE) for the full text.
