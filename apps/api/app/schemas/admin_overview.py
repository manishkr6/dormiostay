"""Pydantic schemas for the T-33 Admin overview and the read-only audit log viewer."""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

# A system entry has no actor account, for example a master-data seed.
AuditActorRole = Literal["tenant", "owner", "admin", "system"]
AuditTargetType = Literal[
    "amenity",
    "host_application",
    "institution",
    "location",
    "property",
    "property_category",
    "report",
    "review",
    "room_configuration",
    "user",
    "verification_document",
]
# Every action that application code writes. A new audit writer adds its action here, so that
# Admins can filter by it; the viewer lists entries with an unknown action either way.
AuditAction = Literal[
    "admin.verification_document.link_issued",
    "admin_bootstrap_created",
    "admin_mfa_enabled",
    "admin_mfa_rotated",
    "admin_mfa_setup_initiated",
    "admin_mfa_verified",
    "admin_recovery_code_used",
    "admin_recovery_codes_regenerated",
    "amenity.create",
    "amenity.deactivate",
    "amenity.reactivate",
    "amenity.seed",
    "amenity.update",
    "host_application.approve",
    "host_application.draft_saved",
    "host_application.needs_info",
    "host_application.reject",
    "host_application.submitted",
    "institution.create",
    "institution.deactivate",
    "institution.reactivate",
    "institution.seed",
    "institution.update",
    "location.create",
    "location.deactivate",
    "location.reactivate",
    "location.seed",
    "location.update",
    "owner.reactivated",
    "owner.suspended",
    "property.approve",
    "property.reject",
    "property.request_changes",
    "property.restore",
    "property.submitted",
    "property.suspend",
    "property.verification_award",
    "property.verification_remove",
    "property_category.create",
    "property_category.deactivate",
    "property_category.reactivate",
    "property_category.seed",
    "property_category.update",
    "report.action_required",
    "report.dismissed",
    "report.investigating",
    "report.resolved",
    "review.hide",
    "review.restore",
    "room.availability_updated",
    "tenant.reactivated",
    "tenant.suspended",
    "verification_document.confirmed",
]

_ISO_DAY = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")


def _iso_day_only(value: object) -> object:
    """Pydantic also reads numbers as Unix timestamps; accept only a calendar day."""
    if isinstance(value, str) and not _ISO_DAY.fullmatch(value):
        raise ValueError("Use a date in the form YYYY-MM-DD.")
    return value


# The bounds keep the later conversion to an instant inside the supported range.
AuditDay = Annotated[
    date, BeforeValidator(_iso_day_only), Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))
]


AUDIT_MAX_LIMIT = 50
AUDIT_MAX_OFFSET = 10_000
# One entry more than the last reachable page can show, so the final page still knows that older
# entries exist. A higher count would only cost time.
AUDIT_TOTAL_CAP = AUDIT_MAX_OFFSET + AUDIT_MAX_LIMIT + 1


# `24h` is the last 24 hours. `7d` and `30d` are today and the 6 or 29 days before it, in IST.
AuditWindow = Literal["24h", "7d", "30d"]
AUDIT_SUMMARY_MAX_DAYS = 366


class AuditFilters(BaseModel):
    """What both audit routes filter by. Unknown parameters, such as an email, are rejected."""

    model_config = ConfigDict(extra="forbid")

    actor_role: AuditActorRole | None = None
    actor_id: UUID | None = None
    action: AuditAction | None = None
    target_type: AuditTargetType | None = None
    target_id: UUID | None = None
    date_from: AuditDay | None = Field(default=None, description="First day, in IST.")
    date_to: AuditDay | None = Field(default=None, description="Last day, inclusive, in IST.")
    window: AuditWindow | None = Field(
        default=None, description="A period that ends now. Not together with a date."
    )

    @field_validator("date_to")
    @classmethod
    def not_before_date_from(cls, value: date | None, info: ValidationInfo) -> date | None:
        start = info.data.get("date_from")
        if value is not None and start is not None and value < start:
            raise ValueError("date_to cannot be before date_from.")
        return value

    @field_validator("window")
    @classmethod
    def not_with_dates(cls, value: AuditWindow | None, info: ValidationInfo) -> AuditWindow | None:
        if value is not None and (info.data.get("date_from") or info.data.get("date_to")):
            raise ValueError("Use either window or dates.")
        return value


