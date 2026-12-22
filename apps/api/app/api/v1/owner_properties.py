"""Authenticated Owner property and room-configuration endpoints (T-18)."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_approved_owner, require_verified
from app.core.rate_limit import get_audit_client_ip
from app.db.models import User
from app.db.session import get_session
from app.schemas.property import (
    OwnerPropertyDetailResponse,
    PropertyAmenitiesRequest,
    PropertyCreateRequest,
    PropertyHouseRulesRequest,
    PropertyLocationRequest,
    PropertyStepUpdateRequest,
    PropertySubmitRequest,
    RoomConfigurationCreateRequest,
    RoomConfigurationResponse,
    RoomConfigurationUpdateRequest,
)
from app.services import property_service

owner_properties_router = APIRouter(
    prefix="/properties",
    tags=["owner-properties"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@owner_properties_router.get("", response_model=list[OwnerPropertyDetailResponse])
async def list_owner_properties(
    response: Response,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> list[OwnerPropertyDetailResponse]:
    _no_store(response)
    return await property_service.list_own_properties(db_session, user)


@owner_properties_router.post(
    "",
    response_model=OwnerPropertyDetailResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def create_owner_property_draft(
    response: Response,
    payload: PropertyCreateRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.create_property_draft(db_session, user, payload)


@owner_properties_router.get("/{property_id}", response_model=OwnerPropertyDetailResponse)
async def get_owner_property(
    property_id: UUID,
    response: Response,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.get_own_property(db_session, user, property_id)


@owner_properties_router.patch(
    "/{property_id}",
    response_model=OwnerPropertyDetailResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def update_owner_property_step(
    property_id: UUID,
    response: Response,
    payload: PropertyStepUpdateRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.update_property_step(db_session, user, property_id, payload)


@owner_properties_router.put(
    "/{property_id}/rules",
    response_model=OwnerPropertyDetailResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def set_owner_property_house_rules(
    property_id: UUID,
    response: Response,
    payload: PropertyHouseRulesRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.update_property_house_rules(
        db_session, user, property_id, payload
    )


@owner_properties_router.put(
    "/{property_id}/location",
    response_model=OwnerPropertyDetailResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def set_owner_property_location(
    property_id: UUID,
    response: Response,
    payload: PropertyLocationRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.upsert_property_location(db_session, user, property_id, payload)


@owner_properties_router.put(
    "/{property_id}/amenities",
    response_model=OwnerPropertyDetailResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def set_owner_property_amenities(
    property_id: UUID,
    response: Response,
    payload: PropertyAmenitiesRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerPropertyDetailResponse:
    _no_store(response)
    return await property_service.set_property_amenities(db_session, user, property_id, payload)


@owner_properties_router.post(
    "/{property_id}/rooms",
    response_model=RoomConfigurationResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def add_owner_property_room(
    property_id: UUID,
    response: Response,
    payload: RoomConfigurationCreateRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> RoomConfigurationResponse:
    _no_store(response)
    return await property_service.add_room_configuration(db_session, user, property_id, payload)


@owner_properties_router.patch(
    "/{property_id}/rooms/{room_id}",
    response_model=RoomConfigurationResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def update_owner_property_room(
    property_id: UUID,
    room_id: UUID,
    response: Response,
    payload: RoomConfigurationUpdateRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> RoomConfigurationResponse:
    _no_store(response)
    return await property_service.update_room_configuration(
        db_session, user, property_id, room_id, payload
    )


@owner_properties_router.delete(
    "/{property_id}/rooms/{room_id}",
    response_model=RoomConfigurationResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def remove_owner_property_room(
    property_id: UUID,
    room_id: UUID,
    response: Response,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> RoomConfigurationResponse:
    _no_store(response)
    return await property_service.remove_room_configuration(db_session, user, property_id, room_id)


@owner_properties_router.post(
    "/{property_id}/submit",
    response_model=OwnerPropertyDetailResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def submit_owner_property(
    property_id: UUID,
    request: Request,
    response: Response,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    payload: PropertySubmitRequest | None = None,
) -> OwnerPropertyDetailResponse:
    """Validate and submit a complete Owner listing for Admin moderation (T-22)."""
    _no_store(response)
    return await property_service.submit_owner_property(
        db_session,
        user,
        property_id,
        client_ip=get_audit_client_ip(request),
    )
