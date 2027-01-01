"""Authentication and authorization service using bcrypt and JWT."""

from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
import hashlib
import math
import secrets
import smtplib
from typing import List, Optional, Tuple

import bcrypt
import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import EmailLoginCode, PasswordResetToken, RevokedToken, User
from app.schemas import UserLogin, UserPreferencesUpdate, UserRegister
from app.utils.logger import get_logger

logger = get_logger(__name__)
security_scheme = HTTPBearer(auto_error=False)


def hash_password(password: str) -> str:
    """Hash a plaintext password with bcrypt."""
    salt = bcrypt.gensalt(rounds=12)
    return bcrypt.hashpw(password.encode("utf-8"), salt).decode("utf-8")


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against a stored bcrypt hash."""
    try:
        return bcrypt.checkpw(
            plain_password.encode("utf-8"),
            hashed_password.encode("utf-8"),
        )
    except ValueError:
        return False


def create_access_token(
    user_id: int, email: str, remember_me: bool = True
) -> str:
    """Generate a signed JWT access token (30 days when remember_me is True)."""
    settings = get_settings()
    now = datetime.now(timezone.utc)
    ttl_minutes = (
        settings.JWT_REMEMBER_EXPIRE_MINUTES
        if remember_me
        else settings.JWT_EXPIRE_MINUTES
    )
    expire = now + timedelta(minutes=ttl_minutes)
    payload = {
        "sub": str(user_id),
        "email": email,
        "jti": secrets.token_hex(12),
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
    }
    return jwt.encode(payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)


def decode_access_token(token: str) -> dict:
    """Decode and validate a JWT access token."""
    settings = get_settings()
    try:
        return jwt.decode(
            token,
            settings.JWT_SECRET_KEY,
            algorithms=[settings.JWT_ALGORITHM],
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired. Please log in again.",
        ) from exc
    except jwt.InvalidTokenError as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication token.",
        ) from exc


def register_user(db: Session, payload: UserRegister) -> User:
    """Register a new user with hashed password."""
    normalized_email = payload.email.strip().lower()
    existing = db.query(User).filter(User.email == normalized_email).first()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = User(
        full_name=payload.full_name.strip(),
        email=normalized_email,
        hashed_password=hash_password(payload.password),
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Registered new user id=%s", user.id)
    return user


def authenticate_user(db: Session, payload: UserLogin) -> User:
    """Validate credentials and return the authenticated user."""
    normalized_email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == normalized_email).first()
    if not user:
        logger.warning("Failed login attempt for email=%s", normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.hashed_password:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This account uses Google Sign-In. Please click 'Continue with Google'.",
        )
    if not verify_password(payload.password, user.hashed_password):
        logger.warning("Failed login attempt for email=%s", normalized_email)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Account is deactivated.",
        )
    logger.info("Authenticated user id=%s", user.id)
    return user


def verify_google_credential(credential: str) -> dict:
    """Verify a Google Identity Services ID token against GOOGLE_CLIENT_ID."""
    settings = get_settings()
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    if not client_id or client_id.startswith("your-google-client-id"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "GOOGLE_CLIENT_ID is not configured on the server. "
                "Add a Google OAuth 2.0 Web Client ID to backend/.env."
            ),
        )
    try:
        idinfo = google_id_token.verify_oauth2_token(
            credential,
            google_requests.Request(),
            client_id,
        )
    except ValueError as exc:
        logger.warning("Invalid Google ID token: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Google sign-in token.",
        ) from exc

    if idinfo.get("iss") not in ("accounts.google.com", "https://accounts.google.com"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Unrecognized Google token issuer.",
        )
    if not idinfo.get("email_verified") or not idinfo.get("email"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Google account email is not verified.",
        )
    return idinfo


def authenticate_with_google(db: Session, credential: str) -> User:
    """Authenticate or provision a user from a verified Google/Gmail ID token."""
    idinfo = verify_google_credential(credential)
    google_sub = str(idinfo["sub"])
    normalized_email = str(idinfo["email"]).strip().lower()
    full_name = (idinfo.get("name") or normalized_email.split("@")[0]).strip()[:120]
    avatar_url = idinfo.get("picture")

    user = db.query(User).filter(User.google_sub == google_sub).first()
    if not user:
        user = db.query(User).filter(User.email == normalized_email).first()

    if user:
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated.",
            )
        if not user.google_sub:
            user.google_sub = google_sub
        if avatar_url and not user.avatar_url:
            user.avatar_url = avatar_url
        db.add(user)
        db.commit()
        db.refresh(user)
        logger.info("Authenticated existing user id=%s via Google", user.id)
        return user

    user = User(
        full_name=full_name,
        email=normalized_email,
        hashed_password="",
        auth_provider="google",
        google_sub=google_sub,
        avatar_url=avatar_url,
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Provisioned new user id=%s via Google/Gmail", user.id)
    return user


def revoke_access_token(db: Session, raw_token: str) -> None:
    """Persistently blacklist a signed JWT token until expiration."""
    token_hash = hashlib.sha256(raw_token.encode("utf-8")).hexdigest()
    existing = db.query(RevokedToken).filter(RevokedToken.token_hash == token_hash).first()
    if existing:
        return
    expires_at = None
    try:
        claims = decode_access_token(raw_token)
        exp_ts = claims.get("exp")
        if exp_ts:
            expires_at = datetime.fromtimestamp(int(exp_ts), tz=timezone.utc)
    except HTTPException:
        pass
    db.add(RevokedToken(token_hash=token_hash, expires_at=expires_at))
    db.commit()


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(security_scheme),
    db: Session = Depends(get_db),
) -> User:
    """FastAPI dependency that resolves the authenticated User from Bearer JWT."""
    if not credentials or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials were not provided.",
        )
    token_hash = hashlib.sha256(credentials.credentials.encode("utf-8")).hexdigest()
    revoked = db.query(RevokedToken).filter(RevokedToken.token_hash == token_hash).first()
    if revoked:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session has been logged out. Please sign in again.",
        )
    claims = decode_access_token(credentials.credentials)
    user_id = claims.get("sub")
    if not user_id or not str(user_id).isdigit():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token subject.",
        )
    user = db.query(User).filter(User.id == int(user_id)).first()
    if not user or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User account not found or inactive.",
        )
    return user


def update_user_preferences(
    db: Session, user: User, payload: UserPreferencesUpdate
) -> User:
    """Update user profile name or voice preferences."""
    if payload.full_name is not None:
        user.full_name = payload.full_name.strip()
    if payload.voice_preferences is not None:
        user.voice_preferences = payload.voice_preferences.model_dump()
    db.add(user)
    db.commit()
    db.refresh(user)
    return user


def _hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _require_smtp_configured() -> None:
    """Ensure SMTP credentials are set before attempting email verification delivery."""
    settings = get_settings()
    if (
        not settings.SMTP_HOST.strip()
        or not settings.SMTP_USER.strip()
        or not settings.SMTP_PASSWORD.replace(" ", "").strip()
    ):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Gmail / SMTP email delivery is not configured on the server. "
                "Add SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_USER, and SMTP_PASSWORD "
                "(your Gmail App Password) to backend/.env to send verification codes to Gmail."
            ),
        )


def _send_reset_email(
    recipient_email: str,
    otp_code: str,
    reset_url: Optional[str] = None,
    raw_token: Optional[str] = None,
    purpose: str = "Password Reset",
) -> bool:
    """Send password reset / change / login verification email via SMTP."""
    _require_smtp_configured()
    settings = get_settings()

    msg = EmailMessage()
    msg["Subject"] = f"ZETESIS AI — {purpose} Verification Code"
    msg["From"] = (
        settings.SMTP_FROM.strip()
        or settings.SMTP_USER.strip()
        or "noreply@jarvis.local"
    )
    msg["To"] = recipient_email

    body_lines = [
        f"You requested a {purpose.lower()} for your ZETESIS AI account.",
        "",
        f"Your 6-digit email verification code (valid for 15 minutes): {otp_code}",
    ]
    if reset_url and raw_token:
        body_lines.extend(
            [
                "",
                f"Or click this direct reset link:\n{reset_url}",
                "",
                f"Or enter the full reset token:\n{raw_token}",
            ]
        )
    body_lines.extend(
        ["", "If you did not request this, you can safely ignore this email."]
    )
    msg.set_content("\n".join(body_lines))

    try:
        with smtplib.SMTP(
            settings.SMTP_HOST.strip(), settings.SMTP_PORT, timeout=10
        ) as server:
            server.starttls()
            server.login(
                settings.SMTP_USER.strip(),
                settings.SMTP_PASSWORD.replace(" ", "").strip(),
            )
            server.send_message(msg)
        logger.info("Sent %s verification email to %s", purpose.lower(), recipient_email)
        return True
    except Exception as exc:
        logger.error("Failed to send verification email: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Unable to send verification email via Gmail/SMTP: {str(exc)}",
        ) from exc


def _create_verification_record(db: Session, user_id: int) -> Tuple[str, str]:
    """Invalidate previous unused tokens and create a new URL token + 6-digit OTP."""
    (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user_id,
            PasswordResetToken.used.is_(False),
        )
        .update({"used": True})
    )

    raw_token = secrets.token_urlsafe(32)
    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=15)

    reset_row = PasswordResetToken(
        user_id=user_id,
        token_hash=_hash_reset_token(raw_token),
        otp_hash=_hash_reset_token(f"{user_id}:{otp_code}"),
        expires_at=expires_at,
        used=False,
    )
    db.add(reset_row)
    db.commit()
    return raw_token, otp_code


def _validate_not_expired(db: Session, record: PasswordResetToken) -> None:
    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)

    if expires_at < datetime.now(timezone.utc):
        record.used = True
        db.add(record)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Verification code or reset token has expired. Please request a new one.",
        )


def request_password_reset(db: Session, email: str) -> Tuple[str, bool]:
    """
    Create a single-use password reset token & 6-digit email verification code
    and send it strictly to the user's email (never returned in the API response).
    """
    _require_smtp_configured()
    settings = get_settings()
    normalized_email = email.strip().lower()
    generic_message = (
        "If an account exists for that email address, a 6-digit verification code and reset link have been sent to your Gmail/email inbox."
    )

    user = (
        db.query(User)
        .filter(User.email == normalized_email, User.is_active.is_(True))
        .first()
    )
    if not user:
        return generic_message, True

    raw_token, otp_code = _create_verification_record(db, user.id)
    base_frontend = settings.FRONTEND_URL.rstrip("/")
    reset_url = f"{base_frontend}/?reset_token={raw_token}"

    _send_reset_email(
        recipient_email=user.email,
        otp_code=otp_code,
        reset_url=reset_url,
        raw_token=raw_token,
        purpose="Password Reset",
    )
    return generic_message, True


def reset_password(
    db: Session,
    new_password: str,
    raw_token: Optional[str] = None,
    verification_code: Optional[str] = None,
    email: Optional[str] = None,
) -> None:
    """Validate a URL reset token or 6-digit email verification code and update password."""
    record: Optional[PasswordResetToken] = None

    if verification_code and verification_code.strip():
        clean_code = verification_code.strip()
        if email:
            user_for_email = (
                db.query(User)
                .filter(User.email == email.strip().lower(), User.is_active.is_(True))
                .first()
            )
            if user_for_email:
                otp_hash = _hash_reset_token(f"{user_for_email.id}:{clean_code}")
                record = (
                    db.query(PasswordResetToken)
                    .filter(
                        PasswordResetToken.user_id == user_for_email.id,
                        PasswordResetToken.otp_hash == otp_hash,
                        PasswordResetToken.used.is_(False),
                    )
                    .first()
                )
        if not record and len(clean_code) >= 16:
            raw_token = clean_code

    if not record and raw_token and raw_token.strip():
        token_hash = _hash_reset_token(raw_token.strip())
        record = (
            db.query(PasswordResetToken)
            .filter(
                PasswordResetToken.token_hash == token_hash,
                PasswordResetToken.used.is_(False),
            )
            .first()
        )

    if not record:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already-used verification code / reset token.",
        )

    _validate_not_expired(db, record)

    user = (
        db.query(User)
        .filter(User.id == record.user_id, User.is_active.is_(True))
        .first()
    )
    if not user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User account not found.",
        )

    user.hashed_password = hash_password(new_password)
    record.used = True
    db.add(user)
    db.add(record)
    db.commit()
    logger.info("Password reset completed for user id=%s", user.id)


def send_change_password_code(db: Session, user: User) -> Tuple[str, bool]:
    """Send a 6-digit verification code to the user's Gmail/email (never exposed in UI)."""
    _require_smtp_configured()
    _, otp_code = _create_verification_record(db, user.id)

    _send_reset_email(
        recipient_email=user.email,
        otp_code=otp_code,
        purpose="Password Change",
    )
    return (
        f"A 6-digit verification code has been sent to {user.email}. Check your inbox.",
        True,
    )


