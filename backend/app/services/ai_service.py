"""OpenAI-powered conversational intelligence service."""

import json
import re
from typing import Any, Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from openai import OpenAI, OpenAIError
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Conversation, Message, SavedLocation, Task, UploadedDocument, User
from app.schemas import (
    ExecutedAction,
    MemoryProposal,
    SearchSource,
    TaskCreate,
    TaskProposal,
    TaskUpdate,
)
from app.services.memory_service import detect_sensitive_content, get_relevant_memories
from app.services.task_service import (
    create_task,
    execute_task_with_jarvis,
    find_task_by_reference,
    list_tasks,
    parse_natural_due_date,
    update_task,
)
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


def resolve_ai_client_and_model() -> Tuple[OpenAI, str]:
    """Return an OpenAI-compatible client and model name for OpenAI or Google Gemini."""
    settings = get_settings()
    provider = (settings.AI_PROVIDER or "openai").strip().lower()
    openai_key = (settings.OPENAI_API_KEY or "").strip()
    gemini_key = (settings.GEMINI_API_KEY or "").strip()

    has_openai = bool(openai_key and not openai_key.startswith("sk-your-"))
    has_gemini = bool(gemini_key and not gemini_key.startswith("AIza-your-"))

    if provider == "gemini" or (not has_openai and has_gemini):
        if not has_gemini:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "GEMINI_API_KEY is not configured on the server. "
                    "Add a valid Gemini API key or switch AI_PROVIDER=openai in backend/.env."
                ),
            )
        return (
            OpenAI(api_key=gemini_key, base_url=GEMINI_OPENAI_BASE_URL),
            settings.GEMINI_MODEL,
        )

    if not has_openai:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "OPENAI_API_KEY (or GEMINI_API_KEY) is not configured on the server. "
                "Add a valid API key to backend/.env to enable AI responses."
            ),
        )
    return OpenAI(api_key=openai_key), settings.OPENAI_MODEL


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
    """Call the configured LLM (OpenAI or Gemini) and handle provider errors cleanly."""
    client, model_name = resolve_ai_client_and_model()
    try:
        kwargs: Dict[str, Any] = {
            "model": model_name,
            "messages": messages,
            "temperature": temperature,
            "max_tokens": max_tokens,
        }
        if response_format is not None:
            kwargs["response_format"] = response_format

        completion = client.chat.completions.create(**kwargs)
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
        logger.error("LLM API error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"AI service error: {str(exc)}",
        ) from exc


def _extract_priority(lowered: str) -> str:
    if any(w in lowered for w in ["urgent", "asap", "high priority", "important", "critical"]):
        return "high"
    if any(w in lowered for w in ["low priority", "whenever", "someday"]):
        return "low"
    return "medium"


