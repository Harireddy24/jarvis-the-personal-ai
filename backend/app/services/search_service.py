"""Real-time internet research & unified workspace search service."""

from concurrent.futures import ThreadPoolExecutor, as_completed
import re
from typing import Dict, List, Optional

from fastapi import HTTPException, status
import httpx
from sqlalchemy import or_
from sqlalchemy.orm import Session
from tavily import TavilyClient

from app.config import get_settings
from app.models import (
    AgentRun,
    Conversation,
    Message,
    SavedLocation,
    Task,
    UploadedDocument,
    UserMemory,
)
from app.schemas import (
    SearchSource,
    WebSearchResponse,
    WorkspaceSearchHit,
    WorkspaceSearchResponse,
)
from app.services.ai_service import generate_chat_completion, parse_json_response
from app.utils.logger import get_logger

logger = get_logger(__name__)

_AUTO_SEARCH_TRIGGER_RE = re.compile(
    r"\b(latest|recent|news|today|this week|current|2025|2026|2027|"
    r"search|look\s+up|find\s+out|compare\s+.+\s+vs\s+|weather|price\s+of|"
    r"stock|score|who\s+won|release\s+date|update[ds]?)\b",
    re.I,
)

_LOCAL_COMMAND_PREFIX_RE = re.compile(
    r"^(?:please\s+)?(?:add\s+(?:a\s+)?task|create\s+(?:a\s+)?task|remind\s+me|"
    r"complete\s+task|mark\s+task|delete\s+task|perform\s+task|execute\s+task|"
    r"do\s+my\s+task|what\s+are\s+my\s+tasks|list\s+my\s+tasks|remember\s+that)\b",
    re.I,
)

_TIME_RANGE_TO_DAYS = {
    "day": 1,
    "week": 7,
    "month": 30,
    "year": 365,
}


def is_tavily_configured() -> bool:
    """Return True if a non-placeholder Tavily API key is configured."""
    key = (get_settings().TAVILY_API_KEY or "").strip()
    return bool(key and not key.startswith("tvly-your-"))


def should_auto_search(user_message: str) -> bool:
    """Detect whether a chat prompt likely requires live internet facts."""
    cleaned = (user_message or "").strip()
    if len(cleaned) < 4 or _LOCAL_COMMAND_PREFIX_RE.match(cleaned):
        return False
    return bool(_AUTO_SEARCH_TRIGGER_RE.search(cleaned))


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


def _normalize_url(url: str) -> str:
    return (url or "").strip().rstrip("/").lower()


def _infer_search_hints(
    query: str,
    topic: str = "general",
    time_range: Optional[str] = None,
) -> tuple[str, Optional[str]]:
    lowered = query.lower()
    inferred_topic = topic
    inferred_range = time_range

    if topic == "general":
        if any(w in lowered for w in ["news", "breaking", "headline", "today's", "this week"]):
            inferred_topic = "news"
        elif any(w in lowered for w in ["stock", "market cap", "share price", "crypto", "bitcoin"]):
            inferred_topic = "finance"

    if not time_range and any(w in lowered for w in ["today", "latest", "breaking", "recent", "this week"]):
        inferred_range = "week"

    return inferred_topic, inferred_range


def _supplemental_wikipedia_search(query: str, limit: int = 2) -> List[SearchSource]:
    """Lightweight public Wikipedia OpenSearch enrichment when web results are sparse."""
    try:
        with httpx.Client(timeout=4.0, follow_redirects=True) as client:
            resp = client.get(
                "https://en.wikipedia.org/w/api.php",
                params={
                    "action": "opensearch",
                    "search": query[:120],
                    "limit": limit,
                    "namespace": 0,
                    "format": "json",
                },
                headers={"User-Agent": "ZetesisAI/1.0"},
            )
            if resp.status_code != 200:
                return []
            data = resp.json()
            if not isinstance(data, list) or len(data) < 4:
                return []
            titles, descriptions, urls = data[1], data[2], data[3]
            extra: List[SearchSource] = []
            for title, desc, url in zip(titles, descriptions, urls):
                if url:
                    extra.append(
                        SearchSource(
                            title=f"{title} (Wikipedia)",
                            url=str(url),
                            snippet=str(desc or f"Wikipedia reference article for {title}.")[:1200],
                            score=0.55,
                        )
                    )
            return extra
    except Exception:
        return []


