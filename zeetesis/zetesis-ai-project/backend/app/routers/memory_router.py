"""Personal memory management routes."""

from typing import List

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import MemoryCreate, MemoryResponse, MemoryUpdate
from app.services.authentication_service import get_current_user
from app.services.memory_service import (
    create_memory,
    delete_memory,
    list_memories,
    update_memory,
)

router = APIRouter(prefix="/api/memories", tags=["Personal Memory"])


@router.get("", response_model=List[MemoryResponse])
def get_memories(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_memories(db, current_user.id)


@router.post("", response_model=MemoryResponse, status_code=status.HTTP_201_CREATED)
def add_memory(
    payload: MemoryCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return create_memory(db, current_user.id, payload)


@router.put("/{memory_id}", response_model=MemoryResponse)
def edit_memory(
    memory_id: int,
    payload: MemoryUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_memory(db, current_user.id, memory_id, payload)


@router.delete("/{memory_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_memory(
    memory_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_memory(db, current_user.id, memory_id)