def change_password_with_code(
    db: Session,
    user: User,
    verification_code: str,
    new_password: str,
    current_password: Optional[str] = None,
) -> None:
    """Verify current password (if set) + email OTP code, then update user's password."""
    if user.hashed_password:
        if not current_password or not verify_password(
            current_password, user.hashed_password
        ):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Current password is incorrect.",
            )

    otp_hash = _hash_reset_token(f"{user.id}:{verification_code.strip()}")
    record = (
        db.query(PasswordResetToken)
        .filter(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.otp_hash == otp_hash,
            PasswordResetToken.used.is_(False),
        )
        .first()
    )
    if not record:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already-used email verification code.",
        )

    _validate_not_expired(db, record)

    user.hashed_password = hash_password(new_password)
    record.used = True
    db.add(user)
    db.add(record)
    db.commit()
    logger.info("Password changed with email verification for user id=%s", user.id)


def send_email_login_otp(db: Session, email: str) -> Tuple[str, bool]:
    """Generate and email a 6-digit OTP to Gmail/email (never returned in API response)."""
    _require_smtp_configured()
    normalized_email = email.strip().lower()

    (
        db.query(EmailLoginCode)
        .filter(
            EmailLoginCode.email == normalized_email,
            EmailLoginCode.used.is_(False),
        )
        .update({"used": True})
    )

    otp_code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)

    row = EmailLoginCode(
        email=normalized_email,
        code_hash=_hash_reset_token(f"login:{normalized_email}:{otp_code}"),
        expires_at=expires_at,
        used=False,
    )
    db.add(row)
    db.commit()

    _send_reset_email(
        recipient_email=normalized_email,
        otp_code=otp_code,
        purpose="Direct Sign-In",
    )
    return (
        f"A 6-digit sign-in verification code has been sent to {normalized_email}. Check your Gmail/email inbox.",
        True,
    )


