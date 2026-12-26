"""Personal task and reminder management service."""

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import Task
from app.schemas import TaskCreate, TaskUpdate
from app.utils.logger import get_logger

logger = get_logger(__name__)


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
