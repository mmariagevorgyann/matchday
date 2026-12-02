from __future__ import annotations

from collections.abc import Iterator
from datetime import datetime
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from .errors import AppError
from .models import User
from .security import read_token

bearer = HTTPBearer(auto_error=False)


def get_db(request: Request) -> Iterator[Session]:
    db = request.app.state.sessions()
    try:
        yield db
    finally:
        db.close()


def get_now(request: Request) -> datetime:
    return request.app.state.clock()


def current_user(
    request: Request,
    db: Annotated[Session, Depends(get_db)],
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)],
) -> User:
    if creds is None:
        raise AppError(401, "Sign in to continue", "unauthorized")
    user_id = read_token(creds.credentials, request.app.state.settings.jwt_secret)
    user = db.get(User, user_id) if user_id is not None else None
    if user is None:
        raise AppError(401, "Your session has expired. Please sign in again.", "unauthorized")
    return user


def admin_user(user: Annotated[User, Depends(current_user)]) -> User:
    if user.role != "admin":
        raise AppError(403, "Admins only", "forbidden")
    return user


DB = Annotated[Session, Depends(get_db)]
Now = Annotated[datetime, Depends(get_now)]
CurrentUser = Annotated[User, Depends(current_user)]
AdminUser = Annotated[User, Depends(admin_user)]
