"""Real-time web research routes."""

from fastapi import APIRouter, Depends

from app.models import User
from app.schemas import WebSearchRequest, WebSearchResponse
from app.services.authentication_service import get_current_user
from app.services.search_service import research_topic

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
    )
