"""Voice command interpretation and audio fallback transcription routes."""

from fastapi import APIRouter, Depends, File, Form, UploadFile
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import VoiceCommandRequest, VoiceCommandResponse
from app.services.authentication_service import get_current_user
from app.services.voice_service import interpret_voice_command, transcribe_audio_fallback

router = APIRouter(prefix="/api/voice", tags=["Voice Assistant"])


@router.post("/command", response_model=VoiceCommandResponse)
def process_voice_command(
    payload: VoiceCommandRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return interpret_voice_command(
        db=db,
        user=current_user,
        transcript=payload.transcript,
        conversation_id=payload.conversation_id,
        language=payload.language,
    )


@router.post("/transcribe")
async def transcribe_audio(
    file: UploadFile = File(...),
    language: str = Form(default="en-US"),
    current_user: User = Depends(get_current_user),
):
    transcript = await transcribe_audio_fallback(file, language=language)
    return {"transcript": transcript}
