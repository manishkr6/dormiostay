"""Unit and ASGI security tests for T-16 host applications and private verification documents."""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, ValidationError

from app.core.config import Settings, get_settings
from app.core.errors import AppError
from app.core.r2 import create_presigned_put, verify_r2_object, verify_upload_token
from app.db.repositories import host_application_repo
from app.main import create_app
from app.schemas.host_application import (
    MAX_DOCUMENT_BYTES,
    DocumentPresignRequest,
    HostApplicationRequest,
)
from app.services import host_application_service


def _settings(*, auth_enabled: bool = True, r2_configured: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t16-unit-test-csrf-secret-key-at-least-32-chars",
        r2_account_id="acct123" if r2_configured else None,
        r2_access_key_id="key123" if r2_configured else None,
        r2_secret_access_key="secret123" if r2_configured else None,
        r2_bucket_private="dormiostay-private" if r2_configured else None,
        r2_presign_expiry_seconds=300,
    )


def test_host_application_schema_rejects_full_aadhaar_and_protected_fields() -> None:
    for bad in ("1234 5678 9012", "123456789012", "1234-5678-9012"):
        with pytest.raises(ValidationError):
            HostApplicationRequest(
                action="draft",
                legal_name="Karma Bhutia",
                contact_phone="+91 98765 43210",
                property_address=f"Tadong {bad}, Gangtok",
            )

    with pytest.raises(ValidationError):
        HostApplicationRequest(  # type: ignore[call-arg]
            action="draft",
            legal_name="Karma Bhutia",
            contact_phone="+91 98765 43210",
            property_address="Tadong Main Road, Gangtok",
            status="approved",
        )


def test_presign_schema_rejects_invalid_type_and_oversized_files() -> None:
    with pytest.raises(ValidationError):
        DocumentPresignRequest(
            doc_type="government_id",
            content_type="text/plain",  # type: ignore[arg-type]
            size=1024,
        )

    with pytest.raises(ValidationError):
        DocumentPresignRequest(
            doc_type="government_id",
            content_type="application/pdf",
            size=MAX_DOCUMENT_BYTES + 1,
        )

    with pytest.raises(ValidationError):
        DocumentPresignRequest(
            doc_type="government_id",
            content_type="image/png",
            size=0,
        )


def test_r2_presign_is_private_short_lived_and_tamper_protected() -> None:
    settings = _settings(r2_configured=True)
    owner_id = uuid4()
    other_owner_id = uuid4()
    now = datetime(2026, 12, 11, 4, 0, 0, tzinfo=UTC)
    key = f"host-applications/{owner_id}/{uuid4()}.pdf"

    signed = create_presigned_put(
        settings,
        owner_id=owner_id,
        storage_key=key,
        doc_type="government_id",
        content_type="application/pdf",
        size_bytes=2048,
        now=now,
    )
    assert signed.expires_in == 300
    assert signed.upload_url.startswith(
        "https://acct123.r2.cloudflarestorage.com/dormiostay-private/"
    )
    assert "X-Amz-Algorithm=AWS4-HMAC-SHA256" in signed.upload_url
    assert "X-Amz-Expires=300" in signed.upload_url

    verified = verify_upload_token(
        settings,
        upload_token=signed.upload_token,
        owner_id=owner_id,
        storage_key=key,
        doc_type="government_id",
        now_ts=int(now.timestamp()) + 10,
    )
    assert verified.size_bytes == 2048
    assert verified.content_type == "application/pdf"

    for invalid in (signed.upload_token + "0", "é" + signed.upload_token):
        with pytest.raises(AppError) as changed:
            verify_upload_token(
                settings,
                upload_token=invalid,
                owner_id=owner_id,
                storage_key=key,
                doc_type="government_id",
                now_ts=int(now.timestamp()),
            )
        assert changed.value.code == "INVALID_UPLOAD_TOKEN"

    with pytest.raises(AppError) as wrong_owner:
        verify_upload_token(
            settings,
            upload_token=signed.upload_token,
            owner_id=other_owner_id,
            storage_key=key,
            doc_type="government_id",
            now_ts=int(now.timestamp()) + 10,
        )
    assert wrong_owner.value.status_code == 403

    with pytest.raises(AppError) as expired:
        verify_upload_token(
            settings,
            upload_token=signed.upload_token,
            owner_id=owner_id,
            storage_key=key,
            doc_type="government_id",
            now_ts=int((now + timedelta(seconds=301)).timestamp()),
        )
    assert expired.value.code == "UPLOAD_TOKEN_EXPIRED"

    with pytest.raises(AppError) as unconfigured:
        create_presigned_put(
            _settings(r2_configured=False),
            owner_id=owner_id,
            storage_key=key,
            doc_type="government_id",
            content_type="application/pdf",
            size_bytes=2048,
        )
    assert unconfigured.value.status_code == 503


