"""Personal task and reminder management & AI task execution service."""

from datetime import datetime, timedelta, timezone
import re
from typing import List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import SavedLocation, Task, User
from app.schemas import SearchSource, TaskCreate, TaskUpdate
from app.utils.logger import get_logger

logger = get_logger(__name__)


def parse_natural_due_date(text: str) -> Optional[datetime]:
    """Parse lightweight relative date expressions like 'today', 'tomorrow', 'in 3 days'."""
    lowered = (text or "").lower()
    now = datetime.now(timezone.utc)

    in_days = re.search(r"\bin\s+(\d{1,3})\s+days?\b", lowered)
    if in_days:
        return now + timedelta(days=int(in_days.group(1)))

    in_hours = re.search(r"\bin\s+(\d{1,2})\s+hours?\b", lowered)
    if in_hours:
        return now + timedelta(hours=int(in_hours.group(1)))

    if re.search(r"\btomorrow\b", lowered):
        return (now + timedelta(days=1)).replace(hour=9, minute=0, second=0, microsecond=0)
    if re.search(r"\bnext\s+week\b", lowered):
        return (now + timedelta(days=7)).replace(hour=9, minute=0, second=0, microsecond=0)
    if re.search(r"\b(?:today|tonight)\b", lowered):
        hour = 20 if "tonight" in lowered else 18
        target = now.replace(hour=hour, minute=0, second=0, microsecond=0)
        return target if target > now else now + timedelta(hours=2)

    return None


def list_tasks(
    db: Session,
    user_id: int,
    status_filter: str = "all",
    upcoming_only: bool = False,
) -> List[Task]:
    """Retrieve tasks owned by the user with optional filtering."""
    query = db.query(Task).filter(Task.user_id == user_id)

    if status_filter == "pending":
        query = query.filter(Task.is_completed.is_(False))
    elif status_filter == "completed":
        query = query.filter(Task.is_completed.is_(True))

    if upcoming_only:
        now = datetime.now(timezone.utc)
        query = query.filter(
            Task.is_completed.is_(False),
            (Task.due_date.is_(None)) | (Task.due_date >= now),
        )

    return query.order_by(
        Task.is_completed.asc(),
        Task.due_date.asc(),
        Task.created_at.desc(),
    ).all()


def create_task(db: Session, user_id: int, payload: TaskCreate) -> Task:
    """Create a new personal task."""
    task = Task(
        user_id=user_id,
        title=payload.title.strip(),
        description=payload.description.strip() if payload.description else None,
        due_date=payload.due_date,
        priority=payload.priority,
        is_completed=False,
        created_via=payload.created_via,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    logger.info("Created task id=%s for user=%s via %s", task.id, user_id, payload.created_via)
    return task


def get_task(db: Session, user_id: int, task_id: int) -> Task:
    """Fetch a single task verifying user ownership."""
    task = (
        db.query(Task)
        .filter(Task.id == task_id, Task.user_id == user_id)
        .first()
    )
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Task not found.",
        )
    return task


def find_task_by_reference(
    db: Session,
    user_id: int,
    task_id: Optional[int] = None,
    query: Optional[str] = None,
    prefer_pending: bool = True,
) -> Optional[Task]:
    """Resolve a user-owned task by numeric ID or fuzzy title phrase."""
    if task_id is not None:
        return (
            db.query(Task)
            .filter(Task.id == task_id, Task.user_id == user_id)
            .first()
        )

    cleaned = (query or "").strip().strip("'\"").lower()
    if not cleaned:
        return None

    candidates = db.query(Task).filter(Task.user_id == user_id).order_by(Task.created_at.desc()).all()
    if not candidates:
        return None

    ordered = (
        sorted(candidates, key=lambda t: (t.is_completed, -t.id))
        if prefer_pending
        else candidates
    )

    for task in ordered:
        if task.title.lower() == cleaned:
            return task
    for task in ordered:
        if cleaned in task.title.lower() or task.title.lower() in cleaned:
            return task

    query_words = {w for w in re.findall(r"[a-z0-9]{3,}", cleaned)}
    if not query_words:
        return None

    best_task = None
    best_overlap = 0
    for task in ordered:
        title_words = set(re.findall(r"[a-z0-9]{3,}", task.title.lower()))
        overlap = len(query_words & title_words)
        if overlap > best_overlap:
            best_overlap = overlap
            best_task = task

    return best_task if best_overlap > 0 else None


