from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import case, func, select

from .. import services
from ..deps import DB, CurrentUser, Now
from ..errors import AppError
from ..models import Bet, Transaction, User
from ..schemas import BetIn, BetOut, LeaderboardRow, Page, TransactionOut, UserOut

router = APIRouter(tags=["bets"])


def _pages(total: int, page_size: int) -> int:
    return max(1, -(-total // page_size))


@router.post("/bets", response_model=BetOut, status_code=201)
def place_bet(data: BetIn, user: CurrentUser, db: DB, now: Now) -> BetOut:
    return services.bet_out(services.place_bet(db, user, data, now), now)


@router.get("/bets", response_model=Page[BetOut])
def my_bets(
    user: CurrentUser,
    db: DB,
    now: Now,
    status: Literal["all", "open", "settled"] = "all",
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
) -> Page[BetOut]:
    bets, total = services.list_bets(db, user, status, page, page_size)
    return Page[BetOut](
        items=[services.bet_out(b, now) for b in bets],
        page=page,
        page_size=page_size,
        total=total,
        total_pages=_pages(total, page_size),
    )


@router.get("/bets/{bet_id}", response_model=BetOut)
def get_bet(bet_id: int, user: CurrentUser, db: DB, now: Now) -> BetOut:
    bet = db.get(Bet, bet_id)
    if bet is None or bet.user_id != user.id:  # someone else's bet looks the same as a missing one
        raise AppError(404, "Bet not found", "bet_not_found")
    return services.bet_out(services.load_bet(db, bet_id), now)


@router.get("/wallet/transactions", response_model=Page[TransactionOut])
def transactions(
    user: CurrentUser,
    db: DB,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=50),
) -> Page[TransactionOut]:
    q = select(Transaction).where(Transaction.user_id == user.id)
    total = db.scalar(select(func.count()).select_from(q.subquery())) or 0
    rows = db.scalars(
        q.order_by(Transaction.created_at.desc(), Transaction.id.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return Page[TransactionOut](
        items=[TransactionOut.model_validate(r) for r in rows],
        page=page,
        page_size=page_size,
        total=total,
        total_pages=_pages(total, page_size),
    )


@router.post("/wallet/top-up", response_model=UserOut)
def top_up(user: CurrentUser, db: DB, now: Now) -> User:
    return services.top_up(db, user, now)


@router.get("/leaderboard", response_model=list[LeaderboardRow])
def leaderboard(db: DB, limit: int = Query(10, ge=1, le=50)) -> list[LeaderboardRow]:
    profit = func.sum(Bet.payout_cents - Bet.stake_cents)
    rows = db.execute(
        select(
            User.name,
            func.count(Bet.id),
            func.sum(case((Bet.status == "won", 1), else_=0)),
            profit,
        )
        .join(Bet, Bet.user_id == User.id)
        .where(Bet.status != "open")
        .group_by(User.id)
        .order_by(profit.desc(), User.id)
        .limit(limit)
    ).all()
    return [
        LeaderboardRow(rank=i + 1, name=name, settled_bets=n, won_bets=won or 0, profit_cents=p or 0)
        for i, (name, n, won, p) in enumerate(rows)
    ]
