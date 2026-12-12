"""Authenticated Owner property photo upload signing and management endpoints (T-20)."""

from __future__ import annotations

from collections.abc import Callable, Coroutine
from typing import Annotated, Any
from uuid import UUID

from fastapi import APIRouter, Depends, Request, Response, status
from fastapi.routing import APIRoute
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import require_approved_owner, require_verified
from app.core.rate_limit import check_property_image_sign_rate_limit
from app.db.models import User
from app.db.session import get_session
from app.schemas.property import PropertyImageResponse
from app.schemas.property_image import (
    PropertyImageConfirmRequest,
    PropertyImageReorderRequest,
    PropertyImageSignRequest,
    PropertyImageSignResponse,
    PropertyImageUpdateRequest,
)
from app.services import property_image_service


class PhotoMetadataRoute(APIRoute):
    """Reject file transports before FastAPI reads the request body."""

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()

        async def metadata_only(request: Request) -> Response:
            media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
            if media_type != "application/json" and (request.method != "DELETE" or media_type):
                raise AppError("JSON_REQUIRED", "Send photo metadata as JSON.", 415)
            return await handler(request)

        return metadata_only


owner_property_images_router = APIRouter(
    prefix="/properties/{property_id}/images",
    tags=["owner-property-images"],
    route_class=PhotoMetadataRoute,
    dependencies=[Depends(reject_ambiguous_credentials)],
)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@owner_property_images_router.post(
    "/sign",
    response_model=PropertyImageSignResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def sign_property_image(
    property_id: UUID,
    response: Response,
    payload: PropertyImageSignRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> PropertyImageSignResponse:
    _no_store(response)
    await check_property_image_sign_rate_limit(response, user_id=user.id, settings=settings)
    return await property_image_service.sign_property_image_upload(
        db_session, user, property_id, payload, settings
    )


@owner_property_images_router.post(
    "",
    response_model=PropertyImageResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def confirm_property_image(
    property_id: UUID,
    response: Response,
    payload: PropertyImageConfirmRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> PropertyImageResponse:
    _no_store(response)
    await check_property_image_sign_rate_limit(response, user_id=user.id, settings=settings)
    return await property_image_service.confirm_property_image(
        db_session, user, property_id, payload, settings
    )


@owner_property_images_router.put(
    "/order",
    response_model=list[PropertyImageResponse],
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def reorder_property_images(
    property_id: UUID,
    response: Response,
    payload: PropertyImageReorderRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> list[PropertyImageResponse]:
    _no_store(response)
    return await property_image_service.reorder_property_images(
        db_session, user, property_id, payload
    )


@owner_property_images_router.patch(
    "/{image_id}",
    response_model=PropertyImageResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def update_property_image(
    property_id: UUID,
    image_id: UUID,
    response: Response,
    payload: PropertyImageUpdateRequest,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> PropertyImageResponse:
    _no_store(response)
    return await property_image_service.update_property_image(
        db_session, user, property_id, image_id, payload
    )


@owner_property_images_router.delete(
    "/{image_id}",
    response_model=list[PropertyImageResponse],
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def delete_property_image(
    property_id: UUID,
    image_id: UUID,
    response: Response,
    user: Annotated[User, Depends(require_approved_owner)],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> list[PropertyImageResponse]:
    _no_store(response)
    await check_property_image_sign_rate_limit(response, user_id=user.id, settings=settings)
    return await property_image_service.delete_property_image(
        db_session, user, property_id, image_id, settings
    )