def verify_email_login_otp(
    db: Session,
    email: str,
    verification_code: str,
    full_name: Optional[str] = None,
) -> User:
    """Verify a 6-digit email OTP and sign in (or provision) the user."""
    normalized_email = email.strip().lower()
    code_hash = _hash_reset_token(
        f"login:{normalized_email}:{verification_code.strip()}"
    )

    record = (
        db.query(EmailLoginCode)
        .filter(
            EmailLoginCode.email == normalized_email,
            EmailLoginCode.code_hash == code_hash,
            EmailLoginCode.used.is_(False),
        )
        .first()
    )
    if not record:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or already-used sign-in verification code.",
        )

    expires_at = record.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        record.used = True
        db.add(record)
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Sign-in verification code has expired. Request a new code.",
        )

    record.used = True
    db.add(record)

    user = db.query(User).filter(User.email == normalized_email).first()
    if user:
        if not user.is_active:
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated.",
            )
        db.commit()
        db.refresh(user)
        logger.info("Authenticated existing user id=%s via email OTP", user.id)
        return user

    display_name = (full_name or normalized_email.split("@")[0]).strip()[:120]
    user = User(
        full_name=display_name,
        email=normalized_email,
        hashed_password="",
        auth_provider="email_otp",
        is_active=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Provisioned new user id=%s via direct email OTP", user.id)
    return user


# ==========================================
# Face Recognition Biometric Authentication
# ==========================================
FACE_DESCRIPTOR_DIM = 128
FACE_MATCH_THRESHOLD = 0.48


def _normalize_face_descriptor(raw: List[float]) -> List[float]:
    """Validate finite 128-D face vector and L2-normalize for consistent matching."""
    if not isinstance(raw, list) or len(raw) != FACE_DESCRIPTOR_DIM:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Face descriptor must contain exactly {FACE_DESCRIPTOR_DIM} values.",
        )
    cleaned: List[float] = []
    for val in raw:
        fval = float(val)
        if not math.isfinite(fval):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Face descriptor contains non-finite values.",
            )
        cleaned.append(fval)

    norm = math.sqrt(sum(v * v for v in cleaned))
    if norm < 1e-6:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid blank face descriptor captured. Please retry in good lighting.",
        )
    return [round(v / norm, 6) for v in cleaned]


