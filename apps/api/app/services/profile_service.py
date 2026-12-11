"""Business logic for authenticated Tenant and Owner own-profile operations (T-14P)."""

from typing import Any, Literal, cast

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.errors import AppError
from app.db.models import User, UserProfile
from app.db.repositories import host_application_repo, user_repo
from app.schemas.profile import (
    OwnProfileAccountResponse,
    OwnProfileDataResponse,
    OwnProfileResponse,
    UpdateProfileRequest,
)

TENANT_PREFERENCE_FIELDS = frozenset(
    {"gender", "preferred_budget_min", "preferred_budget_max", "preferred_areas"}
)


def _to_own_profile_response(
    user: User,
    profile: UserProfile | None,
    *,
    host_app_status: str | None = None,
) -> OwnProfileResponse:
    if user.role not in ("tenant", "owner"):
        raise AppError(
            code="FORBIDDEN_ROLE",
            message="Profile access is restricted to Tenant and Owner accounts.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    if user.status != "active":
        raise AppError(code="ACCOUNT_DISABLED", message="Account is inactive.", status_code=403)

    role = cast(Literal["tenant", "owner"], user.role)
    user_status = cast(Literal["active", "suspended", "banned"], user.status)

    owner_application_status: (
        Literal["not_available", "draft", "submitted", "needs_info", "approved", "rejected"] | None
    ) = None
    if role == "owner":
        if host_app_status in ("draft", "submitted", "needs_info", "approved", "rejected"):
            owner_application_status = cast(
                Literal["draft", "submitted", "needs_info", "approved", "rejected"],
                host_app_status,
            )
        else:
            owner_application_status = "not_available"

    account = OwnProfileAccountResponse(
        id=user.id,
        email=user.email,
        role=role,
        status=user_status,
        email_verified=user.email_verified_at is not None,
        created_at=user.created_at,
        owner_application_status=owner_application_status,
    )

    if profile is None:
        profile_data = OwnProfileDataResponse(full_name=user.email.split("@")[0])
    else:
        profile_data = OwnProfileDataResponse.model_validate(profile)

    return OwnProfileResponse(account=account, profile=profile_data)


async def get_own_profile(session: AsyncSession, user: User) -> OwnProfileResponse:
    """Fetch the authenticated user's own account and profile under RLS."""
    row = await user_repo.get_user_with_profile(session, user.id)
    if row is None:
        raise AppError(
            code="PROFILE_NOT_FOUND",
            message="Account record could not be loaded.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    db_user, db_profile = row
    host_app_status = (
        await host_application_repo.get_status_by_owner_id(session, db_user.id)
        if db_user.role == "owner" and hasattr(session, "scalar")
        else None
    )
    return _to_own_profile_response(db_user, db_profile, host_app_status=host_app_status)


async def update_own_profile(
    session: AsyncSession,
    user: User,
    payload: UpdateProfileRequest,
) -> OwnProfileResponse:
    """Validate and apply partial allowlisted profile updates for Tenant or Owner."""
    provided = payload.model_fields_set
    if not provided:
        raise AppError(
            code="EMPTY_PROFILE_UPDATE",
            message="Provide at least one editable profile field to update.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    if "full_name" in provided and payload.full_name is None:
        raise AppError(
            code="VALIDATION_ERROR",
            message="Full name cannot be empty.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            fields={"full_name": "Full name is required."},
        )

    # Serialize validation and creation even for an older account with no profile row.
    current = await user_repo.get_user_by_id_for_update(session, user.id)
    if current is None or current.status != "active" or current.role != user.role:
        raise AppError(code="ACCOUNT_DISABLED", message="Account access changed.", status_code=403)

    if user.role != "tenant" and (provided & TENANT_PREFERENCE_FIELDS):
        raise AppError(
            code="FORBIDDEN_PROFILE_FIELDS",
            message="Housing preference fields are only editable for Tenant accounts.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )

    row = await user_repo.get_user_with_profile(session, user.id)
    if row is None:
        raise AppError(
            code="PROFILE_NOT_FOUND",
            message="Account record could not be loaded.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    db_user, existing_profile = row

    effective_min = (
        payload.preferred_budget_min
        if "preferred_budget_min" in provided
        else (existing_profile.preferred_budget_min if existing_profile else None)
    )
    effective_max = (
        payload.preferred_budget_max
        if "preferred_budget_max" in provided
        else (existing_profile.preferred_budget_max if existing_profile else None)
    )
    if effective_min is not None and effective_max is not None and effective_max < effective_min:
        raise AppError(
            code="VALIDATION_ERROR",
            message="Maximum budget must be greater than or equal to minimum budget.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            fields={
                "preferred_budget_max": (
                    "Maximum budget must be greater than or equal to minimum budget."
                )
            },
        )

    updates: dict[str, Any] = {}
    if "full_name" in provided and payload.full_name is not None:
        updates["full_name"] = payload.full_name
    if "phone" in provided:
        updates["phone"] = payload.phone
    if "gender" in provided:
        updates["gender"] = payload.gender
    if "preferred_budget_min" in provided:
        updates["preferred_budget_min"] = payload.preferred_budget_min
    if "preferred_budget_max" in provided:
        updates["preferred_budget_max"] = payload.preferred_budget_max
    if "preferred_areas" in provided:
        updates["preferred_areas"] = payload.preferred_areas or []

    if existing_profile is None:
        fallback_name = updates.get("full_name") or db_user.email.split("@")[0]
        created = await user_repo.create_user_profile(
            session=session,
            user_id=db_user.id,
            full_name=fallback_name,
            phone=updates.get("phone"),
        )
        updates = {k: v for k, v in updates.items() if k not in {"full_name", "phone"}}
        if not updates:
            host_app_status = (
                await host_application_repo.get_status_by_owner_id(session, db_user.id)
                if db_user.role == "owner" and hasattr(session, "scalar")
                else None
            )
            return _to_own_profile_response(db_user, created, host_app_status=host_app_status)

    updated_profile = await user_repo.update_user_profile_fields(
        session=session, user_id=db_user.id, values=updates
    )
    if updated_profile is None:
        raise AppError(
            code="PROFILE_NOT_FOUND", message="Profile could not be updated.", status_code=404
        )
    host_app_status = (
        await host_application_repo.get_status_by_owner_id(session, db_user.id)
        if db_user.role == "owner" and hasattr(session, "scalar")
        else None
    )
    return _to_own_profile_response(db_user, updated_profile, host_app_status=host_app_status)
