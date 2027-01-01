"""PDF document upload, summarization, and Q&A routes."""

from typing import List

from fastapi import APIRouter, Depends, File, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    DocumentAnswerResponse,
    DocumentQuestionRequest,
    DocumentResponse,
)
from app.services.authentication_service import get_current_user
from app.services.document_service import (
    answer_document_question,
    delete_document,
    get_user_document,
    list_documents,
    process_and_store_pdf,
    summarize_document,
)

router = APIRouter(prefix="/api/documents", tags=["PDF Documents"])


@router.get("", response_model=List[DocumentResponse])
def get_documents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_documents(db, current_user.id)


@router.post("/upload", response_model=DocumentResponse, status_code=status.HTTP_201_CREATED)
async def upload_pdf(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return await process_and_store_pdf(db, current_user.id, file)


@router.get("/{document_id}", response_model=DocumentResponse)
def get_pdf_detail(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return get_user_document(db, current_user.id, document_id)


@router.post("/{document_id}/summarize", response_model=DocumentResponse)
def summarize_pdf(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return summarize_document(db, current_user.id, document_id)


@router.post("/{document_id}/ask", response_model=DocumentAnswerResponse)
def ask_pdf_question(
    document_id: int,
    payload: DocumentQuestionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return answer_document_question(db, current_user.id, document_id, payload.question)


@router.delete("/{document_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_pdf(
    document_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_document(db, current_user.id, document_id)
