"""Public property search and detail read boundaries enforcing approved-only visibility."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Request, Response, status
from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.api.deps import extract_session_credential, get_current_session_and_user
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import require_admin, require_user
from app.core.rate_limit import (
    RULE_PROPERTY_VIEW_IP,
    enforce_rate_limit,
    evaluate_rate_limit,
    get_client_ip,
    make_rate_limit_key,
    rate_limit_public_search,
)
from app.db.models import User
from app.db.session import get_public_search_session, get_session, get_session_factory
from app.schemas.property import (
    FIXED_PUBLIC_SEARCH_PAGE_SIZE,
    GenderPolicy,
    PropertySearchSort,
    PublicPropertyDetailResponse,
    PublicPropertySearchQuery,
    PublicPropertySearchResponse,
    SharingType,
)
from app.services import property_service, property_view_service

public_properties_router = APIRouter(prefix="/properties", tags=["public-properties"])


# The limit is a route dependency, so it is checked before the search opens a database session.
@public_properties_router.get(
    "",
    response_model=PublicPropertySearchResponse,
    dependencies=[Depends(rate_limit_public_search)],
)
async def search_public_properties(
    db_session: Annotated[AsyncSession, Depends(get_public_search_session, scope="function")],
    location_id: Annotated[UUID | None, Query()] = None,
    location_query: Annotated[str | None, Query(max_length=120)] = None,
    areas: Annotated[
        list[str] | None,
        Query(max_length=10, description="Area names; a stay in any of them matches."),
    ] = None,
    institution_id: Annotated[UUID | None, Query()] = None,
    min_rent: Annotated[int | None, Query(ge=0, le=2_147_483_647)] = None,
    max_rent: Annotated[int | None, Query(ge=0, le=2_147_483_647)] = None,
    sharing_type: Annotated[SharingType | None, Query()] = None,
    gender_policy: Annotated[GenderPolicy | None, Query()] = None,
    amenities: Annotated[list[UUID] | None, Query(max_length=20)] = None,
    available_only: Annotated[bool, Query()] = False,
    verified_only: Annotated[bool, Query()] = False,
    sort: Annotated[PropertySearchSort, Query()] = "relevance",
    page: Annotated[int, Query(ge=1, le=500)] = 1,
    page_size: Annotated[
        int, Query(ge=FIXED_PUBLIC_SEARCH_PAGE_SIZE, le=FIXED_PUBLIC_SEARCH_PAGE_SIZE)
    ] = FIXED_PUBLIC_SEARCH_PAGE_SIZE,
    bbox: Annotated[
        str | None,
        Query(
            max_length=100,
            description=(
                "Optional map area `west,south,east,north` (WGS84 degrees). Matches public "
                "coordinates only, inclusive; at most 5 degrees per axis; no antimeridian crossing."
            ),
        ),
    ] = None,
) -> PublicPropertySearchResponse:
    """Search publicly visible approved listings with filters, sorting, and 12-item paging."""
    try:
        search_query = PublicPropertySearchQuery(
            location_id=location_id,
            location_query=location_query,
            areas=areas,
            institution_id=institution_id,
            min_rent=min_rent,
            max_rent=max_rent,
            sharing_type=sharing_type,
            gender_policy=gender_policy,
            amenities=amenities,
            available_only=available_only,
            verified_only=verified_only,
            sort=sort,
            page=page,
            page_size=page_size,
            # Parsed from the raw `west,south,east,north` string by the schema's before-validator.
            bbox=bbox,  # type: ignore[arg-type]
        )
    except ValidationError as exc:
        fields: dict[str, str] = {}
        for err in exc.errors():
            loc = [str(part) for part in err.get("loc", ())]
            key = ".".join(loc) if loc else "query"
            fields[key] = str(err.get("msg", "Invalid value"))
        raise AppError(
            code="VALIDATION_ERROR",
            message="Please check the highlighted fields.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields=fields,
        ) from None

    return await property_service.search_public_properties(db_session, search_query)


_NO_STORE = "private, no-store"
# Owner/Admin preview reads use the request's verified identity exactly like other routes.
_open_preview_session = asynccontextmanager(get_session)


def _not_found() -> AppError:
    # One uniform body and header set for unknown, hidden and unauthorized listings.
    return AppError(
        code="PROPERTY_NOT_FOUND",
        message="Property not found.",
        status_code=status.HTTP_404_NOT_FOUND,
        headers={"Cache-Control": _NO_STORE},
    )


async def _resolve_preview_viewer(
    request: Request,
    settings: Settings,
    session_factory: async_sessionmaker[AsyncSession],
) -> User | None:
    """Return a live Owner or MFA-verified Web Admin for an explicit preview, else None.

    Reuses the T-06/T-12/T-13 session, account-status and Admin MFA checks. Any authentication
    failure degrades to "no preview" so the caller answers with the same uniform 404.
    """
    if (
        settings.session_cookie_name not in request.cookies
        and "authorization" not in request.headers
    ):
        return None
    try:
        credential = extract_session_credential(request, settings)
        session_and_user = await get_current_session_and_user(
            request, credential, session_factory, settings
        )
        user = await require_user(session_and_user)
        if user.role == "admin":
            return await require_admin(session_and_user, request, session_factory)
        if user.role == "owner":
            return user
    except AppError:
        return None
    return None


@public_properties_router.get("/{slug}", response_model=PublicPropertyDetailResponse)
async def get_public_property_detail(
    slug: str,
    request: Request,
    response: Response,
    db_session: Annotated[AsyncSession, Depends(get_public_search_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
    institution_id: Annotated[UUID | None, Query()] = None,
    preview: Annotated[
        bool,
        Query(
            description=(
                "Explicit Owner/Admin preview request (T-27). Ignored for publicly visible "
                "listings; otherwise only the listing's live Owner or an MFA-verified Web Admin "
                "receives a non-cacheable preview, and everyone else the uniform 404."
            )
        ),
    ] = False,
) -> PublicPropertyDetailResponse:
    """Return the public-safe projection of an approved listing with an eligible Owner.

    The public read uses one read-only guest snapshot. `institution_id` adds straight-line
    distance fields. Unknown, hidden and unauthorized listings share one 404 response.
    """
    prop = await property_service.get_public_property_by_slug(db_session, slug, institution_id)
    if prop is not None:
        # Revalidate every time so moderation changes are never served from a stale cache.
        response.headers["Cache-Control"] = _NO_STORE if preview else "no-cache"
        return prop
    if not preview:
        raise _not_found()

    viewer = await _resolve_preview_viewer(request, settings, session_factory)
    if viewer is None:
        raise _not_found()
    async with _open_preview_session(request) as preview_session:
        result = await property_service.get_preview_property_by_slug(
            preview_session, slug, viewer, institution_id
        )
    if result is None:
        raise _not_found()
    response.headers["Cache-Control"] = _NO_STORE
    response.headers["Vary"] = "Cookie, Authorization"
    return result


@public_properties_router.post(
    "/{slug}/views",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
    response_class=Response,
)
async def record_public_property_view(
    slug: str,
    request: Request,
    settings: Annotated[Settings, Depends(get_settings)],
    session_factory: Annotated[async_sessionmaker[AsyncSession], Depends(get_session_factory)],
) -> Response:
    """Record a best-effort, deduplicated view of a public listing (T-27).

    Always answers 204 (after CSRF/Origin and rate-limit checks), whether the view was counted,
    deduplicated, not eligible, or could not be recorded, so it never reveals whether a hidden
    or unknown listing exists and never blocks browsing.
    """
    client_ip = get_client_ip(request, settings)
    limit = await evaluate_rate_limit(
        make_rate_limit_key("property_view", "ip", client_ip), RULE_PROPERTY_VIEW_IP, settings
    )
    enforce_rate_limit(limit)

    # Two transports, never mixed (T-27M). Web: the HttpOnly visitor cookie; native headers are
    # ignored. Native (a validated Bearer session, or the exact native guest exemption in
    # verify_csrf): the visitor value travels in a request/response header, first contact is
    # keyed by the app's random nonce, and no cookie is read or set.
    native = (
        getattr(request.state, "auth_transport", None) == "native"
        or getattr(request.state, "property_view_transport", None) == "native"
    )
    if native:
        presented = property_view_service.single_native_header(
            request.headers.getlist(property_view_service.NATIVE_VISITOR_HEADER),
            property_view_service.MAX_NATIVE_VISITOR_HEADER_LENGTH,
        )
        nonce = property_view_service.single_native_header(
            request.headers.getlist(property_view_service.NATIVE_NONCE_HEADER),
            property_view_service.MAX_NATIVE_NONCE_HEADER_LENGTH,
        )
        visitor = await property_view_service.resolve_native_visitor_token(
            settings, presented, nonce
        )
    else:
        presented = request.cookies.get(property_view_service.PROPERTY_VIEW_COOKIE_NAME)
        # Concurrent first-contact requests from one browser share one visitor value (C1); the
        # hashed IP and User-Agent are used only for that short adoption window. Without an
        # established identity nothing is counted and no cookie is set.
        visitor = await property_view_service.resolve_visitor_token(
            settings,
            presented,
            f"{client_ip}|{request.headers.get('user-agent', '')[:256]}",
        )
    if visitor.token is not None:
        viewer = getattr(request.state, "user", None)
        await property_view_service.record_public_view(
            session_factory=session_factory,
            settings=settings,
            slug=slug,
            visitor_token=visitor.token,
            viewer=viewer if isinstance(viewer, User) else None,
        )

    out = Response(status_code=status.HTTP_204_NO_CONTENT)
    out.headers["Cache-Control"] = _NO_STORE
    if visitor.set_cookie and visitor.token is not None:
        if native:
            # Returned only to native requests; the app keeps it in memory (never persisted).
            out.headers[property_view_service.NATIVE_VISITOR_HEADER] = visitor.token
        else:
            out.set_cookie(
                key=property_view_service.PROPERTY_VIEW_COOKIE_NAME,
                value=visitor.token,
                httponly=True,
                secure=settings.is_production or (settings.app_env != "development"),
                samesite="lax",
                path=property_view_service.PROPERTY_VIEW_COOKIE_PATH,
            )
    return out
