"""Emergency SOS contacts and regional helpline routes."""

from typing import List

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    EmergencyContactCreate,
    EmergencyContactResponse,
    EmergencyContactUpdate,
)
from app.services.authentication_service import get_current_user
from app.services.emergency_service import (
    EMERGENCY_HELPLINES,
    create_emergency_contact,
    delete_emergency_contact,
    list_emergency_contacts,
    update_emergency_contact,
)

router = APIRouter(prefix="/api/emergency", tags=["Emergency SOS"])


@router.get("/helplines")
def get_helplines():
    """Return verified regional emergency helpline numbers."""
    return {"helplines": EMERGENCY_HELPLINES}


@router.get("/contacts", response_model=List[EmergencyContactResponse])
def get_contacts(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_emergency_contacts(db, current_user.id)


@router.post(
    "/contacts",
    response_model=EmergencyContactResponse,
    status_code=status.HTTP_201_CREATED,
)
def add_contact(
    payload: EmergencyContactCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return create_emergency_contact(db, current_user.id, payload)


@router.patch("/contacts/{contact_id}", response_model=EmergencyContactResponse)
def edit_contact(
    contact_id: int,
    payload: EmergencyContactUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_emergency_contact(db, current_user.id, contact_id, payload)


@router.delete("/contacts/{contact_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_contact(
    contact_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_emergency_contact(db, current_user.id, contact_id)
