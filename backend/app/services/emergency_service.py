"""Emergency SOS contacts and regional helpline directory service."""

import re
from typing import Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import EmergencyContact
from app.schemas import EmergencyContactCreate, EmergencyContactUpdate
from app.utils.logger import get_logger

logger = get_logger(__name__)

EMERGENCY_HELPLINES: List[Dict[str, str]] = [
    {"region": "India", "label": "National Emergency (All-in-One)", "number": "112"},
    {"region": "India", "label": "Police", "number": "100"},
    {"region": "India", "label": "Ambulance / Medical", "number": "108"},
    {"region": "India", "label": "Fire & Rescue", "number": "101"},
    {"region": "India", "label": "Women Helpline", "number": "1091"},
    {"region": "USA / Canada", "label": "Emergency Services", "number": "911"},
    {"region": "UK / EU", "label": "Emergency Services", "number": "112"},
]


def _sanitize_phone(raw_phone: str) -> str:
    cleaned = re.sub(r"[^\d+\-\s()]", "", raw_phone.strip())
    digits = re.sub(r"\D", "", cleaned)
    if len(digits) < 3:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please enter a valid phone number (at least 3 digits).",
        )
    return cleaned


def list_emergency_contacts(db: Session, user_id: int) -> List[EmergencyContact]:
    return (
        db.query(EmergencyContact)
        .filter(EmergencyContact.user_id == user_id)
        .order_by(EmergencyContact.is_primary.desc(), EmergencyContact.updated_at.desc())
        .all()
    )


def get_primary_emergency_contact(
    db: Session, user_id: int
) -> Optional[EmergencyContact]:
    primary = (
        db.query(EmergencyContact)
        .filter(
            EmergencyContact.user_id == user_id,
            EmergencyContact.is_primary.is_(True),
        )
        .first()
    )
    if primary:
        return primary
    return (
        db.query(EmergencyContact)
        .filter(EmergencyContact.user_id == user_id)
        .order_by(EmergencyContact.updated_at.desc())
        .first()
    )


def create_emergency_contact(
    db: Session, user_id: int, payload: EmergencyContactCreate
) -> EmergencyContact:
    phone = _sanitize_phone(payload.phone_number)
    if payload.is_primary:
        (
            db.query(EmergencyContact)
            .filter(
                EmergencyContact.user_id == user_id,
                EmergencyContact.is_primary.is_(True),
            )
            .update({"is_primary": False})
        )

    contact = EmergencyContact(
        user_id=user_id,
        name=payload.name.strip(),
        relationship_label=payload.relationship_label.strip(),
        phone_number=phone,
        is_primary=payload.is_primary,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    logger.info("Added emergency contact id=%s for user=%s", contact.id, user_id)
    return contact


def update_emergency_contact(
    db: Session,
    user_id: int,
    contact_id: int,
    payload: EmergencyContactUpdate,
) -> EmergencyContact:
    contact = (
        db.query(EmergencyContact)
        .filter(
            EmergencyContact.id == contact_id,
            EmergencyContact.user_id == user_id,
        )
        .first()
    )
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Emergency contact not found.",
        )

    if payload.is_primary is True:
        (
            db.query(EmergencyContact)
            .filter(
                EmergencyContact.user_id == user_id,
                EmergencyContact.id != contact_id,
                EmergencyContact.is_primary.is_(True),
            )
            .update({"is_primary": False})
        )

    if payload.name is not None:
        contact.name = payload.name.strip()
    if payload.relationship_label is not None:
        contact.relationship_label = payload.relationship_label.strip()
    if payload.phone_number is not None:
        contact.phone_number = _sanitize_phone(payload.phone_number)
    if payload.is_primary is not None:
        contact.is_primary = payload.is_primary
    if payload.notes is not None:
        contact.notes = payload.notes.strip() or None

    db.add(contact)
    db.commit()
    db.refresh(contact)
    return contact


def delete_emergency_contact(
    db: Session, user_id: int, contact_id: int
) -> None:
    contact = (
        db.query(EmergencyContact)
        .filter(
            EmergencyContact.id == contact_id,
            EmergencyContact.user_id == user_id,
        )
        .first()
    )
    if not contact:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Emergency contact not found.",
        )
    db.delete(contact)
    db.commit()
