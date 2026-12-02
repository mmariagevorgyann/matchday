"""Betting rules: placing bets, settling and cancelling events, wallet top-ups.

Every function takes `now` so tests (and the seed script) control the clock.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session, selectinload

from . import odds as odds_math
from .errors import AppError
from .models import Bet, Event, Selection, Transaction, User
from .schemas import BetIn, BetOut, EventIn, EventOut, Odds, Score, SelectionOut

WELCOME_BONUS_CENTS = 100_000  # 1,000.00 play credits
TOP_UP_CENTS = 10_000  # 100.00
TOP_UP_BELOW_CENTS = 1_000  # only when the balance is under 10.00
TOP_UP_COOLDOWN = timedelta(hours=24)


# ---------- views ----------


def event_status(event: Event, now: datetime) -> str:
    if event.status == "scheduled" and event.starts_at <= now:
        return "live"
    return event.status


def event_out(event: Event, now: datetime) -> EventOut:
    status = event_status(event, now)
    score = (
        Score(home=event.home_score, away=event.away_score)
        if event.home_score is not None and event.away_score is not None
        else None
    )
    return EventOut(
        id=event.id,
        sport=event.sport,
        league=event.league,
        home=event.home,
        away=event.away,
        starts_at=event.starts_at,
        status=status,
        bettable=status == "scheduled",
        odds=Odds(home=event.odds_home, draw=event.odds_draw, away=event.odds_away),
        result=event.result,
        score=score,
    )


def bet_out(bet: Bet, now: datetime) -> BetOut:
    return BetOut(
        id=bet.id,
        type="single" if len(bet.selections) == 1 else "accumulator",
        stake_cents=bet.stake_cents,
        total_odds=bet.total_odds,
        potential_return_cents=bet.potential_return_cents,
        status=bet.status,
        payout_cents=bet.payout_cents,
        placed_at=bet.placed_at,
        settled_at=bet.settled_at,
        selections=[
            SelectionOut(event_id=s.event_id, pick=s.pick, odds=s.odds, status=s.status, event=event_out(s.event, now))
            for s in bet.selections
        ],
    )


# ---------- wallet ----------


def _record(db: Session, user: User, kind: str, amount: int, now: datetime, bet_id: int | None = None) -> None:
    db.add(
        Transaction(
            user_id=user.id,
            kind=kind,
            amount_cents=amount,
            balance_after_cents=user.balance_cents,
            bet_id=bet_id,
            created_at=now,
        )
    )


def credit(db: Session, user: User, amount: int, kind: str, now: datetime, bet_id: int | None = None) -> None:
    user.balance_cents += amount
    _record(db, user, kind, amount, now, bet_id)


def create_user(db: Session, email: str, name: str, password_hash: str, now: datetime, role: str = "player") -> User:
    user = User(email=email.lower(), name=name, password_hash=password_hash, role=role, created_at=now)
    db.add(user)
    db.flush()
    credit(db, user, WELCOME_BONUS_CENTS, "welcome", now)
    return user


def top_up(db: Session, user: User, now: datetime) -> User:
    if user.balance_cents >= TOP_UP_BELOW_CENTS:
        raise AppError(409, "Top-ups are only available when your balance is under 10.00", "top_up_not_needed")
    if user.last_top_up_at and now - user.last_top_up_at < TOP_UP_COOLDOWN:
        retry_at = user.last_top_up_at + TOP_UP_COOLDOWN
        raise AppError(
            429,
            "You can top up once every 24 hours",
            "top_up_cooldown",
            {"retry_at": retry_at.isoformat() + "Z"},
        )
    user.last_top_up_at = now
    credit(db, user, TOP_UP_CENTS, "top_up", now)
    db.commit()
    return user


# ---------- bets ----------


def place_bet(db: Session, user: User, data: BetIn, now: datetime) -> Bet:
    ids = [s.event_id for s in data.selections]
    if len(set(ids)) != len(ids):
        raise AppError(400, "Each match can only be in a bet once", "duplicate_event")

    events = {e.id: e for e in db.scalars(select(Event).where(Event.id.in_(ids)))}
    changed = []
    for sel in data.selections:
        event = events.get(sel.event_id)
        if event is None:
            raise AppError(404, f"Match {sel.event_id} not found", "event_not_found", {"event_id": sel.event_id})
        if event_status(event, now) != "scheduled":
            raise AppError(
                409,
                f"Betting is closed for {event.home} v {event.away}",
                "event_closed",
                {"event_id": event.id},
            )
        current = event.odds_for(sel.pick)
        if current is None:
            raise AppError(400, f"{event.sport.title()} matches cannot end in a draw", "invalid_pick")
        if current != sel.odds:
            changed.append({"event_id": event.id, "pick": sel.pick, "odds": current})
    if changed:
        # The player must see and accept new odds before we take their stake.
        raise AppError(409, "Odds have changed. Check the new odds and try again.", "odds_changed", changed)

    total = odds_math.combine_odds(s.odds for s in data.selections)
    if total > odds_math.MAX_TOTAL_ODDS:
        raise AppError(400, "Total odds cannot be more than 1000.00", "odds_too_high")

    # Take the stake in one conditional UPDATE so two quick bets can never overspend the balance.
    taken = db.execute(
        update(User)
        .where(User.id == user.id, User.balance_cents >= data.stake_cents)
        .values(balance_cents=User.balance_cents - data.stake_cents)
    )
    if taken.rowcount != 1:
        db.rollback()
        raise AppError(400, "Not enough credits for this stake", "insufficient_balance")
    db.refresh(user)

    bet = Bet(
        user_id=user.id,
        stake_cents=data.stake_cents,
        total_odds=total,
        potential_return_cents=odds_math.potential_return(data.stake_cents, total),
        placed_at=now,
        selections=[Selection(event_id=s.event_id, pick=s.pick, odds=s.odds) for s in data.selections],
    )
    db.add(bet)
    db.flush()
    _record(db, user, "stake", -data.stake_cents, now, bet.id)
    db.commit()
    return load_bet(db, bet.id)


def load_bet(db: Session, bet_id: int) -> Bet:
    return db.scalars(
        select(Bet).where(Bet.id == bet_id).options(selectinload(Bet.selections).selectinload(Selection.event))
    ).one()


def list_bets(db: Session, user: User, status: str, page: int, page_size: int) -> tuple[list[Bet], int]:
    q = select(Bet).where(Bet.user_id == user.id)
    if status == "open":
        q = q.where(Bet.status == "open")
    elif status == "settled":
        q = q.where(Bet.status != "open")
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    bets = db.scalars(
        q.options(selectinload(Bet.selections).selectinload(Selection.event))
        .order_by(Bet.placed_at.desc(), Bet.id.desc())
        .offset((page - 1) * page_size)
        .limit(page_size)
    ).all()
    return list(bets), total


# ---------- events (admin) ----------


def _check_odds(odds: Odds, sport: str) -> None:
    values = [odds.home, odds.away] + ([odds.draw] if odds.draw is not None else [])
    if any(v < odds_math.MIN_ODDS for v in values):
        raise AppError(400, "Odds must be at least 1.01", "invalid_odds")
    if sport == "football" and odds.draw is None:
        raise AppError(400, "Football matches need draw odds", "invalid_odds")
    if sport != "football" and odds.draw is not None:
        raise AppError(400, f"{sport.title()} matches cannot have draw odds", "invalid_odds")


def create_event(db: Session, data: EventIn, now: datetime) -> Event:
    starts_at = data.starts_at  # naive times are taken as UTC
    if starts_at.tzinfo is not None:
        starts_at = starts_at.astimezone(UTC).replace(tzinfo=None)
    if starts_at <= now:
        raise AppError(400, "Start time must be in the future", "invalid_start")
    if data.home.strip().lower() == data.away.strip().lower():
        raise AppError(400, "Home and away teams must be different", "invalid_teams")
    _check_odds(data.odds, data.sport)
    event = Event(
        sport=data.sport,
        league=data.league.strip(),
        home=data.home.strip(),
        away=data.away.strip(),
        starts_at=starts_at,
        odds_home=data.odds.home,
        odds_draw=data.odds.draw,
        odds_away=data.odds.away,
    )
    db.add(event)
    db.commit()
    return event


def update_odds(db: Session, event: Event, odds: Odds, now: datetime) -> Event:
    if event_status(event, now) != "scheduled":
        raise AppError(409, "Odds can only change before the match starts", "event_closed")
    _check_odds(odds, event.sport)
    event.odds_home, event.odds_draw, event.odds_away = odds.home, odds.draw, odds.away
    db.commit()
    return event


def _resettle_bets(db: Session, event: Event, now: datetime) -> int:
    """Re-check every open bet with a selection on this event. Returns how many bets were settled."""
    bets = db.scalars(
        select(Bet)
        .join(Selection)
        .where(Selection.event_id == event.id, Bet.status == "open")
        .options(selectinload(Bet.selections))
        .distinct()
    ).all()
    settled = 0
    for bet in bets:
        status, payout = odds_math.settle_payout(bet.stake_cents, [(s.status, s.odds) for s in bet.selections])
        if status == "open":
            continue
        bet.status, bet.payout_cents, bet.settled_at = status, payout, now
        if payout:
            user = db.get(User, bet.user_id)
            credit(db, user, payout, "refund" if status == "void" else "payout", now, bet.id)
        settled += 1
    return settled


def settle_event(db: Session, event: Event, home_score: int, away_score: int, now: datetime) -> int:
    if event.status != "scheduled":
        raise AppError(409, "This match has already been settled or cancelled", "already_settled")
    if event.starts_at > now:
        raise AppError(409, "A match cannot be settled before it starts", "not_started")
    if home_score == away_score and event.odds_draw is None:
        raise AppError(400, f"{event.sport.title()} matches cannot end in a draw", "invalid_result")
    result = "home" if home_score > away_score else "away" if away_score > home_score else "draw"
    event.status, event.result = "finished", result
    event.home_score, event.away_score = home_score, away_score
    for sel in db.scalars(select(Selection).where(Selection.event_id == event.id, Selection.status == "open")):
        sel.status = "won" if sel.pick == result else "lost"
    db.flush()
    settled = _resettle_bets(db, event, now)
    db.commit()
    return settled


def cancel_event(db: Session, event: Event, now: datetime) -> int:
    if event.status != "scheduled":
        raise AppError(409, "This match has already been settled or cancelled", "already_settled")
    event.status = "cancelled"
    for sel in db.scalars(select(Selection).where(Selection.event_id == event.id, Selection.status == "open")):
        sel.status = "void"
    db.flush()
    settled = _resettle_bets(db, event, now)
    db.commit()
    return settled
