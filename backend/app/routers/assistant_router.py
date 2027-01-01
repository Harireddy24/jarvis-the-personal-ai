"""AI Chat & Conversation history routes."""

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Conversation, Message, User
from app.schemas import (
    ChatRequest,
    ChatResponse,
    ConversationDetailResponse,
    ConversationResponse,
    MessageResponse,
)
from app.services.ai_service import run_assistant_chat
from app.services.authentication_service import get_current_user
from app.services.document_service import get_user_document
from app.services.memory_service import search_conversations
from app.services.search_service import (
    is_tavily_configured,
    search_web,
    should_auto_search,
)

router = APIRouter(prefix="/api/assistant", tags=["AI Assistant"])


@router.post("/chat", response_model=ChatResponse)
def chat(
    payload: ChatRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sources = None
    auto_searched = False
    if payload.use_web_search:
        sources = search_web(query=payload.message, search_depth="basic", max_results=6)
    elif payload.auto_web_search and should_auto_search(payload.message) and is_tavily_configured():
        try:
            sources = search_web(query=payload.message, search_depth="basic", max_results=5)
            auto_searched = bool(sources)
        except Exception:
            sources = None

    attached_doc = None
    if payload.document_id is not None:
        attached_doc = get_user_document(db, current_user.id, payload.document_id)

    result = run_assistant_chat(
        db=db,
        user=current_user,
        user_text=payload.message,
        conversation_id=payload.conversation_id,
        sources=sources,
        speak_mode=payload.speak_mode,
        attached_document=attached_doc,
        language=payload.language,
    )

    return ChatResponse(
        conversation_id=result["conversation"].id,
        conversation_title=result["conversation"].title,
        user_message=MessageResponse.model_validate(result["user_message"]),
        assistant_message=MessageResponse.model_validate(result["assistant_message"]),
        sources=result["sources"],
        verified_facts=result["verified_facts"],
        ai_conclusions=result["ai_conclusions"],
        follow_up_suggestions=result["follow_up_suggestions"],
        memory_proposal=result["memory_proposal"],
        task_proposal=result["task_proposal"],
        executed_actions=result.get("executed_actions", []),
        auto_searched=auto_searched,
    )


@router.get("/conversations", response_model=List[ConversationResponse])
def list_conversations(
    q: Optional[str] = Query(default=None, max_length=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conversations = search_conversations(db, current_user.id, keyword=q)
    counts = dict(
        db.query(Message.conversation_id, func.count(Message.id))
        .join(Conversation, Conversation.id == Message.conversation_id)
        .filter(Conversation.user_id == current_user.id)
        .group_by(Message.conversation_id)
        .all()
    )
    return [
        ConversationResponse(
            id=c.id,
            title=c.title,
            created_at=c.created_at,
            updated_at=c.updated_at,
            message_count=counts.get(c.id, 0),
        )
        for c in conversations
    ]


@router.get("/conversations/{conversation_id}", response_model=ConversationDetailResponse)
def get_conversation(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = (
        db.query(Conversation)
        .filter(Conversation.id == conversation_id, Conversation.user_id == current_user.id)
        .first()
    )
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    return ConversationDetailResponse(
        id=conv.id,
        title=conv.title,
        created_at=conv.created_at,
        updated_at=conv.updated_at,
        message_count=len(conv.messages),
        messages=[MessageResponse.model_validate(m) for m in conv.messages],
    )


@router.delete("/conversations/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_conversation(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    conv = (
        db.query(Conversation)
        .filter(Conversation.id == conversation_id, Conversation.user_id == current_user.id)
        .first()
    )
    if not conv:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Conversation not found.",
        )
    db.delete(conv)
    db.commit()
