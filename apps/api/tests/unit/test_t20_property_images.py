"""Unit and ASGI security tests for T-20 Cloudinary property photos."""

from __future__ import annotations

import hashlib
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import AnyHttpUrl, ValidationError

from app.core import cloudinary
from app.core.config import Settings, get_settings
from app.core.csrf import generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.db.session import get_session, get_session_factory
from app.main import create_app
from app.schemas.property_image import (
    PropertyImageConfirmRequest,
    PropertyImageSignRequest,
)
from app.services import property_image_service
from scripts.check_t06_pg_junit import (
    EXPECTED_T20_POSTGRES_MODULE,
    EXPECTED_T20_POSTGRES_TESTS,
    validate_t20_pg_junit,
)

pytestmark = pytest.mark.anyio

FAKE_SECRET = "fake-cloudinary-api-secret-never-leak-12345"


def _settings(*, auth_enabled: bool = True, configured: bool = True) -> Settings:
    return Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        frontend_origin=AnyHttpUrl("http://localhost:5173"),
        auth_endpoints_enabled=auth_enabled,
        csrf_secret_key="t20-unit-test-csrf-secret-key-at-least-32-chars",
        rate_limit_enabled=True,
        cloudinary_cloud_name="dormiostay-test" if configured else None,
        cloudinary_api_key="1234567890" if configured else None,
        cloudinary_api_secret=FAKE_SECRET if configured else None,
    )


def test_cloudinary_signature_and_upload_token_binding(monkeypatch: pytest.MonkeyPatch) -> None:
    cfg = _settings()
    assert FAKE_SECRET not in repr(cfg)

    prop_id = uuid4()
    owner_id = uuid4()
    auth = cloudinary.create_upload_authorization(
        property_id=prop_id, owner_id=owner_id, settings=cfg
    )
    assert auth.cloud_name == "dormiostay-test"
    assert auth.upload_url == "https://api.cloudinary.com/v1_1/dormiostay-test/image/upload"
    assert auth.folder == f"dormiostay/properties/{prop_id}"
    assert FAKE_SECRET not in auth.signature
    assert FAKE_SECRET not in auth.upload_token

    expected_formats = ",".join(cloudinary.ALLOWED_IMAGE_FORMATS)
    expected_sig = cloudinary.generate_cloudinary_signature(
        {
            "allowed_formats": expected_formats,
            "folder": auth.folder,
            "overwrite": "false",
            "public_id": auth.public_id,
            "timestamp": auth.timestamp,
            "unique_filename": "false",
            "use_filename": "false",
        },
        FAKE_SECRET,
    )
    assert auth.signature == expected_sig
    assert auth.max_file_size == 10 * 1024 * 1024
    assert "svg" not in auth.allowed_formats
    canonical = (
        f"allowed_formats={expected_formats}&folder={auth.folder}&overwrite=false&public_id={auth.public_id}"
        f"&timestamp={auth.timestamp}&unique_filename=false&use_filename=false"
    )
    assert auth.signature == hashlib.sha256((canonical + FAKE_SECRET).encode()).hexdigest()
    for bad_token in (
        "é.invalid",
        auth.upload_token + "é",
        auth.upload_token.split(".")[0] + "." + "0" * 64,
    ):
        with pytest.raises(AppError, match="Invalid photo"):
            cloudinary.verify_upload_token(
                bad_token, property_id=prop_id, owner_id=owner_id, api_secret=FAKE_SECRET
            )

    verified_pid = cloudinary.verify_upload_token(
        auth.upload_token, property_id=prop_id, owner_id=owner_id, api_secret=FAKE_SECRET
    )
    assert verified_pid == auth.expected_public_id

    # Cross-property and cross-owner token reuse rejected
    with pytest.raises(AppError) as cross_prop:
        cloudinary.verify_upload_token(
            auth.upload_token, property_id=uuid4(), owner_id=owner_id, api_secret=FAKE_SECRET
        )
    assert cross_prop.value.code == "INVALID_UPLOAD_TOKEN"

    with pytest.raises(AppError) as cross_owner:
        cloudinary.verify_upload_token(
            auth.upload_token, property_id=prop_id, owner_id=uuid4(), api_secret=FAKE_SECRET
        )
    assert cross_owner.value.code == "INVALID_UPLOAD_TOKEN"
    monkeypatch.setattr("app.core.cloudinary.time.time", lambda: auth.timestamp + auth.expires_in)
    with pytest.raises(AppError) as expired:
        cloudinary.verify_upload_token(
            auth.upload_token, property_id=prop_id, owner_id=owner_id, api_secret=FAKE_SECRET
        )
    assert expired.value.code == "UPLOAD_TOKEN_EXPIRED"