def search_web(
    query: str,
    search_depth: str = "basic",
    max_results: int = 8,
    topic: str = "general",
    time_range: Optional[str] = None,
    include_domains: Optional[List[str]] = None,
) -> List[SearchSource]:
    """Execute a real-time web search using Tavily with smart topic & recency hints."""
    client = get_tavily_client()
    resolved_topic, resolved_range = _infer_search_hints(query, topic, time_range)

    kwargs = {
        "query": query,
        "search_depth": search_depth,
        "max_results": max_results,
        "include_answer": False,
    }
    if search_depth == "advanced":
        kwargs["include_raw_content"] = True
    if resolved_topic in ("general", "news"):
        kwargs["topic"] = resolved_topic
    if resolved_range and resolved_range in _TIME_RANGE_TO_DAYS:
        kwargs["days"] = _TIME_RANGE_TO_DAYS[resolved_range]
    if include_domains:
        cleaned_domains = [d.strip() for d in include_domains if d and d.strip()]
        if cleaned_domains:
            kwargs["include_domains"] = cleaned_domains

    try:
        try:
            response = client.search(**kwargs)
        except TypeError:
            # Backward compatibility with simplified/mocked clients accepting core args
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
    seen_urls = set()
    for item in raw_results:
        url = (item.get("url") or "").strip()
        title = item.get("title") or url or "Untitled Source"
        content = item.get("content") or ""
        if search_depth == "advanced":
            content = item.get("raw_content") or content
        snippet = content.strip()
        score = item.get("score")
        norm = _normalize_url(url)
        if url and norm not in seen_urls:
            seen_urls.add(norm)
            sources.append(
                SearchSource(
                    title=title,
                    url=url,
                    snippet=snippet[:2600 if search_depth == "advanced" else 1200],
                    score=score,
                )
            )
    return sources


def _generate_sub_queries(query: str) -> List[str]:
    """Expand a complex research query into 2-3 focused search queries for deep mode."""
    cleaned = query.strip()
    vs_match = re.search(r"compare\s+(.+?)\s+(?:vs\.?|versus|and)\s+(.+)", cleaned, re.I)
    deterministic = [cleaned]
    if vs_match:
        left = vs_match.group(1).strip(" ?.")
        right = vs_match.group(2).strip(" ?.")
        deterministic = [
            f"{left} vs {right} comparison benchmark",
            f"{left} key features pros cons",
            f"{right} key features pros cons",
        ]

    try:
        raw = generate_chat_completion(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "Return JSON with key 'queries': an array of 2 or 3 crisp web search "
                        "queries that cover different angles of the user's question."
                    ),
                },
                {"role": "user", "content": f"Question: {cleaned}"},
            ],
            temperature=0.2,
            max_tokens=320,
            response_format={"type": "json_object"},
        )
        parsed = parse_json_response(raw)
        llm_queries = [
            str(q).strip()
            for q in parsed.get("queries", [])
            if isinstance(q, str) and len(str(q).strip()) >= 3
        ]
        if llm_queries:
            combined = [cleaned]
            for q in llm_queries:
                if q.lower() not in {x.lower() for x in combined}:
                    combined.append(q)
            return combined[:3]
    except Exception:
        pass

    return deterministic[:3]


def _merge_ranked_sources(batches: List[List[SearchSource]], limit: int) -> List[SearchSource]:
    by_url: Dict[str, SearchSource] = {}
    for batch in batches:
        for src in batch:
            norm = _normalize_url(src.url)
            if not norm:
                continue
            existing = by_url.get(norm)
            if existing is None or (src.score or 0.0) > (existing.score or 0.0):
                by_url[norm] = src

    ranked = sorted(
        by_url.values(),
        key=lambda s: float(s.score or 0.0),
        reverse=True,
    )
    return ranked[:limit]