def _euclidean_distance(vec_a: List[float], vec_b: List[float]) -> float:
    return math.sqrt(sum((a - b) ** 2 for a, b in zip(vec_a, vec_b)))


def enroll_user_face(
    db: Session,
    user: User,
    descriptors: List[List[float]],
) -> User:
    """Compute a normalized centroid face descriptor from captured samples and save it."""
    if not descriptors:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="At least one face scan sample is required.",
        )

    normalized_samples = [_normalize_face_descriptor(sample) for sample in descriptors]
    averaged = [
        sum(sample[i] for sample in normalized_samples) / len(normalized_samples)
        for i in range(FACE_DESCRIPTOR_DIM)
    ]
    centroid = _normalize_face_descriptor(averaged)

    # Verify captured frames actually come from the same face (anti-glitch guard)
    for sample in normalized_samples:
        if _euclidean_distance(sample, centroid) > 0.35:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Face captures were inconsistent. Keep your face steady and well-lit, then try again.",
            )

    user.face_descriptor = centroid
    user.face_enabled = True
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Enrolled Face ID for user id=%s", user.id)
    return user


def disable_user_face(db: Session, user: User) -> User:
    """Remove stored biometric face descriptor for a user."""
    user.face_descriptor = None
    user.face_enabled = False
    db.add(user)
    db.commit()
    db.refresh(user)
    logger.info("Disabled Face ID for user id=%s", user.id)
    return user


