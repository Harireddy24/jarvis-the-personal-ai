"""Resume ATS analysis, live job search, and tailored job application service."""

from datetime import datetime, timezone
from typing import List
from urllib.parse import urlparse

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import JobApplication, ResumeAnalysis, UploadedDocument, User
from app.schemas import (
    JobApplicationUpdate,
    JobListing,
    JobSearchRequest,
    JobSearchResponse,
    PrepareJobApplyRequest,
    ResumeAnalysisResponse,
    ResumeAnalyzeRequest,
)
from app.services.ai_service import generate_chat_completion, parse_json_response
from app.services.document_service import get_user_document
from app.services.search_service import search_web
from app.utils.logger import get_logger

logger = get_logger(__name__)


def _to_analysis_response(
    row: ResumeAnalysis, filename: str
) -> ResumeAnalysisResponse:
    data = row.analysis_json or {}
    return ResumeAnalysisResponse(
        id=row.id,
        document_id=row.document_id,
        filename=filename,
        target_role=row.target_role,
        ats_score=row.ats_score,
        matched_skills=[str(x) for x in data.get("matched_skills", [])],
        missing_keywords=[str(x) for x in data.get("missing_keywords", [])],
        strengths=[str(x) for x in data.get("strengths", [])],
        improvement_suggestions=[
            str(x) for x in data.get("improvement_suggestions", [])
        ],
        tailored_summary=str(data.get("tailored_summary", "")),
        recommended_roles=[str(x) for x in data.get("recommended_roles", [])],
        created_at=row.created_at,
    )


def analyze_resume(
    db: Session, user: User, payload: ResumeAnalyzeRequest
) -> ResumeAnalysisResponse:
    """Run AI + ATS keyword analysis on an uploaded resume PDF."""
    doc = get_user_document(db, user.id, payload.document_id)
    resume_text = doc.extracted_text[:14000]
    target_role = (payload.target_role or "Software / AI Engineer").strip()
    jd_text = (payload.job_description or "").strip()[:5000]

    prompt_messages = [
        {
            "role": "system",
            "content": (
                "You are an expert ATS (Applicant Tracking System) & Senior Technical Recruiter. "
                "Analyze the candidate's resume text strictly against what is written in the resume "
                "(and the target role / job description if provided). Never invent experience the candidate does not have.\n"
                "Return valid JSON with exactly these keys:\n"
                '- "ats_score": integer from 0 to 100\n'
                '- "matched_skills": array of up to 12 skills found in the resume\n'
                '- "missing_keywords": array of up to 10 relevant keywords missing or weak for the target role\n'
                '- "strengths": array of 3-5 concise strengths\n'
                '- "improvement_suggestions": array of 3-6 concrete, actionable resume improvements\n'
                '- "tailored_summary": a crisp 3-4 sentence professional summary grounded in the resume\n'
                '- "recommended_roles": array of 3-5 matching job titles'
            ),
        },
        {
            "role": "user",
            "content": (
                f"Target Role: {target_role}\n"
                + (f"Job Description:\n{jd_text}\n\n" if jd_text else "\n")
                + f"Candidate Resume ({doc.original_filename}):\n{resume_text}"
            ),
        },
    ]

    raw = generate_chat_completion(
        messages=prompt_messages,
        temperature=0.25,
        max_tokens=1100,
        response_format={"type": "json_object"},
    )

    try:
        parsed = parse_json_response(raw)
    except Exception as exc:
        logger.error("Failed to parse resume analysis JSON: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="AI returned an invalid resume analysis structure.",
        ) from exc

    try:
        score = int(parsed.get("ats_score", 70))
    except (TypeError, ValueError):
        score = 70
    score = max(0, min(100, score))

    analysis_row = ResumeAnalysis(
        user_id=user.id,
        document_id=doc.id,
        target_role=target_role,
        ats_score=score,
        analysis_json=parsed,
    )
    db.add(analysis_row)
    db.commit()
    db.refresh(analysis_row)
    logger.info("Analyzed resume doc_id=%s score=%s for user=%s", doc.id, score, user.id)
    return _to_analysis_response(analysis_row, doc.original_filename)


def list_resume_analyses(db: Session, user_id: int) -> List[ResumeAnalysisResponse]:
    """List saved resume analyses belonging to the user."""
    rows = (
        db.query(ResumeAnalysis, UploadedDocument.original_filename)
        .join(UploadedDocument, UploadedDocument.id == ResumeAnalysis.document_id)
        .filter(ResumeAnalysis.user_id == user_id)
        .order_by(ResumeAnalysis.created_at.desc())
        .all()
    )
    return [_to_analysis_response(row, fname) for row, fname in rows]


