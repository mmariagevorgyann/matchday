from __future__ import annotations

from fastapi import APIRouter, Request
from sqlalchemy import select

from .. import services
from ..deps import DB, CurrentUser, Now
from ..errors import AppError
from ..models import User
from ..schemas import LoginIn, RegisterIn, SessionOut, UserOut
from ..security import create_token, hash_password, verify_password

router = APIRouter(tags=["auth"])


@router.post("/auth/register", response_model=SessionOut, status_code=201)
def register(data: RegisterIn, request: Request, db: DB, now: Now) -> SessionOut:
    if db.scalar(select(User).where(User.email == data.email.lower())):
        raise AppError(409, "An account with this email already exists", "email_taken")
    user = services.create_user(db, data.email, data.name, hash_password(data.password), now)
    db.commit()
    token = create_token(user.id, request.app.state.settings.jwt_secret)
    return SessionOut(token=token, user=UserOut.model_validate(user))


@router.post("/auth/login", response_model=SessionOut)
def login(data: LoginIn, request: Request, db: DB) -> SessionOut:
    user = db.scalar(select(User).where(User.email == data.email.lower()))
    if user is None or not verify_password(data.password, user.password_hash):
        raise AppError(401, "Wrong email or password", "invalid_credentials")
    token = create_token(user.id, request.app.state.settings.jwt_secret)
    return SessionOut(token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
def me(user: CurrentUser) -> User:
    return user
