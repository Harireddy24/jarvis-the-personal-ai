"""Personal memory and conversation history service with explicit consent controls."""

import re
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import Conversation, Message, UserMemory
from app.schemas import MemoryCreate, MemoryUpdate
from app.utils.logger import get_logger

logger = get_logger(__name__)

SENSITIVE_PATTERNS = [
    re.compile(r"\b(password|passcode|pin|secret\s*key|api\s*key|ssn|social\s*security)\b", re.I),
    re.compile(r"\b\d{3}-\d{2}-\d{4}\b"),
    re.compile(r"\b(?:\d[ -]*?){13,16}\b"),
    re.compile(r"\bsk-[A-Za-z0-9]{16,}\b"),
]


def detect_sensitive_content(text: str) -> bool:
    """Return True if text appears to contain sensitive personal or secret data."""
    return any(pattern.search(text) for pattern in SENSITIVE_PATTERNS)


def list_memories(
    db: Session, user_id: int, approved_only: bool = False
) -> List[UserMemory]:
    """List personal memories belonging strictly to the user."""
    query = db.query(UserMemory).filter(UserMemory.user_id == user_id)
    if approved_only:
        query = query.filter(UserMemory.is_approved.is_(True))
    return query.order_by(UserMemory.updated_at.desc()).all()


def get_relevant_memories(
    db: Session, user_id: int, query_text: str, limit: int = 8
) -> List[UserMemory]:
    """Retrieve approved memories relevant to the current query, plus most recent ones."""
    approved = list_memories(db, user_id, approved_only=True)
    if not approved:
        return []

    keywords = {
        word.lower()
        for word in re.findall(r"[a-zA-Z0-9]{3,}", query_text)
    }
    if not keywords:
        return approved[:limit]

    def score_memory(mem: UserMemory) -> tuple:
        mem_words = set(re.findall(r"[a-zA-Z0-9]{3,}", mem.content.lower()))
        overlap = len(keywords & mem_words)
        return (overlap, mem.updated_at)

    ranked = sorted(approved, key=score_memory, reverse=True)
    return ranked[:limit]


def create_memory(db: Session, user_id: int, payload: MemoryCreate) -> UserMemory:
    """Create a user-approved memory; blocks unconsented sensitive information."""
    cleaned = payload.content.strip()
    is_sensitive = payload.is_sensitive or detect_sensitive_content(cleaned)

    if is_sensitive and not payload.explicit_consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Sensitive information detected (e.g., credentials, ID numbers, or keys). "
                "Explicit user consent is required before saving."
            ),
        )

    if not payload.is_approved:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Memories can only be stored when explicitly approved by the user.",
        )

    memory = UserMemory(
        user_id=user_id,
        category=payload.category,
        content=cleaned,
        is_approved=True,
        is_sensitive=is_sensitive,
    )
    db.add(memory)
    db.commit()
    db.refresh(memory)
    logger.info("Stored approved memory id=%s for user=%s", memory.id, user_id)
    return memory


def update_memory(
    db: Session, user_id: int, memory_id: int, payload: MemoryUpdate
) -> UserMemory:
    """Update an existing memory owned by the user."""
    memory = (
        db.query(UserMemory)
        .filter(UserMemory.id == memory_id, UserMemory.user_id == user_id)
        .first()
    )
    if not memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memory record not found.",
        )

    if payload.category is not None:
        memory.category = payload.category
    if payload.content is not None:
        cleaned = payload.content.strip()
        if detect_sensitive_content(cleaned) and not memory.is_sensitive:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot update memory with sensitive data without explicit consent.",
            )
        memory.content = cleaned
    if payload.is_approved is not None:
        memory.is_approved = payload.is_approved

    db.add(memory)
    db.commit()
    db.refresh(memory)
    return memory


def delete_memory(db: Session, user_id: int, memory_id: int) -> None:
    """Delete a memory owned by the user."""
    memory = (
        db.query(UserMemory)
        .filter(UserMemory.id == memory_id, UserMemory.user_id == user_id)
        .first()
    )
    if not memory:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Memory record not found.",
        )
    db.delete(memory)
    db.commit()
    logger.info("Deleted memory id=%s for user=%s", memory_id, user_id)


def search_conversations(
    db: Session, user_id: int, keyword: Optional[str] = None
) -> List[Conversation]:
    """List or search conversations belonging to the user."""
    query = db.query(Conversation).filter(Conversation.user_id == user_id)
    if keyword and keyword.strip():
        term = f"%{keyword.strip()}%"
        matching_conv_ids = (
            db.query(Message.conversation_id)
            .join(Conversation, Conversation.id == Message.conversation_id)
            .filter(Conversation.user_id == user_id, Message.content.ilike(term))
            .distinct()
        )
        query = query.filter(
            (Conversation.title.ilike(term)) | (Conversation.id.in_(matching_conv_ids))
        )
    return query.order_by(Conversation.updated_at.desc()).all()
