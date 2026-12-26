"""Real-time internet research service powered by Tavily Search API and OpenAI."""

from typing import List

from fastapi import HTTPException, status
from tavily import TavilyClient

from app.config import get_settings
from app.schemas import SearchSource, WebSearchResponse
from app.services.ai_service import generate_chat_completion, parse_json_response
from app.utils.logger import get_logger

logger = get_logger(__name__)


def get_tavily_client() -> TavilyClient:
    """Return a configured Tavily client or raise 503 if not configured."""
    settings = get_settings()
    key = (settings.TAVILY_API_KEY or "").strip()
    if not key or key.startswith("tvly-your-"):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "TAVILY_API_KEY is not configured on the server. "
                "Add a valid Tavily API key to backend/.env to enable real-time web research."
            ),
        )
    return TavilyClient(api_key=key)


def search_web(
    query: str,
    search_depth: str = "basic",
    max_results: int = 5,
) -> List[SearchSource]:
    """Execute a real-time web search using Tavily."""
    client = get_tavily_client()
    try:
        response = client.search(
            query=query,
            search_depth=search_depth,
            max_results=max_results,
            include_answer=False,
        )
    except Exception as exc:
        logger.error("Tavily search error: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Web search provider error: {str(exc)}",
        ) from exc

    raw_results = response.get("results", []) if isinstance(response, dict) else []
    sources: List[SearchSource] = []
    for item in raw_results:
        url = item.get("url") or ""
        title = item.get("title") or url or "Untitled Source"
        snippet = (item.get("content") or "").strip()
        score = item.get("score")
        if url:
            sources.append(
                SearchSource(
                    title=title,
                    url=url,
                    snippet=snippet[:800],
                    score=score,
                )
            )
    return sources


def research_topic(
    query: str,
    search_depth: str = "basic",
    max_results: int = 5,
) -> WebSearchResponse:
    """
    Search the internet via Tavily and generate a structured summary that clearly
    separates verified facts from sources and AI-generated conclusions.
    """
    sources = search_web(query=query, search_depth=search_depth, max_results=max_results)
    if not sources:
        return WebSearchResponse(
            query=query,
            verified_sources=[],
            verified_summary_points=[],
            ai_analysis_and_conclusions=(
                "No live web sources were returned for this query. Try broadening your search terms."
            ),
        )

    source_context = "\n\n".join(
        f"[{idx}] Title: {src.title}\nURL: {src.url}\nContent: {src.snippet}"
        for idx, src in enumerate(sources, start=1)
    )

    messages = [
        {
            "role": "system",
            "content": (
                "You are a research synthesis engine. Given live web search excerpts, "
                "return valid JSON with exactly two keys:\n"
                '1. "verified_summary_points": array of 3-6 concise bullet strings citing source numbers like [1], [2] that strictly reflect facts present in the retrieved excerpts.\n'
                '2. "ai_analysis_and_conclusions": a clear, well-structured synthesis paragraph or comparison reflecting AI interpretation and takeaways.\n'
                "Never invent URLs or facts outside the provided sources."
            ),
        },
        {
            "role": "user",
            "content": f"Research Query: {query}\n\nRetrieved Sources:\n{source_context}",
        },
    ]

    raw = generate_chat_completion(
        messages=messages,
        temperature=0.2,
        max_tokens=900,
        response_format={"type": "json_object"},
    )

    try:
        parsed = parse_json_response(raw)
        verified_points = [str(p) for p in parsed.get("verified_summary_points", [])]
        ai_analysis = str(parsed.get("ai_analysis_and_conclusions", "")).strip()
    except Exception:
        verified_points = [f"[{i}] {s.title}: {s.snippet[:220]}" for i, s in enumerate(sources, 1)]
        ai_analysis = raw

    return WebSearchResponse(
        query=query,
        verified_sources=sources,
        verified_summary_points=verified_points,
        ai_analysis_and_conclusions=ai_analysis,
    )