def search_live_jobs(payload: JobSearchRequest) -> JobSearchResponse:
    """Search real live job postings via Tavily Search API."""
    parts = [payload.role.strip(), "jobs", "careers", "apply"]
    if payload.location and payload.location.strip():
        parts.append(payload.location.strip())
    if payload.remote_only:
        parts.append("remote")
    query = " ".join(parts)

    sources = search_web(
        query=query,
        search_depth="basic",
        max_results=payload.max_results,
    )

    jobs = []
    for src in sources:
        domain = urlparse(src.url).netloc.replace("www.", "") or "web"
        jobs.append(
            JobListing(
                title=src.title,
                url=src.url,
                snippet=src.snippet,
                source_domain=domain,
            )
        )
    return JobSearchResponse(query=query, jobs=jobs)


def prepare_job_application(
    db: Session, user: User, payload: PrepareJobApplyRequest
) -> JobApplication:
    """
    Generate a tailored cover letter and resume highlights for a job posting
    and save a 'ready_for_review' application record so the user can review and
    submit on the real employer portal.
    """
    resume_context = ""
    doc_id = None
    if payload.document_id is not None:
        doc = get_user_document(db, user.id, payload.document_id)
        doc_id = doc.id
        resume_context = doc.extracted_text[:10000]

    job_desc = (payload.job_description or "").strip()[:4000]

    prompt_messages = [
        {
            "role": "system",
            "content": (
                "You are an AI Career & Job Application Assistant. "
                "Generate a tailored, honest cover letter and 3-5 customized resume bullet highlights "
                "for the target job. Never fabricate degrees, companies, or skills not present in the candidate's info.\n"
                "Return valid JSON with exactly two keys:\n"
                '- "cover_letter": concise, professional 3-paragraph cover letter addressed to Hiring Team\n'
                '- "tailored_highlights": array of 3-5 bullet strings showing how the candidate fits this role'
            ),
        },
        {
            "role": "user",
            "content": (
                f"Candidate Name: {user.full_name}\n"
                f"Candidate Email: {user.email}\n"
                f"Job Title: {payload.job_title}\n"
                f"Company: {payload.company}\n"
                f"Location: {payload.location or 'Not specified'}\n"
                + (f"Job Description / Snippet:\n{job_desc}\n\n" if job_desc else "\n")
                + (
                    f"Candidate Resume Text:\n{resume_context}"
                    if resume_context
                    else "No resume attached; write a strong, adaptable template without inventing past employers."
                )
            ),
        },
    ]

    raw = generate_chat_completion(
        messages=prompt_messages,
        temperature=0.35,
        max_tokens=1000,
        response_format={"type": "json_object"},
    )

    try:
        parsed = parse_json_response(raw)
        cover_letter = str(parsed.get("cover_letter", "")).strip()
        highlights = [str(h) for h in parsed.get("tailored_highlights", [])]
    except Exception:
        cover_letter = raw
        highlights = []

    app_row = JobApplication(
        user_id=user.id,
        document_id=doc_id,
        job_title=payload.job_title.strip(),
        company=payload.company.strip(),
        job_url=payload.job_url.strip() if payload.job_url else None,
        location=payload.location.strip() if payload.location else None,
        status="ready_for_review",
        cover_letter=cover_letter,
        tailored_highlights=highlights,
    )
    db.add(app_row)
    db.commit()
    db.refresh(app_row)
    logger.info("Prepared job application id=%s for user=%s", app_row.id, user.id)
    return app_row


def list_job_applications(
    db: Session, user_id: int, status_filter: str = "all"
) -> List[JobApplication]:
    """List user's job applications."""
    query = db.query(JobApplication).filter(JobApplication.user_id == user_id)
    if status_filter != "all":
        query = query.filter(JobApplication.status == status_filter)
    return query.order_by(JobApplication.updated_at.desc()).all()


def update_job_application(
    db: Session, user_id: int, app_id: int, payload: JobApplicationUpdate
) -> JobApplication:
    """Update status, notes, or cover letter on a tracked job application."""
    row = (
        db.query(JobApplication)
        .filter(JobApplication.id == app_id, JobApplication.user_id == user_id)
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job application not found.",
        )

    if payload.status is not None:
        row.status = payload.status
        if payload.status == "applied" and row.applied_at is None:
            row.applied_at = datetime.now(timezone.utc)
    if payload.notes is not None:
        row.notes = payload.notes.strip() or None
    if payload.cover_letter is not None:
        row.cover_letter = payload.cover_letter.strip() or None

    db.add(row)
    db.commit()
    db.refresh(row)
    return row


def delete_job_application(db: Session, user_id: int, app_id: int) -> None:
    """Delete a tracked job application."""
    row = (
        db.query(JobApplication)
        .filter(JobApplication.id == app_id, JobApplication.user_id == user_id)
        .first()
    )
    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Job application not found.",
        )
    db.delete(row)
    db.commit()