def _perform_direct_chat_actions(
    db: Session,
    user: User,
    user_text: str,
) -> Tuple[List[ExecutedAction], List[SearchSource], str]:
    """
    Detect explicit user commands in chat to create, break down, complete, or execute
    personal tasks and perform them against the real database.
    Returns (executed_actions, action_sources, extra_context_for_llm).
    """
    text = user_text.strip()
    lowered = text.lower()
    actions: List[ExecutedAction] = []
    action_sources: List[SearchSource] = []
    context_notes: List[str] = []

    # 1. Perform / Execute an existing task (or create & execute on the spot)
    exec_match = re.match(
        r"^(?:please\s+)?(?:perform|execute|do|run)\s+(?:my\s+)?task(?:\s+#?(\d+)|[:\s]+(.+))?$",
        text,
        re.IGNORECASE,
    )
    if exec_match and (exec_match.group(1) or exec_match.group(2)):
        task_id_raw = exec_match.group(1)
        task_query = (exec_match.group(2) or "").strip()
        target = find_task_by_reference(
            db,
            user.id,
            task_id=int(task_id_raw) if task_id_raw else None,
            query=task_query,
        )
        created_new = False
        if not target and task_query:
            target = create_task(
                db,
                user.id,
                TaskCreate(
                    title=task_query[:255],
                    description="Created and executed automatically by ZETESIS AI",
                    due_date=parse_natural_due_date(task_query),
                    priority=_extract_priority(lowered),
                    created_via="text",
                ),
            )
            created_new = True

        if target:
            executed_task, deliverable, exec_sources = execute_task_with_jarvis(
                db=db,
                user=user,
                task_id=target.id,
                instructions=user_text,
                use_web_search=True,
                auto_complete=True,
            )
            action_sources.extend(exec_sources)
            summary_prefix = "Created and performed" if created_new else "Performed"
            actions.append(
                ExecutedAction(
                    action_type="task_executed",
                    status="completed",
                    summary=f"{summary_prefix} task #{executed_task.id}: '{executed_task.title}'",
                    data={"task_id": executed_task.id, "title": executed_task.title},
                )
            )
            context_notes.append(
                f"TASK EXECUTED SUCCESSFULLY (Task #{executed_task.id}: '{executed_task.title}', "
                f"marked completed). Generated deliverable:\n{deliverable}"
            )
            return actions, action_sources, "\n\n".join(context_notes)

    # 2. Complete / Mark task done
    complete_match = re.match(
        r"^(?:please\s+)?(?:complete|finish|close)\s+(?:my\s+)?task(?:\s+#?(\d+)|[:\s]+(.+))$",
        text,
        re.IGNORECASE,
    ) or re.match(
        r"^(?:please\s+)?(?:mark|set)\s+(?:task\s+)?(?:#?(\d+)|(.+?))\s+(?:as\s+)?(?:done|complete|completed|finished)$",
        text,
        re.IGNORECASE,
    )
    if complete_match:
        tid = complete_match.group(1)
        tquery = (complete_match.group(2) or "").strip()
        target = find_task_by_reference(
            db,
            user.id,
            task_id=int(tid) if tid else None,
            query=tquery,
        )
        if target:
            updated = update_task(db, user.id, target.id, TaskUpdate(is_completed=True))
            actions.append(
                ExecutedAction(
                    action_type="task_completed",
                    status="completed",
                    summary=f"Marked task #{updated.id} '{updated.title}' as completed",
                    data={"task_id": updated.id, "title": updated.title},
                )
            )
            context_notes.append(
                f"ACTION PERFORMED: Marked task #{updated.id} ('{updated.title}') as completed."
            )
            return actions, action_sources, "\n\n".join(context_notes)

    # 3. Break down a goal into multiple actionable tasks in DB
    breakdown_match = re.match(
        r"^(?:please\s+)?(?:break\s+down|create\s+tasks\s+for|plan\s+tasks\s+for|generate\s+tasks\s+for)\s+(.+?)(?:\s+into\s+tasks)?$",
        text,
        re.IGNORECASE,
    )
    if breakdown_match:
        goal = breakdown_match.group(1).strip().rstrip(".")
        sub_titles: List[str] = []
        try:
            raw = generate_chat_completion(
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "Return valid JSON with key 'tasks': an array of 3-5 concise, actionable "
                            "task title strings (max 90 chars each) to accomplish the user's goal."
                        ),
                    },
                    {"role": "user", "content": f"Goal: {goal}"},
                ],
                temperature=0.3,
                max_tokens=300,
                response_format={"type": "json_object"},
            )
            parsed = parse_json_response(raw)
            sub_titles = [
                str(t).strip()[:255]
                for t in parsed.get("tasks", [])
                if isinstance(t, str) and len(t.strip()) >= 3
            ][:5]
        except Exception:
            sub_titles = []

        if not sub_titles:
            sub_titles = [
                f"Define scope & requirements for {goal}"[:255],
                f"Build core implementation for {goal}"[:255],
                f"Test and verify {goal}"[:255],
            ]

        created_items = []
        due_hint = parse_natural_due_date(goal)
        prio = _extract_priority(lowered)
        for stitle in sub_titles:
            t = create_task(
                db,
                user.id,
                TaskCreate(
                    title=stitle,
                    description=f"Auto-generated subtask for goal: {goal}",
                    due_date=due_hint,
                    priority=prio,
                    created_via="text",
                ),
            )
            created_items.append({"id": t.id, "title": t.title})

        actions.append(
            ExecutedAction(
                action_type="tasks_created_batch",
                status="completed",
                summary=f"Created {len(created_items)} tasks for '{goal}'",
                data={"tasks": created_items},
            )
        )
        listed = "\n".join(f"- #{item['id']}: {item['title']}" for item in created_items)
        context_notes.append(
            f"ACTIONS PERFORMED: Created {len(created_items)} tasks in the user's task manager:\n{listed}"
        )
        return actions, action_sources, "\n\n".join(context_notes)

    # 4. Direct task creation from explicit chat command
    create_match = re.match(
        r"^(?:please\s+)?(?:add\s+(?:a\s+)?(?:(?:high|medium|low)\s+priority\s+)?task(?:\s+to)?|"
        r"create\s+(?:a\s+)?(?:(?:high|medium|low)\s+priority\s+)?task(?:\s+to)?|"
        r"schedule\s+(?:a\s+)?task(?:\s+to)?|"
        r"remind\s+me\s+to|todo:?)\s+(.+)$",
        text,
        re.IGNORECASE,
    )
    if create_match:
        title = create_match.group(1).strip().rstrip(".")
        priority = _extract_priority(lowered)
        due_date = parse_natural_due_date(text)
        created = create_task(
            db,
            user.id,
            TaskCreate(
                title=title[:255],
                description="Created automatically by ZETESIS AI from chat",
                due_date=due_date,
                priority=priority,
                created_via="text",
            ),
        )
        actions.append(
            ExecutedAction(
                action_type="task_created",
                status="completed",
                summary=f"Created task #{created.id}: '{created.title}' ({created.priority})",
                data={
                    "task_id": created.id,
                    "title": created.title,
                    "priority": created.priority,
                    "due_date": created.due_date.isoformat() if created.due_date else None,
                },
            )
        )
        due_str = f", due {created.due_date.isoformat()}" if created.due_date else ""
        context_notes.append(
            f"ACTION PERFORMED: Created real task #{created.id} ('{created.title}', priority={created.priority}{due_str}) in My Tasks."
        )

    return actions, action_sources, "\n\n".join(context_notes)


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
    executed_actions, action_sources, action_context = _perform_direct_chat_actions(
        db, user, user_text
    )
    merged_sources: List[SearchSource] = list(sources or [])
    seen_action_urls = {s.url for s in merged_sources}
    for s in action_sources:
        if s.url not in seen_action_urls:
            merged_sources.append(s)
            seen_action_urls.add(s.url)

    pending_tasks = list_tasks(db, user.id, status_filter="pending")

    system_sections = [JARVIS_SYSTEM_PROMPT, f"Authenticated user: {user.full_name}."]
    if pending_tasks:
        task_lines = "\n".join(
            f"- #{t.id}: {t.title} [priority={t.priority}"
            + (f", due={t.due_date.strftime('%Y-%m-%d %H:%M')}" if t.due_date else "")
            + "]"
            for t in pending_tasks[:10]
        )
        system_sections.append(f"User's current pending tasks:\n{task_lines}")
    if action_context:
        system_sections.append(
            f"Completed System Actions during this turn (report these accurately to the user):\n{action_context}"
        )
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
    if merged_sources:
        source_blocks = []
        for idx, src in enumerate(merged_sources, start=1):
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
    serialized_sources = [s.model_dump() for s in merged_sources] if merged_sources else None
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
    if merged_sources and "AI Analysis" in assistant_text:
        parts = re.split(r"AI[\s-]*(?:Generated\s*)?Analysis(?:\s*&\s*Conclusions)?[:\s]*", assistant_text, maxsplit=1, flags=re.I)
        if len(parts) > 1:
            ai_conclusions = parts[1].strip()

    follow_ups = build_follow_up_suggestions(
        user_text,
        has_sources=bool(merged_sources),
        has_document=attached_document is not None,
    )

    return {
        "conversation": conv,
        "user_message": user_msg,
        "assistant_message": assistant_msg,
        "sources": merged_sources,
        "verified_facts": verified_facts,
        "ai_conclusions": ai_conclusions if merged_sources else "",
        "follow_up_suggestions": follow_ups,
        "memory_proposal": memory_proposal,
        "task_proposal": None if executed_actions else task_proposal,
        "executed_actions": executed_actions,
    }


def parse_json_response(raw_text: str) -> Dict[str, Any]:
    """Safely parse JSON returned by the LLM."""
    cleaned = raw_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", cleaned, flags=re.S).strip()
    return json.loads(cleaned)