def test_image_schemas_validate_format_size_and_alt_text() -> None:
    assert cloudinary.MAX_IMAGE_BYTES == 10_485_760

    for ok_mime, expected in (
        ("image/heic", "image/heic"),
        ("image/heif", "image/heif"),
        ("image/avif", "image/avif"),
        ("image/gif", "image/gif"),
        ("image/bmp", "image/bmp"),
        ("image/x-ms-bmp", "image/bmp"),
        ("image/tiff", "image/tiff"),
        ("image/jpg", "image/jpeg"),
    ):
        parsed = PropertyImageSignRequest.model_validate(
            {"content_type": ok_mime, "size_bytes": 1024}
        )
        assert parsed.content_type == expected

    # Omitted size_bytes allowed when native picker omits fileSize
    omitted_size = PropertyImageSignRequest.model_validate({"content_type": "image/heic"})
    assert omitted_size.size_bytes is None

    for bad_mime in ("image/svg+xml", "application/pdf", "video/mp4"):
        with pytest.raises(ValidationError):
            PropertyImageSignRequest.model_validate({"content_type": bad_mime, "size_bytes": 1024})

    bad_size: dict[str, object] = {
        "content_type": "image/jpeg",
        "size_bytes": cloudinary.MAX_IMAGE_BYTES + 1,
    }
    with pytest.raises(ValidationError):
        PropertyImageSignRequest.model_validate(bad_size)

    with pytest.raises(ValidationError):
        PropertyImageSignRequest.model_validate({"content_type": "image/jpeg", "size_bytes": 0})

    bad_alt: dict[str, object] = {"upload_token": "x" * 20, "alt_text": "ab"}
    with pytest.raises(ValidationError):
        PropertyImageConfirmRequest.model_validate(bad_alt)


