/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { combineOdds, potentialReturn, settlePayout, type LegStatus } from '../src/lib/odds';

// The same file drives the Python tests (api/tests/test_odds.py).
const cases = JSON.parse(readFileSync(resolve(__dirname, '../../shared/odds-cases.json'), 'utf8')) as {
  combine: { odds: number[]; total: number }[];
  potentialReturn: { stake: number; total: number; return: number }[];
  settle: { stake: number; selections: [LegStatus, number][]; status: string; payout: number }[];
};

describe('odds maths matches the server', () => {
  it.each(cases.combine)('combines $odds into $total', ({ odds, total }) => {
    expect(combineOdds(odds)).toBe(total);
  });
  it.each(cases.potentialReturn)('stake $stake at $total returns $return', (c) => {
    expect(potentialReturn(c.stake, c.total)).toBe(c.return);
  });
  it.each(cases.settle)('settles to $status paying $payout', (c) => {
    expect(settlePayout(c.stake, c.selections)).toEqual([c.status, c.payout]);
  });
  it('rejects odds under 1.01', () => {
    expect(() => combineOdds([100])).toThrow();
  });
  it('stays exact on a 10-leg accumulator', () => {
    expect(combineOdds(Array(10).fill(150))).toBe(5767); // 1.5^10 = 57.665...
  });
});