def authenticate_with_face(
    db: Session,
    descriptor: List[float],
    email: Optional[str] = None,
) -> User:
    """Match a live 128-D face descriptor against enrolled user(s)."""
    probe = _normalize_face_descriptor(descriptor)

    if email:
        normalized_email = email.strip().lower()
        user = db.query(User).filter(User.email == normalized_email).first()
        if not user or not user.face_enabled or not user.face_descriptor:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Face ID is not enrolled for this email yet. Sign in once and enroll Face ID in Settings.",
            )
        if not user.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Account is deactivated.",
            )
        stored = _normalize_face_descriptor(user.face_descriptor)
        dist = _euclidean_distance(probe, stored)
        if dist > FACE_MATCH_THRESHOLD:
            logger.warning("Face login mismatch for user id=%s dist=%.3f", user.id, dist)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Face did not match this account. Ensure good lighting and look directly at the camera.",
            )
        logger.info("Authenticated user id=%s via Face ID (dist=%.3f)", user.id, dist)
        return user

    candidates = (
        db.query(User)
        .filter(User.is_active.is_(True), User.face_enabled.is_(True))
        .all()
    )
    enrolled = [c for c in candidates if isinstance(c.face_descriptor, list) and len(c.face_descriptor) == FACE_DESCRIPTOR_DIM]
    if not enrolled:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No account has Face ID enrolled yet. Sign in first and enable Face ID in Settings.",
        )

    scored = sorted(
        ((_euclidean_distance(probe, _normalize_face_descriptor(u.face_descriptor)), u) for u in enrolled),
        key=lambda item: item[0],
    )
    best_dist, best_user = scored[0]
    if best_dist > FACE_MATCH_THRESHOLD:
        logger.warning("Face login unmatched across %d accounts (best_dist=%.3f)", len(scored), best_dist)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Face not recognized. Ensure good lighting, center your face, or enter your email.",
        )

    if len(scored) > 1 and (scored[1][0] - best_dist) < 0.05 and scored[1][0] <= FACE_MATCH_THRESHOLD:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Multiple similar faces matched. Enter your email address first and scan your face.",
        )

    logger.info("Authenticated user id=%s via Face ID (dist=%.3f)", best_user.id, best_dist)
    return best_user
