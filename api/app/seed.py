"""Demo data: fictional teams and players, matches around `now`, and a bet history for the demo account.

Bets are placed and settled through the real service functions, so the seeded balances and
ledger follow exactly the same rules as live play.
"""

from __future__ import annotations

import random
from datetime import datetime, timedelta

from sqlalchemy import select
from sqlalchemy.orm import Session

from . import services
from .models import Event, User
from .schemas import BetIn, SelectionIn
from .security import hash_password

DEMO_PASSWORD = "demo1234"
ADMIN_EMAIL = "admin@matchday.dev"
PLAYER_EMAIL = "fan@matchday.dev"

FOOTBALL = {
    "Premier Division": [
        "Riverside FC",
        "Northgate United",
        "Harbour Town",
        "Ashford Rovers",
        "Kingsbridge City",
        "Eastvale Athletic",
    ],
    "Continental Cup": ["Porto Azul", "Real Montaña", "Sporting Lusa", "AC Vittoria", "Dynamo Kurov", "FC Nordheim"],
}
BASKETBALL = {
    "City Hoops League": ["Bay Hawks", "Metro Kings", "Desert Suns", "Lake Wolves", "Summit Bears", "Coast Pilots"]
}
TENNIS = {"Indoor Open": ["L. Moreau", "A. Petrov", "S. Okafor", "J. Lindqvist", "M. Castillo", "K. Tanaka"]}


def _odds(p: float, margin: float = 1.06) -> int:
    return max(101, round(100 / (p * margin)))


def _make_event(rng: random.Random, sport: str, league: str, home: str, away: str, starts_at: datetime) -> Event:
    if sport == "football":
        ph = rng.uniform(0.25, 0.55)
        pd = rng.uniform(0.22, 0.30)
        pa = 1 - ph - pd
        return Event(
            sport=sport,
            league=league,
            home=home,
            away=away,
            starts_at=starts_at,
            odds_home=_odds(ph),
            odds_draw=_odds(pd),
            odds_away=_odds(pa),
        )
    ph = rng.uniform(0.3, 0.7)
    return Event(
        sport=sport,
        league=league,
        home=home,
        away=away,
        starts_at=starts_at,
        odds_home=_odds(ph),
        odds_draw=None,
        odds_away=_odds(1 - ph),
    )


def _score(rng: random.Random, event: Event) -> tuple[int, int]:
    if event.sport == "football":
        return rng.randint(0, 3), rng.randint(0, 3)
    if event.sport == "basketball":
        h, a = rng.randint(88, 121), rng.randint(88, 121)
        return (h, a) if h != a else (h + 3, a)
    return (2, rng.randint(0, 1)) if rng.random() < 0.5 else (rng.randint(0, 1), 2)  # sets


def _fixtures(rng: random.Random, sport: str, leagues: dict[str, list[str]]):
    for league, teams in leagues.items():
        shuffled = teams[:]
        rng.shuffle(shuffled)
        for i in range(0, len(shuffled) - 1, 2):
            yield sport, league, shuffled[i], shuffled[i + 1]


def seed_demo(db: Session, now: datetime) -> None:
    if db.scalar(select(User.id).limit(1)) is not None:
        return
    rng = random.Random(7)
    pw = hash_password(DEMO_PASSWORD)
    services.create_user(db, ADMIN_EMAIL, "Match Admin", pw, now, role="admin")
    fan = services.create_user(db, PLAYER_EMAIL, "Demo Fan", pw, now - timedelta(days=10))
    rivals = [
        services.create_user(db, f"{n.lower()}@matchday.dev", n, pw, now - timedelta(days=10))
        for n in ("Ani", "Lucas", "Priya", "Tomasz")
    ]
    db.commit()

    sports = [("football", FOOTBALL), ("basketball", BASKETBALL), ("tennis", TENNIS)]

    # Finished matches from the last few days, with settled bets.
    past: list[Event] = []
    for day in (4, 3, 2, 1):
        for sport, leagues in sports:
            for s, league, home, away in _fixtures(rng, sport, leagues):
                start = (now - timedelta(days=day)).replace(minute=0, second=0, microsecond=0) + timedelta(
                    hours=rng.choice([0, 2, 4])
                )
                past.append(_make_event(rng, s, league, home, away, start))
    # Two matches in play right now, and a week of upcoming fixtures.
    live = [
        _make_event(
            rng, "football", "Premier Division", "Westbrook Albion", "Millford Town", now - timedelta(minutes=35)
        ),
        _make_event(
            rng, "basketball", "City Hoops League", "Harbor Comets", "River Storm", now - timedelta(minutes=20)
        ),
    ]
    upcoming: list[Event] = []
    for day in range(0, 7):
        for sport, leagues in sports:
            if day % 2 and sport == "tennis":
                continue
            for s, league, home, away in _fixtures(rng, sport, leagues):
                hours = 3 + day * 24 + rng.choice([0, 2, 5, 7])
                start = (now + timedelta(hours=hours)).replace(minute=rng.choice([0, 30]), second=0, microsecond=0)
                upcoming.append(_make_event(rng, s, league, home, away, start))
    db.add_all(past + live + upcoming)
    db.commit()

    def bet(user: User, events: list[Event], picks: list[str], stake: int, at: datetime) -> None:
        sels = [SelectionIn(event_id=e.id, pick=p, odds=e.odds_for(p)) for e, p in zip(events, picks, strict=True)]
        services.place_bet(db, user, BetIn(stake_cents=stake, selections=sels), at)

    def pick(e: Event) -> str:
        options = ["home", "away"] + (["draw"] if e.odds_draw else [])
        return rng.choice(options)

    players = [fan, *rivals]
    for e in past:
        placed = e.starts_at - timedelta(hours=2)
        for user in rng.sample(players, k=2):
            bet(user, [e], [pick(e)], rng.choice([500, 1000, 2000, 2500, 5000]), placed)
    for i in range(0, len(past) - 2, 5):  # a few accumulators
        group = past[i : i + 3]
        bet(fan, group, [pick(e) for e in group], 1000, min(e.starts_at for e in group) - timedelta(hours=3))
    for e in past:
        h, a = _score(rng, e)
        services.settle_event(db, e, h, a, e.starts_at + timedelta(hours=2))
    # Open bets: one on a live match, two on upcoming ones.
    bet(fan, [live[0]], ["home"], 1500, now - timedelta(hours=1))
    bet(fan, upcoming[:2], [pick(upcoming[0]), pick(upcoming[1])], 2000, now - timedelta(minutes=10))
    bet(fan, [upcoming[3]], [pick(upcoming[3])], 1000, now - timedelta(minutes=5))
