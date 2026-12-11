"""Authenticated Owner host-application and private document endpoints (T-16)."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import reject_ambiguous_credentials
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.permissions import require_role, require_verified
from app.db.models import User
from app.db.session import get_session
from app.schemas.host_application import (
    DocumentConfirmRequest,
    DocumentPresignRequest,
    DocumentPresignResponse,
    HostApplicationRequest,
    HostApplicationResponse,
    OwnerApplicationEnvelopeResponse,
    VerificationDocumentResponse,
)
from app.services import host_application_service

owner_router = APIRouter(
    tags=["owner"],
    dependencies=[Depends(reject_ambiguous_credentials)],
)


def _client_ip(request: Request) -> str | None:
    return getattr(request.state, "client_ip", None)


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    response.headers["Pragma"] = "no-cache"


@owner_router.get("/application", response_model=OwnerApplicationEnvelopeResponse)
async def get_owner_application(
    response: Response,
    user: Annotated[User, Depends(require_role("owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
) -> OwnerApplicationEnvelopeResponse:
    _no_store(response)
    return await host_application_service.get_own_application(db_session, user)


@owner_router.post(
    "/application",
    response_model=HostApplicationResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def upsert_owner_application(
    request: Request,
    response: Response,
    payload: HostApplicationRequest,
    user: Annotated[User, Depends(require_role("owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> HostApplicationResponse:
    _no_store(response)
    return await host_application_service.upsert_own_application(
        db_session,
        user,
        payload,
        settings,
        client_ip=_client_ip(request),
    )


@owner_router.post(
    "/documents/presign",
    response_model=DocumentPresignResponse,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def presign_owner_document(
    response: Response,
    payload: DocumentPresignRequest,
    user: Annotated[User, Depends(require_role("owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> DocumentPresignResponse:
    _no_store(response)
    return await host_application_service.presign_document(db_session, user, payload, settings)


@owner_router.post(
    "/documents",
    response_model=VerificationDocumentResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf), Depends(require_verified)],
)
async def confirm_owner_document(
    request: Request,
    response: Response,
    payload: DocumentConfirmRequest,
    user: Annotated[User, Depends(require_role("owner"))],
    db_session: Annotated[AsyncSession, Depends(get_session, scope="function")],
    settings: Annotated[Settings, Depends(get_settings)],
) -> VerificationDocumentResponse:
    _no_store(response)
    return await host_application_service.confirm_document(
        db_session,
        user,
        payload,
        settings,
        client_ip=_client_ip(request),
    )
