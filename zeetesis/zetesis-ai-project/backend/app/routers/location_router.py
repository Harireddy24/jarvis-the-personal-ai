"""Saved places, GPS reverse geocoding, and local search routes."""

from typing import List

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import User
from app.schemas import (
    LocalSearchRequest,
    LocalSearchResponse,
    LocationCreate,
    LocationResponse,
    LocationUpdate,
    ReverseGeocodeRequest,
    ReverseGeocodeResponse,
)
from app.services.authentication_service import get_current_user
from app.services.location_service import (
    create_location,
    delete_location,
    list_locations,
    reverse_geocode_coords,
    search_local_area,
    update_location,
)

router = APIRouter(prefix="/api/locations", tags=["Locations"])


@router.get("", response_model=List[LocationResponse])
def get_locations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return list_locations(db, current_user.id)


@router.post("", response_model=LocationResponse, status_code=status.HTTP_201_CREATED)
def add_location(
    payload: LocationCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return create_location(db, current_user.id, payload)


@router.patch("/{location_id}", response_model=LocationResponse)
def edit_location(
    location_id: int,
    payload: LocationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return update_location(db, current_user.id, location_id, payload)


@router.delete("/{location_id}", status_code=status.HTTP_204_NO_CONTENT)
def remove_location(
    location_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    delete_location(db, current_user.id, location_id)


@router.post("/reverse-geocode", response_model=ReverseGeocodeResponse)
def reverse_geocode(
    payload: ReverseGeocodeRequest,
    current_user: User = Depends(get_current_user),
):
    return reverse_geocode_coords(payload.latitude, payload.longitude)


@router.post("/local-search", response_model=LocalSearchResponse)
def local_search(
    payload: LocalSearchRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return search_local_area(db, current_user, payload)