async def test_cloudinary_asset_verification_and_destroy_contracts() -> None:
    cfg = _settings()
    public_id = f"dormiostay/properties/{uuid4()}/abc123"
    valid_url = f"https://res.cloudinary.com/dormiostay-test/image/upload/v1/{public_id}.webp"

    # Valid WebP >= 800px long side
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(
                200,
                json={
                    "public_id": public_id,
                    "resource_type": "image",
                    "type": "upload",
                    "format": "webp",
                    "bytes": cloudinary.MAX_IMAGE_BYTES,
                    "width": 600,
                    "height": 800,
                    "secure_url": valid_url,
                },
            )
        )
    ) as client:
        verified = await cloudinary.fetch_verified_cloudinary_asset(
            public_id, settings=cfg, http_client=client
        )
        assert verified.public_id == public_id
        assert verified.image_format == "webp"

    # Small valid images (< 800px) now pass without minimum pixel restriction
    for small_w, small_h in ((400, 300), (799, 600)):
        small_url = f"https://res.cloudinary.com/dormiostay-test/image/upload/v1/{public_id}.jpg"
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda _req, w=small_w, h=small_h, u=small_url: httpx.Response(
                    200,
                    json={
                        "public_id": public_id,
                        "resource_type": "image",
                        "type": "upload",
                        "format": "jpg",
                        "bytes": 200_000,
                        "width": w,
                        "height": h,
                        "secure_url": u,
                    },
                )
            )
        ) as client:
            small_ok = await cloudinary.fetch_verified_cloudinary_asset(
                public_id, settings=cfg, http_client=client
            )
            assert (small_ok.width, small_ok.height) == (small_w, small_h)
            assert small_ok.secure_url == small_url

    metadata = dict(
        public_id=public_id,
        resource_type="image",
        type="upload",
        format="webp",
        bytes=100,
        width=800,
        height=1,
        secure_url=valid_url,
    )
    for allowed_format in (
        "jpg",
        "jpeg",
        "png",
        "webp",
        "heic",
        "heif",
        "avif",
        "gif",
        "bmp",
        "tif",
        "tiff",
    ):
        raw_fmt_url = valid_url.removesuffix("webp") + allowed_format
        content = {
            **metadata,
            "format": allowed_format,
            "secure_url": raw_fmt_url,
        }
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(lambda req, data=content: httpx.Response(200, json=data))
        ) as client:
            asset = await cloudinary.fetch_verified_cloudinary_asset(
                public_id, settings=cfg, http_client=client
            )
            assert asset.image_format == allowed_format
            if allowed_format in {"heic", "heif", "tif", "tiff", "bmp"}:
                assert (
                    asset.secure_url
                    == f"https://res.cloudinary.com/dormiostay-test/image/upload/f_auto,q_auto/v1/{public_id}.{allowed_format}"
                )
            else:
                assert asset.secure_url == raw_fmt_url
    for invalid in (
        {"width": 0, "height": 800},
        {"height": -1},
        {"width": True},
        {"width": "800"},
        {"bytes": False},
        {"bytes": 0},
        {"bytes": cloudinary.MAX_IMAGE_BYTES + 1},
        {"public_id": "other"},
        {"type": "private"},
        {"resource_type": "raw"},
        {"format": "svg"},
        {"format": "pdf"},
        {"secure_url": valid_url.replace(public_id, "other")},
        {"secure_url": valid_url + "?x=1"},
    ):
        async with httpx.AsyncClient(
            transport=httpx.MockTransport(
                lambda req, changes=invalid: httpx.Response(200, json={**metadata, **changes})
            )
        ) as client:
            with pytest.raises(AppError):
                await cloudinary.fetch_verified_cloudinary_asset(
                    public_id, settings=cfg, http_client=client
                )

    def fail(req: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError(FAKE_SECRET, request=req)

    async with httpx.AsyncClient(transport=httpx.MockTransport(fail)) as client:
        with pytest.raises(AppError) as safe:
            await cloudinary.fetch_verified_cloudinary_asset(
                public_id, settings=cfg, http_client=client
            )
        assert safe.value.__context__ is None and FAKE_SECRET not in str(safe.value)

    # Destroy accepts "ok" and "not found", rejects provider failure
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda _req: httpx.Response(200, json={"result": "not found"})
        )
    ) as client:
        await cloudinary.destroy_cloudinary_asset(public_id, settings=cfg, http_client=client)

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(lambda _req: httpx.Response(500, json={"error": "fail"}))
    ) as client:
        with pytest.raises(AppError) as del_exc:
            await cloudinary.destroy_cloudinary_asset(public_id, settings=cfg, http_client=client)
        assert del_exc.value.code == "CLOUDINARY_DESTROY_FAILED"
        assert FAKE_SECRET not in del_exc.value.message


