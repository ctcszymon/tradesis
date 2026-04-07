from __future__ import annotations

from datetime import datetime, timedelta
from hashlib import pbkdf2_hmac, sha256
import hmac
import secrets

from fastapi import Depends, Header, HTTPException
from sqlalchemy.orm import Session

from database import get_db
from models import User, UserSession


SESSION_LIFETIME_DAYS = 30
PBKDF2_ITERATIONS = 200_000
DEFAULT_USERS = [
    ("dev", "dev"),
    ("jaroslaw.dzwierzynski@gmail.com", "jarektest"),
    ("konrad.dzwierzynski@gmail.com", "konradtest"),
    ("gabinet.mikstat@gmail.com", "dominiktest"),
]


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _hash_password_with_salt(password: str, salt: bytes) -> str:
    digest = pbkdf2_hmac("sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS)
    return f"{salt.hex()}${digest.hex()}"


def hash_password(password: str) -> str:
    return _hash_password_with_salt(password, secrets.token_bytes(16))


def verify_password(password: str, password_hash: str) -> bool:
    try:
        salt_hex, expected_hex = password_hash.split("$", 1)
    except ValueError:
        return False
    calculated = _hash_password_with_salt(password, bytes.fromhex(salt_hex)).split("$", 1)[1]
    return hmac.compare_digest(calculated, expected_hex)


def create_session_token() -> str:
    return secrets.token_urlsafe(48)


def hash_session_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


def create_user_session(user: User, db: Session) -> str:
    token = create_session_token()
    session = UserSession(
        user_id=user.id,
        token_hash=hash_session_token(token),
        expires_at=datetime.utcnow() + timedelta(days=SESSION_LIFETIME_DAYS),
    )
    db.add(session)
    db.commit()
    return token


def extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        raise HTTPException(status_code=401, detail="Brak autoryzacji.")
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token.strip():
        raise HTTPException(status_code=401, detail="Nieprawidlowy naglowek autoryzacji.")
    return token.strip()


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    token = extract_bearer_token(authorization)
    token_hash = hash_session_token(token)
    session = (
        db.query(UserSession)
        .filter(UserSession.token_hash == token_hash)
        .first()
    )
    if not session or session.expires_at < datetime.utcnow():
        raise HTTPException(status_code=401, detail="Sesja wygasla lub jest nieprawidlowa.")
    user = db.query(User).filter(User.id == session.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="Uzytkownik nie istnieje.")
    return user


def ensure_default_users(db: Session):
    for login, password in DEFAULT_USERS:
        normalized_login = normalize_email(login)
        existing = db.query(User).filter(User.email == normalized_login).first()
        if existing:
            continue
        db.add(User(email=normalized_login, password_hash=hash_password(password)))
    db.commit()
