"""Odds and payout maths.

Odds are stored as integers in hundredths (1.85 -> 185) and money as integer cents,
so no float rounding ever reaches a balance. The React Native app has a TypeScript copy
of these rules; both are checked against the same cases in shared/odds-cases.json.
"""

from __future__ import annotations

from collections.abc import Iterable
from decimal import ROUND_DOWN, ROUND_HALF_UP, Decimal

MIN_ODDS = 101  # 1.01
MAX_TOTAL_ODDS = 100_000  # 1000.00


def combine_odds(odds: Iterable[int]) -> int:
    """Multiply decimal odds for an accumulator and round to 2 places (half up)."""
    total = Decimal(1)
    for o in odds:
        if o < MIN_ODDS:
            raise ValueError(f"odds must be at least {MIN_ODDS / 100:.2f}")
        total *= Decimal(o) / 100
    return int((total * 100).quantize(Decimal(1), rounding=ROUND_HALF_UP))


def potential_return(stake_cents: int, total_odds: int) -> int:
    """Stake times total odds, rounded down to the cent (the house never rounds up)."""
    return int((Decimal(stake_cents) * total_odds / 100).quantize(Decimal(1), rounding=ROUND_DOWN))


def settle_payout(stake_cents: int, selections: Iterable[tuple[str, int]]) -> tuple[str, int]:
    """Work out a bet's outcome from its selections.

    `selections` is (status, odds) pairs where status is won, lost, void or open.
    Returns (bet_status, payout_cents). A void selection counts as odds 1.00;
    a bet with every selection void is refunded.
    """
    items = list(selections)
    statuses = {s for s, _ in items}
    if "lost" in statuses:
        return "lost", 0
    if "open" in statuses:
        return "open", 0
    if statuses == {"void"}:
        return "void", stake_cents
    won = [o for s, o in items if s == "won"]
    return "won", potential_return(stake_cents, combine_odds(won))
