"""Unit tests for visit-gated reviews, phone-number blocking, owner replies, and moderation."""

from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import pytest
from pydantic import ValidationError

from app.core.config import Settings
from app.core.errors import AppError
from app.db.models import PropertyReview, User
from app.db.repositories import host_application_repo, report_repo, review_repo
from app.schemas.report import ReportCreateRequest
from app.schemas.review import (
    AdminReviewStatusRequest,
    OwnerReplyRequest,
    ReviewCreateRequest,
    ReviewUpdateRequest,
    contains_phone_number,
)
from app.services import review_service
from scripts.check_t06_pg_junit import validate_reviews_pg_junit


def _settings() -> Settings:
    return Settings.model_validate(
        {
            "app_env": "development",
            "database_url": "postgresql+asyncpg://dormiostay_app:x@127.0.0.1:5432/test",
            "redis_url": "redis://127.0.0.1:6379/0",
            "auth_endpoints_enabled": True,
            "csrf_protection_enabled": True,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
            "frontend_origin": "http://127.0.0.1:5173",
        }
    )


def _user(*, role: str = "tenant", verified: bool = True) -> User:
    return User(
        id=uuid4(),
        role=role,
        status="active",
        email=f"{role}@example.test",
        email_verified_at=datetime.now(UTC) if verified else None,
    )


def _review_row(
    *,
    property_id: UUID,
    tenant_id: UUID,
    rating: int = 5,
    status: str = "published",
    deleted_at: datetime | None = None,
) -> PropertyReview:
    now = datetime.now(UTC)
    return PropertyReview(
        id=uuid4(),
        property_id=property_id,
        tenant_id=tenant_id,
        visit_request_id=uuid4(),
        rating=rating,
        cleanliness_rating=4,
        food_rating=None,
        wifi_power_rating=5,
        safety_rating=5,
        comment="Clean rooms and calm study atmosphere.",
        owner_reply=None,
        owner_replied_at=None,
        status=status,
        deleted_at=deleted_at,
        created_at=now,
        updated_at=now,
    )


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Great stay near SMIT!", False),
        ("Rent is 7500 per month with meals.", False),
        ("Room 101 on 2nd floor, 2026.", False),
        ("Call me on 9876543210 anytime", True),
        ("WhatsApp +91 98765 43210 for details", True),
        ("Phone: 98765-43210", True),
        ("Reach 03592-231456", True),
        ("Contact (987) 654 3210", True),
        ("12000.00", False),
        ("2025-2026", False),
        ("2025–2026", False),
        ("२०२५–२०२६", False),
        ("Room 204", False),
        ("₹8500", False),
        ("2.5 km", False),
        ("98765–43210", True),
        ("98765—43210", True),
        ("98765\u201143210", True),
        ("98765−43210", True),
        ("98765\u034f43210", True),
        ("98765\ufe0f43210", True),
        ("98765\u20dd43210", True),
        ("98765\u200d\u202e43210", True),
        ("98765\u200943210", True),
        ("98765.43210", True),
        ("98765/43210", True),
        ("98765_43210", True),
        ("98765\u200b43210", True),
        ("९८७६५४३२१०", True),
        ("Seven digits 1234567", True),
    ],
)
def test_phone_number_guard(text: str, expected: bool) -> None:
    assert contains_phone_number(text) is expected


@pytest.mark.parametrize("action", ["hide", "restore"])
@pytest.mark.parametrize("field", ["internal_note", "user_facing_reason"])
def test_moderation_rejects_full_aadhaar(action: str, field: str) -> None:
    payload = {
        "action": action,
        "internal_note": "Checked review",
        "user_facing_reason": "Spam links",
    }
    payload[field] = "Reference 1234 5678 9012"
    with pytest.raises(ValidationError, match="Aadhaar") as error:
        AdminReviewStatusRequest.model_validate(payload)
    assert error.value.errors()[0]["loc"] == (field,)


