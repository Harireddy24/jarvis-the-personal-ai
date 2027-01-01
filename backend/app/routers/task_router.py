"""Personal task manager & AI task execution routes."""

from typing import List

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    TaskCreate,
    TaskExecuteRequest,
    TaskExecuteResponse,
    TaskResponse,
    TaskUpdate,
)
from app.services.authentication_service import get_current_user
from app.services.task_service import (
    create_task,
    delete_task,
    execute_task_with_jarvis,
    list_tasks,
    update_task,
)

router = APIRouter(prefix="/api/tasks", tags=["Task Manager"])


@router.get("", response_model=List[TaskResponse])
def get_tasks(
    status_filter: str = Query(default="all", pattern="^(all|pending|completed)$"),
    upcoming_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_tasks(
        db,
        current_user.id,
        status_filter=status_filter,
        upcoming_only=upcoming_only,
    )


@router.post("", response_model=TaskResponse, status_code=status.HTTP_201_CREATED)
def add_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return create_task(db, current_user.id, payload)


@router.patch("/{task_id}", response_model=TaskResponse)
def edit_task(
    task_id: int,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_task(db, current_user.id, task_id, payload)


@router.post("/{task_id}/execute", response_model=TaskExecuteResponse)
def execute_task(
    task_id: int,
    payload: TaskExecuteRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Have ZETESIS AI perform a task, optionally using live web search, and store the result."""
    task, output, sources = execute_task_with_jarvis(
        db=db,
        user=current_user,
        task_id=task_id,
        instructions=payload.instructions,
        use_web_search=payload.use_web_search,
        auto_complete=payload.auto_complete,
    )
    return TaskExecuteResponse(
        task=TaskResponse.model_validate(task),
        output=output,
        sources=sources,
    )


@router.delete("/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_task(db, current_user.id, task_id)
