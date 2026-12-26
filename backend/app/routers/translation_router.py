"""Text translation routes."""

from fastapi import APIRouter, Depends

from app.models import User
from app.schemas import TranslationRequest, TranslationResponse
from app.services.authentication_service import get_current_user
from app.services.translation_service import translate_text

router = APIRouter(prefix="/api/translation", tags=["Translation"])


@router.post("", response_model=TranslationResponse)
def translate(
    payload: TranslationRequest,
    _current_user: User = Depends(get_current_user),
):
    translated_text = translate_text(
        text=payload.text,
        source_language=payload.source_language,
        target_language=payload.target_language,
    )
    return TranslationResponse(
        translated_text=translated_text,
        source_language=payload.source_language,
        target_language=payload.target_language,
    )
