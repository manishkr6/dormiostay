"""Unit tests for Dynamic Seasonal Home Hero (Phase 1 backend)."""

from __future__ import annotations

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch
from uuid import uuid4

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import status
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import Table

from app.core.cloudinary import (
    HERO_IMAGE_DELIVERY_TRANSFORM,
    HERO_VIDEO_DELIVERY_TRANSFORM,
    MAX_HERO_IMAGE_BYTES,
    MAX_HERO_VIDEO_BYTES,
    build_hero_delivery_url,
    create_hero_upload_authorization,
    validate_hero_media_url,
)
from app.core.config import Settings, get_settings
from app.core.csrf import verify_csrf
from app.core.errors import AppError
from app.core.permissions import require_admin
from app.core.rate_limit import set_redis_client_override
from app.db.grant_allowlist import BOUNDARY_GRANTS, GRANT_DELTAS, allowed_privileges
from app.db.migration_inventory import REVISION_CHAIN, expected_inventory
from app.db.models import HomeHeroTheme
from app.db.repositories import home_hero_repo
from app.db.session import get_public_search_session, get_session
from app.main import create_app
from app.schemas.home_hero import HomeHeroThemeCreateRequest
from app.services import home_hero_service

CLOUD_NAME = "dormiostay-test"
IMG_URL = f"https://res.cloudinary.com/{CLOUD_NAME}/image/upload/dormiostay/home-hero/hero1.jpg"
IMG_DELIVERY = (
    f"https://res.cloudinary.com/{CLOUD_NAME}/image/upload/"
    f"{HERO_IMAGE_DELIVERY_TRANSFORM}/dormiostay/home-hero/hero1.jpg"
)
POSTER_URL = (
    f"https://res.cloudinary.com/{CLOUD_NAME}/image/upload/dormiostay/home-hero/poster1.webp"
)
MOBILE_IMG_URL = (
    f"https://res.cloudinary.com/{CLOUD_NAME}/image/upload/dormiostay/home-hero/hero1-mobile.png"
)
VIDEO_URL = f"https://res.cloudinary.com/{CLOUD_NAME}/video/upload/dormiostay/home-hero/loop1.mp4"
VIDEO_DELIVERY = (
    f"https://res.cloudinary.com/{CLOUD_NAME}/video/upload/"
    f"{HERO_VIDEO_DELIVERY_TRANSFORM}/dormiostay/home-hero/loop1.mp4"
)
MOBILE_VIDEO_URL = (
    f"https://res.cloudinary.com/{CLOUD_NAME}/video/upload/dormiostay/home-hero/loop1-mobile.mp4"
)


def _settings(**overrides: Any) -> Settings:
    base: dict[str, Any] = {
        "app_env": "development",
        "auth_endpoints_enabled": True,
        "csrf_secret_key": "d9f4a1c8e3b70562a84e19c6b2d7f043e5a8c1b6d9f20473",
        "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost:5432/dormiostay_test",
        "cloudinary_cloud_name": CLOUD_NAME,
        "cloudinary_api_key": "1234567890",
        "cloudinary_api_secret": "supersecretkey",
        "cloudinary_sign_ttl_seconds": 300,
        "redis_url": "redis://localhost:6379/15",
    }
    base.update(overrides)
    return Settings(**base)


def _make_theme(**overrides: Any) -> HomeHeroTheme:
    now = datetime(2027, 1, 1, 6, 0, tzinfo=UTC)
    defaults: dict[str, Any] = {
        "id": uuid4(),
        "title": "New Year 2027",
        "media_type": "image",
        "media_url": IMG_DELIVERY,
        "poster_url": None,
        "mobile_media_url": None,
        "mobile_poster_url": None,
        "greeting_prefix": "Happy New Year",
        "badge_text": "2027",
        "overlay_opacity": Decimal("0.42"),
        "target_platform": "all",
        "starts_at": None,
        "ends_at": None,
        "priority": 10,
        "is_active": True,
        "created_by": uuid4(),
        "updated_by": uuid4(),
        "deleted_at": None,
        "created_at": now,
        "updated_at": now,
    }
    defaults.update(overrides)
    return HomeHeroTheme(**defaults)


