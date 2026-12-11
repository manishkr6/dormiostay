"""Business logic for T-16 host applications and private verification documents."""

from __future__ import annotations

import html
import time
from datetime import UTC, datetime
from typing import Any, cast
from uuid import uuid4

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.r2 import create_presigned_put, verify_r2_object, verify_upload_token
from app.db.models import HostApplication, User, VerificationDocument
from app.db.repositories import host_application_repo
from app.db.session import set_session_identity
from app.schemas.host_application import (
    AllowedContentType,
    DocumentConfirmRequest,
    DocumentPresignRequest,
    DocumentPresignResponse,
    DocumentStatus,
    DocumentType,
    HostApplicationRequest,
    HostApplicationResponse,
    HostApplicationStatus,
    OwnerApplicationEnvelopeResponse,
    VerificationDocumentResponse,
)
from app.services import email_service

_EXT_BY_CONTENT_TYPE: dict[str, str] = {
    "application/pdf": "pdf",
    "image/jpeg": "jpg",
    "image/png": "png",
}


def _to_doc_response(doc: VerificationDocument) -> VerificationDocumentResponse:
    return VerificationDocumentResponse(
        id=doc.id,
        doc_type=cast(DocumentType, doc.doc_type),
        content_type=cast(AllowedContentType, doc.content_type),
        size_bytes=doc.size_bytes,
        status=cast(DocumentStatus, doc.status),
        created_at=doc.created_at,
    )


def _to_app_response(
    app_row: HostApplication, docs: list[VerificationDocument]
) -> HostApplicationResponse:
    return HostApplicationResponse(
        id=app_row.id,
        status=cast(HostApplicationStatus, app_row.status),
        legal_name=app_row.legal_name,
        business_name=app_row.business_name,
        contact_phone=app_row.contact_phone,
        property_address=app_row.property_address,
        city_location_id=app_row.city_location_id,
        notes=app_row.notes,
        review_notes=app_row.review_notes,
        submitted_at=app_row.submitted_at,
        reviewed_at=app_row.reviewed_at,
        created_at=app_row.created_at,
        updated_at=app_row.updated_at,
        documents=[_to_doc_response(d) for d in docs],
    )


def _app_snapshot(app_row: HostApplication) -> dict[str, Any]:
    return {
        "status": app_row.status,
        "city_location_id": str(app_row.city_location_id) if app_row.city_location_id else None,
        "submitted_at": app_row.submitted_at.isoformat() if app_row.submitted_at else None,
    }


async def get_own_application(
    session: AsyncSession,
    user: User,
) -> OwnerApplicationEnvelopeResponse:
    app_row = await host_application_repo.get_by_owner_id(session, user.id)
    if app_row is None:
        return OwnerApplicationEnvelopeResponse(application=None)
    docs = await host_application_repo.list_documents_by_application_id(session, app_row.id)
    return OwnerApplicationEnvelopeResponse(application=_to_app_response(app_row, docs))


async def upsert_own_application(
    session: AsyncSession,
    user: User,
    payload: HostApplicationRequest,
    settings: Settings,
    *,
    client_ip: str | None,
) -> HostApplicationResponse:
    await host_application_repo.acquire_owner_application_lock(session, user.id)
    existing = await host_application_repo.get_by_owner_id(session, user.id)
    if existing is not None and existing.status in ("submitted", "approved"):
        raise AppError(
            code="APPLICATION_LOCKED",
            message="Your host application is under review or approved and cannot be modified.",
            status_code=status.HTTP_409_CONFLICT,
        )

    if payload.city_location_id is not None:
        loc = await host_application_repo.get_active_location_by_id(
            session, payload.city_location_id
        )
        if loc is None:
            raise AppError(
                code="INVALID_LOCATION",
                message="Selected location is not active or does not exist.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                fields={"city_location_id": "Select an active location."},
            )

    docs: list[VerificationDocument] = []
    if existing is not None:
        docs = await host_application_repo.list_documents_by_application_id(session, existing.id)

    if payload.action == "submit" and not any(d.status != "rejected" for d in docs):
        raise AppError(
            code="DOCUMENTS_REQUIRED",
            message="Upload at least one verification document before submitting your application.",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            fields={"documents": "At least one verification document is required."},
        )

    before_snap = _app_snapshot(existing) if existing is not None else None
    now = datetime.now(UTC)

    if payload.action == "submit":
        next_status = "submitted"
    elif existing is not None and existing.status == "needs_info":
        next_status = "needs_info"
    else:
        next_status = "draft"

    if existing is None:
        app_row = HostApplication(
            owner_id=user.id,
            status=next_status,
            legal_name=payload.legal_name,
            business_name=payload.business_name,
            contact_phone=payload.contact_phone,
            property_address=payload.property_address,
            city_location_id=payload.city_location_id,
            notes=payload.notes,
            submitted_at=now if payload.action == "submit" else None,
        )
        session.add(app_row)
    else:
        app_row = existing
        app_row.status = next_status
        app_row.legal_name = payload.legal_name
        app_row.business_name = payload.business_name
        app_row.contact_phone = payload.contact_phone
        app_row.property_address = payload.property_address
        app_row.city_location_id = payload.city_location_id
        app_row.notes = payload.notes
        if payload.action == "submit":
            app_row.submitted_at = now

    await session.flush()
    await session.refresh(app_row)

    action_name = (
        "host_application.submitted"
        if payload.action == "submit"
        else "host_application.draft_saved"
    )
    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=user.id,
        action=action_name,
        target_type="host_application",
        target_id=app_row.id,
        before=before_snap,
        after=_app_snapshot(app_row),
        ip=client_ip,
    )

    if payload.action == "submit":
        safe_name = html.escape(app_row.legal_name)
        contact_email_raw = settings.email_from_address or "dormiostay@gmail.com"
        contact_email = html.escape(contact_email_raw)
        application_url = f"{str(settings.frontend_origin).rstrip('/')}/owner/application"
        subject = "DormioStay host application received"
        html_body = (
            f"<p>Hi {safe_name},</p>"
            "<p>We have received your DormioStay host verification application. "
            "Our team will review your details and update your status shortly.</p>"
            f'<p><a href="{html.escape(application_url, quote=True)}">'
            "View application status</a></p>"
            f"<p>Questions? Contact us at {contact_email}.</p>"
        )
        text_body = (
            f"Hi {app_row.legal_name},\n\n"
            "We have received your DormioStay host verification application. "
            "Our team will review your details and update your status shortly.\n\n"
            f"View application status: {application_url}\n\n"
            f"Questions? Contact us at {contact_email_raw}."
        )
        await set_session_identity(session, role="system", user_id=None)
        email_service.queue_email(
            session,
            recipient=user.email,
            recipient_name=app_row.legal_name,
            subject=subject,
            html_content=html_body,
            text_content=text_body,
            tags=["host-application", "submitted"],
            metadata={"application_id": str(app_row.id), "status": "submitted"},
        )
        await session.flush()
        await set_session_identity(session, role="owner", user_id=user.id)

    return _to_app_response(app_row, docs)