class AuditLogQuery(AuditFilters):
    """Filters and page for `GET /admin/audit`."""

    limit: int = Field(default=25, ge=1, le=AUDIT_MAX_LIMIT)
    offset: int = Field(default=0, ge=0, le=AUDIT_MAX_OFFSET)


class AuditSummaryQuery(AuditFilters):
    """Filters for `GET /admin/audit/summary`. Without a window or dates it covers `7d`."""

    @model_validator(mode="after")
    def a_bounded_range(self) -> AuditSummaryQuery:
        if (self.date_from is None) != (self.date_to is None):
            raise ValueError("Send both date_from and date_to.")
        if self.date_from and self.date_to:
            days = (self.date_to - self.date_from).days + 1
            if days > AUDIT_SUMMARY_MAX_DAYS:
                raise ValueError(f"Choose at most {AUDIT_SUMMARY_MAX_DAYS} days.")
        return self


class AuditActor(BaseModel):
    id: UUID
    role: str
    display_name: str


class AuditLogEntry(BaseModel):
    """One redacted entry, as the dashboard shows it. It never carries an IP or email address."""

    id: UUID
    created_at: datetime
    actor: AuditActor | None
    action: str
    target_type: str
    target_id: UUID | None
    reason: str | None
    before: dict[str, Any] | None
    after: dict[str, Any] | None


class AuditAccount(AuditActor):
    """An account named by an entry. It is read live and is never stored in `audit_logs`."""

    email: str | None
    avatar_url: str | None


class AuditActorDetail(AuditAccount):
    phone: str | None


class AuditLogDetailEntry(AuditLogEntry):
    """One entry of the audit log page: the redacted entry, and who acted on which account."""

    actor: AuditActorDetail | None
    # Set only when `target_type` is `user` and the account exists.
    target_user: AuditAccount | None


class AuditLogListResponse(BaseModel):
    items: list[AuditLogDetailEntry]
    # Counting stops at AUDIT_TOTAL_CAP. When `total_capped` is true, read `total` as "at least".
    total: int
    total_capped: bool
    limit: int
    offset: int


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AuditCategoryCounts(_Strict):
    """Every event is in exactly one category.

    `system` is automated entries and seeds, `security` is Admin sign-in and document access, and
    `moderation` is everything else: hosts, listings, reports, accounts and the catalogue.
    """

    security: int
    moderation: int
    system: int


class AuditRoleCounts(_Strict):
    admin: int
    system: int
    owner: int
    tenant: int


class AuditBucket(AuditCategoryCounts):
    # The start of an hour or of a day in IST.
    start: datetime
    # Counted in `security` as well.
    recovery_used: int


class AuditSummaryResponse(_Strict):
    """Counts only: no account, ID, reason or snapshot."""

    range_start: datetime
    range_end: datetime
    bucket: Literal["hour", "day"]
    total: int
    # The same length of time, directly before it (whole days earlier for day ranges).
    previous_total: int
    categories: AuditCategoryCounts
    recovery_used: int
    actors: AuditRoleCounts
    buckets: list[AuditBucket]


class AdminOverviewCounts(BaseModel):
    pending_hosts: int
    pending_listings: int
    open_reports: int
    visits_this_week: int
    live_listings: int
    failed_emails: int


class AdminOverviewResponse(BaseModel):
    # Which deployment this is, so that an Admin can tell staging from production.
    environment: Literal["development", "staging", "production"]
    counts: AdminOverviewCounts
    # Monday and Sunday, in IST, of the week counted by `visits_this_week`.
    week_start: date
    week_end: date
    recent_activity: list[AuditLogEntry]
