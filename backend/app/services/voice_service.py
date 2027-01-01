"""Safe voice command interpreter and audio transcription fallback service."""

import io
import re
from typing import Optional

from fastapi import HTTPException, UploadFile, status
from openai import OpenAIError
from sqlalchemy.orm import Session

from app.models import User
from app.schemas import TaskCreate, TaskUpdate, VoiceCommandResponse
from app.services.ai_service import (
    get_openai_client,
    resolve_user_language,
    run_assistant_chat,
)
from app.services.emergency_service import get_primary_emergency_contact
from app.services.memory_service import detect_sensitive_content
from app.services.search_service import search_web, search_workspace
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

NAVIGATION_MAP = {
    "home": "home",
    "dashboard": "home",
    "assistant": "assistant",
    "chat": "assistant",
    "voice": "voice",
    "research": "research",
    "search": "research",
    "document": "documents",
    "documents": "documents",
    "pdf": "documents",
    "resume": "career",
    "career": "career",
    "jobs": "career",
    "location": "locations",
    "locations": "locations",
    "places": "locations",
    "map": "locations",
    "maps": "locations",
    "emergency": "emergency",
    "sos": "emergency",
    "agents": "agents",
    "agent": "agents",
    "automation": "agents",
    "data": "agents",
    "task": "tasks",
    "tasks": "tasks",
    "history": "history",
    "memory": "history",
    "settings": "settings",
}

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB


def _localized_phrase(lang_code: str, key: str, **kwargs) -> str:
    """Return localized spoken replies for built-in voice commands (Telugu, Hindi, English)."""
    prefix = (lang_code or "en-US").split("-")[0].lower()
    templates = {
        "te": {
            "navigate": "{section} విభాగాన్ని తెరుస్తున్నాను.",
            "task_prompt": "నేను '{title}' టాస్క్‌ను సిద్ధం చేశాను. సేవ్ చేయాలా అని దయచేసి నిర్ధారించండి.",
            "no_tasks": "ప్రస్తుతం మీకు పెండింగ్ టాస్క్‌లు లేవు.",
            "tasks_list": "మీకు {count} పెండింగ్ టాస్క్‌లు ఉన్నాయి: {titles}.",
            "memory_sensitive": "ఇందులో సున్నితమైన సమాచారం ఉండవచ్చు. దీన్ని సేవ్ చేయాలా అని స్క్రీన్‌పై నిర్ధారించండి.",
            "memory_normal": "దీన్ని మీ వ్యక్తిగత మెమరీలో సేవ్ చేయాలా అని దయచేసి స్క్రీన్‌పై నిర్ధారించండి.",
            "emergency_call": "అత్యవసర కాల్ సిద్ధంగా ఉంది: {name} ({number}). కాల్ చేయడానికి దయచేసి స్క్రీన్‌పై నిర్ధారించండి.",
        },
        "hi": {
            "navigate": "{section} सेक्शन खोल रहा हूँ।",
            "task_prompt": "मैंने '{title}' कार्य तैयार किया है। कृपया इसे सहेजने की पुष्टि करें।",
            "no_tasks": "अभी आपके पास कोई लंबित कार्य नहीं है।",
            "tasks_list": "आपके पास {count} लंबित कार्य हैं: {titles}।",
            "memory_sensitive": "इसमें संवेदनशील जानकारी हो सकती है। कृपया स्क्रीन पर सहेजने की पुष्टि करें।",
            "memory_normal": "कृपया स्क्रीन पर पुष्टि करें कि क्या आप इसे अपनी पर्सनल मेमोरी में सहेजना चाहते हैं।",
            "emergency_call": "आपातकालीन कॉल तैयार है: {name} ({number})। कॉल करने के लिए कृपया स्क्रीन पर पुष्टि करें।",
        },
        "en": {
            "navigate": "Opening the {section} section.",
            "task_prompt": "I have prepared a task: {title}. Please confirm if you would like me to save it.",
            "no_tasks": "You have no pending tasks right now.",
            "tasks_list": "You have {count} pending task(s): {titles}.",
            "memory_sensitive": "This contains potentially sensitive details. Please confirm on screen if you want me to remember it.",
            "memory_normal": "Please confirm on screen if you would like me to save that to your personal memory.",
            "emergency_call": "Emergency call prepared for {name} ({number}). Please confirm on screen to open your dialer.",
        },
    }
    lang_map = templates.get(prefix, templates["en"])
    return lang_map[key].format(**kwargs)


