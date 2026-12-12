"""Business logic for T-20 Owner property photo signing, confirmation, and management."""

from __future__ import annotations

from uuid import UUID

import httpx
from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import cloudinary
from app.core.config import Settings
from app.core.errors import AppError
from app.core.permissions import is_owner_approved
from app.db.models import PropertyImage, User
from app.db.repositories import property_repo
from app.schemas.property import PropertyImageResponse
from app.schemas.property_image import (
    PropertyImageConfirmRequest,
    PropertyImageReorderRequest,
    PropertyImageSignRequest,
    PropertyImageSignResponse,
    PropertyImageUpdateRequest,
)
from app.services import property_service

_EDITABLE_STATUSES = frozenset({"draft", "changes_requested", "rejected"})


def _to_image_response(img: PropertyImage) -> PropertyImageResponse:
    return PropertyImageResponse(
        id=img.id,
        property_id=img.property_id,
        cloudinary_public_id=img.cloudinary_public_id,
        url=img.url,
        alt_text=img.alt_text,
        sort_order=img.sort_order,
        is_cover=img.is_cover,
        is_active=img.is_active,
    )


async def sign_property_image_upload(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    _payload: PropertyImageSignRequest,
    settings: Settings,
) -> PropertyImageSignResponse:
    await property_service.lock_editable_owner_property(session, owner, property_id)
    active_images = await property_repo.list_active_images_for_update(session, property_id)
    if len(active_images) >= cloudinary.MAX_PROPERTY_IMAGES:
        raise AppError(
            code="PROPERTY_IMAGE_LIMIT_REACHED",
            message="A property may have at most 12 photos.",
            status_code=status.HTTP_409_CONFLICT,
        )

    auth = cloudinary.create_upload_authorization(
        property_id=property_id,
        owner_id=owner.id,
        settings=settings,
    )
    return PropertyImageSignResponse(
        cloud_name=auth.cloud_name,
        api_key=auth.api_key,
        timestamp=auth.timestamp,
        signature=auth.signature,
        upload_url=auth.upload_url,
        folder=auth.folder,
        public_id=auth.public_id,
        allowed_formats=list(auth.allowed_formats),
        max_file_size=auth.max_file_size,
        upload_token=auth.upload_token,
        expires_in=auth.expires_in,
    )


