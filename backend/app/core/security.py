import hashlib
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from jose import JWTError, jwt
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from pwdlib.hashers.bcrypt import BcryptHasher
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.session import get_db

# Argon2 is primary; bcrypt is kept so existing hashes still verify.
# verify_and_update() will transparently re-hash old bcrypt passwords to Argon2.
pwd_hasher = PasswordHash((Argon2Hasher(), BcryptHasher()))
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/v1/auth/login", auto_error=False)

GUEST_SCOPE = "guest"


def hash_password(password: str) -> str:
    return pwd_hasher.hash(password)


def verify_password(plain: str, hashed: str) -> tuple[bool, str | None]:
    """Return (is_valid, updated_hash). updated_hash is set when the old hash
    was produced by a deprecated hasher (e.g. bcrypt) and needs persisting."""
    return pwd_hasher.verify_and_update(plain, hashed)


def create_access_token(
    subject: str | int, expires_delta: timedelta | None = None, extra_claims: dict | None = None,
) -> str:
    expire = datetime.now(timezone.utc) + (
        expires_delta or timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    return jwt.encode(
        {**(extra_claims or {}), "sub": str(subject), "exp": expire, "type": "access"},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )


def create_refresh_token(subject: str | int) -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
    return jwt.encode(
        {"sub": str(subject), "exp": expire, "type": "refresh", "jti": secrets.token_hex(16)},
        settings.SECRET_KEY,
        algorithm=settings.ALGORITHM,
    )


def decode_token(token: str) -> dict:
    return jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


@dataclass
class CheckoutUser:
    """A logged-in user, or a guest checkout pass that only sees rows newer than its floors."""

    user: object
    address_floor: int | None = None
    order_floor: int | None = None

    @property
    def is_guest(self) -> bool:
        return self.address_floor is not None


async def _resolve_access_token(token: str | None, db: AsyncSession):
    from app.services.user_service import get_user_by_id

    if token is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    try:
        payload = decode_token(token)
        if payload.get("type") != "access":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid token type",
            )
        user_id = int(payload["sub"])
    except (JWTError, KeyError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        ) from exc

    user = await get_user_by_id(db, user_id)
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found")
    return user, payload


def _is_guest(payload: dict) -> bool:
    return payload.get("scope") == GUEST_SCOPE


async def get_current_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    user, payload = await _resolve_access_token(token, db)
    if _is_guest(payload):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Please log in to your account to continue.",
        )
    return user


async def get_optional_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    """Like get_current_user but returns None for unauthenticated or guest checkout requests."""
    if token is None:
        return None
    try:
        user, payload = await _resolve_access_token(token, db)
    except HTTPException:
        return None
    return None if _is_guest(payload) else user


async def get_checkout_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
) -> CheckoutUser:
    """Accepts full logins and guest checkout passes. Only for checkout endpoints."""
    user, payload = await _resolve_access_token(token, db)
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Inactive user")
    if not _is_guest(payload):
        return CheckoutUser(user=user)
    return CheckoutUser(
        user=user,
        address_floor=int(payload.get("af", 0)),
        order_floor=int(payload.get("of", 0)),
    )


async def get_optional_checkout_user(
    token: str | None = Depends(oauth2_scheme),
    db: AsyncSession = Depends(get_db),
):
    """Like get_optional_user but also accepts guest checkout passes."""
    if token is None:
        return None
    try:
        user, _ = await _resolve_access_token(token, db)
    except HTTPException:
        return None
    return user


async def get_current_active_user(user=Depends(get_current_user)):
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Inactive user")
    return user


async def require_admin(user=Depends(get_current_active_user)):
    if not user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Admin privileges required")
    return user


async def require_staff_or_admin(user=Depends(get_current_active_user)):
    if not (user.is_admin or user.is_staff):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Staff privileges required")
    return user
