import { useState } from 'react';
import {
  Activity,
  ArrowLeftRight,
  CalendarClock,
  Globe,
  Sparkles,
  Zap,
} from 'lucide-react';
import { COMMON_TIMEZONES } from '../core/index.js';
import { ExpressionInspector } from './components/ExpressionInspector';
import { DstSimulator } from './components/DstSimulator';
import { FleetOptimizer } from './components/FleetOptimizer';
import { FormatConverter } from './components/FormatConverter';

type Tab = 'inspector' | 'fleet' | 'dst' | 'converter';

export function App() {
  const [tab, setTab] = useState<Tab>('fleet');
  const [expression, setExpression] = useState('30 2 * * *');
  const [timezone, setTimezone] = useState('America/New_York');

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <CalendarClock size={22} />
          </div>
          <div>
            <h1>CronAtlas</h1>
            <p>Cron analyzer, IANA DST simulator, thundering-herd auditor & optimizer</p>
          </div>
        </div>

        <div className="topbar-controls">
          <label
            htmlFor="global-tz"
            style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <Globe size={14} /> Timezone
          </label>
          <select
            id="global-tz"
            className="tz-select mono"
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          >
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz} value={tz}>
                {tz}
              </option>
            ))}
          </select>
        </div>
      </header>

      <nav className="tabs" aria-label="Workspace views">
        <button
          type="button"
          className={`tab-btn ${tab === 'fleet' ? 'active' : ''}`}
          onClick={() => setTab('fleet')}
        >
          <Zap size={15} /> Fleet Optimizer
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'inspector' ? 'active' : ''}`}
          onClick={() => setTab('inspector')}
        >
          <Sparkles size={15} /> Expression Inspector
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'dst' ? 'active' : ''}`}
          onClick={() => setTab('dst')}
        >
          <Activity size={15} /> DST Hazards
        </button>
        <button
          type="button"
          className={`tab-btn ${tab === 'converter' ? 'active' : ''}`}
          onClick={() => setTab('converter')}
        >
          <ArrowLeftRight size={15} /> Converter
        </button>
      </nav>

      <main>
        {tab === 'fleet' && <FleetOptimizer timezone={timezone} />}
        {tab === 'inspector' && (
          <ExpressionInspector
            expression={expression}
            onChangeExpression={setExpression}
            timezone={timezone}
          />
        )}
        {tab === 'dst' && <DstSimulator expression={expression} timezone={timezone} />}
        {tab === 'converter' && (
          <FormatConverter expression={expression} timezone={timezone} />
        )}
      </main>

      <footer className="footer">
        <span>CronAtlas v1.0.0 — Licensed under GNU GPL v3.0</span>
        <a href="https://github.com/birthdates/cronatlas" target="_blank" rel="noreferrer">
          github.com/birthdates/cronatlas
        </a>
      </footer>
    </div>
  );
}
