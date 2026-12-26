"""Saved places, GPS reverse geocoding, and local area search service."""

from typing import List, Optional
from urllib.parse import quote_plus

import httpx
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models import SavedLocation, User
from app.schemas import (
    LocalSearchRequest,
    LocalSearchResponse,
    LocationCreate,
    LocationUpdate,
    ReverseGeocodeResponse,
)
from app.services.ai_service import generate_chat_completion, resolve_user_language
from app.services.search_service import search_web
from app.utils.logger import get_logger

logger = get_logger(__name__)

NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"


def list_locations(db: Session, user_id: int) -> List[SavedLocation]:
    """List saved locations owned by the user, default first."""
    return (
        db.query(SavedLocation)
        .filter(SavedLocation.user_id == user_id)
        .order_by(SavedLocation.is_default.desc(), SavedLocation.updated_at.desc())
        .all()
    )


def get_default_location(db: Session, user_id: int) -> Optional[SavedLocation]:
    """Return user's default location (or most recent saved location)."""
    loc = (
        db.query(SavedLocation)
        .filter(SavedLocation.user_id == user_id, SavedLocation.is_default.is_(True))
        .first()
    )
    if loc:
        return loc
    return (
        db.query(SavedLocation)
        .filter(SavedLocation.user_id == user_id)
        .order_by(SavedLocation.updated_at.desc())
        .first()
    )


def create_location(
    db: Session, user_id: int, payload: LocationCreate
) -> SavedLocation:
    """Save a personal location for the authenticated user."""
    if payload.is_default:
        (
            db.query(SavedLocation)
            .filter(SavedLocation.user_id == user_id, SavedLocation.is_default.is_(True))
            .update({"is_default": False})
        )

    loc = SavedLocation(
        user_id=user_id,
        label=payload.label.strip(),
        address=payload.address.strip(),
        city=payload.city.strip() if payload.city else None,
        country=payload.country.strip() if payload.country else None,
        latitude=payload.latitude,
        longitude=payload.longitude,
        is_default=payload.is_default,
        notes=payload.notes.strip() if payload.notes else None,
    )
    db.add(loc)
    db.commit()
    db.refresh(loc)
    logger.info("Saved location id=%s (%s) for user=%s", loc.id, loc.label, user_id)
    return loc


def update_location(
    db: Session, user_id: int, location_id: int, payload: LocationUpdate
) -> SavedLocation:
    """Update a saved location owned by the user."""
    loc = (
        db.query(SavedLocation)
        .filter(SavedLocation.id == location_id, SavedLocation.user_id == user_id)
        .first()
    )
    if not loc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Location not found.",
        )

    if payload.is_default is True:
        (
            db.query(SavedLocation)
            .filter(
                SavedLocation.user_id == user_id,
                SavedLocation.id != location_id,
                SavedLocation.is_default.is_(True),
            )
            .update({"is_default": False})
        )

    if payload.label is not None:
        loc.label = payload.label.strip()
    if payload.address is not None:
        loc.address = payload.address.strip()
    if payload.city is not None:
        loc.city = payload.city.strip() or None
    if payload.country is not None:
        loc.country = payload.country.strip() or None
    if payload.latitude is not None:
        loc.latitude = payload.latitude
    if payload.longitude is not None:
        loc.longitude = payload.longitude
    if payload.is_default is not None:
        loc.is_default = payload.is_default
    if payload.notes is not None:
        loc.notes = payload.notes.strip() or None

    db.add(loc)
    db.commit()
    db.refresh(loc)
    return loc


def delete_location(db: Session, user_id: int, location_id: int) -> None:
    """Delete a user's saved location."""
    loc = (
        db.query(SavedLocation)
        .filter(SavedLocation.id == location_id, SavedLocation.user_id == user_id)
        .first()
    )
    if not loc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Location not found.",
        )
    db.delete(loc)
    db.commit()


def reverse_geocode_coords(latitude: float, longitude: float) -> ReverseGeocodeResponse:
    """Resolve latitude/longitude into a readable address via OpenStreetMap Nominatim."""
    fallback_addr = f"Lat {latitude:.5f}, Lon {longitude:.5f}"
    try:
        resp = httpx.get(
            NOMINATIM_REVERSE_URL,
            params={"format": "jsonv2", "lat": latitude, "lon": longitude},
            headers={"User-Agent": "ZETESIS AI-Personal-Assistant/1.0"},
            timeout=6.0,
        )
        if resp.status_code == 200:
            data = resp.json()
            addr_obj = data.get("address", {}) or {}
            city = (
                addr_obj.get("city")
                or addr_obj.get("town")
                or addr_obj.get("village")
                or addr_obj.get("state_district")
                or addr_obj.get("state")
            )
            country = addr_obj.get("country")
            display = data.get("display_name") or fallback_addr
            return ReverseGeocodeResponse(
                latitude=latitude,
                longitude=longitude,
                address=display[:512],
                city=city,
                country=country,
            )
    except Exception as exc:
        logger.warning("Reverse geocode fallback triggered: %s", exc)

    return ReverseGeocodeResponse(
        latitude=latitude,
        longitude=longitude,
        address=fallback_addr,
        city=None,
        country=None,
    )


def search_local_area(
    db: Session, user: User, payload: LocalSearchRequest
) -> LocalSearchResponse:
    """Run a location-aware Tavily web search + AI summary + Google Maps link."""
    resolved_loc = (payload.area_override or "").strip()

    if not resolved_loc and payload.location_id is not None:
        loc = (
            db.query(SavedLocation)
            .filter(
                SavedLocation.id == payload.location_id,
                SavedLocation.user_id == user.id,
            )
            .first()
        )
        if not loc:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Selected location not found.",
            )
        resolved_loc = ", ".join(
            part for part in [loc.address, loc.city, loc.country] if part
        )

    if not resolved_loc and payload.latitude is not None and payload.longitude is not None:
        geo = reverse_geocode_coords(payload.latitude, payload.longitude)
        resolved_loc = ", ".join(
            part for part in [geo.city or geo.address, geo.country] if part
        )

    if not resolved_loc:
        default_loc = get_default_location(db, user.id)
        if default_loc:
            resolved_loc = ", ".join(
                part
                for part in [default_loc.city or default_loc.address, default_loc.country]
                if part
            )

    if not resolved_loc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Please detect/save a location or enter a city/area to search.",
        )

    full_query = f"{payload.query.strip()} in {resolved_loc}"
    maps_url = f"https://www.google.com/maps/search/?api=1&query={quote_plus(full_query)}"

    sources = search_web(query=full_query, search_depth="basic", max_results=5)
    source_context = "\n\n".join(
        f"[{i}] {s.title} ({s.url}): {s.snippet}" for i, s in enumerate(sources, 1)
    )

    active_lang = resolve_user_language(user)
    messages = [
        {
            "role": "system",
            "content": (
                "You are ZETESIS AI Local Assistant. Summarize the local search findings clearly "
                "for the user's location, citing [1], [2], etc. Never invent places not in the excerpts. "
                + (
                    f"Respond in language code {active_lang}."
                    if not active_lang.lower().startswith("en")
                    else ""
                )
            ),
        },
        {
            "role": "user",
            "content": f"Query: {full_query}\n\nWeb Excerpts:\n{source_context or 'No live sources returned.'}",
        },
    ]
    summary = generate_chat_completion(messages, temperature=0.3, max_tokens=700)

    return LocalSearchResponse(
        resolved_location=resolved_loc,
        query=full_query,
        maps_url=maps_url,
        summary=summary,
        sources=sources,
    )