class FakeRedis:
    def __init__(self) -> None:
        self.store: dict[str, str] = {}
        self.deleted: list[tuple[str, ...]] = []
        self.ttls: dict[str, int] = {}

    async def get(self, key: str) -> str | None:
        return self.store.get(key)

    async def set(self, key: str, value: str, ex: int | None = None) -> bool:
        self.store[key] = value
        if ex is not None:
            self.ttls[key] = ex
        return True

    async def delete(self, *keys: str) -> int:
        self.deleted.append(keys)
        count = 0
        for key in keys:
            if key in self.store:
                del self.store[key]
                count += 1
        return count


@pytest.fixture
def fake_redis() -> Any:
    client = FakeRedis()
    set_redis_client_override(client)
    try:
        yield client
    finally:
        set_redis_client_override(None)


def test_alembic_single_head_and_db07_registration() -> None:
    alembic_cfg = Config("alembic.ini")
    scripts = ScriptDirectory.from_config(alembic_cfg)
    assert scripts.get_heads() == ["0019_home_hero_themes"]
    revision = scripts.get_revision("0019_home_hero_themes")
    assert revision is not None
    assert revision.down_revision == "0018_property_reviews"
    assert REVISION_CHAIN[-1] == "0019_home_hero_themes"
    assert BOUNDARY_GRANTS["0019_home_hero_themes"].predecessor == "0018_property_reviews"
    delta_ids = [delta.delta_id for delta in GRANT_DELTAS]
    assert "home_hero_themes" in delta_ids
    privs = allowed_privileges("0019_home_hero_themes")
    assert "table:home_hero_themes:SELECT" in privs
    assert "table:home_hero_themes:DELETE" not in privs
    inventory = expected_inventory("0019_home_hero_themes")
    assert "relation:home_hero_themes:r:rls_forced:" in inventory
    assert (
        "indexes:home_hero_themes:ix_home_hero_themes_active_lookup,pk_home_hero_themes"
        in inventory
    )


def test_model_constraints_registered() -> None:
    table = HomeHeroTheme.__table__
    assert isinstance(table, Table)
    constraint_names = {c.name for c in table.constraints}
    assert {
        "ck_home_hero_themes_title_length",
        "ck_home_hero_themes_media_type",
        "ck_home_hero_themes_media_url_https",
        "ck_home_hero_themes_poster_url_https",
        "ck_home_hero_themes_video_poster",
        "ck_home_hero_themes_mobile_media_url_https",
        "ck_home_hero_themes_mobile_poster_url_https",
        "ck_home_hero_themes_greeting_prefix_length",
        "ck_home_hero_themes_badge_text_length",
        "ck_home_hero_themes_overlay_opacity",
        "ck_home_hero_themes_target_platform",
        "ck_home_hero_themes_window",
    } <= constraint_names
    index_names = {idx.name for idx in table.indexes}
    assert "ix_home_hero_themes_active_lookup" in index_names


def test_cloudinary_upload_params_image_and_video() -> None:
    settings = _settings()
    image_auth = create_hero_upload_authorization(media_type="image", settings=settings)
    assert image_auth.resource_type == "image"
    assert image_auth.allowed_formats == ("jpg", "png", "webp")
    assert image_auth.max_file_size == MAX_HERO_IMAGE_BYTES
    assert image_auth.delivery_transform == HERO_IMAGE_DELIVERY_TRANSFORM
    assert image_auth.upload_url.endswith(f"/{CLOUD_NAME}/image/upload")
    assert image_auth.folder == "dormiostay/home-hero"

    video_auth = create_hero_upload_authorization(media_type="video", settings=settings)
    assert video_auth.resource_type == "video"
    assert video_auth.allowed_formats == ("mp4", "webm")
    assert video_auth.max_file_size == MAX_HERO_VIDEO_BYTES
    assert video_auth.delivery_transform == HERO_VIDEO_DELIVERY_TRANSFORM
    # Regression: f_auto + vc_h264 fails with HTTP 400 on Chromium User-Agents (WebM conflict).
    assert "f_mp4" in HERO_VIDEO_DELIVERY_TRANSFORM
    assert "f_auto" not in HERO_VIDEO_DELIVERY_TRANSFORM
    assert video_auth.upload_url.endswith(f"/{CLOUD_NAME}/video/upload")