def test_review_schema_validation() -> None:
    valid = ReviewCreateRequest(
        visit_request_id=uuid4(), rating=5, cleanliness_rating=4, comment="  Nice room  "
    )
    assert valid.comment == "Nice room"

    blank = ReviewCreateRequest(visit_request_id=uuid4(), rating=4, comment="   ")
    assert blank.comment is None

    with pytest.raises(ValidationError):
        ReviewCreateRequest(visit_request_id=uuid4(), rating=0)
    with pytest.raises(ValidationError):
        ReviewCreateRequest(visit_request_id=uuid4(), rating=6)
    with pytest.raises(ValidationError):
        ReviewCreateRequest(visit_request_id=uuid4(), rating=5, safety_rating=6)
    with pytest.raises(ValidationError):
        ReviewCreateRequest(visit_request_id=uuid4(), rating=5, comment="x" * 501)
    with pytest.raises(ValidationError):
        ReviewCreateRequest(visit_request_id=uuid4(), rating=5, comment="Call +91 98765 43210")
    with pytest.raises(ValidationError):
        OwnerReplyRequest(reply="   ")
    with pytest.raises(ValidationError):
        OwnerReplyRequest(reply="Ping me at 9876543210")


def test_report_create_request_accepts_review_target() -> None:
    rid = uuid4()
    req = ReportCreateRequest(
        target_type="review",
        review_id=rid,
        reason="inappropriate_content",
        details="This review contains abusive language.",
    )
    assert req.review_id == rid
    assert req.property_id is None
    assert req.visit_id is None

    with pytest.raises(ValidationError):
        ReportCreateRequest(
            target_type="review",
            property_id=rid,
            reason="inappropriate_content",
            details="Wrong reference field used here.",
        )
    with pytest.raises(ValidationError):
        ReportCreateRequest(
            target_type="review",
            review_id=rid,
            reason="wrong_price_or_availability",
            details="Invalid reason for review target.",
        )


def test_format_reviewer_identity_privacy() -> None:
    assert review_service.format_reviewer_identity("Aarav Sharma") == ("Aarav S.", "AS")
    assert review_service.format_reviewer_identity("Tenzing") == ("Tenzing", "T")
    assert review_service.format_reviewer_identity("  Maya Devi Rai ") == ("Maya R.", "MR")
    assert review_service.format_reviewer_identity(None) == ("Student", "S")
    assert review_service.format_reviewer_identity("   ") == ("Student", "S")


@pytest.mark.anyio
async def test_create_review_eligibility_gates(monkeypatch: pytest.MonkeyPatch) -> None:
    prop_id = uuid4()
    owner = _user(role="owner")
    tenant = _user(role="tenant", verified=True)
    unverified = _user(role="tenant", verified=False)
    session = MagicMock()
    payload = ReviewCreateRequest(visit_request_id=uuid4(), rating=5, comment="Really good stay")

    # Unverified email rejected
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=unverified,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "EMAIL_NOT_VERIFIED"

    # Owner / non-tenant rejected
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=owner,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "FORBIDDEN_ROLE"

    # Self-review rejected
    monkeypatch.setattr(
        review_repo,
        "resolve_public_property",
        AsyncMock(return_value=(prop_id, tenant.id, "hill-pg")),
    )
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=tenant,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "SELF_REVIEW_FORBIDDEN"

    # No tenant-confirmed completion (covers none / pending / rejected)
    monkeypatch.setattr(
        review_repo,
        "resolve_public_property",
        AsyncMock(return_value=(prop_id, owner.id, "hill-pg")),
    )
    monkeypatch.setattr(
        review_repo,
        "find_qualifying_visit_id",
        AsyncMock(return_value=None),
    )
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=tenant,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "VISIT_REQUIRED"

    # Duplicate active review -> 409
    monkeypatch.setattr(
        review_repo,
        "find_qualifying_visit_id",
        AsyncMock(return_value=uuid4()),
    )
    monkeypatch.setattr(
        review_repo,
        "get_review_for_visit",
        AsyncMock(return_value=_review_row(property_id=prop_id, tenant_id=tenant.id)),
    )
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=tenant,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "REVIEW_ALREADY_EXISTS"
    assert exc.value.status_code == 409

    # Hidden review cannot be bypassed by re-creating
    monkeypatch.setattr(
        review_repo,
        "get_review_for_visit",
        AsyncMock(
            return_value=_review_row(property_id=prop_id, tenant_id=tenant.id, status="hidden")
        ),
    )
    with pytest.raises(AppError) as exc:
        await review_service.create_review(
            session,
            property_id_or_slug="hill-pg",
            tenant=tenant,
            payload=payload,
            settings=_settings(),
        )
    assert exc.value.code == "REVIEW_HIDDEN"


