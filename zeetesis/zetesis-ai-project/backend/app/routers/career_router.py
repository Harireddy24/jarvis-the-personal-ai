"""Resume Analyser, Live Job Search, and Application Tracker routes."""

from typing import List

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    JobApplicationResponse,
    JobApplicationUpdate,
    JobSearchRequest,
    JobSearchResponse,
    PrepareJobApplyRequest,
    ResumeAnalysisResponse,
    ResumeAnalyzeRequest,
)
from app.services.authentication_service import get_current_user
from app.services.career_service import (
    analyze_resume,
    delete_job_application,
    list_job_applications,
    list_resume_analyses,
    prepare_job_application,
    search_live_jobs,
    update_job_application,
)

router = APIRouter(prefix="/api/career", tags=["Resume & Job Apply"])


@router.post("/resume/analyze", response_model=ResumeAnalysisResponse)
def run_resume_analysis(
    payload: ResumeAnalyzeRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return analyze_resume(db, current_user, payload)


@router.get("/resume/analyses", response_model=List[ResumeAnalysisResponse])
def get_resume_analyses(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_resume_analyses(db, current_user.id)


@router.post("/jobs/search", response_model=JobSearchResponse)
def find_live_jobs(
    payload: JobSearchRequest,
    current_user: User = Depends(get_current_user),
):
    return search_live_jobs(payload)


@router.post(
    "/jobs/prepare-apply",
    response_model=JobApplicationResponse,
    status_code=status.HTTP_201_CREATED,
)
def prepare_application(
    payload: PrepareJobApplyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return prepare_job_application(db, current_user, payload)


@router.get("/applications", response_model=List[JobApplicationResponse])
def get_applications(
    status_filter: str = Query(
        default="all",
        pattern="^(all|ready_for_review|applied|interview|offer|rejected)$",
    ),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_job_applications(db, current_user.id, status_filter=status_filter)


@router.patch("/applications/{app_id}", response_model=JobApplicationResponse)
def patch_application(
    app_id: int,
    payload: JobApplicationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_job_application(db, current_user.id, app_id, payload)


@router.delete("/applications/{app_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_application(
    app_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_job_application(db, current_user.id, app_id)
