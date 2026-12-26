"""PDF document validation, extraction, summarization, and Q&A service."""

import io
import re
import uuid
from pathlib import Path
from typing import List

from fastapi import HTTPException, UploadFile, status
from pypdf import PdfReader
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import UploadedDocument
from app.schemas import DocumentAnswerResponse, DocumentPageCitation
from app.services.ai_service import generate_chat_completion
from app.utils.logger import get_logger

logger = get_logger(__name__)

ALLOWED_PDF_MIME_TYPES = {
    "application/pdf",
    "application/x-pdf",
    "application/octet-stream",
}


async def process_and_store_pdf(
    db: Session,
    user_id: int,
    upload_file: UploadFile,
) -> UploadedDocument:
    """Validate an uploaded PDF, extract page-by-page text, and store metadata."""
    settings = get_settings()
    original_name = Path(upload_file.filename or "document.pdf").name

    if not original_name.lower().endswith(".pdf"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .pdf files are supported.",
        )

    if upload_file.content_type and upload_file.content_type.lower() not in ALLOWED_PDF_MIME_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid content type. Please upload a valid PDF document.",
        )

    file_bytes = await upload_file.read()
    file_size = len(file_bytes)

    if file_size == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded PDF file is empty.",
        )

    if file_size > settings.max_pdf_size_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.MAX_PDF_SIZE_MB} MB.",
        )

    if not file_bytes.startswith(b"%PDF-"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid PDF signature. The file does not appear to be a real PDF.",
        )

    try:
        reader = PdfReader(io.BytesIO(file_bytes))
        pages_data = []
        full_text_parts = []
        for idx, page in enumerate(reader.pages, start=1):
            text = (page.extract_text() or "").strip()
            pages_data.append({"page": idx, "text": text})
            if text:
                full_text_parts.append(f"[Page {idx}]\n{text}")
    except Exception as exc:
        logger.error("Failed to parse PDF %s: %s", original_name, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unable to extract text from the uploaded PDF.",
        ) from exc

    extracted_text = "\n\n".join(full_text_parts).strip()
    if not extracted_text:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No selectable text found in PDF (scanned image-only PDFs are not supported without OCR).",
        )

    stored_filename = f"{user_id}_{uuid.uuid4().hex}.pdf"
    target_path = settings.upload_path / stored_filename
    target_path.write_bytes(file_bytes)

    doc = UploadedDocument(
        user_id=user_id,
        original_filename=original_name[:255],
        stored_filename=stored_filename,
        file_size_bytes=file_size,
        page_count=len(pages_data),
        extracted_text=extracted_text,
        pages_json=pages_data,
        summary=None,
    )
    db.add(doc)
    db.commit()
    db.refresh(doc)
    logger.info("Uploaded PDF id=%s (%s pages) for user=%s", doc.id, doc.page_count, user_id)
    return doc


def list_documents(db: Session, user_id: int) -> List[UploadedDocument]:
    """List PDFs uploaded by the authenticated user."""
    return (
        db.query(UploadedDocument)
        .filter(UploadedDocument.user_id == user_id)
        .order_by(UploadedDocument.created_at.desc())
        .all()
    )


def get_user_document(db: Session, user_id: int, document_id: int) -> UploadedDocument:
    """Fetch a document verifying ownership."""
    doc = (
        db.query(UploadedDocument)
        .filter(UploadedDocument.id == document_id, UploadedDocument.user_id == user_id)
        .first()
    )
    if not doc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Document not found.",
        )
    return doc


def delete_document(db: Session, user_id: int, document_id: int) -> None:
    """Delete a user's uploaded PDF record and stored file."""
    settings = get_settings()
    doc = get_user_document(db, user_id, document_id)
    file_path = settings.upload_path / doc.stored_filename
    if file_path.exists():
        try:
            file_path.unlink()
        except OSError as exc:
            logger.warning("Could not delete stored file %s: %s", file_path, exc)
    db.delete(doc)
    db.commit()


def summarize_document(db: Session, user_id: int, document_id: int) -> UploadedDocument:
    """Generate and persist an AI summary of an uploaded PDF."""
    doc = get_user_document(db, user_id, document_id)
    excerpt = doc.extracted_text[:16000]
    messages = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Document Analyst. Produce a clear, structured executive summary "
                "of the PDF with key takeaways and cite page numbers like (Page 1) where visible."
            ),
        },
        {
            "role": "user",
            "content": f"Document: {doc.original_filename} ({doc.page_count} pages)\n\n{excerpt}",
        },
    ]
    summary = generate_chat_completion(messages, temperature=0.3, max_tokens=900)
    doc.summary = summary
    db.add(doc)
    db.commit()
    db.refresh(doc)
    return doc


def answer_document_question(
    db: Session, user_id: int, document_id: int, question: str
) -> DocumentAnswerResponse:
    """Answer a question using relevant pages from the PDF and return page references."""
    doc = get_user_document(db, user_id, document_id)
    pages = doc.pages_json or []

    keywords = {w.lower() for w in re.findall(r"[a-zA-Z0-9]{3,}", question)}

    def page_score(page_obj: dict) -> tuple:
        text_lower = (page_obj.get("text") or "").lower()
        hits = sum(1 for kw in keywords if kw in text_lower)
        return (hits, len(text_lower) > 0, -int(page_obj.get("page", 0)))

    ranked_pages = sorted(pages, key=page_score, reverse=True)
    selected_pages = [p for p in ranked_pages if (p.get("text") or "").strip()][:5]

    if not selected_pages:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Document contains no readable text to answer questions.",
        )

    context = "\n\n".join(
        f"[Page {p['page']}]\n{p['text'][:3500]}" for p in selected_pages
    )
    messages = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Document Assistant. Answer the user's question strictly using "
                "the provided PDF page excerpts. Always cite page numbers like (Page 2). "
                "If the answer is not in the document, state that clearly."
            ),
        },
        {
            "role": "user",
            "content": f"Document: {doc.original_filename}\nQuestion: {question}\n\nExcerpts:\n{context}",
        },
    ]
    answer = generate_chat_completion(messages, temperature=0.2, max_tokens=900)

    citations = [
        DocumentPageCitation(
            page=int(p["page"]),
            excerpt=(p["text"][:260] + "...") if len(p["text"]) > 260 else p["text"],
        )
        for p in selected_pages[:3]
    ]

    return DocumentAnswerResponse(
        document_id=doc.id,
        filename=doc.original_filename,
        question=question,
        answer=answer,
        page_references=citations,
    )
