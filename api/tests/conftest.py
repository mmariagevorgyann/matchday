from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient

from app import services
from app.main import Settings, create_app
from app.models import Event
from app.security import hash_password

START = datetime(2026, 12, 1, 12, 0)


class Clock:
    """A clock the tests can move forward."""

    def __init__(self) -> None:
        self.now = START

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kw: float) -> None:
        self.now += timedelta(**kw)


@pytest.fixture
def clock() -> Clock:
    return Clock()


@pytest.fixture
def app(clock: Clock):
    return create_app(Settings(database_url="sqlite://", seed=False), clock=clock)


@pytest.fixture
def client(app) -> TestClient:
    return TestClient(app)


def _auth(client: TestClient, email: str, password: str = "password123") -> dict:
    token = client.post("/auth/login", json={"email": email, "password": password}).json()["token"]
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def player(client: TestClient) -> dict:
    res = client.post("/auth/register", json={"email": "sam@example.com", "name": "Sam", "password": "password123"})
    assert res.status_code == 201
    return {"Authorization": f"Bearer {res.json()['token']}"}


@pytest.fixture
def admin(app, client: TestClient, clock: Clock) -> dict:
    with app.state.sessions() as db:
        services.create_user(db, "boss@example.com", "Boss", hash_password("password123"), clock(), role="admin")
        db.commit()
    return _auth(client, "boss@example.com")


@pytest.fixture
def make_event(app, clock: Clock):
    """Insert a match directly. Odds default to home 1.85 / draw 3.40 / away 4.20."""

    def make(
        sport: str = "football", hours: float = 2, home: int = 185, draw: int | None = 340, away: int = 420
    ) -> int:
        if sport != "football":
            draw = None
        with app.state.sessions() as db:
            e = Event(
                sport=sport,
                league="Test League",
                home=f"Home {sport}",
                away=f"Away {sport}",
                starts_at=clock() + timedelta(hours=hours),
                odds_home=home,
                odds_draw=draw,
                odds_away=away,
            )
            db.add(e)
            db.commit()
            return e.id

    return make


def balance(client: TestClient, headers: dict) -> int:
    return client.get("/me", headers=headers).json()["balance_cents"]