def test_disabled_auth_hides_owner_application_routes() -> None:
    settings = _settings(auth_enabled=False)
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    client = TestClient(app)

    openapi = client.get("/openapi.json").json()
    assert not any(p.startswith("/api/v1/owner") for p in openapi["paths"])
    assert client.get("/api/v1/owner/application").status_code == 404


@pytest.mark.anyio
async def test_submit_requires_documents_and_locked_applications_reject_edits(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    settings = _settings()
    owner_id = uuid4()
    user = SimpleNamespace(
        id=owner_id, email="owner@dormiostay.local", role="owner", status="active"
    )
    fake_session = AsyncMock()

    monkeypatch.setattr(host_application_repo, "get_by_owner_id", AsyncMock(return_value=None))
    with pytest.raises(AppError) as no_docs:
        await host_application_service.upsert_own_application(
            fake_session,
            user,  # type: ignore[arg-type]
            HostApplicationRequest(
                action="submit",
                legal_name="Karma Bhutia",
                contact_phone="+91 98765 43210",
                property_address="Tadong, Gangtok",
            ),
            settings,
            client_ip="127.0.0.1",
        )
    assert no_docs.value.code == "DOCUMENTS_REQUIRED"

    locked_app = SimpleNamespace(id=uuid4(), owner_id=owner_id, status="submitted")
    monkeypatch.setattr(
        host_application_repo, "get_by_owner_id", AsyncMock(return_value=locked_app)
    )
    with pytest.raises(AppError) as locked:
        await host_application_service.upsert_own_application(
            fake_session,
            user,  # type: ignore[arg-type]
            HostApplicationRequest(
                action="draft",
                legal_name="Karma Bhutia",
                contact_phone="+91 98765 43210",
                property_address="Tadong, Gangtok",
            ),
            settings,
            client_ip="127.0.0.1",
        )
    assert locked.value.code == "APPLICATION_LOCKED"


@pytest.mark.anyio
async def test_verify_r2_object_checks_existence_size_mime_and_magic_bytes() -> None:
    settings = _settings(r2_configured=True)
    key = f"host-applications/{uuid4()}/{uuid4()}.pdf"

    async def _run(handler: object) -> None:
        transport = httpx.MockTransport(handler)  # type: ignore[arg-type]
        await verify_r2_object(
            settings,
            storage_key=key,
            expected_content_type="application/pdf",
            expected_size=2048,
            transport=transport,
        )

    with pytest.raises(AppError) as missing:
        await _run(lambda _req: httpx.Response(404))
    assert missing.value.code == "DOCUMENT_NOT_UPLOADED"

    with pytest.raises(AppError) as size_mismatch:
        await _run(
            lambda _req: httpx.Response(
                206,
                headers={"Content-Type": "application/pdf", "Content-Range": "bytes 0-15/1024"},
                content=b"%PDF-1.7\n0123456",
            )
        )
    assert size_mismatch.value.code == "INVALID_DOCUMENT_CONTENT"

    with pytest.raises(AppError) as mime_mismatch:
        await _run(
            lambda _req: httpx.Response(
                206,
                headers={"Content-Type": "image/png", "Content-Range": "bytes 0-15/2048"},
                content=b"%PDF-1.7\n0123456",
            )
        )
    assert mime_mismatch.value.code == "INVALID_DOCUMENT_CONTENT"

    with pytest.raises(AppError) as spoofed_magic:
        await _run(
            lambda _req: httpx.Response(
                206,
                headers={"Content-Type": "application/pdf", "Content-Range": "bytes 0-15/2048"},
                content=b"<html>spoofed!</html>",
            )
        )
    assert spoofed_magic.value.code == "INVALID_DOCUMENT_CONTENT"

    await _run(
        lambda _req: httpx.Response(
            206,
            headers={"Content-Type": "application/pdf", "Content-Range": "bytes 0-15/2048"},
            content=b"%PDF-1.7\n0123456",
        )
    )


def test_presigned_put_commits_once_and_preserves_verified_bytes() -> None:
    """Local conditional-object model. Recompute SigV4 from the actual wire headers."""
    import hashlib
    import hmac
    from urllib.parse import parse_qs, urlsplit

    settings = _settings()
    owner = uuid4()
    original = b"%PDF-original"
    signed = create_presigned_put(
        settings,
        owner_id=owner,
        storage_key=f"host-applications/{owner}/{uuid4()}.pdf",
        doc_type="property_proof",
        content_type="application/pdf",
        size_bytes=len(original),
    )
    url = urlsplit(signed.upload_url)
    query, signature = url.query.split("&X-Amz-Signature=")
    params = parse_qs(query)
    signed_names = params["X-Amz-SignedHeaders"][0]
    objects: dict[str, bytes] = {}

    def put(body: bytes, condition: str | None) -> int:
        headers = {
            "host": url.netloc,
            "content-type": "application/pdf",
            "content-length": str(len(body)),
        }
        if condition is not None:
            headers["if-none-match"] = condition
        names = signed_names.split(";")
        if not all(name in headers for name in names):
            return 403
        block = "".join(f"{name}:{headers[name]}\n" for name in names)
        canonical = "\n".join(("PUT", url.path, query, block, signed_names, "UNSIGNED-PAYLOAD"))
        _, scope = params["X-Amz-Credential"][0].split("/", 1)
        key = b"AWS4secret123"
        for part in scope.split("/"):
            key = hmac.digest(key, part.encode(), "sha256")
        message = "\n".join(
            (
                "AWS4-HMAC-SHA256",
                params["X-Amz-Date"][0],
                scope,
                hashlib.sha256(canonical.encode()).hexdigest(),
            )
        )
        if not hmac.compare_digest(
            hmac.new(key, message.encode(), "sha256").hexdigest(), signature
        ):
            return 403
        if condition == "*" and url.path in objects:
            return 412
        objects[url.path] = body
        return 200

    assert put(original + b"extra", "*") == 403
    assert put(original, "*") == 200
    assert put(b"%PDF-replaced", "*") == 412
    assert put(b"%PDF-replaced", None) == 403
    assert put(b"%PDF-replaced", "different") == 403
    assert objects[url.path] == original


@pytest.mark.anyio
async def test_verification_requires_complete_signed_prefix_and_handles_storage_failure() -> None:
    import hashlib
    import hmac

    settings = _settings()
    fixed = datetime(2026, 12, 11, tzinfo=UTC)
    base = {"content-range": "bytes 0-15/24", "content-type": "image/png"}
    body = b"\x89PNG\r\n\x1a\n12345678"

    def check_signature(request: httpx.Request) -> None:
        assert request.method == "GET"
        assert request.url.query == b""
        assert request.headers["range"] == "bytes=0-15"
        algorithm, attrs = request.headers["authorization"].split(" ", 1)
        parsed = dict(item.split("=", 1) for item in attrs.split(", "))
        assert parsed["Credential"] == "key123/20261211/auto/s3/aws4_request"
        names = parsed["SignedHeaders"]
        assert names == "host;range;x-amz-content-sha256;x-amz-date"
        headers = "".join(f"{name}:{request.headers[name]}\n" for name in names.split(";"))
        canonical = "\n".join(
            (
                "GET",
                request.url.raw_path.decode(),
                "",
                headers,
                names,
                hashlib.sha256(b"").hexdigest(),
            )
        )
        key = b"AWS4secret123"
        for part in ("20261211", "auto", "s3", "aws4_request"):
            key = hmac.digest(key, part.encode(), "sha256")
        message = "\n".join(
            (
                algorithm,
                "20261211T000000Z",
                "20261211/auto/s3/aws4_request",
                hashlib.sha256(canonical.encode()).hexdigest(),
            )
        )
        assert hmac.new(key, message.encode(), "sha256").hexdigest() == parsed["Signature"]

    for response, expected in (
        (httpx.Response(206, headers=base, content=body), None),
        (httpx.Response(206, headers=base, content=body[:8]), 422),
        (
            httpx.Response(206, headers={**base, "content-range": "bytes 8-23/24"}, content=body),
            422,
        ),
        (
            httpx.Response(
                206, headers={**base, "content-range": "bytes 0-15/5242881"}, content=body
            ),
            422,
        ),
        (httpx.Response(206, headers={"content-type": "image/png"}, content=body), 422),
        (httpx.Response(200, content=body), 503),
        (httpx.Response(403), 503),
        (httpx.Response(500), 503),
        (None, 503),
    ):

        def handle(
            request: httpx.Request, result: httpx.Response | None = response
        ) -> httpx.Response:
            check_signature(request)
            if result is None:
                raise httpx.ReadTimeout("timeout", request=request)
            return result

        verify = verify_r2_object(
            settings,
            storage_key="fixture.png",
            expected_content_type="image/png",
            expected_size=24,
            now=fixed,
            transport=httpx.MockTransport(handle),
        )
        if expected is None:
            await verify
        else:
            with pytest.raises(AppError) as exc:
                await verify
            assert exc.value.status_code == expected
