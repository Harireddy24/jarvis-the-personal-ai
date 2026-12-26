"""OpenAI-powered conversational intelligence service."""

import json
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from openai import OpenAI, OpenAIError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Conversation, Message, SavedLocation, UploadedDocument, User
from app.schemas import (
    MemoryProposal,
    SearchSource,
    TaskProposal,
)
from app.services.memory_service import detect_sensitive_content, get_relevant_memories
from app.utils.logger import get_logger

logger = get_logger(__name__)

GEMINI_OPENAI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/"

SUPPORTED_LANGUAGES: Dict[str, str] = {
    "en-US": "English (US)",
    "en-IN": "English (India)",
    "te-IN": "Telugu (తెలుగు)",
    "hi-IN": "Hindi (हिन्दी)",
    "ta-IN": "Tamil (தமிழ்)",
    "kn-IN": "Kannada (ಕನ್ನಡ)",
    "ml-IN": "Malayalam (മലയാളം)",
    "es-ES": "Spanish (Español)",
    "fr-FR": "French (Français)",
    "de-DE": "German (Deutsch)",
}


def resolve_user_language(user: User, override_language: Optional[str] = None) -> str:
    """Resolve the active BCP-47 language code from request override or user profile."""
    if override_language and override_language.strip():
        return override_language.strip()
    prefs = user.voice_preferences or {}
    return str(prefs.get("language") or "en-US").strip()

JARVIS_SYSTEM_PROMPT = """You are ZETESIS AI, a helpful, Gemini-grade and Google Assistant-inspired AI Personal Assistant.
Core rules:
1. Be accurate, well-structured, concise, and transparent. Never fabricate facts, URLs, or tool outputs.
2. When web search sources are provided in context, clearly separate:
   - Verified Information from Sources (citing source titles/URLs)
   - AI-Generated Analysis & Conclusions
3. When a PDF document excerpt is attached, cite relevant page numbers like (Page 1).
4. Never claim to execute local OS or shell commands.
5. Respect user privacy: never store sensitive secrets without explicit consent.
6. Keep voice-mode answers crisp and natural when speak_mode is enabled.
"""


def _configured_ai_providers(settings: Any) -> List[Tuple[str, OpenAI, str]]:
    provider = (settings.AI_PROVIDER or "openai").strip().lower()
    openai_key = (settings.OPENAI_API_KEY or "").strip()
    gemini_key = (settings.GEMINI_API_KEY or "").strip()

    has_openai = bool(openai_key and not openai_key.startswith("sk-your-"))
    has_gemini = bool(gemini_key and not gemini_key.startswith("AIza-your-"))
    provider_order = ("gemini", "openai") if provider == "gemini" else ("openai", "gemini")

    providers: List[Tuple[str, OpenAI, str]] = []
    if "gemini" in provider_order and has_gemini:
        providers.append(
            (
                "Gemini",
                OpenAI(api_key=gemini_key, base_url=GEMINI_OPENAI_BASE_URL),
                settings.GEMINI_MODEL,
            )
        )
    if "openai" in provider_order and has_openai:
        providers.append(("OpenAI", OpenAI(api_key=openai_key), settings.OPENAI_MODEL))
    return providers


def _missing_ai_provider_error(settings: Any) -> HTTPException:
    provider = (settings.AI_PROVIDER or "openai").strip().lower()
    if provider == "gemini":
        return HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "GEMINI_API_KEY (or OPENAI_API_KEY) is not configured on the server. "
                "Add a valid API key to backend/.env to enable AI responses."
            ),
        )
    return HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail=(
            "OPENAI_API_KEY (or GEMINI_API_KEY) is not configured on the server. "
            "Add a valid API key to backend/.env to enable AI responses."
        ),
    )


def resolve_ai_client_and_model() -> Tuple[OpenAI, str]:
    """Return the preferred configured provider's client and model."""
    settings = get_settings()
    providers = _configured_ai_providers(settings)
    if not providers:
        raise _missing_ai_provider_error(settings)
    _, client, model_name = providers[0]
    return client, model_name


def get_openai_client() -> OpenAI:
    """Return a configured OpenAI client for chat/audio or raise 503 if not configured."""
    settings = get_settings()
    key = (settings.OPENAI_API_KEY or "").strip()
    if not key or key.startswith("sk-your-"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "OPENAI_API_KEY is not configured on the server. "
                "Add a valid OpenAI API key to backend/.env to enable this feature."
            ),
        )
    return OpenAI(api_key=key)


