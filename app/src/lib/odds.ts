// Same rules as api/app/odds.py. Odds are integer hundredths (1.85 = 185), money is integer cents.
// Both sides are tested against shared/odds-cases.json, so the app's bet slip always shows
// exactly what the server will pay. BigInt keeps long accumulators exact.

export const MIN_ODDS = 101;
export const MAX_TOTAL_ODDS = 100_000;

export type LegStatus = 'open' | 'won' | 'lost' | 'void';
export type BetStatus = LegStatus;

/** Multiply decimal odds and round to 2 places, half up. */
export function combineOdds(odds: number[]): number {
  if (odds.length === 0) return 100;
  let product = 1n;
  for (const o of odds) {
    if (!Number.isInteger(o) || o < MIN_ODDS) throw new Error(`odds must be at least ${(MIN_ODDS / 100).toFixed(2)}`);
    product *= BigInt(o);
  }
  const divisor = 100n ** BigInt(odds.length - 1);
  let total = product / divisor;
  if ((product % divisor) * 2n >= divisor) total += 1n;
  return Number(total);
}

/** Stake times total odds, rounded down to the cent. */
export function potentialReturn(stakeCents: number, totalOdds: number): number {
  return Number((BigInt(stakeCents) * BigInt(totalOdds)) / 100n);
}

/** A void leg counts as 1.00; a bet with every leg void is refunded. */
export function settlePayout(stakeCents: number, legs: [LegStatus, number][]): [BetStatus, number] {
  const statuses = new Set(legs.map(([s]) => s));
  if (statuses.has('lost')) return ['lost', 0];
  if (statuses.has('open')) return ['open', 0];
  if (statuses.size === 1 && statuses.has('void')) return ['void', stakeCents];
  const won = legs.filter(([s]) => s === 'won').map(([, o]) => o);
  return ['won', potentialReturn(stakeCents, combineOdds(won))];
}
