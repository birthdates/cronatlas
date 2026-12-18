import { describe, expect, it } from 'vitest';
import { explainCron, parseCron } from '../src/core/index.js';

function explain(expr: string, tz?: string): string {
  const res = parseCron(expr);
  if (!res.ok) throw new Error(res.error.message);
  return explainCron(res.value, tz);
}

describe('explainCron', () => {
  it('describes common patterns naturally', () => {
    expect(explain('* * * * *')).toBe('Every minute');
    expect(explain('*/15 * * * *')).toBe('Every 15 minutes');
    expect(explain('0 * * * *')).toBe('Every hour on the hour');
    expect(explain('30 2 * * *', 'America/New_York')).toBe('At 02:30 (America/New_York)');
    expect(explain('0 9 * * 1-5')).toContain('Monday through Friday');
    expect(explain('0 18 LW * *')).toContain('last weekday of the month');
    expect(explain('0 10 * * TUE#2')).toContain('second Tuesday of the month');
    expect(explain('0 9 15 * FRI')).toContain(' or ');
  });
});
