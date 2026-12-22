"""Business logic for T-16 host applications and private verification documents."""

from __future__ import annotations

import html
import time
from datetime import UTC, datetime
from typing import Any, cast
from uuid import UUID, uuid4

from fastapi import status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import Settings
from app.core.errors import AppError
from app.core.r2 import (
    create_presigned_get,
    create_presigned_put,
    verify_r2_object,
    verify_upload_token,
)
from app.db.models import HostApplication, User, VerificationDocument
from app.db.repositories import host_application_repo, report_repo
from app.db.session import set_session_identity
from app.schemas.host_application import (
    AdminDocumentLinkResponse,
    AdminHostApplicationDecisionRequest,
    AdminHostApplicationDetail,
    AdminHostApplicationQueueResponse,
    AdminHostApplicationSummary,
    AdminOwnerAccountStatusRequest,
    AdminOwnerAccountStatusResponse,
    AllowedContentType,
    DocumentConfirmRequest,
    DocumentPresignRequest,
    DocumentPresignResponse,
    DocumentStatus,
    DocumentType,
    HostApplicationRequest,
    HostApplicationResponse,
    HostApplicationStatus,
    OwnerAccountStatus,
    OwnerAccountStatusAction,
    OwnerApplicationEnvelopeResponse,
    VerificationDocumentResponse,
)
from app.services import email_service, notification_service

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


def _to_admin_summary(
    app: HostApplication, owner: User, doc_count: int
) -> AdminHostApplicationSummary:
    return AdminHostApplicationSummary(
        id=app.id,
        owner_id=app.owner_id,
        owner_email=owner.email,
        owner_account_status=cast(OwnerAccountStatus, owner.status),
        status=cast(HostApplicationStatus, app.status),
        legal_name=app.legal_name,
        business_name=app.business_name,
        contact_phone=app.contact_phone,
        city_location_id=app.city_location_id,
        submitted_at=app.submitted_at,
        reviewed_at=app.reviewed_at,
        updated_at=app.updated_at,
        document_count=doc_count,
    )


def _to_admin_detail(
    app: HostApplication, owner: User, docs: list[VerificationDocument]
) -> AdminHostApplicationDetail:
    return AdminHostApplicationDetail(
        id=app.id,
        owner_id=app.owner_id,
        owner_email=owner.email,
        owner_account_status=cast(OwnerAccountStatus, owner.status),
        status=cast(HostApplicationStatus, app.status),
        legal_name=app.legal_name,
        business_name=app.business_name,
        contact_phone=app.contact_phone,
        property_address=app.property_address,
        city_location_id=app.city_location_id,
        notes=app.notes,
        review_notes=app.review_notes,
        reviewed_by=app.reviewed_by,
        submitted_at=app.submitted_at,
        reviewed_at=app.reviewed_at,
        created_at=app.created_at,
        updated_at=app.updated_at,
        documents=[_to_doc_response(d) for d in docs],
    )


async def list_admin_host_applications(
    session: AsyncSession,
    *,
    status_filter: HostApplicationStatus | None,
    page: int,
    page_size: int,
) -> AdminHostApplicationQueueResponse:
    rows, total = await host_application_repo.list_admin_applications(
        session, status_filter=status_filter, page=page, page_size=page_size
    )
    return AdminHostApplicationQueueResponse(
        items=[_to_admin_summary(app, owner, count) for app, owner, count in rows],
        total=total,
        page=page,
        page_size=page_size,
    )


async def get_admin_host_application_detail(
    session: AsyncSession, *, application_id: UUID
) -> AdminHostApplicationDetail:
    row = await host_application_repo.get_admin_application_by_id(session, application_id)
    if row is None:
        raise AppError(
            code="HOST_APPLICATION_NOT_FOUND",
            message="Host application not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    app, owner = row
    docs = await host_application_repo.list_documents_by_application_id(session, app.id)
    return _to_admin_detail(app, owner, docs)


async def get_admin_document_link(
    session: AsyncSession,
    settings: Settings,
    *,
    admin_user: User,
    document_id: UUID,
    client_ip: str | None = None,
) -> AdminDocumentLinkResponse:
    doc = await host_application_repo.get_verification_document_by_id(session, document_id)
    if doc is None:
        raise AppError(
            code="DOCUMENT_NOT_FOUND",
            message="Verification document not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    signed = create_presigned_get(
        settings,
        storage_key=doc.storage_key,
        content_type=doc.content_type,
    )

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action="admin.verification_document.link_issued",
        target_type="verification_document",
        target_id=doc.id,
        before=None,
        after={
            "application_id": str(doc.application_id),
            "owner_id": str(doc.owner_id),
            "doc_type": doc.doc_type,
            "expires_in": signed.expires_in,
        },
        ip=client_ip,
        restore_role="admin",
    )

    return AdminDocumentLinkResponse(
        url=signed.url,
        expires_in=signed.expires_in,
        content_type=cast(AllowedContentType, doc.content_type),
    )