def update_task(
    db: Session, user_id: int, task_id: int, payload: TaskUpdate
) -> Task:
    """Update an existing task owned by the user."""
    task = get_task(db, user_id, task_id)

    if payload.title is not None:
        task.title = payload.title.strip()
    if payload.description is not None:
        task.description = payload.description.strip() or None
    if payload.due_date is not None:
        task.due_date = payload.due_date
    if payload.priority is not None:
        task.priority = payload.priority
    if payload.is_completed is not None:
        task.is_completed = payload.is_completed

    db.add(task)
    db.commit()
    db.refresh(task)
    return task


def delete_task(db: Session, user_id: int, task_id: int) -> None:
    """Delete a task owned by the user."""
    task = get_task(db, user_id, task_id)
    db.delete(task)
    db.commit()
    logger.info("Deleted task id=%s for user=%s", task_id, user_id)


def execute_task_with_jarvis(
    db: Session,
    user: User,
    task_id: int,
    instructions: Optional[str] = None,
    use_web_search: bool = True,
    auto_complete: bool = True,
) -> Tuple[Task, str, List[SearchSource]]:
    """
    Have ZETESIS AI perform a task end-to-end: gather optional live web research +
    user context, generate the actionable deliverable, and store it on the task.
    """
    from app.services.ai_service import generate_chat_completion
    from app.services.memory_service import get_relevant_memories
    from app.services.search_service import is_tavily_configured, search_web

    task = get_task(db, user.id, task_id)
    combined_text = f"{task.title}. {task.description or ''} {instructions or ''}".strip()

    memories = get_relevant_memories(db, user.id, combined_text, limit=5)
    mem_context = "\n".join(f"- [{m.category}] {m.content}" for m in memories)

    default_loc = (
        db.query(SavedLocation)
        .filter(SavedLocation.user_id == user.id, SavedLocation.is_default.is_(True))
        .first()
    )
    loc_context = ""
    if default_loc:
        loc_context = ", ".join(
            p for p in [default_loc.label, default_loc.address, default_loc.city, default_loc.country] if p
        )

    sources: List[SearchSource] = []
    if use_web_search and is_tavily_configured():
        try:
            search_query = f"{task.title} {instructions or ''}".strip()[:300]
            sources = search_web(query=search_query, search_depth="basic", max_results=5)
        except Exception as exc:
            logger.warning("Optional task search skipped for task id=%s: %s", task.id, exc)

    source_context = ""
    if sources:
        source_context = "\n\n".join(
            f"[{idx}] {src.title} ({src.url})\n{src.snippet}"
            for idx, src in enumerate(sources, start=1)
        )

    messages = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Task Execution Engine. Your job is NOT merely to give generic advice, "
                "but to PERFORM the user's task and produce the ready-to-use deliverable directly.\n"
                "- If the task is writing/drafting (email, message, report, resume, cover letter), write the complete finished draft.\n"
                "- If the task is research/comparison, provide verified findings citing [1], [2], etc. and clear recommendations.\n"
                "- If the task is coding/debugging, provide clean working code and verification steps.\n"
                "- If the task is planning/studying/errands, create a concrete actionable checklist with realistic timing.\n"
                "Never claim to have executed external real-world payments, deletions, or emails outside ZETESIS AI."
            ),
        },
        {
            "role": "user",
            "content": (
                f"User: {user.full_name}\n"
                f"Task #{task.id}: {task.title}\n"
                f"Priority: {task.priority}\n"
                + (f"Task Details: {task.description}\n" if task.description else "")
                + (f"Extra Instructions: {instructions}\n" if instructions else "")
                + (f"Due Date: {task.due_date.isoformat()}\n" if task.due_date else "")
                + (f"\nUser Context / Memories:\n{mem_context}\n" if mem_context else "")
                + (f"\nDefault Location: {loc_context}\n" if loc_context else "")
                + (f"\nLive Web Sources:\n{source_context}\n" if source_context else "")
            ),
        },
    ]

    output = generate_chat_completion(messages=messages, temperature=0.3, max_tokens=1400)

    task.ai_result = output
    task.executed_at = datetime.now(timezone.utc)
    if auto_complete:
        task.is_completed = True
    db.add(task)
    db.commit()
    db.refresh(task)
    logger.info("Executed task id=%s for user=%s (sources=%d)", task.id, user.id, len(sources))
    return task, output, sources
