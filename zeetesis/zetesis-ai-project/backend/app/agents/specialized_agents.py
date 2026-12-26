"""Independent specialized agent executors invoked by the Master Agent."""

from typing import Any, Dict, List, Optional, Tuple

from app.agents.data_analyst import get_user_dataset
from app.database import SessionLocal
from app.models import Task, User
from app.services.ai_service import generate_chat_completion, resolve_user_language
from app.services.memory_service import get_relevant_memories, search_conversations
from app.services.search_service import research_topic
from app.services.task_service import list_tasks
from app.utils.logger import get_logger

logger = get_logger(__name__)


def _execute_research_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    query = instructions.strip()[:400]
    res = research_topic(query=query, search_depth="basic", max_results=5)
    points = "\n".join(f"- {p}" for p in res.verified_summary_points)
    urls = [{"title": s.title, "url": s.url} for s in res.verified_sources]
    output = (
        f"### Verified Findings ({len(urls)} sources)\n{points or 'No bullet points extracted.'}\n\n"
        f"### Research Synthesis\n{res.ai_analysis_and_conclusions}"
    )
    return output, {"sources": urls}


def _execute_coding_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    prompt = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Coding Agent. Write clean, production-ready code (Python, JavaScript, SQL, etc.), "
                "debug issues, explain design decisions clearly, and suggest folder structures or tests when asked. "
                "Never include placeholder secrets."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Task Instructions:\n{instructions}\n\n"
                + (f"Shared Context from Other Agents:\n{shared_context}" if shared_context else "")
            ),
        },
    ]
    output = generate_chat_completion(prompt, temperature=0.25, max_tokens=1500)
    return output, {"language_mode": "code"}


def _execute_voice_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    active_lang = resolve_user_language(user)
    prompt = [
        {
            "role": "system",
            "content": (
                f"You are ZETESIS AI Voice Agent. Convert the instructions and context into a concise, "
                f"natural, spoken-style briefing suitable for Text-to-Speech in language code {active_lang}."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Request:\n{instructions}\n\n"
                + (f"Context to Summarize Aloud:\n{shared_context}" if shared_context else "")
            ),
        },
    ]
    output = generate_chat_completion(prompt, temperature=0.35, max_tokens=500)
    return output, {"tts_ready": True, "language": active_lang}


def _execute_personal_assistant_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    db = SessionLocal()
    try:
        pending: List[Task] = list_tasks(db, user.id, status_filter="pending")
        completed: List[Task] = list_tasks(db, user.id, status_filter="completed")
        pending_summary = [
            {
                "id": t.id,
                "title": t.title,
                "priority": t.priority,
                "due_date": t.due_date.isoformat() if t.due_date else None,
            }
            for t in pending[:10]
        ]
    finally:
        db.close()

    prompt = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Personal Assistant Agent. Organize schedules, generate daily productivity "
                "summaries, and propose prioritized action items based on the user's real tasks."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Instructions: {instructions}\n"
                f"Pending Tasks ({len(pending_summary)}): {pending_summary}\n"
                f"Completed Tasks Count: {len(completed)}\n"
                + (f"\nAdditional Context:\n{shared_context}" if shared_context else "")
            ),
        },
    ]
    output = generate_chat_completion(prompt, temperature=0.3, max_tokens=900)
    return output, {"pending_task_count": len(pending_summary), "tasks": pending_summary}


def _execute_data_analyst_agent(
    user: User,
    instructions: str,
    shared_context: str,
    dataset_id: Optional[int] = None,
) -> Tuple[str, Dict[str, Any]]:
    db = SessionLocal()
    try:
        if dataset_id is not None:
            ds = get_user_dataset(db, user.id, dataset_id)
            artifacts = {
                "dataset_id": ds.id,
                "filename": ds.filename,
                "row_count": ds.row_count,
                "summary_stats": ds.summary_stats_json,
                "chart_data": ds.chart_data_json,
            }
            return ds.report_text or "Dataset analyzed.", artifacts
    finally:
        db.close()

    prompt = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Data Analyst Agent. Provide structured quantitative analysis, "
                "metric breakdowns, and recommended visualizations. If no spreadsheet is attached, "
                "analyze the numbers/data in the prompt and explain what CSV/Excel columns would help."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Analysis Request: {instructions}\n\n"
                + (f"Upstream Data / Context:\n{shared_context}" if shared_context else "")
            ),
        },
    ]
    output = generate_chat_completion(prompt, temperature=0.25, max_tokens=1000)
    return output, {"dataset_id": None}


def _execute_automation_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    prompt = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Automation Agent. Design or validate a repeatable workflow plan "
                "(trigger, steps, API/schedule config, error handling, and approval gates). "
                "Do not claim to execute unapproved external API calls."
            ),
        },
        {
            "role": "user",
            "content": (
                f"Automation Goal: {instructions}\n\n"
                + (f"Context:\n{shared_context}" if shared_context else "")
            ),
        },
    ]
    output = generate_chat_completion(prompt, temperature=0.25, max_tokens=900)
    return output, {"workflow_blueprint": True}


def _execute_memory_agent(
    user: User, instructions: str, shared_context: str
) -> Tuple[str, Dict[str, Any]]:
    db = SessionLocal()
    try:
        memories = get_relevant_memories(db, user.id, instructions, limit=8)
        convs = search_conversations(db, user.id, keyword=None)[:5]
        mem_list = [{"category": m.category, "content": m.content} for m in memories]
        conv_titles = [c.title for c in convs]
    finally:
        db.close()

    mem_lines = "\n".join(f"- [{m['category']}] {m['content']}" for m in mem_list) or "No saved memories yet."
    conv_lines = "\n".join(f"- {t}" for t in conv_titles) or "No recent conversations."
    output = (
        f"### Retrieved Approved Memories ({len(mem_list)})\n{mem_lines}\n\n"
        f"### Recent Conversation Context\n{conv_lines}"
    )
    return output, {"memories": mem_list, "recent_conversations": conv_titles}


AGENT_EXECUTORS = {
    "research-agent": _execute_research_agent,
    "coding-agent": _execute_coding_agent,
    "voice-agent": _execute_voice_agent,
    "personal-assistant-agent": _execute_personal_assistant_agent,
    "data-analyst-agent": _execute_data_analyst_agent,
    "automation-agent": _execute_automation_agent,
    "memory-agent": _execute_memory_agent,
}


def run_specialized_agent(
    agent_id: str,
    user: User,
    instructions: str,
    shared_context: str = "",
    dataset_id: Optional[int] = None,
) -> Tuple[str, Dict[str, Any]]:
    """Execute a specialized agent safely and return (output_text, artifacts_json)."""
    executor = AGENT_EXECUTORS.get(agent_id)
    if not executor:
        raise ValueError(f"Unknown specialized agent '{agent_id}'.")

    if agent_id == "data-analyst-agent":
        return _execute_data_analyst_agent(
            user=user,
            instructions=instructions,
            shared_context=shared_context,
            dataset_id=dataset_id,
        )
    return executor(user, instructions, shared_context)