def generate_chat_completion(
    messages: List[Dict[str, str]],
    temperature: float = 0.4,
    max_tokens: int = 1200,
    response_format: Optional[Dict[str, str]] = None,
) -> str:
    """Call the preferred LLM and fall back to the other configured provider on API errors."""
    settings = get_settings()
    providers = _configured_ai_providers(settings)
    if not providers:
        raise _missing_ai_provider_error(settings)

    kwargs: Dict[str, Any] = {
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if response_format is not None:
        kwargs["response_format"] = response_format

    last_error: Optional[OpenAIError] = None
    for index, (provider_name, client, model_name) in enumerate(providers):
        try:
            completion = client.chat.completions.create(model=model_name, **kwargs)
            content = completion.choices[0].message.content
            if not content:
                raise HTTPException(
                    status_code=status.HTTP_502_BAD_GATEWAY,
                    detail="AI model returned an empty response.",
                )
            return content.strip()
        except HTTPException:
            raise
        except OpenAIError as exc:
            last_error = exc
            if index < len(providers) - 1:
                logger.warning(
                    "%s API request failed; trying configured fallback provider: %s",
                    provider_name,
                    exc,
                )
            else:
                logger.error("%s API request failed: %s", provider_name, exc)

    raise HTTPException(
        status_code=status.HTTP_502_BAD_GATEWAY,
        detail=f"AI service error: {str(last_error)}",
    ) from last_error


def detect_action_proposals(
    user_message: str,
) -> Tuple[Optional[MemoryProposal], Optional[TaskProposal]]:
    """
    Safely detect whether the user is asking to remember something or create a task.
    Returns proposals only — nothing is persisted until the user confirms.
    """
    text = user_message.strip()
    lowered = text.lower()

    memory_proposal: Optional[MemoryProposal] = None
    task_proposal: Optional[TaskProposal] = None

    remember_match = re.match(
        r"^(?:please\s+)?(?:remember(?:\s+that)?|save\s+to\s+memory(?:\s+that)?|note\s+that)\s+(.+)$",
        text,
        re.IGNORECASE,
    )
    if remember_match:
        fact = remember_match.group(1).strip()
        is_sensitive = detect_sensitive_content(fact)
        memory_proposal = MemoryProposal(
            category="preference" if "prefer" in lowered or "like" in lowered else "fact",
            content=fact,
            is_sensitive=is_sensitive,
            reason="Detected explicit request to remember personal context.",
        )

    task_match = re.match(
        r"^(?:please\s+)?(?:add\s+(?:a\s+)?task|create\s+(?:a\s+)?task|remind\s+me\s+to|todo:?)\s+(.+)$",
        text,
        re.IGNORECASE,
    )
    if task_match:
        title = task_match.group(1).strip().rstrip(".")
        priority = "high" if any(w in lowered for w in ["urgent", "asap", "high priority"]) else "medium"
        task_proposal = TaskProposal(
            title=title[:255],
            description="Proposed from assistant conversation",
            priority=priority,
        )

    return memory_proposal, task_proposal


def get_or_create_conversation(
    db: Session,
    user: User,
    conversation_id: Optional[int],
    first_message: str,
) -> Conversation:
    """Fetch an existing user-owned conversation or create a new one."""
    if conversation_id is not None:
        conv = (
            db.query(Conversation)
            .filter(Conversation.id == conversation_id, Conversation.user_id == user.id)
            .first()
        )
        if not conv:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Conversation not found.",
            )
        return conv

    title = first_message.strip().replace("\n", " ")[:60]
    if len(first_message.strip()) > 60:
        title += "..."
    conv = Conversation(user_id=user.id, title=title or "New Conversation")
    db.add(conv)
    db.commit()
    db.refresh(conv)
    return conv


def build_follow_up_suggestions(
    user_text: str,
    has_sources: bool = False,
    has_document: bool = False,
) -> List[str]:
    """Return Google Assistant / Gemini-style contextual follow-up prompt chips."""
    if has_document:
        return [
            "Summarize the key takeaways from this document",
            "List any action items or deadlines mentioned",
            "Explain the most technical section simply",
        ]
    if has_sources:
        return [
            "Give me a side-by-side comparison of the key points",
            "What are the practical takeaways from these sources?",
            "Add a follow-up research task for this topic",
        ]
    lowered = user_text.lower()
    if any(w in lowered for w in ["plan", "schedule", "task", "project"]):
        return [
            "Break this down into prioritized tasks",
            "Draft a quick checklist I can save",
            "What risks or blockers should I watch for?",
        ]
    return [
        "Explain that in simpler terms",
        "Give me a concrete example",
        "Search the web for the latest updates on this",
    ]


