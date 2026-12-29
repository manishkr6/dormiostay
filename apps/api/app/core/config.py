"""Validated server-side configuration."""

import base64
import ipaddress
import json
import re
from functools import lru_cache
from typing import Annotated, Any, Literal
from urllib.parse import urlsplit

from pydantic import (
    AliasChoices,
    AnyHttpUrl,
    Field,
    ValidationError,
    field_serializer,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict, SettingsError

AppEnvironment = Literal["development", "staging", "production"]

# Backblaze B2 S3-compatible endpoint; the capture group is the SigV4 region. Use `fullmatch`.
B2_ENDPOINT_HOST_RE = re.compile(r"s3\.([a-z]+-[a-z]+-[0-9]{3})\.backblazeb2\.com")


def decode_totp_key(value: str) -> bytes:
    try:
        key = base64.b64decode(value, altchars=b"-_", validate=True)
    except ValueError:
        key = b""
    if len(key) != 32 or base64.urlsafe_b64encode(key).decode() != value or len(set(key)) < 8:
        raise ValueError("TOTP_ENCRYPTION_KEY requires a base64url-encoded random 32-byte key.")
    return key


class Settings(BaseSettings):
    """Environment-backed settings with fail-fast required infrastructure values."""

    model_config = SettingsConfigDict(
        env_file=(".env", "apps/api/.env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        hide_input_in_errors=True,
    )

    app_env: AppEnvironment = Field(..., description="Runtime environment")
    database_url: str = Field(
        ..., min_length=1, repr=False, description="Pooled application database URL"
    )
    frontend_origin: AnyHttpUrl = Field(..., description="Exact browser origin allowed by CORS")
    sentry_dsn: str | None = Field(default=None, min_length=1)
    request_id_header: str = Field(default="X-Request-ID", min_length=1)
    database_connect_timeout_seconds: float = Field(default=2.0, gt=0, le=30)

    # T-06 Authentication & Session Configuration
    auth_endpoints_enabled: bool = Field(
        default=False,
        description="Activation guard: enable /api/v1/auth endpoints only after T-07/T-08",
    )
    session_cookie_name: str = Field(
        default="dormiostay_session",
        min_length=1,
        description="Name of the HttpOnly session cookie",
    )
    session_idle_timeout_minutes: int = Field(
        default=30,
        gt=0,
        validation_alias=AliasChoices("session_idle_timeout_minutes", "SESSION_IDLE_MINUTES"),
        description="Idle session timeout in minutes (Tenant/Owner)",
    )
    session_absolute_timeout_days: int = Field(
        default=14,
        gt=0,
        validation_alias=AliasChoices("session_absolute_timeout_days", "SESSION_ABSOLUTE_DAYS"),
        description="Absolute session timeout in days (Tenant/Owner)",
    )
    admin_session_idle_timeout_minutes: int = Field(
        default=15,
        gt=0,
        le=15,
        validation_alias=AliasChoices(
            "admin_session_idle_timeout_minutes", "ADMIN_SESSION_IDLE_MINUTES"
        ),
        description="Idle session timeout in minutes (Admin)",
    )
    admin_session_absolute_timeout_hours: int = Field(
        default=8,
        gt=0,
        le=8,
        validation_alias=AliasChoices(
            "admin_session_absolute_timeout_hours", "ADMIN_SESSION_ABSOLUTE_HOURS"
        ),
        description="Absolute session timeout in hours (Admin)",
    )

    # T-13 Admin MFA Configuration
    totp_encryption_key: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices("totp_encryption_key", "TOTP_ENCRYPTION_KEY"),
        description="Base64url-encoded random 32-byte Admin TOTP key",
    )
    admin_mfa_challenge_cookie_name: str = Field(
        default="dormiostay_admin_challenge",
        min_length=1,
        description="HttpOnly cookie name for short-lived Web Admin pre-MFA challenges",
    )
    admin_mfa_challenge_ttl_seconds: int = Field(
        default=300,
        gt=0,
        le=300,
        description="Lifetime in seconds of a single-use Admin MFA challenge",
    )

    # T-07 CSRF & Origin Protection Configuration
    csrf_protection_enabled: bool = Field(
        default=True,
        description="Enable CSRF and Origin protection on state-changing requests",
    )
    csrf_secret_key: str = Field(
        default="",
        repr=False,
        validation_alias=AliasChoices("csrf_secret_key", "CSRF_SECRET", "CSRF_SECRET_KEY"),
        description="Explicit random secret (>= 32 chars) required when auth endpoints are enabled",
    )
    csrf_token_expire_seconds: int = Field(
        default=3600,
        gt=0,
        description="Expiration time in seconds for CSRF tokens",
    )
    csrf_anon_cookie_name: str = Field(
        default="dormiostay_csrf_anon",
        min_length=1,
        description="HttpOnly cookie name binding anonymous CSRF tokens to browser context",
    )

    # T-08 Rate Limiting & Abuse Prevention Configuration
    rate_limit_enabled: bool = Field(
        default=True,
        description="Master switch for rate limiting",
    )
    redis_url: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("redis_url", "REDIS_URL"),
        description="Redis protocol URL (rediss:// for remote TLS; redis://localhost for local)",
    )
    upstash_redis_rest_url: str | None = Field(
        default=None,
        validation_alias=AliasChoices("upstash_redis_rest_url", "UPSTASH_REDIS_REST_URL"),
        description="Unsupported REST-only Upstash URL; rejected if set without REDIS_URL",
    )
    upstash_redis_rest_token: str | None = Field(
        default=None,
        validation_alias=AliasChoices("upstash_redis_rest_token", "UPSTASH_REDIS_REST_TOKEN"),
        repr=False,
        description="Unsupported REST-only Upstash token; rejected if set without REDIS_URL",
    )
    rate_limit_connect_timeout_seconds: float = Field(
        default=1.0,
        gt=0,
        le=10.0,
        description="Redis operation timeout in seconds before falling back to in-memory limits",
    )
    trusted_proxies: Annotated[list[str], NoDecode] = Field(
        default_factory=list,
        validation_alias=AliasChoices("trusted_proxies", "TRUSTED_PROXIES"),
        description="Explicit trusted reverse proxy IPs or CIDRs; empty trusts no forwarded IPs",
    )

    # T-09 Email Outbox & Brevo Configuration
    brevo_api_key: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("brevo_api_key", "BREVO_API_KEY"),
        description="Server-only Brevo transactional email credential",
    )
    brevo_webhook_secret: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("brevo_webhook_secret", "BREVO_WEBHOOK_SECRET"),
        description="Secret token for authenticating Brevo webhooks",
    )
    email_from_address: str | None = Field(
        default=None,
        validation_alias=AliasChoices("email_from_address", "EMAIL_FROM_ADDRESS"),
        description="Verified email sender address",
    )
    email_from_name: str = Field(
        default="DormioStay",
        validation_alias=AliasChoices("email_from_name", "EMAIL_FROM_NAME"),
        description="Email sender display name",
    )
    brevo_api_url: str = Field(
        default="https://api.brevo.com/v3/smtp/email",
        validation_alias=AliasChoices("brevo_api_url", "BREVO_API_URL"),
        description="Brevo SMTP API endpoint",
    )

    # T-16 Private Verification Documents (Cloudflare R2, or Backblaze B2 by R2_ENDPOINT_HOST)
    r2_account_id: str | None = Field(
        default=None,
        validation_alias=AliasChoices("r2_account_id", "R2_ACCOUNT_ID"),
        description="Cloudflare R2 account identifier",
    )
    r2_endpoint_host: str | None = Field(
        default=None,
        validation_alias=AliasChoices("r2_endpoint_host", "R2_ENDPOINT_HOST"),
        description="Exact Backblaze B2 S3 host; unset or empty uses Cloudflare R2",
    )
    r2_access_key_id: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("r2_access_key_id", "R2_ACCESS_KEY_ID"),
        description="Cloudflare R2 S3 access key ID",
    )
    r2_secret_access_key: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("r2_secret_access_key", "R2_SECRET_ACCESS_KEY"),
        description="Cloudflare R2 S3 secret access key",
    )
    r2_bucket_private: str | None = Field(
        default=None,
        validation_alias=AliasChoices("r2_bucket_private", "R2_BUCKET_PRIVATE"),
        description="Private R2 bucket name for verification documents",
    )
    r2_presign_expiry_seconds: int = Field(
        default=300,
        gt=0,
        le=300,
        validation_alias=AliasChoices("r2_presign_expiry_seconds", "R2_PRESIGN_EXPIRY_SECONDS"),
        description="Short-lived presigned URL expiry in seconds (default 300s)",
    )
    email_worker_batch_size: int = Field(
        default=20,
        gt=0,
        le=100,
        validation_alias=AliasChoices("email_worker_batch_size", "EMAIL_WORKER_BATCH_SIZE"),
        description="Max emails processed per worker batch",
    )
    email_worker_in_process_enabled: bool = Field(
        default=False,
        validation_alias=AliasChoices(
            "email_worker_in_process_enabled", "EMAIL_WORKER_IN_PROCESS_ENABLED"
        ),
        description="Run the email worker inside the API process (single-instance staging only)",
    )
    email_worker_poll_interval_seconds: float = Field(
        default=30.0,
        ge=5.0,
        le=3600.0,
        allow_inf_nan=False,
        validation_alias=AliasChoices(
            "email_worker_poll_interval_seconds", "EMAIL_WORKER_POLL_INTERVAL_SECONDS"
        ),
        description="Seconds between outbox polls of the in-process email worker",
    )
    email_dev_mode: bool = Field(
        default=False,
        validation_alias=AliasChoices("email_dev_mode", "EMAIL_DEV_MODE"),
        description="Explicit email development simulation mode",
    )

    # T-19 Geoapify Geocoding & Autocomplete Configuration
    geoapify_api_key: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("geoapify_api_key", "GEOAPIFY_API_KEY"),
        description="Server-only Geoapify API key (never exposed to Web or Mobile)",
    )
    geoapify_timeout_seconds: float = Field(
        default=3.0,
        gt=0,
        le=15.0,
        validation_alias=AliasChoices("geoapify_timeout_seconds", "GEOAPIFY_TIMEOUT_SECONDS"),
        description="Bounded timeout in seconds for Geoapify provider requests",
    )
    geoapify_country_filter: str = Field(
        default="countrycode:in",
        min_length=1,
        validation_alias=AliasChoices("geoapify_country_filter", "GEOAPIFY_COUNTRY_FILTER"),
        description="Default Geoapify country/area filter",
    )
    geoapify_proximity_bias: str = Field(
        default="proximity:88.61,27.33",
        min_length=1,
        validation_alias=AliasChoices("geoapify_proximity_bias", "GEOAPIFY_PROXIMITY_BIAS"),
        description="Default Geoapify proximity bias (lon,lat; Gangtok default)",
    )
    geoapify_lang: str = Field(
        default="en",
        pattern=r"^[a-z]{2}$",
        validation_alias=AliasChoices("geoapify_lang", "GEOAPIFY_LANG"),
        description="Default language for Geoapify responses",
    )
    geoapify_autocomplete_limit: int = Field(
        default=5,
        gt=0,
        le=10,
        validation_alias=AliasChoices("geoapify_autocomplete_limit", "GEOAPIFY_AUTOCOMPLETE_LIMIT"),
        description="Maximum suggestions returned per autocomplete query",
    )
    geoapify_cache_ttl_seconds: int = Field(
        default=86400,
        ge=86400,
        le=86400,
        validation_alias=AliasChoices("geoapify_cache_ttl_seconds", "GEOAPIFY_CACHE_TTL_SECONDS"),
        description="Redis cache TTL in seconds for validated Geoapify results (24h)",
    )

    # T-20 Cloudinary Property Photos Configuration
    cloudinary_cloud_name: str | None = Field(
        default=None,
        validation_alias=AliasChoices("cloudinary_cloud_name", "CLOUDINARY_CLOUD_NAME"),
        description="Cloudinary cloud name for property photos",
    )
    cloudinary_api_key: str | None = Field(
        default=None,
        validation_alias=AliasChoices("cloudinary_api_key", "CLOUDINARY_API_KEY"),
        description="Cloudinary API key for signed uploads",
    )
    cloudinary_api_secret: str | None = Field(
        default=None,
        repr=False,
        validation_alias=AliasChoices("cloudinary_api_secret", "CLOUDINARY_API_SECRET"),
        description="Server-only Cloudinary API secret (never exposed to clients)",
    )
    cloudinary_timeout_seconds: float = Field(
        default=10.0,
        gt=0,
        le=30.0,
        validation_alias=AliasChoices("cloudinary_timeout_seconds", "CLOUDINARY_TIMEOUT_SECONDS"),
        description="Bounded timeout in seconds for Cloudinary provider requests",
    )
    cloudinary_sign_ttl_seconds: int = Field(
        default=300,
        gt=0,
        le=600,
        validation_alias=AliasChoices("cloudinary_sign_ttl_seconds", "CLOUDINARY_SIGN_TTL_SECONDS"),
        description="Validity window in seconds for signed Cloudinary upload tokens",
    )

    @property
    def is_email_dev_mode(self) -> bool:
        """Dev mode is active if explicitly enabled or if no sender/key is set."""
        return bool(self.email_dev_mode or not (self.brevo_api_key and self.email_from_address))

    @field_serializer(
        "redis_url",
        "upstash_redis_rest_token",
        "csrf_secret_key",
        "totp_encryption_key",
        "brevo_api_key",
        "brevo_webhook_secret",
        "geoapify_api_key",
        "cloudinary_api_secret",
    )
    def _redact_secret_fields(self, value: str | None) -> str | None:
        if value is None or value == "":
            return value
        return "***"

    @field_validator("r2_endpoint_host")
    @classmethod
    def validate_r2_endpoint_host(cls, value: str | None) -> str | None:
        if not value:
            return None
        if not B2_ENDPOINT_HOST_RE.fullmatch(value):
            raise ValueError(
                "R2_ENDPOINT_HOST must be an exact lowercase Backblaze B2 host such as "
                "s3.us-east-005.backblazeb2.com, without scheme, port or path."
            )
        return value

    @field_validator("trusted_proxies", mode="before")
    @classmethod
    def parse_trusted_proxies(cls, value: Any) -> list[str]:
        entries: list[str]
        if isinstance(value, str):
            stripped = value.strip()
            if stripped.startswith("["):
                parsed_json = json.loads(stripped)
                if not isinstance(parsed_json, list):
                    raise ValueError("trusted_proxies JSON must be a list of strings.")
                entries = [str(part).strip() for part in parsed_json if str(part).strip()]
            else:
                entries = [part.strip() for part in stripped.split(",") if part.strip()]
        elif isinstance(value, list):
            entries = [str(part).strip() for part in value if str(part).strip()]
        else:
            entries = []

        for entry in entries:
            if entry in {"*", "0.0.0.0/0", "::/0"}:
                raise ValueError("Wildcard trusted_proxies entries are prohibited.")
            if "/" in entry:
                net = ipaddress.ip_network(entry, strict=False)
                if net.prefixlen == 0:
                    raise ValueError("Wildcard CIDR trusted_proxies entries are prohibited.")
        return entries

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"

    @model_validator(mode="after")
    def validate_csrf_configuration(self) -> "Settings":
        if self.csrf_anon_cookie_name.strip() == self.session_cookie_name.strip():
            raise ValueError("csrf_anon_cookie_name must be distinct from session_cookie_name.")
        if self.admin_mfa_challenge_cookie_name.strip() in {
            self.session_cookie_name.strip(),
            self.csrf_anon_cookie_name.strip(),
        }:
            raise ValueError(
                "admin_mfa_challenge_cookie_name must be distinct from session and CSRF cookies."
            )
        if self.totp_encryption_key:
            decode_totp_key(self.totp_encryption_key)

        if self.auth_endpoints_enabled:
            if not self.csrf_protection_enabled:
                raise ValueError(
                    "csrf_protection_enabled cannot be False when auth_endpoints_enabled is True."
                )
            secret = self.csrf_secret_key.strip() if self.csrf_secret_key else ""
            if len(secret) < 32 or len(set(secret)) < 8:
                raise ValueError(
                    "CSRF_SECRET (csrf_secret_key) must be explicitly configured with at least "
                    "32 non-trivial characters when authentication endpoints are enabled."
                )
        return self

    @model_validator(mode="after")
    def validate_rate_limit_configuration(self) -> "Settings":
        if (
            self.app_env != "development"
            and self.auth_endpoints_enabled
            and not self.rate_limit_enabled
        ):
            raise ValueError(
                "rate_limit_enabled cannot be False when auth_endpoints_enabled is True "
                "in deployed environments."
            )

        has_rest = bool(
            (self.upstash_redis_rest_url and self.upstash_redis_rest_url.strip())
            or (self.upstash_redis_rest_token and self.upstash_redis_rest_token.strip())
        )
        clean_redis_url = self.redis_url.strip() if self.redis_url else ""
        if has_rest and not clean_redis_url:
            raise ValueError(
                "UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN REST-only transport is not "
                "supported; configure REDIS_URL (rediss://...) instead."
            )

        if clean_redis_url:
            parsed = urlsplit(clean_redis_url)
            if parsed.scheme.lower() not in {"redis", "rediss"} or not parsed.hostname:
                raise ValueError("REDIS_URL must use redis:// or rediss:// with a valid host.")
            if parsed.query:
                raise ValueError("REDIS_URL query options are unsupported.")
            host = parsed.hostname.strip("[]").lower()
            is_local = host in {"localhost", "127.0.0.1", "::1"}
            if self.app_env != "development" and not is_local and parsed.scheme.lower() != "rediss":
                raise ValueError("Remote deployed REDIS_URL must use rediss:// (verified TLS).")

        return self

    @model_validator(mode="after")
    def validate_email_credentials_for_production(self) -> "Settings":
        if self.auth_endpoints_enabled and self.app_env in ("production", "staging"):
            if not self.email_dev_mode and not (
                self.brevo_api_key
                and self.brevo_api_key.strip()
                and self.email_from_address
                and self.email_from_address.strip()
            ):
                raise ValueError(
                    "BREVO_API_KEY and EMAIL_FROM_ADDRESS must be explicitly configured "
                    "when authentication endpoints are enabled in production or staging, "
                    "unless EMAIL_DEV_MODE is explicitly enabled."
                )
        return self

    @model_validator(mode="after")
    def validate_in_process_email_worker(self) -> "Settings":
        if self.email_worker_in_process_enabled and self.app_env == "production":
            raise ValueError(
                "EMAIL_WORKER_IN_PROCESS_ENABLED cannot be True in production; "
                "run scripts/worker.py as a cron job or a dedicated worker."
            )
        return self

    @model_validator(mode="after")
    def validate_deployed_admin_mfa(self) -> "Settings":
        if (
            self.auth_endpoints_enabled
            and self.app_env != "development"
            and not self.totp_encryption_key
        ):
            raise ValueError(
                "TOTP_ENCRYPTION_KEY is required before enabling deployed authentication."
            )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Load and validate settings once; validation errors stop application startup."""

    try:
        return Settings.model_validate({})
    except (ValidationError, SettingsError):
        # Leave the exception handler before raising: even __context__ must be safe.
        pass
    raise ValueError("Invalid API settings. Check server environment configuration.")