def interpret_voice_command(
    db: Session,
    user: User,
    transcript: str,
    conversation_id: Optional[int] = None,
    language: Optional[str] = None,
) -> VoiceCommandResponse:
    """
    Safely classify a spoken transcript into an allowed assistant intent.
    Security guarantee: Never executes arbitrary system or shell commands.
    State-changing intents (task creation, memory storage) require explicit user confirmation.
    """
    cleaned = transcript.strip()
    lowered = cleaned.lower()
    active_lang = resolve_user_language(user, language)

    # 1. Safe UI navigation intent
    nav_match = re.match(
        r"^(?:open|go\s+to|show|navigate\s+to)\s+(?:the\s+)?([a-z]+)(?:\s+page|\s+section)?$",
        lowered,
    )
    if nav_match:
        target_word = nav_match.group(1)
        if target_word in NAVIGATION_MAP:
            section = NAVIGATION_MAP[target_word]
            return VoiceCommandResponse(
                transcript=cleaned,
                language=active_lang,
                detected_intent="navigate",
                requires_confirmation=False,
                proposed_action={"section": section},
                spoken_response=_localized_phrase(
                    active_lang, "navigate", section=section
                ),
                conversation_id=conversation_id,
            )

    # 1b. Emergency call / SOS proposal (requires explicit user confirmation)
    if re.search(
        r"\b(emergency\s*call|call\s*emergency|sos|help\s*me\s*call|call\s*112|call\s*911|call\s*ambulance|call\s*police)\b",
        lowered,
    ):
        primary = get_primary_emergency_contact(db, user.id)
        if "police" in lowered:
            target_name, target_num = "Police Helpline", "100"
        elif "ambulance" in lowered:
            target_name, target_num = "Ambulance Helpline", "108"
        elif "911" in lowered:
            target_name, target_num = "Emergency 911", "911"
        elif primary and "112" not in lowered:
            target_name, target_num = primary.name, primary.phone_number
        else:
            target_name, target_num = "National Emergency Helpline", "112"

        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="emergency_call_proposal",
            requires_confirmation=True,
            confirmation_prompt=f"Open phone dialer to call {target_name} ({target_num})?",
            proposed_action={"name": target_name, "phone_number": target_num},
            spoken_response=_localized_phrase(
                active_lang, "emergency_call", name=target_name, number=target_num
            ),
            conversation_id=conversation_id,
        )

    # 2. Task creation proposal (requires user confirmation)
    task_match = re.match(
        r"^(?:please\s+)?(?:add\s+(?:a\s+)?task|create\s+(?:a\s+)?task|remind\s+me\s+to)\s+(.+)$",
        cleaned,
        re.IGNORECASE,
    )
    if task_match:
        title = task_match.group(1).strip().rstrip(".")
        priority = "high" if any(w in lowered for w in ["urgent", "asap", "important"]) else "medium"
        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="create_task_proposal",
            requires_confirmation=True,
            confirmation_prompt=f"Confirm creating task: '{title}' (priority: {priority})?",
            proposed_action={
                "title": title[:255],
                "priority": priority,
                "created_via": "voice",
            },
            spoken_response=_localized_phrase(active_lang, "task_prompt", title=title),
            conversation_id=conversation_id,
        )

    # 2b. Execute / perform an existing task (or create & execute) by voice
    exec_voice_match = re.match(
        r"^(?:please\s+)?(?:perform|execute|do|run)\s+(?:my\s+)?task(?:\s+#?(\d+)|[:\s]+(.+))$",
        cleaned,
        re.IGNORECASE,
    )
    if exec_voice_match:
        tid = exec_voice_match.group(1)
        tquery = (exec_voice_match.group(2) or "").strip()
        target = find_task_by_reference(
            db,
            user.id,
            task_id=int(tid) if tid else None,
            query=tquery,
        )
        if not target and tquery:
            target = create_task(
                db,
                user.id,
                TaskCreate(
                    title=tquery[:255],
                    description="Created and executed via voice command",
                    due_date=parse_natural_due_date(tquery),
                    priority="medium",
                    created_via="voice",
                ),
            )
        if target:
            executed_task, deliverable, sources = execute_task_with_jarvis(
                db=db,
                user=user,
                task_id=target.id,
                instructions=cleaned,
                use_web_search=True,
                auto_complete=True,
            )
            return VoiceCommandResponse(
                transcript=cleaned,
                language=active_lang,
                detected_intent="execute_task",
                requires_confirmation=False,
                proposed_action={"task_id": executed_task.id, "title": executed_task.title},
                spoken_response=f"Completed task '{executed_task.title}'.\n\n{deliverable}",
                conversation_id=conversation_id,
                sources=sources,
            )

    # 2c. Complete / mark task done by voice
    complete_voice_match = re.match(
        r"^(?:please\s+)?(?:complete|finish)\s+(?:my\s+)?task(?:\s+#?(\d+)|[:\s]+(.+))$",
        cleaned,
        re.IGNORECASE,
    ) or re.match(
        r"^(?:please\s+)?(?:mark|set)\s+(?:task\s+)?(?:#?(\d+)|(.+?))\s+(?:as\s+)?(?:done|complete|completed|finished)$",
        cleaned,
        re.IGNORECASE,
    )
    if complete_voice_match:
        tid = complete_voice_match.group(1)
        tquery = (complete_voice_match.group(2) or "").strip()
        target = find_task_by_reference(
            db,
            user.id,
            task_id=int(tid) if tid else None,
            query=tquery,
        )
        if target:
            updated = update_task(db, user.id, target.id, TaskUpdate(is_completed=True))
            return VoiceCommandResponse(
                transcript=cleaned,
                language=active_lang,
                detected_intent="complete_task",
                requires_confirmation=False,
                proposed_action={"task_id": updated.id, "title": updated.title},
                spoken_response=f"Marked task '{updated.title}' as completed.",
                conversation_id=conversation_id,
            )

    # 2d. Search personal workspace (tasks, PDFs, memories, chats) by voice
    ws_match = re.match(
        r"^(?:please\s+)?(?:search\s+(?:my\s+)?workspace(?:\s+for)?|find\s+in\s+my\s+(?:notes|files|workspace|memories))\s+(.+)$",
        cleaned,
        re.IGNORECASE,
    )
    if ws_match:
        q = ws_match.group(1).strip()
        ws_res = search_workspace(db, user.id, q, limit=6)
        if not ws_res.hits:
            spoken = f"No workspace matches found for '{q}'."
        else:
            lines = "\n".join(f"- {h.title}: {h.snippet}" for h in ws_res.hits[:5])
            spoken = f"Found {ws_res.total_hits} workspace match(es) for '{q}':\n{lines}"
        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="workspace_search",
            requires_confirmation=False,
            proposed_action={"query": q, "count": ws_res.total_hits},
            spoken_response=spoken,
            conversation_id=conversation_id,
        )

    # 3. List upcoming tasks (read-only)
    if re.search(r"\b(what\s+are\s+my\s+tasks|list\s+my\s+tasks|show\s+my\s+tasks|upcoming\s+tasks)\b", lowered):
        tasks = list_tasks(db, user.id, status_filter="pending", upcoming_only=False)
        if not tasks:
            spoken = _localized_phrase(active_lang, "no_tasks")
        else:
            top_titles = ", ".join(t.title for t in tasks[:5])
            spoken = _localized_phrase(
                active_lang, "tasks_list", count=len(tasks), titles=top_titles
            )
        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="list_tasks",
            requires_confirmation=False,
            proposed_action={"count": len(tasks)},
            spoken_response=spoken,
            conversation_id=conversation_id,
        )

    # 4. Personal memory proposal (requires confirmation + sensitive check)
    mem_match = re.match(
        r"^(?:please\s+)?(?:remember(?:\s+that)?|save\s+to\s+memory(?:\s+that)?)\s+(.+)$",
        cleaned,
        re.IGNORECASE,
    )
    if mem_match:
        content = mem_match.group(1).strip()
        is_sensitive = detect_sensitive_content(content)
        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="save_memory_proposal",
            requires_confirmation=True,
            confirmation_prompt=(
                "Sensitive details detected. Confirm explicit consent to store this memory?"
                if is_sensitive
                else f"Save this to your personal memory: '{content}'?"
            ),
            proposed_action={
                "category": "preference" if "prefer" in lowered or "like" in lowered else "fact",
                "content": content,
                "is_sensitive": is_sensitive,
            },
            spoken_response=_localized_phrase(
                active_lang,
                "memory_sensitive" if is_sensitive else "memory_normal",
            ),
            conversation_id=conversation_id,
        )

    # 5. Real-time web search intent
    is_search_intent = bool(
        re.match(r"^(?:search(?:\s+the\s+web)?\s+for|look\s+up|find\s+latest|research|compare)\s+", lowered)
        or any(
            phrase in lowered
            for phrase in ["latest news", "latest ai", "current ", "today's ", "recent developments", " vs "]
        )
    )

    if is_search_intent:
        sources = search_web(query=cleaned, search_depth="basic", max_results=6)
        chat_result = run_assistant_chat(
            db=db,
            user=user,
            user_text=cleaned,
            conversation_id=conversation_id,
            sources=sources,
            speak_mode=True,
            language=active_lang,
        )
        return VoiceCommandResponse(
            transcript=cleaned,
            language=active_lang,
            detected_intent="web_search",
            requires_confirmation=False,
            spoken_response=chat_result["assistant_message"].content,
            conversation_id=chat_result["conversation"].id,
            sources=sources,
        )

    # 6. General AI conversation (supports Telugu, Hindi, English, etc.)
    chat_result = run_assistant_chat(
        db=db,
        user=user,
        user_text=cleaned,
        conversation_id=conversation_id,
        sources=None,
        speak_mode=True,
        language=active_lang,
    )
    return VoiceCommandResponse(
        transcript=cleaned,
        language=active_lang,
        detected_intent="chat",
        requires_confirmation=False,
        spoken_response=chat_result["assistant_message"].content,
        conversation_id=chat_result["conversation"].id,
    )


async def transcribe_audio_fallback(
    audio_file: UploadFile, language: str = "en-US"
) -> str:
    """
    Fallback speech-to-text using OpenAI Whisper when browser Web Speech API
    is unavailable.
    """
    audio_bytes = await audio_file.read()
    if not audio_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded audio file is empty.",
        )
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Audio recording exceeds 10 MB limit.",
        )

    client = get_openai_client()
    filename = audio_file.filename or "recording.webm"
    audio_buffer = io.BytesIO(audio_bytes)
    audio_buffer.name = filename
    iso_lang = (language or "en-US").split("-")[0].lower()

    try:
        transcript = client.audio.transcriptions.create(
            model="whisper-1",
            file=audio_buffer,
            language=iso_lang,
        )
        text = (transcript.text or "").strip()
        if not text:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Could not transcribe any speech from the audio.",
            )
        return text
    except HTTPException:
        raise
    except OpenAIError as exc:
        logger.error("Whisper transcription error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Audio transcription error: {str(exc)}",
        ) from exc
