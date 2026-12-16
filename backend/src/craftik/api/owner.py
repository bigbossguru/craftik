import secrets
from typing import Annotated

from fastapi import Depends, Request, Response

from craftik.api.deps import SettingsDep

OWNER_COOKIE = "craftik_owner"
OWNER_COOKIE_MAX_AGE = 31_536_000


def owner_id(request: Request, response: Response, settings: SettingsDep) -> str:
    """Anonymous owner id kept in a cookie: ties uploaded files to one browser without accounts."""
    existing = request.cookies.get(OWNER_COOKIE)
    if existing:
        return existing
    new_id = secrets.token_urlsafe(16)
    response.set_cookie(
        OWNER_COOKIE,
        new_id,
        max_age=OWNER_COOKIE_MAX_AGE,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="strict",
        path="/",
    )
    return new_id


OwnerDep = Annotated[str, Depends(owner_id)]
