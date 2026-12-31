"""Pydantic schemas for T-18 Owner property APIs and public-safe projections."""

from __future__ import annotations

import re
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    ValidationInfo,
    field_validator,
    model_validator,
)

from app.schemas.host_application import _reject_full_aadhaar

PropertyStatus = Literal[
    "draft",
    "pending_review",
    "changes_requested",
    "approved",
    "rejected",
    "suspended",
    "archived",
]
PropertyVerificationStatus = Literal["unverified", "verified"]
SharingType = Literal["single", "double", "triple", "four"]
GenderPolicy = Literal["boys", "girls", "coed"]
FoodPolicy = Literal["included", "optional", "not_provided"]
VisitorPolicy = Literal["allowed_daytime", "restricted", "not_allowed"]
SmokingPolicy = Literal["allowed", "designated_area", "not_allowed"]


def _clean_optional_text(value: str | None) -> str | None:
    if value is None:
        return None
    stripped = value.strip()
    return stripped if stripped else None


class PropertySubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PropertyCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str = Field(min_length=3, max_length=160)
    category_id: UUID
    description: str | None = Field(default=None, max_length=4000)

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3 or len(cleaned) > 160:
            raise ValueError("Property name must be between 3 and 160 characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PropertyBasicStepRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, min_length=3, max_length=160)
    category_id: UUID | None = None
    description: str | None = Field(default=None, max_length=4000)

    @field_validator("category_id", "name", mode="before")
    @classmethod
    def require_value_when_supplied(cls, value: object) -> object:
        if value is None:
            raise ValueError("Omit this field to keep its current value.")
        return value

    @field_validator("name")
    @classmethod
    def validate_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = value.strip()
        if len(cleaned) < 3 or len(cleaned) > 160:
            raise ValueError("Property name must be between 3 and 160 characters.")
        return cleaned

    @field_validator("description")
    @classmethod
    def validate_description(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PropertyHouseRulesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    gender_policy: GenderPolicy | None = None
    food_policy: FoodPolicy | None = None
    visitor_policy: VisitorPolicy | None = None
    curfew_time: str | None = Field(default=None, max_length=32)
    smoking_policy: SmokingPolicy | None = None

    @field_validator("curfew_time")
    @classmethod
    def validate_curfew_time(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)


class PropertyLocationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    location_id: UUID
    private_full_address: str = Field(min_length=5, max_length=500)
    public_address_text: str = Field(min_length=3, max_length=300)
    latitude: float = Field(ge=-90.0, le=90.0)
    longitude: float = Field(ge=-180.0, le=180.0)
    public_latitude: float | None = Field(default=None, ge=-90.0, le=90.0)
    public_longitude: float | None = Field(default=None, ge=-180.0, le=180.0)
    show_exact_location: bool = False
    landmark: str | None = Field(default=None, max_length=200)

    @field_validator("private_full_address")
    @classmethod
    def validate_private_address(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 5:
            raise ValueError("Private full address must be at least 5 characters.")
        return cleaned

    @field_validator("public_address_text")
    @classmethod
    def validate_public_address(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("Public address must be at least 3 characters.")
        return cleaned

    @field_validator("landmark")
    @classmethod
    def validate_landmark(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    def has_safe_public_address(self) -> bool:
        private = " ".join(self.private_full_address.casefold().split())
        return all(
            private not in " ".join(value.casefold().split())
            for value in (self.public_address_text, self.landmark or "")
        )

    @model_validator(mode="after")
    def validate_public_coordinates_pair(self) -> PropertyLocationRequest:
        if not self.has_safe_public_address():
            raise ValueError("Public location must omit the private address.")
        if (self.public_latitude is None) != (self.public_longitude is None):
            raise ValueError(
                "public_latitude and public_longitude must both be provided or both omitted."
            )
        return self


class PropertyAmenitiesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amenity_ids: list[UUID] = Field(max_length=50)


class PropertyStepUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    step: Literal["basic", "rules", "location", "amenities"]
    basic: PropertyBasicStepRequest | None = None
    rules: PropertyHouseRulesRequest | None = None
    location: PropertyLocationRequest | None = None
    amenities: PropertyAmenitiesRequest | None = None

    @model_validator(mode="after")
    def validate_step_payload(self) -> PropertyStepUpdateRequest:
        payload_by_step = {
            "basic": self.basic,
            "rules": self.rules,
            "location": self.location,
            "amenities": self.amenities,
        }
        if payload_by_step[self.step] is None:
            raise ValueError(f"Step '{self.step}' requires the '{self.step}' payload object.")
        for key, value in payload_by_step.items():
            if key != self.step and value is not None:
                raise ValueError(f"Unexpected '{key}' payload for step '{self.step}'.")
        return self


class RoomConfigurationCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sharing_type: SharingType
    description: str | None = Field(default=None, max_length=1000)
    monthly_rent: int = Field(gt=0, le=1_000_000)
    security_deposit: int = Field(default=0, ge=0, le=5_000_000)
    additional_charges: str | None = Field(default=None, max_length=500)
    total_beds: int = Field(gt=0, le=500)
    available_beds: int = Field(ge=0, le=500)

    @field_validator("description", "additional_charges")
    @classmethod
    def validate_optional_text(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def validate_beds(self) -> RoomConfigurationCreateRequest:
        if self.available_beds > self.total_beds:
            raise ValueError("available_beds cannot exceed total_beds.")
        return self


class RoomConfigurationUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sharing_type: SharingType | None = None
    description: str | None = Field(default=None, max_length=1000)
    monthly_rent: int | None = Field(default=None, gt=0, le=1_000_000)
    security_deposit: int | None = Field(default=None, ge=0, le=5_000_000)
    additional_charges: str | None = Field(default=None, max_length=500)
    total_beds: int | None = Field(default=None, gt=0, le=500)
    available_beds: int | None = Field(default=None, ge=0, le=500)
    is_active: bool | None = None

    @field_validator(
        "sharing_type",
        "monthly_rent",
        "security_deposit",
        "total_beds",
        "available_beds",
        "is_active",
        mode="before",
    )
    @classmethod
    def require_value_when_supplied(cls, value: object) -> object:
        if value is None:
            raise ValueError("Omit this field to keep its current value.")
        return value

    @field_validator("description", "additional_charges")
    @classmethod
    def validate_optional_text(cls, value: str | None) -> str | None:
        return _clean_optional_text(value)

    @model_validator(mode="after")
    def validate_partial_beds(self) -> RoomConfigurationUpdateRequest:
        if (
            self.total_beds is not None
            and self.available_beds is not None
            and self.available_beds > self.total_beds
        ):
            raise ValueError("available_beds cannot exceed total_beds.")
        return self


class OwnerPropertyLocationResponse(BaseModel):
    id: UUID
    property_id: UUID
    location_id: UUID
    private_full_address: str
    public_address_text: str
    latitude: float
    longitude: float
    public_latitude: float
    public_longitude: float
    show_exact_location: bool
    landmark: str | None
    created_at: datetime
    updated_at: datetime


class RoomConfigurationResponse(BaseModel):
    id: UUID
    property_id: UUID
    sharing_type: SharingType
    description: str | None
    monthly_rent: int
    security_deposit: int
    additional_charges: str | None
    total_beds: int
    available_beds: int
    is_active: bool
    created_at: datetime
    updated_at: datetime


class PropertyImageResponse(BaseModel):
    id: UUID
    property_id: UUID
    cloudinary_public_id: str
    url: str
    alt_text: str
    sort_order: int
    is_cover: bool
    is_active: bool


class OwnerPropertyDetailResponse(BaseModel):
    id: UUID
    owner_id: UUID
    name: str
    slug: str
    category_id: UUID
    description: str | None
    gender_policy: GenderPolicy | None
    food_policy: FoodPolicy | None
    visitor_policy: VisitorPolicy | None
    curfew_time: str | None
    smoking_policy: SmokingPolicy | None
    status: PropertyStatus
    verification_status: PropertyVerificationStatus
    review_version: int = 1
    submitted_at: datetime | None = None
    reviewed_at: datetime | None = None
    review_notes: str | None = None
    rejection_reason: str | None = None
    suspension_reason: str | None = None
    published_at: datetime | None
    last_availability_update_at: datetime | None
    view_count: int
    created_at: datetime
    updated_at: datetime
    location: OwnerPropertyLocationResponse | None
    rooms: list[RoomConfigurationResponse]
    images: list[PropertyImageResponse]
    amenity_ids: list[UUID]


class PublicPropertyLocationResponse(BaseModel):
    """Public-safe location projection: never includes private_full_address or exact coords.

    T-27 additive fields: `location_name` (the catalog locality name) and `is_exact_location`
    (`True` only when the Owner permitted the exact point; `False` when the public point is an
    approximation of a hidden exact location).
    """

    location_id: UUID
    public_address_text: str
    public_latitude: float
    public_longitude: float
    landmark: str | None
    location_name: str | None = None
    is_exact_location: bool | None = None


class PublicPropertyAmenityResponse(BaseModel):
    """Public amenity attached to a listing (T-27): catalog name and icon key only."""

    id: UUID
    name: str
    icon: str | None


class PublicPropertyDetailResponse(BaseModel):
    """Public-safe property projection excluding owner PII, private address, and exact coords.

    T-27 additive fields (older consumers may ignore them):
    - `category_name`, `amenities` (names and icon keys), `updated_at`;
    - `distance_km`, `distance_is_approximate`, `distance_label`: straight-line Haversine distance
      from the active institution named by the optional `institution_id` query parameter to the
      listing's public coordinates; all three are null without a usable institution or location;
    - `is_preview`: `True` only for an authorized Owner/Admin preview of a listing that is not
      publicly visible. Such responses are never cacheable and must not be indexed or shared.
    """

    id: UUID
    name: str
    slug: str
    category_id: UUID
    category_name: str | None = None
    description: str | None
    gender_policy: GenderPolicy | None
    food_policy: FoodPolicy | None
    visitor_policy: VisitorPolicy | None
    curfew_time: str | None
    smoking_policy: SmokingPolicy | None
    verification_status: PropertyVerificationStatus
    published_at: datetime | None
    last_availability_update_at: datetime | None
    updated_at: datetime | None = None
    location: PublicPropertyLocationResponse | None
    rooms: list[RoomConfigurationResponse]
    images: list[PropertyImageResponse]
    amenity_ids: list[UUID]
    amenities: list[PublicPropertyAmenityResponse] = Field(default_factory=list)
    distance_km: float | None = None
    distance_is_approximate: bool | None = None
    distance_label: str | None = None
    rating_avg: float | None = None
    rating_count: int = 0
    is_preview: bool = False


AdminPropertyModerationAction = Literal[
    "approve", "request_changes", "reject", "suspend", "restore"
]
AdminPropertyVerificationAction = Literal["award", "remove"]


class AdminPropertyQueueSummary(BaseModel):
    id: UUID
    owner_id: UUID
    owner_email: str
    # None without a name that can be shown.
    owner_name: str | None
    owner_account_status: str
    owner_application_status: str | None
    name: str
    slug: str
    category_id: UUID
    status: PropertyStatus
    verification_status: PropertyVerificationStatus
    review_version: int
    submitted_at: datetime | None
    reviewed_at: datetime | None
    updated_at: datetime
    room_count: int
    image_count: int


class AdminPropertyQueueResponse(BaseModel):
    items: list[AdminPropertyQueueSummary]
    total: int
    page: int
    page_size: int


class AdminPropertyDetailResponse(BaseModel):
    id: UUID
    owner_id: UUID
    owner_email: str
    # None without a name that can be shown.
    owner_name: str | None
    owner_account_status: str
    owner_application_status: str | None
    name: str
    slug: str
    category_id: UUID
    description: str | None
    gender_policy: GenderPolicy | None
    food_policy: FoodPolicy | None
    visitor_policy: VisitorPolicy | None
    curfew_time: str | None
    smoking_policy: SmokingPolicy | None
    status: PropertyStatus
    verification_status: PropertyVerificationStatus
    review_version: int
    submitted_at: datetime | None
    reviewed_at: datetime | None
    reviewed_by: UUID | None
    review_notes: str | None
    rejection_reason: str | None
    suspension_reason: str | None
    verified_by: UUID | None
    verified_at: datetime | None
    published_at: datetime | None
    last_availability_update_at: datetime | None
    view_count: int
    created_at: datetime
    updated_at: datetime
    location: OwnerPropertyLocationResponse | None
    rooms: list[RoomConfigurationResponse]
    images: list[PropertyImageResponse]
    amenity_ids: list[UUID]


class AdminPropertyModerationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: AdminPropertyModerationAction
    # Sent to the Owner. Admin-only context belongs in `internal_note`.
    notes: str = Field(min_length=5, max_length=2000)
    # T-32: stored only in moderation_actions, which records suspend and restore.
    internal_note: str | None = Field(default=None, max_length=2000)
    expected_review_version: int = Field(ge=1)

    @field_validator("notes")
    @classmethod
    def clean_notes(cls, value: str) -> str:
        cleaned = _reject_full_aadhaar(value, "notes") or ""
        if len(cleaned) < 5:
            raise ValueError("Record a decision reason of at least 5 characters.")
        return cleaned

    @field_validator("internal_note")
    @classmethod
    def clean_internal_note(cls, value: str | None, info: ValidationInfo) -> str | None:
        cleaned = _reject_full_aadhaar(value, "internal_note") or None
        if cleaned is not None and info.data.get("action") not in {"suspend", "restore"}:
            raise ValueError("An internal note is recorded only when suspending or restoring.")
        return cleaned


class AdminPropertyVerificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: AdminPropertyVerificationAction
    reason: str | None = Field(default=None, max_length=1000)
    expected_review_version: int = Field(ge=1)

    @field_validator("reason")
    @classmethod
    def clean_reason(cls, value: str | None) -> str | None:
        return _reject_full_aadhaar(value, "reason") or None

    @model_validator(mode="after")
    def validate_reason(self) -> AdminPropertyVerificationRequest:
        if self.action == "remove" and (not self.reason or len(self.reason) < 5):
            raise ValueError(
                "Removing the Verified badge requires a reason (at least 5 characters)."
            )
        return self


PropertySearchSort = Literal["relevance", "price_asc", "price_desc", "recent", "distance"]
FIXED_PUBLIC_SEARCH_PAGE_SIZE = 12

# T-26 viewport search. Mirrors the Web client rules in apps/web/src/lib/map/map-bounds.ts.
MAX_SEARCH_BBOX_SPAN_DEGREES = 5.0
_MAX_SPAN = Decimal(5)
_BBOX_NUMBER_RE = re.compile(r"^-?\d{1,3}(\.\d{1,10})?$")


def _canonical_coordinate(value: Decimal) -> str:
    """Plain decimal text without exponent, trailing zeros or negative zero (`88.60` -> `88.6`)."""
    if value == 0:
        return "0"
    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text


class SearchBoundingBox(BaseModel):
    """Validated `bbox=west,south,east,north` (WGS84 degrees, GeoJSON/OGC order).

    Parsing and every range/span comparison use exact decimal arithmetic on the submitted
    (at most ten-decimal) values, so an exactly five-degree span such as `3.05..8.05` is accepted.
    Matching uses only the public projection (`public_latitude`/`public_longitude`), inclusive
    of the edges. Antimeridian-crossing areas (west > east) are rejected, never split or repaired.
    """

    model_config = ConfigDict(frozen=True)

    west: float
    south: float
    east: float
    north: float

    @classmethod
    def parse(cls, raw: str) -> SearchBoundingBox:
        parts = [p.strip() for p in raw.split(",")]
        if len(parts) != 4 or not all(_BBOX_NUMBER_RE.fullmatch(p) for p in parts):
            raise ValueError("bbox must be four decimal numbers: west,south,east,north.")
        west, south, east, north = (Decimal(p) for p in parts)
        if not (-90 <= south < north <= 90):
            raise ValueError("bbox latitudes must satisfy -90 <= south < north <= 90.")
        if not (-180 <= west <= 180 and -180 <= east <= 180) or west == east:
            raise ValueError("bbox longitudes must be within -180..180 with west != east.")
        if west > east:
            raise ValueError("bbox areas crossing the antimeridian are not supported.")
        if east - west > _MAX_SPAN or north - south > _MAX_SPAN:
            raise ValueError(
                f"bbox may span at most {MAX_SEARCH_BBOX_SPAN_DEGREES:g} degrees on each axis."
            )
        return cls(west=float(west), south=float(south), east=float(east), north=float(north))

    @property
    def canonical(self) -> str:
        """The documented canonical `west,south,east,north` text echoed as `applied_bbox`.

        Each coordinate is the shortest plain decimal (at most ten fraction digits) that denotes
        the submitted value: no exponent, no trailing zeros, no negative zero, no spaces.
        """
        return ",".join(
            _canonical_coordinate(Decimal(repr(v)))
            for v in (self.west, self.south, self.east, self.north)
        )


class PublicPropertySearchLocation(BaseModel):
    """Public-safe location summary for T-24 property search results."""

    location_id: UUID
    location_name: str
    public_address_text: str
    public_latitude: float
    public_longitude: float
    landmark: str | None
    is_exact_location: bool


class PublicPropertySearchCoverImage(BaseModel):
    """Public-safe cover photo projection for T-24 property search cards."""

    url: str
    alt_text: str


class PublicPropertySearchAmenity(BaseModel):
    """Public-safe amenity tag projection for T-24 property search cards."""

    id: UUID
    name: str
    icon: str | None


class PublicPropertySearchSharingPrice(BaseModel):
    """Lowest active monthly rent (integer rupees) for a sharing type."""

    sharing_type: SharingType
    monthly_rent: int


class PublicPropertySearchItem(BaseModel):
    """Public-safe property summary excluding owner PII, private address, and hidden exact coords.

    Notes:
    - `starting_monthly_rent`: minimum monthly rent (integer rupees) across active rooms
      satisfying all active room filters (`min_rent`, `max_rent`, `sharing_type`, `available_only`),
      or across all active rooms when no room-related filters are supplied.
    - `matching_available_beds`: total available beds summed across the active rooms that match
      all active room filters.
    - `total_available_beds`: total available beds summed across all active rooms on the listing.
    - `distance_km`: straight-line Haversine distance in km (Earth radius 6371.0088 km) from the
      selected institution to the listing's permitted public coordinates (`public_latitude`,
      `public_longitude`). Institution selection never applies an automatic distance exclusion.
    - `distance_is_approximate`: `True` when exact property coordinates are hidden
      (`show_exact_location = false`), `False` when exact coordinates are permitted, and `None`
      when no institution distance applies.
    """

    id: UUID
    name: str
    slug: str
    category_id: UUID
    category_name: str
    gender_policy: GenderPolicy | None
    verification_status: PropertyVerificationStatus
    published_at: datetime | None
    updated_at: datetime
    last_availability_update_at: datetime | None
    starting_monthly_rent: int | None
    matching_available_beds: int
    total_available_beds: int
    sharing_types: list[SharingType]
    sharing_prices: list[PublicPropertySearchSharingPrice] = Field(default_factory=list)
    location: PublicPropertySearchLocation | None
    cover_image: PublicPropertySearchCoverImage | None
    images: list[PublicPropertySearchCoverImage] = Field(default_factory=list)
    amenities: list[PublicPropertySearchAmenity]
    distance_km: float | None = None
    distance_is_approximate: bool | None = None
    distance_label: str | None = None


class PublicPropertySearchResponse(BaseModel):
    """Paginated public property search response (`page_size` fixed at 12)."""

    items: list[PublicPropertySearchItem]
    total: int
    page: int
    page_size: int
    applied_bbox: str | None = Field(
        default=None,
        # Omitted (not null) when no area constraint was applied, so ordinary responses keep the
        # exact pre-T-26 shape for older clients.
        exclude_if=lambda value: value is None,
        description=(
            "Present only when the request's `bbox` was validated and applied: the canonical "
            "`west,south,east,north` text of that area. Clients must require it to match the "
            "area they requested before presenting area-constrained results."
        ),
    )


class PublicPropertySearchQuery(BaseModel):
    """Validated query parameters for GET /api/v1/properties."""

    model_config = ConfigDict(extra="forbid")

    location_id: UUID | None = None
    location_query: str | None = Field(default=None, max_length=120)
    # Any of these area names may match. The limits are those of a profile's preferred areas.
    areas: list[Annotated[str, Field(max_length=80)]] | None = Field(default=None, max_length=10)
    institution_id: UUID | None = None
    min_rent: int | None = Field(default=None, ge=0, le=2_147_483_647)
    max_rent: int | None = Field(default=None, ge=0, le=2_147_483_647)
    sharing_type: SharingType | None = None
    gender_policy: GenderPolicy | None = None
    amenities: list[UUID] | None = Field(default=None, max_length=20)
    available_only: bool = False
    verified_only: bool = False
    sort: PropertySearchSort = "relevance"
    page: int = Field(default=1, ge=1, le=500)
    page_size: int = Field(default=FIXED_PUBLIC_SEARCH_PAGE_SIZE, ge=12, le=12)
    bbox: SearchBoundingBox | None = None

    @field_validator("bbox", mode="before")
    @classmethod
    def parse_bbox(cls, value: object) -> object:
        if value is None or isinstance(value, SearchBoundingBox):
            return value
        if not isinstance(value, str):
            raise ValueError("bbox must be four decimal numbers: west,south,east,north.")
        return SearchBoundingBox.parse(value)

    @field_validator("location_query")
    @classmethod
    def clean_location_query(cls, value: str | None) -> str | None:
        if value is None:
            return None
        cleaned = " ".join(value.split())
        return cleaned if cleaned else None

    @field_validator("areas")
    @classmethod
    def clean_areas(cls, value: list[str] | None) -> list[str] | None:
        cleaned = {area.lower(): area for raw in value or [] if (area := " ".join(raw.split()))}
        return list(cleaned.values()) or None

    @field_validator("amenities")
    @classmethod
    def dedupe_amenities(cls, value: list[UUID] | None) -> list[UUID] | None:
        if not value:
            return None
        if len(value) > 20:
            raise ValueError("At most 20 amenities may be filtered at once.")
        return list(dict.fromkeys(value))

    @model_validator(mode="after")
    def validate_combinations(self) -> PublicPropertySearchQuery:
        if (
            self.min_rent is not None
            and self.max_rent is not None
            and self.max_rent < self.min_rent
        ):
            raise ValueError("max_rent must be greater than or equal to min_rent.")
        if self.sort == "distance" and self.institution_id is None:
            raise ValueError("Distance sorting requires institution_id.")
        return self
