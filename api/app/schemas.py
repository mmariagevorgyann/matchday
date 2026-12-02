"""Request and response shapes."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, PlainSerializer, field_validator

# Stored naive in UTC; always sent with a Z so clients never guess the time zone.
UtcDatetime = Annotated[
    datetime,
    PlainSerializer(lambda d: d.replace(tzinfo=UTC).isoformat().replace("+00:00", "Z"), return_type=str),
]

Pick = Literal["home", "draw", "away"]
Sport = Literal["football", "basketball", "tennis"]


class RegisterIn(BaseModel):
    email: EmailStr
    name: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=8, max_length=128)

    @field_validator("name")
    @classmethod
    def strip_name(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 2:
            raise ValueError("Name must be at least 2 characters")
        return v


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    email: str
    name: str
    role: str
    balance_cents: int


class SessionOut(BaseModel):
    token: str
    user: UserOut


class Odds(BaseModel):
    home: int
    draw: int | None
    away: int


class Score(BaseModel):
    home: int
    away: int


class EventOut(BaseModel):
    id: int
    sport: str
    league: str
    home: str
    away: str
    starts_at: UtcDatetime
    status: Literal["scheduled", "live", "finished", "cancelled"]
    bettable: bool
    odds: Odds
    result: Pick | None
    score: Score | None


class SportOut(BaseModel):
    sport: str
    upcoming: int


class SelectionIn(BaseModel):
    event_id: int
    pick: Pick
    odds: int = Field(ge=101, description="The odds the player saw, in hundredths (1.85 = 185)")


class BetIn(BaseModel):
    stake_cents: int = Field(ge=100, le=50_000, description="1.00 to 500.00 credits")
    selections: list[SelectionIn] = Field(min_length=1, max_length=10)


class SelectionOut(BaseModel):
    event_id: int
    pick: Pick
    odds: int
    status: str
    event: EventOut


class BetOut(BaseModel):
    id: int
    type: Literal["single", "accumulator"]
    stake_cents: int
    total_odds: int
    potential_return_cents: int
    status: str
    payout_cents: int
    placed_at: UtcDatetime
    settled_at: UtcDatetime | None
    selections: list[SelectionOut]


class TransactionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    kind: str
    amount_cents: int
    balance_after_cents: int
    bet_id: int | None
    created_at: UtcDatetime


class Page[T](BaseModel):
    items: list[T]
    page: int
    page_size: int
    total: int
    total_pages: int


class LeaderboardRow(BaseModel):
    rank: int
    name: str
    settled_bets: int
    won_bets: int
    profit_cents: int


class EventIn(BaseModel):
    sport: Sport
    league: str = Field(min_length=2, max_length=60)
    home: str = Field(min_length=2, max_length=60)
    away: str = Field(min_length=2, max_length=60)
    starts_at: datetime
    odds: Odds


class OddsIn(BaseModel):
    odds: Odds


class SettleIn(BaseModel):
    home_score: int = Field(ge=0, le=500)
    away_score: int = Field(ge=0, le=500)
