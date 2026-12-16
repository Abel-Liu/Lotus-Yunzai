import { expect, test } from 'bun:test';
import { hasElapsedCheckinPlanOccurrence } from '../lib/checkin-schedule-runtime.ts';
const at = (time: string) => Date.parse(time + '+08:00');
test('checkin plan catch-up respects local weekly/monthly occurrences and exact midnight', () => {
  for (const [rule, time, expected] of [
    ['0 30 7 * * 3', '2026-12-16T07:29:59', false],
    ['0 30 7 * * 3', '2026-12-16T07:30:00', true],
    ['0 30 7 * * 3', '2026-12-17T08:00:00', false],
    ['0 0 0 16 * *', '2026-12-16T00:00:00', true],
    ['0 0 0 16 * *', '2026-12-15T23:59:59', false],
    ['0 0 0 * * ? *', '2026-12-16T00:00:00', true],
    ['0 0 5 * * *', '2026-12-16T04:59:59', false],
    ['0 0 5 * * *', '2026-12-16T05:00:00', true],
    ['30 7 * * 3', '2026-12-16T08:00:00', true],
    ['0 */10 * * * *', '2026-12-16T00:10:00', true],
    ['not a cron', '2026-12-16T08:00:00', false],
  ] as const) expect(hasElapsedCheckinPlanOccurrence(rule, at(time))).toBe(expected);
});
