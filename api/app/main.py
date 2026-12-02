"""App factory. Run with: uvicorn app.main:create_app --factory --reload"""

from __future__ import annotations

import os
import warnings
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import UTC, datetime

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from .errors import install_error_handlers
from .models import Base
from .routers import admin, auth, bets, events
from .seed import seed_demo

DEV_SECRET = "matchday-dev-secret-change-me-in-production-0123456789"


def utc_now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


@dataclass
class Settings:
    database_url: str = field(default_factory=lambda: os.getenv("DATABASE_URL", "sqlite:///./matchday.db"))
    jwt_secret: str = field(default_factory=lambda: os.getenv("JWT_SECRET", DEV_SECRET))
    cors_origins: list[str] = field(
        default_factory=lambda: os.getenv("CORS_ORIGINS", "http://localhost:8081,http://localhost:19006").split(",")
    )
    seed: bool = field(default_factory=lambda: os.getenv("SEED_DEMO", "1") == "1")


def create_app(settings: Settings | None = None, clock: Callable[[], datetime] = utc_now) -> FastAPI:
    settings = settings or Settings()
    if settings.jwt_secret == DEV_SECRET and os.getenv("ENV") == "production":
        warnings.warn("JWT_SECRET is the development default. Set a real secret.", stacklevel=2)

    url = settings.database_url
    kwargs: dict = {}
    if url.startswith("sqlite"):
        kwargs["connect_args"] = {"check_same_thread": False}
        if url in ("sqlite://", "sqlite:///:memory:"):
            kwargs["poolclass"] = StaticPool  # one shared in-memory database
    engine = create_engine(url, **kwargs)
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False)

    if settings.seed:
        with sessions() as db:
            seed_demo(db, clock())

    app = FastAPI(
        title="Matchday API",
        version="1.0.0",
        description="Sports betting demo with play credits only. No real money is involved.",
    )
    app.state.settings = settings
    app.state.sessions = sessions
    app.state.clock = clock
    app.state.engine = engine

    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_methods=["*"],
        allow_headers=["Authorization", "Content-Type"],
    )
    install_error_handlers(app)
    for r in (auth.router, events.router, bets.router, admin.router):
        app.include_router(r)

    @app.get("/health", tags=["meta"])
    def health() -> dict:
        return {"status": "ok"}

    @app.get("/", include_in_schema=False)
    def root() -> RedirectResponse:
        return RedirectResponse("/docs")

    return app