def run_assistant_chat(
    db: Session,
    user: User,
    user_text: str,
    conversation_id: Optional[int] = None,
    sources: Optional[List[SearchSource]] = None,
    speak_mode: bool = False,
    attached_document: Optional[UploadedDocument] = None,
    language: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Generate an AI response grounded in conversation history, approved user memories,
    optional attached PDF document, and optional real-time web search sources.
    """
    conv = get_or_create_conversation(db, user, conversation_id, user_text)
    active_lang = resolve_user_language(user, language)
    lang_label = SUPPORTED_LANGUAGES.get(active_lang, active_lang)

    # Load recent messages for context before saving new turn
    history_rows = (
        db.query(Message)
        .filter(Message.conversation_id == conv.id)
        .order_by(Message.created_at.desc())
        .limit(12)
        .all()
    )
    history_rows.reverse()

    memories = get_relevant_memories(db, user.id, user_text, limit=6)

    system_sections = [JARVIS_SYSTEM_PROMPT, f"Authenticated user: {user.full_name}."]
    if not active_lang.lower().startswith("en"):
        system_sections.append(
            f"Preferred response language: {lang_label} ({active_lang}). "
            f"Respond naturally in {lang_label} using its native script so text-to-speech "
            "pronounces it accurately, unless the user explicitly asks for English."
        )
    if speak_mode:
        system_sections.append(
            "Voice mode is active: provide a clear, conversational answer suitable for text-to-speech."
        )
    if memories:
        mem_lines = "\n".join(f"- [{m.category}] {m.content}" for m in memories)
        system_sections.append(f"Approved user memories for personalization:\n{mem_lines}")

    default_loc = (
        db.query(SavedLocation)
        .filter(SavedLocation.user_id == user.id, SavedLocation.is_default.is_(True))
        .first()
    )
    if default_loc:
        loc_text = ", ".join(
            p for p in [default_loc.label, default_loc.address, default_loc.city, default_loc.country] if p
        )
        system_sections.append(f"User's default saved location: {loc_text}.")

    if attached_document is not None:
        doc_excerpt = attached_document.extracted_text[:12000]
        system_sections.append(
            f"Attached PDF Document: '{attached_document.original_filename}' "
            f"({attached_document.page_count} pages). Answer using these excerpts and cite page numbers:\n\n"
            + doc_excerpt
        )

    verified_facts: List[str] = []
    if sources:
        source_blocks = []
        for idx, src in enumerate(sources, start=1):
            source_blocks.append(
                f"[{idx}] Title: {src.title}\nURL: {src.url}\nExcerpt: {src.snippet}"
            )
            verified_facts.append(f"[{idx}] {src.title}: {src.snippet}")
        system_sections.append(
            "Real-time Tavily web search results are attached below. "
            "Base factual claims on these sources, cite [1], [2], etc., and explicitly separate "
            "'Verified Facts from Sources' from 'AI Analysis & Conclusions':\n\n"
            + "\n\n".join(source_blocks)
        )

    prompt_messages: List[Dict[str, str]] = [
        {"role": "system", "content": "\n\n".join(system_sections)}
    ]
    for msg in history_rows:
        prompt_messages.append({"role": msg.role, "content": msg.content})
    prompt_messages.append({"role": "user", "content": user_text})

    assistant_text = generate_chat_completion(prompt_messages)

    # Persist both messages only after successful AI generation
    user_msg = Message(
        conversation_id=conv.id,
        role="user",
        content=user_text,
        sources=None,
    )
    serialized_sources = [s.model_dump() for s in sources] if sources else None
    assistant_msg = Message(
        conversation_id=conv.id,
        role="assistant",
        content=assistant_text,
        sources=serialized_sources,
    )
    db.add(user_msg)
    db.add(assistant_msg)
    db.add(conv)  # bump updated_at via SQLAlchemy onupdate if modified
    db.commit()
    db.refresh(user_msg)
    db.refresh(assistant_msg)
    db.refresh(conv)

    memory_proposal, task_proposal = detect_action_proposals(user_text)

    ai_conclusions = assistant_text
    if sources and "AI Analysis" in assistant_text:
        parts = re.split(r"AI[\s-]*(?:Generated\s*)?Analysis(?:\s*&\s*Conclusions)?[:\s]*", assistant_text, maxsplit=1, flags=re.I)
        if len(parts) > 1:
            ai_conclusions = parts[1].strip()

    follow_ups = build_follow_up_suggestions(
        user_text,
        has_sources=bool(sources),
        has_document=attached_document is not None,
    )

    return {
        "conversation": conv,
        "user_message": user_msg,
        "assistant_message": assistant_msg,
        "sources": sources or [],
        "verified_facts": verified_facts,
        "ai_conclusions": ai_conclusions if sources else "",
        "follow_up_suggestions": follow_ups,
        "memory_proposal": memory_proposal,
        "task_proposal": task_proposal,
    }


def parse_json_response(raw_text: str) -> Dict[str, Any]:
    """Safely parse JSON returned by the LLM."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.S).strip()
    return json.loads(cleaned)