@pytest.mark.anyio
async def test_create_review_success_and_summary_math(monkeypatch: pytest.MonkeyPatch) -> None:
    prop_id = uuid4()
    owner_id = uuid4()
    tenant = _user(role="tenant", verified=True)
    session = MagicMock()
    created = _review_row(property_id=prop_id, tenant_id=tenant.id, rating=5)

    monkeypatch.setattr(
        review_repo,
        "resolve_public_property",
        AsyncMock(return_value=(prop_id, owner_id, "hill-pg")),
    )
    monkeypatch.setattr(review_repo, "find_qualifying_visit_id", AsyncMock(return_value=uuid4()))
    monkeypatch.setattr(review_repo, "get_review_for_visit", AsyncMock(return_value=None))
    monkeypatch.setattr(review_repo, "insert_review", AsyncMock(return_value=created))
    monkeypatch.setattr(
        review_repo,
        "fetch_author_names",
        AsyncMock(return_value={created.id: "Priya Chettri"}),
    )
    monkeypatch.setattr(review_service, "enforce_scoped_rate_limit", AsyncMock())

    item = await review_service.create_review(
        session,
        property_id_or_slug="hill-pg",
        tenant=tenant,
        payload=ReviewCreateRequest(
            visit_request_id=uuid4(), rating=5, cleanliness_rating=4, comment="Warm rooms"
        ),
        settings=_settings(),
    )
    assert item.reviewer_display_name == "Priya C."
    assert item.reviewer_initials == "PC"
    assert item.verified_visit is True
    assert item.is_mine is True

    # Zero-review summary returns null average and null sub-ratings
    zero = review_service._to_summary(
        {
            "review_count": 0,
            "rating_avg": None,
            "stars_5": 0,
            "stars_4": 0,
            "stars_3": 0,
            "stars_2": 0,
            "stars_1": 0,
            "cleanliness_avg": None,
            "food_avg": None,
            "wifi_power_avg": None,
            "safety_avg": None,
        }
    )
    assert zero.review_count == 0
    assert zero.rating_avg is None
    assert zero.sub_rating_avgs.cleanliness is None


@pytest.mark.anyio
async def test_owner_reply_permissions_and_admin_hide(monkeypatch: pytest.MonkeyPatch) -> None:
    prop_id = uuid4()
    owner = _user(role="owner")
    other_owner = _user(role="owner")
    admin = _user(role="admin")
    tenant = _user(role="tenant")
    session = AsyncMock()
    rev = _review_row(property_id=prop_id, tenant_id=tenant.id, rating=4)
    prop = SimpleNamespace(id=prop_id, owner_id=owner.id, name="Hill PG", slug="hill-pg")

    # Wrong owner rejected
    monkeypatch.setattr(
        review_repo,
        "get_review_with_property",
        AsyncMock(return_value=(rev, prop)),
    )
    with pytest.raises(AppError) as exc:
        await review_service.upsert_owner_reply(
            session,
            review_id=rev.id,
            owner=other_owner,
            payload=OwnerReplyRequest(reply="Thanks!"),
            settings=_settings(),
        )
    assert exc.value.code == "FORBIDDEN_OWNER"

    # Right owner succeeds
    monkeypatch.setattr(review_service, "enforce_scoped_rate_limit", AsyncMock())
    monkeypatch.setattr(
        review_repo,
        "fetch_author_names",
        AsyncMock(return_value={rev.id: "Aarav Sharma"}),
    )
    replied = await review_service.upsert_owner_reply(
        session,
        review_id=rev.id,
        owner=owner,
        payload=OwnerReplyRequest(reply="Thank you for visiting!"),
        settings=_settings(),
    )
    assert replied.owner_reply == "Thank you for visiting!"
    assert replied.owner_replied_at is not None

    # Owner delete reply clears both fields
    await review_service.delete_owner_reply(session, review_id=rev.id, owner=owner)
    assert rev.owner_reply is None
    assert rev.owner_replied_at is None

    # Tenant cannot edit another tenant's review
    monkeypatch.setattr(review_repo, "get_review_for_update", AsyncMock(return_value=rev))
    with pytest.raises(AppError) as exc:
        await review_service.update_review(
            session,
            review_id=rev.id,
            tenant=_user(role="tenant"),
            payload=ReviewUpdateRequest(rating=1),
            settings=_settings(),
        )
    assert exc.value.code == "REVIEW_NOT_FOUND"

    # Admin hide updates status, logs moderation action and audit
    mod_mock = AsyncMock()
    audit_mock = AsyncMock()
    monkeypatch.setattr(report_repo, "insert_moderation_action", mod_mock)
    monkeypatch.setattr(host_application_repo, "insert_audit_as_system", audit_mock)
    hidden = await review_service.moderate_review_status(
        session,
        admin_user=admin,
        review_id=rev.id,
        payload=AdminReviewStatusRequest(
            action="hide",
            internal_note="Contains abusive wording.",
            user_facing_reason="Violates our community guidelines.",
        ),
    )
    assert hidden.status == "hidden"
    mod_mock.assert_awaited_once()
    audit_mock.assert_awaited_once()


