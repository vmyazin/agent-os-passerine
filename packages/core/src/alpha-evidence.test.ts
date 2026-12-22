import { it, expect } from 'vitest';
import { alphaOutcome } from './alpha-evidence.js';
const checks = [
  {
    id: 'total',
    expected: '30',
    observed: '30',
    kind: 'automatic' as const,
    passed: true,
  },
];
const record = { proposalId: 'rev', sha: 'commit', baseline: 'passed', checks };
it('never substitutes missing, failed, stale or ambiguous evidence', () => {
  const result = (input: typeof record) =>
    alphaOutcome(input, 'rev', 'commit', ['total']);
  expect(result(record)).toBe('ready');
  expect(result({ ...record, baseline: 'failed' })).toBe('failed');
  expect(result({ ...record, sha: 'old' })).toBe('failed');
  expect(result({ ...record, proposalId: 'stale' })).toBe('failed');
  expect(result({ ...record, checks: [] })).toBe('failed');
  expect(result({ ...record, checks: [...checks, ...checks] })).toBe('failed');
  expect(
    alphaOutcome(
      { ...record, checks: [{ ...checks[0]!, kind: 'manual', passed: null }] },
      'rev',
      'commit',
      ['total'],
    ),
  ).toBe('manual');
  expect(
    alphaOutcome(
      { ...record, checks: [{ ...checks[0]!, passed: false }] },
      'rev',
      'commit',
      ['total'],
    ),
  ).toBe('failed');
});
