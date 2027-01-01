"""Real-time web research and unified workspace search routes."""

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import WebSearchRequest, WebSearchResponse, WorkspaceSearchResponse
from app.services.authentication_service import get_current_user
from app.services.search_service import research_topic, search_workspace

router = APIRouter(prefix="/api/research", tags=["Web Research"])


@router.post("/search", response_model=WebSearchResponse)
def search(
    payload: WebSearchRequest,
    current_user: User = Depends(get_current_user),
):
    return research_topic(
        query=payload.query,
        search_depth=payload.search_depth,
        max_results=payload.max_results,
        topic=payload.topic,
        time_range=payload.time_range,
        include_domains=payload.include_domains,
    )


@router.get("/workspace", response_model=WorkspaceSearchResponse)
def workspace_search(
    q: str = Query(..., min_length=2, max_length=200),
    limit: int = Query(default=30, ge=1, le=60),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Search across the user's tasks, memories, conversations, PDFs, locations, and agent runs."""
    return search_workspace(db=db, user_id=current_user.id, query=q, limit=limit)