def research_topic(
    query: str,
    search_depth: str = "basic",
    max_results: int = 8,
    topic: str = "general",
    time_range: Optional[str] = None,
    include_domains: Optional[List[str]] = None,
) -> WebSearchResponse:
    """
    Search the internet via Tavily (with multi-query fan-out in advanced mode)
    and generate a structured summary separating verified facts from AI conclusions.
    """
    sub_queries_used = [query.strip()]
    if search_depth == "advanced":
        sub_queries_used = _generate_sub_queries(query)
        per_query_limit = max(3, min(6, max_results))
        batches: List[List[SearchSource]] = []
        with ThreadPoolExecutor(max_workers=min(3, len(sub_queries_used))) as pool:
            futures = [
                pool.submit(
                    search_web,
                    sub_q,
                    "advanced",
                    per_query_limit,
                    topic,
                    time_range,
                    include_domains,
                )
                for sub_q in sub_queries_used
            ]
            for fut in as_completed(futures):
                batches.append(fut.result())
        sources = _merge_ranked_sources(batches, max_results)
    else:
        sources = search_web(
            query=query,
            search_depth=search_depth,
            max_results=max_results,
            topic=topic,
            time_range=time_range,
            include_domains=include_domains,
        )

    if len(sources) < 2 and topic == "general":
        wiki_extra = _supplemental_wikipedia_search(query, limit=2)
        if wiki_extra:
            sources = _merge_ranked_sources([sources, wiki_extra], max_results)

    if not sources:
        return WebSearchResponse(
            query=query,
            verified_sources=[],
            verified_summary_points=[],
            ai_analysis_and_conclusions=(
                "No live web sources were returned for this query. Try broadening your search terms."
            ),
            sub_queries_used=sub_queries_used,
            follow_up_questions=[],
        )

    source_context = "\n\n".join(
        f"[{idx}] Title: {src.title}\nURL: {src.url}\nContent: {src.snippet}"
        for idx, src in enumerate(sources, start=1)
    )
    deep_search = search_depth == "advanced"

    messages = [
        {
            "role": "system",
            "content": (
                "You are a research synthesis engine. Given live web search excerpts, "
                "return valid JSON with three keys:\n"
                f'1. "verified_summary_points": array of {"8-12 detailed" if deep_search else "4-7 concise"} bullet strings citing source numbers like [1], [2] that strictly reflect facts present in the retrieved excerpts.\n'
                f'2. "ai_analysis_and_conclusions": a {"detailed, multi-section synthesis covering context, key findings, comparisons, implications, limitations, and open questions" if deep_search else "clear, well-structured synthesis paragraph or comparison"} reflecting AI interpretation and takeaways.\n'
                '3. "follow_up_questions": array of 3 relevant follow-up research queries.\n'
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
        max_tokens=2800 if deep_search else 1500,
        response_format={"type": "json_object"},
    )

    follow_ups: List[str] = []
    try:
        parsed = parse_json_response(raw)
        verified_points = [str(p) for p in parsed.get("verified_summary_points", [])]
        ai_analysis = str(parsed.get("ai_analysis_and_conclusions", "")).strip()
        follow_ups = [str(f) for f in parsed.get("follow_up_questions", [])][:3]
    except Exception:
        verified_points = [f"[{i}] {s.title}: {s.snippet[:220]}" for i, s in enumerate(sources, 1)]
        ai_analysis = raw

    return WebSearchResponse(
        query=query,
        verified_sources=sources,
        verified_summary_points=verified_points,
        ai_analysis_and_conclusions=ai_analysis,
        sub_queries_used=sub_queries_used,
        follow_up_questions=follow_ups,
    )


def _extract_snippet(text: Optional[str], keyword: str, radius: int = 180) -> str:
    content = (text or "").strip()
    if not content:
        return ""
    idx = content.lower().find(keyword.lower())
    if idx == -1:
        return content[:radius] + ("..." if len(content) > radius else "")
    start = max(0, idx - 60)
    end = min(len(content), idx + len(keyword) + radius)
    prefix = "..." if start > 0 else ""
    suffix = "..." if end < len(content) else ""
    return f"{prefix}{content[start:end].strip()}{suffix}"


def search_workspace(
    db: Session,
    user_id: int,
    query: str,
    limit: int = 30,
) -> WorkspaceSearchResponse:
    """Search across Tasks, Memories, Conversations/Messages, PDFs, Locations, and Agent Runs."""
    kw = query.strip()
    pattern = f"%{kw}%"
    hits: List[WorkspaceSearchHit] = []

    tasks = (
        db.query(Task)
        .filter(
            Task.user_id == user_id,
            or_(
                Task.title.ilike(pattern),
                Task.description.ilike(pattern),
                Task.ai_result.ilike(pattern),
            ),
        )
        .order_by(Task.updated_at.desc())
        .limit(8)
        .all()
    )
    for t in tasks:
        hits.append(
            WorkspaceSearchHit(
                item_type="task",
                item_id=t.id,
                title=f"Task: {t.title}",
                snippet=_extract_snippet(t.ai_result or t.description or t.title, kw),
                section="tasks",
                updated_at=t.updated_at,
            )
        )

    memories = (
        db.query(UserMemory)
        .filter(
            UserMemory.user_id == user_id,
            or_(UserMemory.content.ilike(pattern), UserMemory.category.ilike(pattern)),
        )
        .order_by(UserMemory.updated_at.desc())
        .limit(8)
        .all()
    )
    for m in memories:
        hits.append(
            WorkspaceSearchHit(
                item_type="memory",
                item_id=m.id,
                title=f"Memory ({m.category})",
                snippet=_extract_snippet(m.content, kw),
                section="history",
                updated_at=m.updated_at,
            )
        )

    docs = (
        db.query(UploadedDocument)
        .filter(
            UploadedDocument.user_id == user_id,
            or_(
                UploadedDocument.original_filename.ilike(pattern),
                UploadedDocument.summary.ilike(pattern),
                UploadedDocument.extracted_text.ilike(pattern),
            ),
        )
        .order_by(UploadedDocument.created_at.desc())
        .limit(6)
        .all()
    )
    for d in docs:
        hits.append(
            WorkspaceSearchHit(
                item_type="document",
                item_id=d.id,
                title=f"PDF: {d.original_filename}",
                snippet=_extract_snippet(d.summary or d.extracted_text, kw),
                section="documents",
                updated_at=d.created_at,
            )
        )

    convs = (
        db.query(Conversation)
        .join(Message, Message.conversation_id == Conversation.id, isouter=True)
        .filter(
            Conversation.user_id == user_id,
            or_(Conversation.title.ilike(pattern), Message.content.ilike(pattern)),
        )
        .distinct()
        .order_by(Conversation.updated_at.desc())
        .limit(8)
        .all()
    )
    for c in convs:
        matched_msg = next(
            (m.content for m in c.messages if kw.lower() in (m.content or "").lower()),
            c.title,
        )
        hits.append(
            WorkspaceSearchHit(
                item_type="conversation",
                item_id=c.id,
                title=f"Chat: {c.title}",
                snippet=_extract_snippet(matched_msg, kw),
                section="assistant",
                updated_at=c.updated_at,
            )
        )

    locs = (
        db.query(SavedLocation)
        .filter(
            SavedLocation.user_id == user_id,
            or_(
                SavedLocation.label.ilike(pattern),
                SavedLocation.address.ilike(pattern),
                SavedLocation.city.ilike(pattern),
            ),
        )
        .limit(5)
        .all()
    )
    for loc in locs:
        hits.append(
            WorkspaceSearchHit(
                item_type="location",
                item_id=loc.id,
                title=f"Location: {loc.label}",
                snippet=_extract_snippet(loc.address or loc.city or loc.label, kw),
                section="locations",
                updated_at=loc.updated_at,
            )
        )

    runs = (
        db.query(AgentRun)
        .filter(
            AgentRun.user_id == user_id,
            or_(AgentRun.goal.ilike(pattern), AgentRun.final_report.ilike(pattern)),
        )
        .order_by(AgentRun.updated_at.desc())
        .limit(5)
        .all()
    )
    for run in runs:
        hits.append(
            WorkspaceSearchHit(
                item_type="agent_run",
                item_id=run.id,
                title=f"Agent Run #{run.id}: {run.goal[:60]}",
                snippet=_extract_snippet(run.final_report or run.goal, kw),
                section="agents",
                updated_at=run.updated_at,
            )
        )

    trimmed = hits[:limit]
    return WorkspaceSearchResponse(
        query=kw,
        total_hits=len(trimmed),
        hits=trimmed,
    )