async def presign_document(
    session: AsyncSession,
    user: User,
    payload: DocumentPresignRequest,
    settings: Settings,
) -> DocumentPresignResponse:
    existing = await host_application_repo.get_by_owner_id(session, user.id)
    if existing is not None and existing.status in ("submitted", "approved"):
        raise AppError(
            code="APPLICATION_LOCKED",
            message=(
                "Documents cannot be uploaded while the application is under review or approved."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    ext = _EXT_BY_CONTENT_TYPE[payload.content_type]
    storage_key = f"host-applications/{user.id}/{uuid4()}.{ext}"
    signed = create_presigned_put(
        settings,
        owner_id=user.id,
        storage_key=storage_key,
        doc_type=payload.doc_type,
        content_type=payload.content_type,
        size_bytes=payload.size,
    )
    return DocumentPresignResponse(
        upload_url=signed.upload_url,
        storage_key=signed.storage_key,
        expires_in=signed.expires_in,
        upload_token=signed.upload_token,
        content_type=payload.content_type,
    )


async def confirm_document(
    session: AsyncSession,
    user: User,
    payload: DocumentConfirmRequest,
    settings: Settings,
    *,
    client_ip: str | None,
) -> VerificationDocumentResponse:
    verified = verify_upload_token(
        settings,
        upload_token=payload.upload_token,
        owner_id=user.id,
        storage_key=payload.storage_key,
        doc_type=payload.doc_type,
    )

    await host_application_repo.acquire_owner_application_lock(session, user.id)
    existing = await host_application_repo.get_by_owner_id(session, user.id)
    if existing is None:
        raise AppError(
            code="APPLICATION_DRAFT_REQUIRED",
            message="Save your host application draft before confirming verification documents.",
            status_code=status.HTTP_409_CONFLICT,
        )
    if existing.status in ("submitted", "approved"):
        raise AppError(
            code="APPLICATION_LOCKED",
            message="Documents cannot be added while the application is under review or approved.",
            status_code=status.HTTP_409_CONFLICT,
        )

    duplicate = await host_application_repo.get_document_by_storage_key(
        session, verified.storage_key
    )
    if duplicate is not None:
        raise AppError(
            code="DUPLICATE_DOCUMENT",
            message="This uploaded document has already been confirmed.",
            status_code=status.HTTP_409_CONFLICT,
        )

    await verify_r2_object(
        settings,
        storage_key=verified.storage_key,
        expected_content_type=verified.content_type,
        expected_size=verified.size_bytes,
    )

    if time.time() >= verified.expires_at:
        raise AppError(
            code="UPLOAD_TOKEN_EXPIRED", message="Upload authorization expired.", status_code=400
        )

    doc = VerificationDocument(
        application_id=existing.id,
        owner_id=user.id,
        doc_type=verified.doc_type,
        storage_key=verified.storage_key,
        content_type=verified.content_type,
        size_bytes=verified.size_bytes,
        status="uploaded",
    )
    session.add(doc)
    await session.flush()
    await session.refresh(doc)

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=user.id,
        action="verification_document.confirmed",
        target_type="verification_document",
        target_id=doc.id,
        before=None,
        after={
            "application_id": str(existing.id),
            "doc_type": doc.doc_type,
            "content_type": doc.content_type,
            "size_bytes": doc.size_bytes,
            "status": doc.status,
        },
        ip=client_ip,
    )

    return _to_doc_response(doc)