async def confirm_property_image(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyImageConfirmRequest,
    settings: Settings,
    *,
    http_client: httpx.AsyncClient | None = None,
) -> PropertyImageResponse:
    cloud_name, _, api_secret = cloudinary.require_cloudinary_config(settings)
    expected_public_id = cloudinary.verify_upload_token(
        payload.upload_token,
        property_id=property_id,
        owner_id=owner.id,
        api_secret=api_secret,
    )

    if payload.public_id is not None and payload.public_id not in {
        expected_public_id,
        expected_public_id.rsplit("/", 1)[-1],
    }:
        raise AppError(
            code="INVALID_IMAGE_ASSET",
            message="Uploaded asset does not match the authorized upload target.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if payload.secure_url is not None and not payload.secure_url.startswith(
        f"https://res.cloudinary.com/{cloud_name}/image/upload/"
    ):
        raise AppError(
            code="INVALID_IMAGE_ASSET",
            message="Invalid image delivery URL.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    # Pre-check ownership & lifecycle without holding FOR UPDATE locks across provider HTTP.
    if not await is_owner_approved(session, owner.id):
        raise AppError(
            code="OWNER_NOT_APPROVED",
            message="Only active, approved owners may manage properties.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    pre_prop = await property_repo.get_owner_property(session, property_id, owner.id)
    if pre_prop is None:
        raise AppError(
            code="PROPERTY_NOT_FOUND",
            message="Property not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if pre_prop.status not in _EDITABLE_STATUSES:
        raise AppError(
            code="PROPERTY_LOCKED",
            message="This listing cannot be edited in its current status.",
            status_code=status.HTTP_409_CONFLICT,
        )

    verified = await cloudinary.fetch_verified_cloudinary_asset(
        expected_public_id,
        settings=settings,
        http_client=http_client,
    )

    # Acquire owner + property lock before mutating DB and enforce 12-image limit atomically.
    await property_service.lock_editable_owner_property(session, owner, property_id)
    cloudinary.verify_upload_token(
        payload.upload_token, property_id=property_id, owner_id=owner.id, api_secret=api_secret
    )
    existing = await property_repo.get_image_by_public_id(session, property_id, verified.public_id)
    if existing is not None:
        if existing.is_active:
            return _to_image_response(existing)
        raise AppError("IMAGE_REMOVED", "This photo has been removed.", 409)

    active_images = await property_repo.list_active_images_for_update(session, property_id)
    if len(active_images) >= cloudinary.MAX_PROPERTY_IMAGES:
        raise AppError(
            code="PROPERTY_IMAGE_LIMIT_REACHED",
            message="A property may have at most 12 photos.",
            status_code=status.HTTP_409_CONFLICT,
        )

    next_sort_order = (max(img.sort_order for img in active_images) + 1) if active_images else 0
    has_cover = any(img.is_cover for img in active_images)
    make_cover = payload.is_cover or not has_cover
    if make_cover and has_cover:
        await property_repo.clear_property_cover_image(session, property_id)

    image = PropertyImage(
        property_id=property_id,
        cloudinary_public_id=verified.public_id,
        url=verified.secure_url,
        alt_text=payload.alt_text,
        sort_order=next_sort_order,
        is_cover=make_cover,
        is_active=True,
    )
    session.add(image)
    await session.flush()
    await session.refresh(image)
    return _to_image_response(image)


async def reorder_property_images(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    payload: PropertyImageReorderRequest,
) -> list[PropertyImageResponse]:
    await property_service.lock_editable_owner_property(session, owner, property_id)
    active_images = await property_repo.list_active_images_for_update(session, property_id)

    if len(payload.image_ids) != len(set(payload.image_ids)):
        raise AppError(
            code="INVALID_IMAGE_ORDER",
            message="Duplicate image identifiers are not allowed.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    by_id = {img.id: img for img in active_images}
    if set(payload.image_ids) != set(by_id.keys()):
        raise AppError(
            code="INVALID_IMAGE_ORDER",
            message="Image order must include every active image belonging to this property.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    for idx, image_id in enumerate(payload.image_ids):
        by_id[image_id].sort_order = idx
    await session.flush()

    ordered = [by_id[image_id] for image_id in payload.image_ids]
    return [_to_image_response(img) for img in ordered]


async def update_property_image(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    image_id: UUID,
    payload: PropertyImageUpdateRequest,
) -> PropertyImageResponse:
    await property_service.lock_editable_owner_property(session, owner, property_id)
    img = await property_repo.get_active_image_for_update(session, property_id, image_id)
    if img is None:
        raise AppError(
            code="IMAGE_NOT_FOUND",
            message="Property photo not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if payload.alt_text is not None:
        img.alt_text = payload.alt_text
    if payload.is_cover is True and not img.is_cover:
        await property_repo.clear_property_cover_image(session, property_id)
        img.is_cover = True

    await session.flush()
    await session.refresh(img)
    return _to_image_response(img)


async def delete_property_image(
    session: AsyncSession,
    owner: User,
    property_id: UUID,
    image_id: UUID,
    settings: Settings,
    *,
    http_client: httpx.AsyncClient | None = None,
) -> list[PropertyImageResponse]:
    await property_service.lock_editable_owner_property(session, owner, property_id)
    img = await property_repo.get_active_image_for_update(session, property_id, image_id)
    if img is None:
        raise AppError(
            code="IMAGE_NOT_FOUND",
            message="Property photo not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    if not cloudinary.is_property_photo_id(img.cloudinary_public_id, property_id):
        raise AppError("INVALID_IMAGE_ASSET", "Invalid photo storage reference.", 409)
    await cloudinary.destroy_cloudinary_asset(
        img.cloudinary_public_id, settings=settings, http_client=http_client
    )
    was_cover = img.is_cover
    img.is_active = False
    img.is_cover = False
    await session.flush()

    remaining = await property_repo.list_active_images_for_update(session, property_id)
    if was_cover and remaining and not any(item.is_cover for item in remaining):
        remaining[0].is_cover = True
        await session.flush()

    return [_to_image_response(item) for item in remaining]
