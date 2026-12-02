"""The same cases run in the app's TypeScript tests, so both sides always agree on the maths."""

import json
from pathlib import Path

import pytest

from app.odds import combine_odds, potential_return, settle_payout

CASES = json.loads((Path(__file__).parents[2] / "shared" / "odds-cases.json").read_text())


@pytest.mark.parametrize("case", CASES["combine"])
def test_combine_odds(case):
    assert combine_odds(case["odds"]) == case["total"]


@pytest.mark.parametrize("case", CASES["potentialReturn"])
def test_potential_return(case):
    assert potential_return(case["stake"], case["total"]) == case["return"]


@pytest.mark.parametrize("case", CASES["settle"])
def test_settle_payout(case):
    sels = [tuple(s) for s in case["selections"]]
    assert settle_payout(case["stake"], sels) == (case["status"], case["payout"])


def test_odds_below_minimum_rejected():
    with pytest.raises(ValueError):
        combine_odds([100])
