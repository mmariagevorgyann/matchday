from __future__ import annotations

from fastapi import APIRouter

from .. import services
from ..deps import DB, AdminUser, Now
from ..errors import AppError
from ..models import Event
from ..schemas import EventIn, EventOut, OddsIn, SettleIn

router = APIRouter(prefix="/admin", tags=["admin"])


def _event(db: DB, event_id: int) -> Event:
    event = db.get(Event, event_id)
    if event is None:
        raise AppError(404, "Match not found", "event_not_found")
    return event


@router.post("/events", response_model=EventOut, status_code=201)
def create_event(data: EventIn, _: AdminUser, db: DB, now: Now) -> EventOut:
    return services.event_out(services.create_event(db, data, now), now)


@router.patch("/events/{event_id}/odds", response_model=EventOut)
def update_odds(event_id: int, data: OddsIn, _: AdminUser, db: DB, now: Now) -> EventOut:
    return services.event_out(services.update_odds(db, _event(db, event_id), data.odds, now), now)


@router.post("/events/{event_id}/settle")
def settle(event_id: int, data: SettleIn, _: AdminUser, db: DB, now: Now) -> dict:
    event = _event(db, event_id)
    settled = services.settle_event(db, event, data.home_score, data.away_score, now)
    return {"event": services.event_out(event, now), "bets_settled": settled}


@router.post("/events/{event_id}/cancel")
def cancel(event_id: int, _: AdminUser, db: DB, now: Now) -> dict:
    event = _event(db, event_id)
    settled = services.cancel_event(db, event, now)
    return {"event": services.event_out(event, now), "bets_settled": settled}
