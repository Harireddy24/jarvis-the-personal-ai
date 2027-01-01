"""Authentication and user preferences routes."""

from fastapi import APIRouter, Depends, status
from fastapi.security import HTTPAuthorizationCredentials
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import get_db
from app.models import User
from app.schemas import (
    ChangePasswordRequest,
    ChangePasswordSendCodeResponse,
    EmailOtpSendRequest,
    EmailOtpSendResponse,
    EmailOtpVerifyRequest,
    FaceEnrollRequest,
    FaceLoginRequest,
    FaceStatusResponse,
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    GoogleLoginRequest,
    ResetPasswordRequest,
    TokenResponse,
    UserLogin,
    UserPreferencesUpdate,
    UserRegister,
    UserResponse,
)
from app.services.authentication_service import (
    authenticate_user,
    authenticate_with_google,
    change_password_with_code,
    create_access_token,
    disable_user_face,
    enroll_user_face,
    authenticate_with_face,
    get_current_user,
    register_user,
    request_password_reset,
    reset_password,
    revoke_access_token,
    security_scheme,
    send_change_password_code,
    send_email_login_otp,
    update_user_preferences,
    verify_email_login_otp,
)

router = APIRouter(prefix="/api/auth", tags=["Authentication"])


@router.get("/google/config")
def google_oauth_config():
    """Return public Google OAuth Client ID status for the frontend login UI."""
    settings = get_settings()
    client_id = (settings.GOOGLE_CLIENT_ID or "").strip()
    enabled = bool(client_id and not client_id.startswith("your-google-client-id"))
    return {
        "enabled": enabled,
        "client_id": client_id if enabled else "",
    }


@router.post("/google", response_model=TokenResponse)
def google_login(payload: GoogleLoginRequest, db: Session = Depends(get_db)):
    user = authenticate_with_google(db, payload.credential)
    token = create_access_token(user.id, user.email, remember_me=payload.remember_me)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.post("/email-otp/send", response_model=EmailOtpSendResponse)
def send_direct_email_login_code(
    payload: EmailOtpSendRequest, db: Session = Depends(get_db)
):
    message, email_sent = send_email_login_otp(db, payload.email)
    return EmailOtpSendResponse(
        message=message,
        email_sent=email_sent,
    )


@router.post("/email-otp/verify", response_model=TokenResponse)
def verify_direct_email_login_code(
    payload: EmailOtpVerifyRequest, db: Session = Depends(get_db)
):
    user = verify_email_login_otp(
        db=db,
        email=payload.email,
        verification_code=payload.verification_code,
        full_name=payload.full_name,
    )
    token = create_access_token(user.id, user.email, remember_me=payload.remember_me)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
def register(payload: UserRegister, db: Session = Depends(get_db)):
    user = register_user(db, payload)
    token = create_access_token(user.id, user.email, remember_me=True)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.post("/login", response_model=TokenResponse)
def login(payload: UserLogin, db: Session = Depends(get_db)):
    user = authenticate_user(db, payload)
    token = create_access_token(user.id, user.email, remember_me=payload.remember_me)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))


@router.post("/logout")
def logout_session(
    credentials: HTTPAuthorizationCredentials = Depends(security_scheme),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Revoke the active JWT token and close the authenticated session."""
    if credentials and credentials.credentials:
        revoke_access_token(db, credentials.credentials)
    return {"message": f"Session closed cleanly for {current_user.email}."}


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
def forgot_password(payload: ForgotPasswordRequest, db: Session = Depends(get_db)):
    message, email_sent = request_password_reset(db, payload.email)
    return ForgotPasswordResponse(
        message=message,
        email_sent=email_sent,
    )


@router.post("/reset-password")
def confirm_reset_password(payload: ResetPasswordRequest, db: Session = Depends(get_db)):
    reset_password(
        db=db,
        new_password=payload.new_password,
        raw_token=payload.token,
        verification_code=payload.verification_code,
        email=payload.email,
    )
    return {"message": "Password has been reset successfully. You can now sign in."}


@router.post(
    "/change-password/send-code", response_model=ChangePasswordSendCodeResponse
)
def request_change_password_code(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    message, email_sent = send_change_password_code(db, current_user)
    return ChangePasswordSendCodeResponse(
        message=message,
        email_sent=email_sent,
    )


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    change_password_with_code(
        db=db,
        user=current_user,
        verification_code=payload.verification_code,
        new_password=payload.new_password,
        current_password=payload.current_password,
    )
    return {"message": "Password updated successfully."}


@router.get("/me", response_model=UserResponse)
def get_me(current_user: User = Depends(get_current_user)):
    return current_user


@router.put("/preferences", response_model=UserResponse)
def update_preferences(
    payload: UserPreferencesUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_user_preferences(db, current_user, payload)


@router.post("/face/enroll", response_model=UserResponse)
def enroll_face_id(
    payload: FaceEnrollRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Enroll or update the signed-in user's 128-D Face ID descriptor."""
    return enroll_user_face(db, current_user, payload.descriptors)


@router.delete("/face", response_model=FaceStatusResponse)
def remove_face_id(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Disable and remove Face ID biometric login for the current user."""
    disable_user_face(db, current_user)
    return FaceStatusResponse(
        face_enabled=False,
        message="Face ID recognition disabled and biometric profile deleted.",
    )


@router.post("/face/login", response_model=TokenResponse)
def face_id_login(
    payload: FaceLoginRequest,
    db: Session = Depends(get_db),
):
    """Authenticate an enrolled user using live 128-D facial recognition."""
    user = authenticate_with_face(db, payload.descriptor, email=payload.email)
    token = create_access_token(user.id, user.email, remember_me=payload.remember_me)
    return TokenResponse(access_token=token, user=UserResponse.model_validate(user))