@pytest.mark.parametrize(
    "name",
    [
        "student@example.test",
        "9876543210",
        "A९८७६५४३२१०",
        "A98765\u200b43210",
        "a\u200b@example.test",
    ],
)
def test_contact_name(name: str) -> None:
    assert review_service.format_reviewer_identity(name) == ("Student", "S")


@pytest.mark.anyio
async def test_verified_edits_and_deleted_moderation(monkeypatch: pytest.MonkeyPatch) -> None:
    session = AsyncMock()
    tenant = _user(verified=False)
    review = _review_row(property_id=uuid4(), tenant_id=tenant.id, deleted_at=datetime.now(UTC))
    monkeypatch.setattr(review_repo, "get_review_for_update", AsyncMock(return_value=review))
    with pytest.raises(AppError) as edit:
        await review_service.update_review(
            session,
            review_id=review.id,
            tenant=tenant,
            payload=ReviewUpdateRequest(rating=4),
            settings=_settings(),
        )
    assert edit.value.code == "EMAIL_NOT_VERIFIED"
    with pytest.raises(AppError) as reply:
        await review_service.upsert_owner_reply(
            session,
            review_id=review.id,
            owner=_user(role="owner", verified=False),
            payload=OwnerReplyRequest(reply="Thanks"),
            settings=_settings(),
        )
    assert reply.value.code == "EMAIL_NOT_VERIFIED"
    with pytest.raises(AppError) as deleted:
        await review_service.moderate_review_status(
            session,
            review_id=review.id,
            admin_user=_user(role="admin"),
            payload=AdminReviewStatusRequest(
                action="hide", internal_note="Internal", user_facing_reason="Reason"
            ),
        )
    assert deleted.value.code == "REVIEW_DELETED"


def test_reviews_junit_rejects_invalid_evidence(tmp_path: Path) -> None:
    name = "dormiostay_t03_test_ci"
    config = {
        "T06_POSTGRES_TEST": "1",
        "TEST_DATABASE_NAME": name,
        "DATABASE_URL_DIRECT": f"postgresql://neondb_owner@localhost/{name}",
        "TEST_DATABASE_URL": f"postgresql://dormiostay_app@localhost/{name}",
    }
    case = (
        '<testcase classname="tests.integration.test_property_reviews_postgres" '
        'name="test_property_reviews_rls_grants_and_lifecycle[asyncio]" />'
    )
    path = tmp_path / "reviews.xml"

    def evidence(body: str, count: int = 1) -> None:
        path.write_text(
            f'<testsuite tests="{count}" failures="0" skipped="0" errors="0">{body}</testsuite>',
            encoding="utf-8",
        )

    evidence(case)
    assert validate_reviews_pg_junit(path, env=config)[0] == 1
    for key in config:
        with pytest.raises(ValueError):
            validate_reviews_pg_junit(path, env={**config, key: ""})
    for body, count in [
        (case * 2, 2),
        ("", 0),
        (case.replace("asyncio", "unknown"), 1),
        (case + "<skipped/>", 1),
        (case + "<failure/>", 1),
        (case + "<error/>", 1),
    ]:
        evidence(body, count)
        with pytest.raises(ValueError):
            validate_reviews_pg_junit(path, env=config)