async def review_host_application(
    session: AsyncSession,
    *,
    admin_user: User,
    application_id: UUID,
    payload: AdminHostApplicationDecisionRequest,
    client_ip: str | None = None,
) -> AdminHostApplicationDetail:
    owner_id = await host_application_repo.get_owner_id_by_application_id(session, application_id)
    if owner_id is None:
        raise AppError(
            code="HOST_APPLICATION_NOT_FOUND",
            message="Host application not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    if owner_id == admin_user.id:
        raise AppError(
            code="SELF_REVIEW_FORBIDDEN",
            message="Administrators cannot review their own host application.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    await host_application_repo.acquire_owner_application_lock(session, owner_id)
    locked = await host_application_repo.get_admin_application_by_id(
        session, application_id, for_update=True
    )
    if locked is None:
        raise AppError(
            code="HOST_APPLICATION_NOT_FOUND",
            message="Host application not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )
    app, owner = locked

    if app.updated_at != payload.expected_updated_at:
        raise AppError(
            code="STALE_APPLICATION_STATE",
            message=(
                "Application was updated since you opened it. Refresh and review the latest state."
            ),
            status_code=status.HTTP_409_CONFLICT,
        )

    prev_status = app.status
    prev_notes = app.review_notes
    docs = await host_application_repo.list_documents_by_application_id(session, app.id)

    if payload.action == "approve":
        if app.status != "submitted":
            raise AppError(
                code="INVALID_APPLICATION_TRANSITION",
                message="Only submitted host applications can be approved.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if owner.status != "active":
            raise AppError(
                code="OWNER_NOT_ACTIVE",
                message="Cannot approve an application for a suspended or banned owner.",
                status_code=status.HTTP_409_CONFLICT,
            )
        if not any(d.status != "rejected" for d in docs):
            raise AppError(
                code="MISSING_VERIFICATION_DOCUMENTS",
                message="At least one active verification document is required before approval.",
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            )
        target_status = "approved"
    elif payload.action == "needs_info":
        if app.status != "submitted":
            raise AppError(
                code="INVALID_APPLICATION_TRANSITION",
                message="Only submitted host applications can be moved to needs_info.",
                status_code=status.HTTP_409_CONFLICT,
            )
        target_status = "needs_info"
    else:
        if app.status not in ("submitted", "needs_info"):
            raise AppError(
                code="INVALID_APPLICATION_TRANSITION",
                message="Only submitted or needs_info host applications can be rejected.",
                status_code=status.HTTP_409_CONFLICT,
            )
        target_status = "rejected"

    now = datetime.now(UTC)
    app.status = target_status
    app.review_notes = payload.review_notes
    app.reviewed_by = admin_user.id
    app.reviewed_at = now
    await session.flush()
    await session.refresh(app)

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=f"host_application.{payload.action}",
        target_type="host_application",
        target_id=app.id,
        before={"status": prev_status, "review_notes": prev_notes},
        after={"status": app.status, "review_notes": app.review_notes},
        reason=payload.review_notes,
        ip=client_ip,
        restore_role="admin",
    )

    subject, html_body, text_body = email_service.build_host_application_decision_email(
        recipient_name=app.legal_name,
        decision=app.status,
        review_notes=app.review_notes,
    )
    outbox_id = await notification_service._try_queue_email_in_savepoint(
        session,
        actor_id=admin_user.id,
        restore_role="admin",
        recipient=owner.email,
        recipient_name=app.legal_name,
        subject=subject,
        html_content=html_body,
        text_content=text_body,
        tags=["host_application", f"host_application_{app.status}"],
        metadata={"application_id": str(app.id), "decision": app.status},
    )
    await notification_service.notify_host_application_decision(
        session,
        admin_id=admin_user.id,
        owner_id=owner.id,
        application_id=app.id,
        decision=app.status,
        review_version=app.reviewed_at or app.updated_at,
        email_outbox_id=outbox_id,
    )

    return _to_admin_detail(app, owner, docs)


async def update_account_status(
    session: AsyncSession,
    *,
    admin_user: User,
    user_id: UUID,
    action: OwnerAccountStatusAction,
    user_facing_reason: str,
    internal_note: str | None = None,
    client_ip: str | None = None,
    report_id: UUID | None = None,
    roles: tuple[str, ...] = ("tenant", "owner"),
) -> tuple[User, int]:
    """Suspend or reactivate one account and return it with the number of revoked sessions.

    Suspension revokes every Web and native session in the same transaction. The email is queued
    in a savepoint, so its failure never undoes the decision. The user receives only
    `user_facing_reason`; the internal note and any report stay in moderation_actions.
    """
    if user_id == admin_user.id:
        raise AppError(
            code="SELF_MODIFICATION_FORBIDDEN",
            message="Administrators cannot suspend or reactivate their own account.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    await host_application_repo.acquire_owner_application_lock(session, user_id)
    user = await host_application_repo.get_account_for_update(session, user_id, roles=roles)
    if user is None:
        owner_only = roles == ("owner",)
        raise AppError(
            code="OWNER_NOT_FOUND" if owner_only else "USER_NOT_FOUND",
            message=f"{'Owner' if owner_only else 'User'} account not found.",
            status_code=status.HTTP_404_NOT_FOUND,
        )

    prev_status = user.status
    required, target = ("active", "suspended") if action == "suspend" else ("suspended", "active")
    if prev_status != required:
        raise AppError(
            code="INVALID_ACCOUNT_TRANSITION",
            message=f"Only {required} {user.role} accounts can be "
            f"{'suspended' if action == 'suspend' else 'reactivated'}.",
            status_code=status.HTTP_409_CONFLICT,
        )
    user.status = target
    await session.flush()
    sessions_revoked = 0
    if action == "suspend":
        sessions_revoked = await host_application_repo.revoke_sessions_as_system(
            session, actor_id=admin_user.id, owner_id=user.id, restore_role="admin"
        )
    await session.refresh(user)

    await host_application_repo.insert_audit_as_system(
        session,
        actor_id=admin_user.id,
        action=f"{user.role}.{'suspended' if action == 'suspend' else 'reactivated'}",
        target_type="user",
        target_id=user.id,
        before={"status": prev_status},
        after={"status": user.status, "sessions_revoked": sessions_revoked},
        reason=user_facing_reason,
        ip=client_ip,
        restore_role="admin",
    )
    action_id = await report_repo.insert_moderation_action(
        session,
        admin_id=admin_user.id,
        report_id=report_id,
        action=f"{action}_user",
        target_type="user",
        target_id=user.id,
        internal_note=internal_note,
        user_facing_reason=user_facing_reason,
    )

    subject, html_body, text_body = email_service.build_account_status_email(
        role=user.role, action=action, reason=user_facing_reason
    )
    outbox_id = await notification_service._try_queue_email_in_savepoint(
        session,
        actor_id=admin_user.id,
        restore_role="admin",
        recipient=user.email,
        recipient_name=None,
        subject=subject,
        html_content=html_body,
        text_content=text_body,
        tags=[f"{user.role}_account", f"{user.role}_{action}"],
        metadata={f"{user.role}_id": str(user.id), "action": action},
    )
    await notification_service.notify_account_status(
        session,
        admin_id=admin_user.id,
        user_id=user.id,
        action=action,
        reason=user_facing_reason,
        action_id=action_id,
        email_outbox_id=outbox_id,
    )
    return user, sessions_revoked


async def update_owner_account_status(
    session: AsyncSession,
    *,
    admin_user: User,
    owner_id: UUID,
    payload: AdminOwnerAccountStatusRequest,
    client_ip: str | None = None,
) -> AdminOwnerAccountStatusResponse:
    """T-17 host-review entry point; `reason` is the one sent to the Owner."""
    owner, sessions_revoked = await update_account_status(
        session,
        admin_user=admin_user,
        user_id=owner_id,
        action=payload.action,
        user_facing_reason=payload.reason,
        client_ip=client_ip,
        roles=("owner",),
    )
    app_status = await host_application_repo.get_status_by_owner_id(session, owner.id)
    return AdminOwnerAccountStatusResponse(
        owner_id=owner.id,
        owner_account_status=cast(OwnerAccountStatus, owner.status),
        sessions_revoked=sessions_revoked,
        application_status=cast(HostApplicationStatus | None, app_status),
    )