def test_owner_property_images_routes_security_and_disabled(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    disabled_app = create_app(_settings(auth_enabled=False, configured=False))
    monkeypatch.setattr("app.api.v1.health.check_database", AsyncMock())
    prop_id = uuid4()
    with TestClient(disabled_app) as client:
        assert client.get("/healthz").status_code == 200
        assert (
            client.post(f"/api/v1/owner/properties/{prop_id}/images/sign", json={}).status_code
            == 404
        )
        assert client.get("/readyz").json() == {"status": "ready"}
        openapi = client.get("/openapi.json").json()
        assert "/healthz" in openapi["paths"] and not any(
            "/images" in path for path in openapi["paths"]
        )

    cfg = _settings(auth_enabled=True)
    app = create_app(cfg)
    owner_id = uuid4()
    raw_token = "t20-valid-session-token-with-sufficient-entropy-0001"
    token_hash = hashlib.sha256(raw_token.encode()).hexdigest()

    active_owner = SimpleNamespace(
        id=owner_id,
        email="owner@dormiostay.test",
        role="owner",
        status="active",
        email_verified_at=datetime.now(UTC),
    )
    valid_session = SimpleNamespace(
        id=uuid4(),
        user_id=owner_id,
        token_hash=token_hash,
        revoked_at=None,
        absolute_expires_at=datetime.now(UTC) + timedelta(days=2),
        expires_at=datetime.now(UTC) + timedelta(hours=1),
        last_activity_at=datetime.now(UTC),
    )

    async def _fake_get_session() -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    @asynccontextmanager
    async def _fake_verified_tx(*_args: object, **_kwargs: object) -> AsyncIterator[AsyncMock]:
        yield AsyncMock()

    async def lookup(_session: object, digest: str) -> tuple[object, object] | None:
        return (valid_session, active_owner) if digest == token_hash else None

    monkeypatch.setattr("app.api.deps.verified_transaction", _fake_verified_tx)
    monkeypatch.setattr("app.core.csrf.verified_transaction", _fake_verified_tx)
    monkeypatch.setattr(
        "app.db.repositories.session_repo.get_session_with_user_by_token_hash", lookup
    )
    monkeypatch.setattr(
        "app.db.repositories.session_repo.update_session_activity", AsyncMock(return_value=True)
    )
    monkeypatch.setattr("app.core.permissions.is_owner_approved", AsyncMock(return_value=True))
    monkeypatch.setattr(
        property_image_service,
        "sign_property_image_upload",
        AsyncMock(
            return_value={
                "cloud_name": "dormiostay-test",
                "api_key": "1234567890",
                "timestamp": 1735689600,
                "signature": "sig",
                "signature_algorithm": "sha256",
                "upload_url": "https://api.cloudinary.com/v1_1/dormiostay-test/image/upload",
                "folder": f"dormiostay/properties/{prop_id}",
                "public_id": "abc",
                "allowed_formats": list(cloudinary.ALLOWED_IMAGE_FORMATS),
                "max_file_size": 10485760,
                "overwrite": False,
                "upload_token": "tok" * 10,
                "expires_in": 300,
            }
        ),
    )

    app.dependency_overrides[get_settings] = lambda: cfg
    app.dependency_overrides[get_session] = _fake_get_session
    app.dependency_overrides[get_session_factory] = lambda: object()

    payload = {"content_type": "image/jpeg", "size_bytes": 102400}
    with TestClient(app, base_url="https://testserver") as client:
        for method, suffix in (
            ("post", "/sign"),
            ("post", ""),
            ("patch", f"/{uuid4()}"),
            ("put", "/order"),
            ("delete", f"/{uuid4()}"),
        ):
            rejected = client.request(
                method,
                f"/api/v1/owner/properties/{prop_id}/images{suffix}",
                headers={"Content-Type": "multipart/form-data"},
                content=b"fixture",
            )
            assert rejected.status_code == 415
        # Web cookie without CSRF rejected
        assert (
            client.post(
                f"/api/v1/owner/properties/{prop_id}/images/sign",
                json=payload,
                cookies={cfg.session_cookie_name: raw_token},
                headers={"Origin": "http://localhost:5173"},
            ).status_code
            == 403
        )

        # Web cookie with CSRF succeeds and never leaks secret
        csrf_token = generate_session_csrf_token(token_hash, get_csrf_signing_key(cfg))
        web_ok = client.post(
            f"/api/v1/owner/properties/{prop_id}/images/sign",
            json=payload,
            cookies={cfg.session_cookie_name: raw_token},
            headers={"Origin": "http://localhost:5173", "X-CSRF-Token": csrf_token},
        )
        assert web_ok.status_code == 200
        assert FAKE_SECRET not in web_ok.text

        # Native Bearer succeeds
        native_ok = client.post(
            f"/api/v1/owner/properties/{prop_id}/images/sign",
            json=payload,
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert native_ok.status_code == 200

        # Mixed credentials rejected
        assert (
            client.post(
                f"/api/v1/owner/properties/{prop_id}/images/sign",
                json=payload,
                cookies={cfg.session_cookie_name: raw_token},
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 400
        )

        # Reach session validation on confirmation before any provider work.
        confirm_path = f"/api/v1/owner/properties/{prop_id}/images"
        confirmation = {"upload_token": "fixture-token", "alt_text": "Study room"}
        bearer = {"Authorization": f"Bearer {raw_token}"}
        assert (
            client.post(
                confirm_path, json=confirmation, headers={"Authorization": "Bearer unknown"}
            ).json()["error"]["code"]
            == "SESSION_INVALID"
        )
        valid_session.revoked_at = datetime.now(UTC)
        assert (
            client.post(confirm_path, json=confirmation, headers=bearer).json()["error"]["code"]
            == "SESSION_REVOKED"
        )
        valid_session.revoked_at = None
        for status in ("banned", "suspended"):
            active_owner.status = status
            assert client.post(confirm_path, json=confirmation, headers=bearer).status_code == 403
        active_owner.status = "active"
        monkeypatch.setattr("app.core.permissions.is_owner_approved", AsyncMock(return_value=False))
        assert (
            client.post(confirm_path, json=confirmation, headers=bearer).json()["error"]["code"]
            == "OWNER_NOT_APPROVED"
        )
        monkeypatch.setattr("app.core.permissions.is_owner_approved", AsyncMock(return_value=True))

        # Two successful sign requests above already consumed this Owner's fallback budget.
        for _ in range(18):
            ok = client.post(
                f"/api/v1/owner/properties/{prop_id}/images/sign",
                json=payload,
                headers={"Authorization": f"Bearer {raw_token}"},
            )
            assert ok.status_code == 200
        limited = client.post(
            f"/api/v1/owner/properties/{prop_id}/images/sign",
            json=payload,
            headers={"Authorization": f"Bearer {raw_token}"},
        )
        assert limited.status_code == 429 and int(limited.headers["Retry-After"]) > 0
        app.dependency_overrides[get_settings] = lambda: cfg.model_copy(
            update={"rate_limit_enabled": False}
        )
        assert (
            client.post(
                f"/api/v1/owner/properties/{prop_id}/images/sign",
                json=payload,
                headers={"Authorization": f"Bearer {raw_token}"},
            ).status_code
            == 503
        )


def test_t20_junit_checker_enforces_mandatory_identities(tmp_path: Path) -> None:
    xml_path = tmp_path / "t20.xml"
    cases = "\n".join(
        f'    <testcase classname="{EXPECTED_T20_POSTGRES_MODULE}" name="{name}" time="0.1"/>'
        for name in EXPECTED_T20_POSTGRES_TESTS
    )
    xml_path.write_text(
        f'<?xml version="1.0" encoding="utf-8"?>\n'
        f'<testsuites><testsuite name="pytest" tests="{len(EXPECTED_T20_POSTGRES_TESTS)}" '
        f'errors="0" failures="0" skipped="0">\n{cases}\n</testsuite></testsuites>\n',
        encoding="utf-8",
    )
    env = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": "dormiostay_t03_test_ci",
        "TEST_DATABASE_URL": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_t03_test_ci",
    }
    total, verified = validate_t20_pg_junit(xml_path, env=env)
    assert total == len(EXPECTED_T20_POSTGRES_TESTS)
    assert verified == list(EXPECTED_T20_POSTGRES_TESTS)

    valid = xml_path.read_text()
    for bad in (
        valid.replace(cases, "").replace('tests="1"', 'tests="0"'),
        valid.replace(cases, cases + cases).replace('tests="1"', 'tests="2"'),
        valid.replace("</testsuite>", "<wrapper><testcase/></wrapper></testsuite>"),
        valid.replace("<testsuites>", '<testsuites tests="2">'),
        valid.replace("</testsuites>", ""),
        *(valid.replace("/>", f"><{tag}/></testcase>") for tag in ("error", "skipped", "failure")),
    ):
        xml_path.write_text(bad)
        with pytest.raises(ValueError):
            validate_t20_pg_junit(xml_path, env=env)
