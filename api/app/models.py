"""Database tables. Money is integer cents, odds are integer hundredths, times are naive UTC."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import CheckConstraint, ForeignKey, String
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    __table_args__ = (CheckConstraint("balance_cents >= 0", name="balance_not_negative"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str] = mapped_column(String(200))
    role: Mapped[str] = mapped_column(String(10), default="player")
    balance_cents: Mapped[int] = mapped_column(default=0)
    last_top_up_at: Mapped[datetime | None] = mapped_column(default=None)
    created_at: Mapped[datetime]


class Event(Base):
    __tablename__ = "events"

    id: Mapped[int] = mapped_column(primary_key=True)
    sport: Mapped[str] = mapped_column(String(20), index=True)
    league: Mapped[str] = mapped_column(String(60))
    home: Mapped[str] = mapped_column(String(60))
    away: Mapped[str] = mapped_column(String(60))
    starts_at: Mapped[datetime] = mapped_column(index=True)
    # scheduled | finished | cancelled. "live" is worked out from starts_at, not stored.
    status: Mapped[str] = mapped_column(String(12), default="scheduled")
    odds_home: Mapped[int]
    odds_draw: Mapped[int | None] = mapped_column(default=None)  # None when a draw is impossible
    odds_away: Mapped[int]
    result: Mapped[str | None] = mapped_column(String(5), default=None)  # home | draw | away
    home_score: Mapped[int | None] = mapped_column(default=None)
    away_score: Mapped[int | None] = mapped_column(default=None)

    def odds_for(self, pick: str) -> int | None:
        return {"home": self.odds_home, "draw": self.odds_draw, "away": self.odds_away}.get(pick)


class Bet(Base):
    __tablename__ = "bets"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    stake_cents: Mapped[int]
    total_odds: Mapped[int]
    potential_return_cents: Mapped[int]
    status: Mapped[str] = mapped_column(String(5), default="open")  # open | won | lost | void
    payout_cents: Mapped[int] = mapped_column(default=0)
    placed_at: Mapped[datetime]
    settled_at: Mapped[datetime | None] = mapped_column(default=None)

    selections: Mapped[list[Selection]] = relationship(
        back_populates="bet", cascade="all, delete-orphan", order_by="Selection.id"
    )


class Selection(Base):
    __tablename__ = "selections"

    id: Mapped[int] = mapped_column(primary_key=True)
    bet_id: Mapped[int] = mapped_column(ForeignKey("bets.id"), index=True)
    event_id: Mapped[int] = mapped_column(ForeignKey("events.id"), index=True)
    pick: Mapped[str] = mapped_column(String(5))
    odds: Mapped[int]  # odds when the bet was placed; later odds changes don't affect it
    status: Mapped[str] = mapped_column(String(5), default="open")

    bet: Mapped[Bet] = relationship(back_populates="selections")
    event: Mapped[Event] = relationship()


class Transaction(Base):
    """Every balance change, so a balance can always be explained line by line."""

    __tablename__ = "transactions"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(12))  # welcome | stake | payout | refund | top_up
    amount_cents: Mapped[int]
    balance_after_cents: Mapped[int]
    bet_id: Mapped[int | None] = mapped_column(ForeignKey("bets.id"), default=None)
    created_at: Mapped[datetime]