@pytest.mark.parametrize(
    "bad_url,resource_type",
    [
        (
            "http://res.cloudinary.com/dormiostay-test/image/upload/dormiostay/home-hero/a.jpg",
            "image",
        ),
        ("javascript:alert(1)", "image"),
        ("https://evil.example.com/dormiostay/home-hero/a.jpg", "image"),
        (
            "https://res.cloudinary.com/other-cloud/image/upload/dormiostay/home-hero/a.jpg",
            "image",
        ),
        (
            "https://res.cloudinary.com/dormiostay-test/image/upload/dormiostay/properties/123/a.jpg",
            "image",
        ),
        (
            "https://res.cloudinary.com/dormiostay-test/image/upload/dormiostay/home-hero/../secret.jpg",
            "image",
        ),
        (
            "https://res.cloudinary.com/dormiostay-test/video/upload/dormiostay/home-hero/clip.mp4",
            "image",
        ),
        (
            "https://res.cloudinary.com/dormiostay-test/image/upload/dormiostay/home-hero/a.jpg",
            "video",
        ),
        (
            "https://res.cloudinary.com/dormiostay-test/video/upload/dormiostay/home-hero/a.mp4?x=1",
            "video",
        ),
    ],
)
def test_validate_hero_media_url_rejects_unsafe_urls(bad_url: str, resource_type: str) -> None:
    with pytest.raises(AppError) as exc:
        validate_hero_media_url(
            bad_url,
            settings=_settings(),
            expected_resource_type=resource_type,
            field_name="media_url",
        )
    assert exc.value.status_code == status.HTTP_422_UNPROCESSABLE_CONTENT


def test_build_hero_delivery_url_is_idempotent() -> None:
    transformed = build_hero_delivery_url(IMG_URL, cloud_name=CLOUD_NAME, resource_type="image")
    assert transformed == IMG_DELIVERY
    assert (
        build_hero_delivery_url(transformed, cloud_name=CLOUD_NAME, resource_type="image")
        == IMG_DELIVERY
    )
    video_transformed = build_hero_delivery_url(
        VIDEO_URL, cloud_name=CLOUD_NAME, resource_type="video"
    )
    assert video_transformed == VIDEO_DELIVERY
    assert (
        build_hero_delivery_url(video_transformed, cloud_name=CLOUD_NAME, resource_type="video")
        == VIDEO_DELIVERY
    )


def test_create_schema_requires_poster_for_video_and_valid_window() -> None:
    with pytest.raises(ValidationError):
        HomeHeroThemeCreateRequest(
            title="Video no poster",
            media_type="video",
            media_url=VIDEO_URL,
        )
    now = datetime(2027, 1, 1, tzinfo=UTC)
    with pytest.raises(ValidationError):
        HomeHeroThemeCreateRequest(
            title="Bad window",
            media_type="image",
            media_url=IMG_URL,
            starts_at=now,
            ends_at=now - timedelta(hours=1),
        )
    with pytest.raises(ValidationError):
        HomeHeroThemeCreateRequest(
            title="Bad opacity",
            media_type="image",
            media_url=IMG_URL,
            overlay_opacity=0.9,
        )


def test_compute_theme_status() -> None:
    now = datetime(2027, 1, 1, 12, 0, tzinfo=UTC)
    assert home_hero_service.compute_theme_status(_make_theme(is_active=False), now) == "inactive"
    assert (
        home_hero_service.compute_theme_status(_make_theme(starts_at=now + timedelta(hours=1)), now)
        == "scheduled"
    )
    assert (
        home_hero_service.compute_theme_status(_make_theme(ends_at=now - timedelta(minutes=1)), now)
        == "expired"
    )
    assert (
        home_hero_service.compute_theme_status(
            _make_theme(starts_at=now - timedelta(hours=1), ends_at=now + timedelta(hours=1)),
            now,
        )
        == "active_now"
    )


