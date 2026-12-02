from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Query
from sqlalchemy import func, select

from .. import services
from ..deps import DB, Now
from ..errors import AppError
from ..models import Event
from ..schemas import EventOut, Sport, SportOut

router = APIRouter(tags=["events"])


@router.get("/sports", response_model=list[SportOut])
def sports(db: DB, now: Now) -> list[SportOut]:
    rows = db.execute(
        select(Event.sport, func.count())
        .where(Event.status == "scheduled", Event.starts_at > now)
        .group_by(Event.sport)
        .order_by(Event.sport)
    ).all()
    return [SportOut(sport=s, upcoming=n) for s, n in rows]


@router.get("/events", response_model=list[EventOut])
def list_events(
    db: DB,
    now: Now,
    sport: Sport | None = None,
    when: Literal["upcoming", "live", "results"] = "upcoming",
    limit: int = Query(50, ge=1, le=100),
) -> list[EventOut]:
    q = select(Event)
    if sport:
        q = q.where(Event.sport == sport)
    if when == "upcoming":
        q = q.where(Event.status == "scheduled", Event.starts_at > now).order_by(Event.starts_at, Event.id)
    elif when == "live":
        q = q.where(Event.status == "scheduled", Event.starts_at <= now).order_by(Event.starts_at, Event.id)
    else:
        q = q.where(Event.status.in_(["finished", "cancelled"])).order_by(Event.starts_at.desc(), Event.id.desc())
    return [services.event_out(e, now) for e in db.scalars(q.limit(limit))]


@router.get("/events/{event_id}", response_model=EventOut)
def get_event(event_id: int, db: DB, now: Now) -> EventOut:
    event = db.get(Event, event_id)
    if event is None:
        raise AppError(404, "Match not found", "event_not_found")
    return services.event_out(event, now)
