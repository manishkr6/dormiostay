"""Public read and Web-only Admin CRUD endpoints for T-15 master data."""

from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.csrf import verify_csrf
from app.core.permissions import require_admin
from app.core.rate_limit import get_audit_client_ip
from app.db.models import User
from app.db.session import get_session
from app.schemas.master_data import (
    AmenityAdminResponse,
    AmenityCreateRequest,
    AmenityListAdminResponse,
    AmenityListPublicResponse,
    AmenityUpdateRequest,
    InstitutionAdminResponse,
    InstitutionCreateRequest,
    InstitutionListAdminResponse,
    InstitutionListPublicResponse,
    InstitutionUpdateRequest,
    LocationAdminResponse,
    LocationCreateRequest,
    LocationListAdminResponse,
    LocationListPublicResponse,
    LocationUpdateRequest,
    PropertyCategoryAdminResponse,
    PropertyCategoryCreateRequest,
    PropertyCategoryListAdminResponse,
    PropertyCategoryListPublicResponse,
    PropertyCategoryUpdateRequest,
)
from app.services import master_data_service

public_router = APIRouter(tags=["master-data"])

admin_router = APIRouter(
    tags=["admin-master-data"],
    dependencies=[
        Depends(reject_ambiguous_credentials),
        Depends(verify_csrf),
    ],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@public_router.get("/locations", response_model=LocationListPublicResponse)
async def get_public_locations(
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LocationListPublicResponse:
    return LocationListPublicResponse(
        items=await master_data_service.list_public_locations(db_session)
    )


@public_router.get("/institutions", response_model=InstitutionListPublicResponse)
async def get_public_institutions(
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> InstitutionListPublicResponse:
    return InstitutionListPublicResponse(
        items=await master_data_service.list_public_institutions(db_session)
    )


@public_router.get("/amenities", response_model=AmenityListPublicResponse)
async def get_public_amenities(
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AmenityListPublicResponse:
    return AmenityListPublicResponse(
        items=await master_data_service.list_public_amenities(db_session)
    )


@public_router.get("/property-categories", response_model=PropertyCategoryListPublicResponse)
async def get_public_property_categories(
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PropertyCategoryListPublicResponse:
    return PropertyCategoryListPublicResponse(
        items=await master_data_service.list_public_property_categories(db_session)
    )


@admin_router.get("/locations", response_model=LocationListAdminResponse)
async def admin_list_locations(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LocationListAdminResponse:
    _no_store(response)
    return LocationListAdminResponse(
        items=await master_data_service.list_admin_locations(db_session)
    )


@admin_router.post(
    "/locations",
    response_model=LocationAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_location(
    payload: LocationCreateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LocationAdminResponse:
    _no_store(response)
    return await master_data_service.create_location(
        db_session, actor_id=admin.id, payload=payload, ip=get_audit_client_ip(request)
    )


@admin_router.patch("/locations/{location_id}", response_model=LocationAdminResponse)
async def admin_update_location(
    location_id: UUID,
    payload: LocationUpdateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> LocationAdminResponse:
    _no_store(response)
    return await master_data_service.update_location(
        db_session,
        actor_id=admin.id,
        location_id=location_id,
        payload=payload,
        ip=get_audit_client_ip(request),
    )


@admin_router.get("/institutions", response_model=InstitutionListAdminResponse)
async def admin_list_institutions(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> InstitutionListAdminResponse:
    _no_store(response)
    return InstitutionListAdminResponse(
        items=await master_data_service.list_admin_institutions(db_session)
    )


@admin_router.post(
    "/institutions",
    response_model=InstitutionAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_institution(
    payload: InstitutionCreateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> InstitutionAdminResponse:
    _no_store(response)
    return await master_data_service.create_institution(
        db_session, actor_id=admin.id, payload=payload, ip=get_audit_client_ip(request)
    )


@admin_router.patch("/institutions/{institution_id}", response_model=InstitutionAdminResponse)
async def admin_update_institution(
    institution_id: UUID,
    payload: InstitutionUpdateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> InstitutionAdminResponse:
    _no_store(response)
    return await master_data_service.update_institution(
        db_session,
        actor_id=admin.id,
        institution_id=institution_id,
        payload=payload,
        ip=get_audit_client_ip(request),
    )


@admin_router.get("/amenities", response_model=AmenityListAdminResponse)
async def admin_list_amenities(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AmenityListAdminResponse:
    _no_store(response)
    return AmenityListAdminResponse(
        items=await master_data_service.list_admin_amenities(db_session)
    )


@admin_router.post(
    "/amenities",
    response_model=AmenityAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_amenity(
    payload: AmenityCreateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AmenityAdminResponse:
    _no_store(response)
    return await master_data_service.create_amenity(
        db_session, actor_id=admin.id, payload=payload, ip=get_audit_client_ip(request)
    )


@admin_router.patch("/amenities/{amenity_id}", response_model=AmenityAdminResponse)
async def admin_update_amenity(
    amenity_id: UUID,
    payload: AmenityUpdateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> AmenityAdminResponse:
    _no_store(response)
    return await master_data_service.update_amenity(
        db_session,
        actor_id=admin.id,
        amenity_id=amenity_id,
        payload=payload,
        ip=get_audit_client_ip(request),
    )


@admin_router.get("/property-categories", response_model=PropertyCategoryListAdminResponse)
async def admin_list_property_categories(
    response: Response,
    _admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PropertyCategoryListAdminResponse:
    _no_store(response)
    return PropertyCategoryListAdminResponse(
        items=await master_data_service.list_admin_property_categories(db_session)
    )


@admin_router.post(
    "/property-categories",
    response_model=PropertyCategoryAdminResponse,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_property_category(
    payload: PropertyCategoryCreateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PropertyCategoryAdminResponse:
    _no_store(response)
    return await master_data_service.create_property_category(
        db_session, actor_id=admin.id, payload=payload, ip=get_audit_client_ip(request)
    )


@admin_router.patch(
    "/property-categories/{category_id}", response_model=PropertyCategoryAdminResponse
)
async def admin_update_property_category(
    category_id: UUID,
    payload: PropertyCategoryUpdateRequest,
    request: Request,
    response: Response,
    admin: Annotated[User, Depends(require_admin)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PropertyCategoryAdminResponse:
    _no_store(response)
    return await master_data_service.update_property_category(
        db_session,
        actor_id=admin.id,
        category_id=category_id,
        payload=payload,
        ip=get_audit_client_ip(request),
    )