def test_public_endpoint_validates_platform_and_returns_null_fallback(
    fake_redis: FakeRedis,
) -> None:
    settings = _settings()
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    async def fake_public_session() -> AsyncIterator[Any]:
        yield AsyncMock()

    app.dependency_overrides[get_public_search_session] = fake_public_session

    with patch.object(
        home_hero_repo,
        "get_active_theme_for_platform",
        new=AsyncMock(return_value=None),
    ) as mock_repo:
        with TestClient(app) as client:
            bad = client.get("/api/v1/public/home-hero?platform=desktop")
            assert bad.status_code == 422
            missing = client.get("/api/v1/public/home-hero")
            assert missing.status_code == 422
            empty = client.get("/api/v1/public/home-hero?platform=web")
            assert empty.status_code == 200
            assert empty.json() == {"theme": None}
            # Second call hits Redis cache instead of querying the repository again.
            cached = client.get("/api/v1/public/home-hero?platform=web")
            assert cached.status_code == 200
            assert cached.json() == {"theme": None}
    assert mock_repo.await_count == 1
    assert fake_redis.ttls["dormiostay:home_hero:web"] == 600


def test_public_endpoint_resolves_mobile_overrides_and_fails_open_on_redis_error() -> None:
    theme = _make_theme(
        media_type="video",
        media_url=VIDEO_DELIVERY,
        poster_url=POSTER_URL,
        mobile_media_url=MOBILE_VIDEO_URL,
        mobile_poster_url=None,
    )
    settings = _settings()
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    async def fake_public_session() -> AsyncIterator[Any]:
        yield AsyncMock()

    app.dependency_overrides[get_public_search_session] = fake_public_session

    broken_redis = AsyncMock()
    broken_redis.get.side_effect = RuntimeError("redis down")
    broken_redis.set.side_effect = RuntimeError("redis down")
    set_redis_client_override(broken_redis)
    try:
        with patch.object(
            home_hero_repo,
            "get_active_theme_for_platform",
            new=AsyncMock(return_value=theme),
        ):
            with TestClient(app) as client:
                web_res = client.get("/api/v1/public/home-hero?platform=web")
                mobile_res = client.get("/api/v1/public/home-hero?platform=mobile")
        assert web_res.status_code == 200
        assert web_res.json()["theme"]["effective_media_url"] == VIDEO_DELIVERY
        assert web_res.json()["theme"]["effective_poster_url"] == POSTER_URL

        assert mobile_res.status_code == 200
        assert mobile_res.json()["theme"]["effective_media_url"] == MOBILE_VIDEO_URL
        # Falls back to default poster_url when mobile_poster_url is null.
        assert mobile_res.json()["theme"]["effective_poster_url"] == POSTER_URL
    finally:
        set_redis_client_override(None)


def test_admin_endpoints_reject_guest_without_auth() -> None:
    settings = _settings()
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings
    with TestClient(app) as client:
        assert client.get("/api/v1/admin/home-hero-themes").status_code in {401, 403}
        assert client.post(
            "/api/v1/admin/home-hero-themes/upload-params", json={"media_type": "image"}
        ).status_code in {401, 403}


def test_admin_rbac_rejects_tenant_owner_and_native_admin() -> None:
    settings = _settings()
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    def make_fake_auth(role: str, transport: str, mfa: bool) -> Any:
        async def _dep() -> tuple[Any, Any]:
            user = SimpleNamespace(id=uuid4(), role=role, status="active")
            sess = SimpleNamespace(mfa_verified_at=datetime.now(UTC) if mfa else None)
            return sess, user

        return _dep

    from app.api.deps import get_current_session_and_user
    from app.db.session import get_session_factory

    @asynccontextmanager
    async def noop_tx(*_a: Any, **_kw: Any) -> AsyncIterator[Any]:
        yield AsyncMock()

    app.dependency_overrides[verify_csrf] = lambda: None
    app.dependency_overrides[get_session_factory] = lambda: MagicMock()

    for role, transport, mfa in [
        ("tenant", "web", False),
        ("owner", "web", False),
        ("admin", "web", False),
        ("admin", "native", True),
    ]:
        app.dependency_overrides[get_current_session_and_user] = make_fake_auth(
            role, transport, mfa
        )
        with TestClient(app) as client:
            with patch(
                "app.core.permissions.verified_transaction",
                side_effect=noop_tx,
            ):
                resp = client.get("/api/v1/admin/home-hero-themes")
        assert resp.status_code == 403


def test_admin_crud_invalidates_both_cache_keys_and_soft_deletes(
    fake_redis: FakeRedis,
) -> None:
    admin_id = uuid4()
    admin_user = SimpleNamespace(id=admin_id, role="admin", status="active")
    settings = _settings()
    app = create_app(settings)
    app.dependency_overrides[get_settings] = lambda: settings

    async def fake_session() -> AsyncIterator[Any]:
        yield AsyncMock()

    app.dependency_overrides[require_admin] = lambda: admin_user
    app.dependency_overrides[verify_csrf] = lambda: None
    app.dependency_overrides[get_session] = fake_session

    fake_redis.store["dormiostay:home_hero:web"] = json.dumps({"theme": None})
    fake_redis.store["dormiostay:home_hero:mobile"] = json.dumps({"theme": None})

    created = _make_theme(
        media_url=IMG_DELIVERY,
        mobile_media_url=MOBILE_IMG_URL,
        created_by=admin_id,
        updated_by=admin_id,
    )
    updated = _make_theme(
        id=created.id,
        media_url=IMG_DELIVERY,
        is_active=False,
        greeting_prefix=None,
        created_by=admin_id,
        updated_by=admin_id,
    )
    deleted = _make_theme(
        id=created.id,
        media_url=IMG_DELIVERY,
        deleted_at=datetime.now(UTC),
        updated_by=admin_id,
    )

    with (
        patch.object(
            home_hero_repo,
            "create_theme",
            new=AsyncMock(return_value=created),
        ),
        patch.object(
            home_hero_repo,
            "get_theme_by_id",
            new=AsyncMock(return_value=created),
        ),
        patch.object(
            home_hero_repo,
            "update_theme",
            new=AsyncMock(return_value=updated),
        ),
        patch.object(
            home_hero_repo,
            "soft_delete_theme",
            new=AsyncMock(return_value=deleted),
        ),
        patch.object(
            home_hero_repo,
            "list_themes",
            new=AsyncMock(return_value=[updated]),
        ),
    ):
        with TestClient(app) as client:
            res_create = client.post(
                "/api/v1/admin/home-hero-themes",
                json={
                    "title": "New Year 2027",
                    "media_type": "image",
                    "media_url": IMG_URL,
                    "mobile_media_url": MOBILE_IMG_URL,
                    "greeting_prefix": "Happy New Year",
                    "badge_text": "2027",
                },
            )
            assert res_create.status_code == 201
            assert res_create.json()["media_url"] == IMG_DELIVERY
            assert res_create.json()["status"] == "active_now"
            assert fake_redis.deleted[-1] == (
                "dormiostay:home_hero:web",
                "dormiostay:home_hero:mobile",
            )

            res_list = client.get("/api/v1/admin/home-hero-themes")
            assert res_list.status_code == 200
            assert res_list.json()["items"][0]["status"] == "inactive"

            res_patch = client.patch(
                f"/api/v1/admin/home-hero-themes/{created.id}",
                json={"is_active": False, "greeting_prefix": None},
            )
            assert res_patch.status_code == 200
            assert res_patch.json()["is_active"] is False
            assert res_patch.json()["greeting_prefix"] is None

            res_delete = client.delete(f"/api/v1/admin/home-hero-themes/{created.id}")
            assert res_delete.status_code == 200
            assert res_delete.json()["id"] == str(created.id)
            assert res_delete.json()["deleted_at"] is not None

            res_upload = client.post(
                "/api/v1/admin/home-hero-themes/upload-params",
                json={"media_type": "video"},
            )
            assert res_upload.status_code == 200
            assert res_upload.json()["resource_type"] == "video"
            assert res_upload.json()["max_file_size"] == MAX_HERO_VIDEO_BYTES
            assert res_upload.json()["delivery_transform"] == HERO_VIDEO_DELIVERY_TRANSFORM

    assert len(fake_redis.deleted) == 3


@pytest.mark.anyio
async def test_patch_rejects_removing_poster_from_video(fake_redis: FakeRedis) -> None:
    video_theme = _make_theme(
        media_type="video",
        media_url=VIDEO_DELIVERY,
        poster_url=POSTER_URL,
    )
    from app.schemas.home_hero import HomeHeroThemeUpdateRequest

    with patch.object(
        home_hero_repo,
        "get_theme_by_id",
        new=AsyncMock(return_value=video_theme),
    ):
        with pytest.raises(AppError) as exc:
            await home_hero_service.update_admin_theme(
                AsyncMock(),
                theme_id=video_theme.id,
                admin_id=uuid4(),
                payload=HomeHeroThemeUpdateRequest(poster_url=None),
                settings=_settings(),
            )
    assert exc.value.code == "POSTER_URL_REQUIRED"
    assert fake_redis.deleted == []


@pytest.mark.anyio
async def test_create_theme_inserts_only_granted_columns() -> None:
    """Regression: ORM session.add() bound deleted_at=NULL, hitting INSERT column grant denial."""
    from sqlalchemy.dialects import postgresql

    from app.db.grant_allowlist import GRANT_DELTAS

    delta = next(d for d in GRANT_DELTAS if d.delta_id == "home_hero_themes")
    insert_grant = next(
        g for g in delta.grants if g.name == "home_hero_themes" and "INSERT" in g.privileges
    )
    granted_columns = set(insert_grant.columns)

    captured_sql: list[str] = []
    returned = _make_theme(
        media_type="video",
        media_url=VIDEO_DELIVERY,
        poster_url=POSTER_URL,
    )

    class _FakeScalars:
        def one(self) -> Any:
            return returned

    class _FakeSession:
        async def scalars(self, stmt: Any) -> _FakeScalars:
            pg_dialect: Any = postgresql.dialect
            compiled = stmt.compile(dialect=pg_dialect())
            captured_sql.append(str(compiled))
            return _FakeScalars()

    admin_id = uuid4()
    values = {
        "title": "New Year 2027",
        "media_type": "video",
        "media_url": VIDEO_DELIVERY,
        "poster_url": POSTER_URL,
        "mobile_media_url": None,
        "mobile_poster_url": None,
        "greeting_prefix": "Happy New Year",
        "badge_text": "2027",
        "overlay_opacity": Decimal("0.42"),
        "target_platform": "all",
        "starts_at": None,
        "ends_at": None,
        "priority": 0,
        "is_active": True,
        "created_by": admin_id,
        "updated_by": admin_id,
    }
    row = await home_hero_repo.create_theme(_FakeSession(), values)  # type: ignore[arg-type]
    assert row is returned
    assert len(captured_sql) == 1
    sql = captured_sql[0]
    assert "INSERT INTO home_hero_themes (" in sql
    cols_part = sql.split("INSERT INTO home_hero_themes (", 1)[1].split(")", 1)[0]
    inserted_cols = {c.strip() for c in cols_part.split(",")}
    assert inserted_cols <= granted_columns, (
        f"Un-granted INSERT columns: {sorted(inserted_cols - granted_columns)}"
    )
    assert "deleted_at" not in inserted_cols
    assert "created_at" not in inserted_cols
    assert "updated_at" not in inserted_cols
    assert "RETURNING" in sql
