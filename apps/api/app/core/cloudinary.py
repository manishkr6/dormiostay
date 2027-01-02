"""Cloudinary SHA-256 upload signing, asset verification, and signed destroy (T-20)."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import re
import time
from contextlib import AsyncExitStack
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote
from uuid import UUID, uuid4

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError

ALLOWED_IMAGE_FORMATS = (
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
)
_ALLOWED_IMAGE_FORMAT_SET = frozenset(ALLOWED_IMAGE_FORMATS)
# Formats not universally decoded by Chrome/Firefox/Android WebView; serve via f_auto,q_auto.
_BROWSER_SAFE_TRANSFORM_FORMATS = frozenset({"heic", "heif", "tif", "tiff", "bmp"})
PROPERTY_IMAGE_DELIVERY_TRANSFORM = "f_auto,q_auto"
ALLOWED_IMAGE_CONTENT_TYPES = frozenset(
    {
        "image/jpeg",
        "image/png",
        "image/webp",
        "image/heic",
        "image/heif",
        "image/avif",
        "image/gif",
        "image/bmp",
        "image/tiff",
    }
)
MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_PROPERTY_IMAGES = 12
_CLOUD_NAME_RE = re.compile(r"^[a-zA-Z0-9_-]{1,64}$")
_EXCLUDED_SIGN_KEYS = frozenset({"file", "api_key", "resource_type", "signature"})


@dataclass(frozen=True)
class SignedUploadAuthorization:
    cloud_name: str
    api_key: str
    timestamp: int
    signature: str
    upload_url: str
    folder: str
    public_id: str
    expected_public_id: str
    allowed_formats: tuple[str, ...]
    max_file_size: int
    upload_token: str
    expires_in: int


@dataclass(frozen=True)
class VerifiedCloudinaryAsset:
    public_id: str
    secure_url: str
    image_format: str
    bytes_size: int
    width: int
    height: int


def require_cloudinary_config(settings: Settings) -> tuple[str, str, str]:
    cloud_name = (settings.cloudinary_cloud_name or "").strip()
    api_key = (settings.cloudinary_api_key or "").strip()
    api_secret = (settings.cloudinary_api_secret or "").strip()
    if not cloud_name or not api_key or not api_secret:
        raise AppError(
            code="CLOUDINARY_UNAVAILABLE",
            message="Property photo upload is temporarily unavailable.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if not _CLOUD_NAME_RE.fullmatch(cloud_name):
        raise AppError(
            code="CLOUDINARY_UNAVAILABLE",
            message="Property photo upload is temporarily unavailable.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return cloud_name, api_key, api_secret


def generate_cloudinary_signature(params: dict[str, str | int], api_secret: str) -> str:
    """Compute Cloudinary SHA-256 signature over sorted non-excluded parameters."""
    filtered = {
        k: str(v)
        for k, v in params.items()
        if k not in _EXCLUDED_SIGN_KEYS and v is not None and str(v) != ""
    }
    serialized = "&".join(f"{k}={filtered[k]}" for k in sorted(filtered))
    return hashlib.sha256(f"{serialized}{api_secret}".encode()).hexdigest()


def _sign_upload_token(payload: dict[str, Any], api_secret: str) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    encoded = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    sig = hmac.new(
        api_secret.encode("utf-8"),
        b"property-image-confirm:v1:" + encoded.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"{encoded}.{sig}"


def is_property_photo_id(public_id: str, property_id: UUID) -> bool:
    return (
        re.fullmatch(rf"dormiostay/properties/{property_id}/[0-9a-f]{{32}}", public_id) is not None
    )


def verify_upload_token(
    token: str,
    *,
    property_id: UUID,
    owner_id: UUID,
    api_secret: str,
) -> str:
    """Verify HMAC-bound upload_token and return the expected full Cloudinary public_id."""
    parts = token.split(".")
    if (
        len(parts) != 2
        or not re.fullmatch(r"[A-Za-z0-9_-]+", parts[0])
        or not re.fullmatch(r"[0-9a-f]{64}", parts[1])
    ):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid photo upload authorization token.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    encoded, provided_sig = parts
    expected_sig = hmac.new(
        api_secret.encode("utf-8"),
        b"property-image-confirm:v1:" + encoded.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid photo upload authorization token.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    padded = encoded + "=" * (-len(encoded) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")))
    except (ValueError, json.JSONDecodeError) as exc:
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid photo upload authorization token.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        ) from exc

    if not isinstance(data, dict):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid photo upload authorization token.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    exp = data.get("exp")
    if not isinstance(exp, int) or isinstance(exp, bool) or exp <= int(time.time()):
        raise AppError(
            code="UPLOAD_TOKEN_EXPIRED",
            message="Photo upload authorization has expired. Please retry uploading.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if data.get("property_id") != str(property_id) or data.get("owner_id") != str(owner_id):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Photo upload authorization does not match this property or owner.",
            status_code=status.HTTP_403_FORBIDDEN,
        )

    public_id = data.get("public_id")
    expected_prefix = f"dormiostay/properties/{property_id}/"
    if (
        data.get("folder") != expected_prefix[:-1]
        or not isinstance(public_id, str)
        or not is_property_photo_id(public_id, property_id)
    ):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid photo upload authorization token.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    return public_id


def create_upload_authorization(
    *,
    property_id: UUID,
    owner_id: UUID,
    settings: Settings,
) -> SignedUploadAuthorization:
    """Create a property-bound Cloudinary signed upload payload and HMAC upload_token."""
    cloud_name, api_key, api_secret = require_cloudinary_config(settings)
    now_ts = int(time.time())
    ttl = settings.cloudinary_sign_ttl_seconds
    folder = f"dormiostay/properties/{property_id}"
    leaf_public_id = uuid4().hex
    expected_public_id = f"{folder}/{leaf_public_id}"

    allowed_formats_csv = ",".join(ALLOWED_IMAGE_FORMATS)
    sign_params: dict[str, str | int] = {
        "allowed_formats": allowed_formats_csv,
        "folder": folder,
        "overwrite": "false",
        "public_id": leaf_public_id,
        "timestamp": now_ts,
        "unique_filename": "false",
        "use_filename": "false",
    }
    signature = generate_cloudinary_signature(sign_params, api_secret)
    upload_token = _sign_upload_token(
        {
            "property_id": str(property_id),
            "owner_id": str(owner_id),
            "public_id": expected_public_id,
            "folder": folder,
            "exp": now_ts + ttl,
        },
        api_secret,
    )
    return SignedUploadAuthorization(
        cloud_name=cloud_name,
        api_key=api_key,
        timestamp=now_ts,
        signature=signature,
        upload_url=f"https://api.cloudinary.com/v1_1/{cloud_name}/image/upload",
        folder=folder,
        public_id=leaf_public_id,
        expected_public_id=expected_public_id,
        allowed_formats=ALLOWED_IMAGE_FORMATS,
        max_file_size=MAX_IMAGE_BYTES,
        upload_token=upload_token,
        expires_in=ttl,
    )


async def _bounded_json(response: httpx.Response) -> Any:
    if response.headers.get("content-encoding", "identity").lower() != "identity":
        raise ValueError("Unexpected provider encoding")
    body = bytearray()
    async for chunk in response.aiter_bytes():
        if len(body) + len(chunk) > 256 * 1024:
            raise ValueError("Provider metadata exceeds limit")
        body.extend(chunk)
    return json.loads(body)


async def fetch_verified_cloudinary_asset(
    expected_public_id: str,
    *,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> VerifiedCloudinaryAsset:
    """Verify uploaded asset metadata authoritatively via Cloudinary Admin API."""
    cloud_name, api_key, api_secret = require_cloudinary_config(settings)
    asset_path = quote(expected_public_id, safe="")
    url = f"https://api.cloudinary.com/v1_1/{cloud_name}/resources/image/upload/{asset_path}"
    timeout = httpx.Timeout(settings.cloudinary_timeout_seconds)

    err_code: str | None = None
    err_status = status.HTTP_502_BAD_GATEWAY
    err_msg = "Could not verify uploaded photo with storage provider."
    payload: Any = None

    try:
        async with asyncio.timeout(settings.cloudinary_timeout_seconds), AsyncExitStack() as stack:
            client = http_client
            if client is None:
                client = await stack.enter_async_context(httpx.AsyncClient(trust_env=False))
            response = await stack.enter_async_context(
                client.stream(
                    "GET",
                    url,
                    headers={"Accept-Encoding": "identity"},
                    auth=(api_key, api_secret),
                    timeout=timeout,
                    follow_redirects=False,
                )
            )
            if response.status_code == 404:
                err_code = "CLOUDINARY_ASSET_NOT_FOUND"
                err_status = status.HTTP_422_UNPROCESSABLE_CONTENT
                err_msg = "Uploaded photo was not found. Please upload the file again."
            elif response.status_code in {401, 403}:
                err_code = "CLOUDINARY_AUTH_FAILED"
                err_status = status.HTTP_503_SERVICE_UNAVAILABLE
            elif response.status_code == 429:
                err_code = "CLOUDINARY_QUOTA_EXCEEDED"
                err_status = status.HTTP_503_SERVICE_UNAVAILABLE
            elif not response.is_success:
                err_code = "CLOUDINARY_PROVIDER_ERROR"
                err_status = status.HTTP_502_BAD_GATEWAY
            else:
                payload = await _bounded_json(response)
    except (TimeoutError, httpx.TimeoutException):
        err_code = "CLOUDINARY_TIMEOUT"
        err_status = status.HTTP_504_GATEWAY_TIMEOUT
    except httpx.HTTPError:
        err_code = "CLOUDINARY_NETWORK_ERROR"
        err_status = status.HTTP_502_BAD_GATEWAY
    except (ValueError, RecursionError):
        err_code = "CLOUDINARY_INVALID_RESPONSE"
        err_status = status.HTTP_502_BAD_GATEWAY

    if err_code is not None:
        raise AppError(err_code, err_msg, err_status)

    if not isinstance(payload, dict):
        raise AppError("CLOUDINARY_INVALID_RESPONSE", err_msg, status.HTTP_502_BAD_GATEWAY)

    actual_public_id = payload.get("public_id")
    resource_type = payload.get("resource_type")
    delivery_type = payload.get("type")
    img_format = payload.get("format")
    bytes_size = payload.get("bytes")
    width = payload.get("width")
    height = payload.get("height")
    secure_url = payload.get("secure_url")

    normalized_format = img_format.lower() if isinstance(img_format, str) else ""
    if (
        actual_public_id != expected_public_id
        or resource_type != "image"
        or delivery_type != "upload"
        or normalized_format not in _ALLOWED_IMAGE_FORMAT_SET
    ):
        raise AppError(
            "INVALID_IMAGE_ASSET",
            "Please choose a regular photo file (not a video, PDF, or SVG).",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if (
        not isinstance(bytes_size, int)
        or isinstance(bytes_size, bool)
        or bytes_size <= 0
        or bytes_size > MAX_IMAGE_BYTES
    ):
        raise AppError(
            "IMAGE_TOO_LARGE",
            "This photo is larger than 10 MB. Please choose a smaller photo or retake it.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    if (
        not isinstance(width, int)
        or isinstance(width, bool)
        or not isinstance(height, int)
        or isinstance(height, bool)
        or min(width, height) <= 0
    ):
        raise AppError(
            "INVALID_IMAGE_ASSET",
            "We couldn't read this photo. Please try a different photo.",
            status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    expected_url_prefix = f"https://res.cloudinary.com/{cloud_name}/image/upload/"
    if not isinstance(secure_url, str) or not re.fullmatch(
        re.escape(expected_url_prefix)
        + r"(?:v[0-9]+/)?"
        + re.escape(expected_public_id + "." + normalized_format),
        secure_url,
    ):
        raise AppError(
            "CLOUDINARY_INVALID_RESPONSE",
            err_msg,
            status.HTTP_502_BAD_GATEWAY,
        )

    delivery_url = build_property_image_delivery_url(
        secure_url, cloud_name=cloud_name, image_format=normalized_format
    )

    return VerifiedCloudinaryAsset(
        public_id=actual_public_id,
        secure_url=delivery_url,
        image_format=normalized_format,
        bytes_size=bytes_size,
        width=width,
        height=height,
    )


def build_property_image_delivery_url(
    secure_url: str, *, cloud_name: str, image_format: str
) -> str:
    """Return a browser-renderable Cloudinary URL for property photos.

    Formats not universally decoded by browsers (HEIC, HEIF, TIFF, BMP) receive
    ``f_auto,q_auto`` so Cloudinary negotiates WebP/AVIF/JPEG automatically.
    """
    if image_format.lower() not in _BROWSER_SAFE_TRANSFORM_FORMATS:
        return secure_url
    prefix = f"https://res.cloudinary.com/{cloud_name}/image/upload/"
    if not secure_url.startswith(prefix):
        return secure_url
    remainder = secure_url[len(prefix) :]
    if remainder.startswith(f"{PROPERTY_IMAGE_DELIVERY_TRANSFORM}/"):
        return secure_url
    return f"{prefix}{PROPERTY_IMAGE_DELIVERY_TRANSFORM}/{remainder}"


async def destroy_cloudinary_asset(
    public_id: str,
    *,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> None:
    """Delete a property photo from Cloudinary using server-side SHA-256 signed destroy."""
    cloud_name, api_key, api_secret = require_cloudinary_config(settings)
    now_ts = int(time.time())
    sign_params: dict[str, str | int] = {
        "invalidate": "true",
        "public_id": public_id,
        "timestamp": now_ts,
    }
    signature = generate_cloudinary_signature(sign_params, api_secret)
    url = f"https://api.cloudinary.com/v1_1/{cloud_name}/image/destroy"
    timeout = httpx.Timeout(settings.cloudinary_timeout_seconds)

    err_code: str | None = None
    err_status = status.HTTP_502_BAD_GATEWAY
    err_msg = "Could not delete photo from storage provider."
    payload: Any = None

    try:
        async with asyncio.timeout(settings.cloudinary_timeout_seconds), AsyncExitStack() as stack:
            client = http_client
            if client is None:
                client = await stack.enter_async_context(httpx.AsyncClient(trust_env=False))
            response = await stack.enter_async_context(
                client.stream(
                    "POST",
                    url,
                    headers={"Accept-Encoding": "identity"},
                    data={
                        "public_id": public_id,
                        "timestamp": str(now_ts),
                        "invalidate": "true",
                        "api_key": api_key,
                        "signature": signature,
                    },
                    timeout=timeout,
                    follow_redirects=False,
                )
            )
            if response.status_code in {401, 403}:
                err_code = "CLOUDINARY_AUTH_FAILED"
                err_status = status.HTTP_503_SERVICE_UNAVAILABLE
            elif not response.is_success:
                err_code = "CLOUDINARY_DESTROY_FAILED"
                err_status = status.HTTP_502_BAD_GATEWAY
            else:
                payload = await _bounded_json(response)
    except (TimeoutError, httpx.TimeoutException):
        err_code = "CLOUDINARY_TIMEOUT"
        err_status = status.HTTP_504_GATEWAY_TIMEOUT
    except httpx.HTTPError:
        err_code = "CLOUDINARY_NETWORK_ERROR"
        err_status = status.HTTP_502_BAD_GATEWAY
    except (ValueError, RecursionError):
        err_code = "CLOUDINARY_INVALID_RESPONSE"
        err_status = status.HTTP_502_BAD_GATEWAY

    if err_code is not None:
        raise AppError(err_code, err_msg, err_status)

    result = payload.get("result") if isinstance(payload, dict) else None
    if result not in ("ok", "not found"):
        raise AppError("CLOUDINARY_DESTROY_FAILED", err_msg, status.HTTP_502_BAD_GATEWAY)


# =============================================================================
# Dynamic seasonal Home hero upload & URL validation
# =============================================================================

HERO_UPLOAD_FOLDER = "dormiostay/home-hero"
ALLOWED_HERO_IMAGE_FORMATS = ("jpg", "png", "webp")
_HERO_IMAGE_EXTS = frozenset({"jpg", "jpeg", "png", "webp"})
ALLOWED_HERO_VIDEO_FORMATS = ("mp4", "webm")
_HERO_VIDEO_EXTS = frozenset({"mp4", "webm"})
MAX_HERO_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_HERO_VIDEO_BYTES = 15 * 1024 * 1024  # 15 MB
HERO_IMAGE_DELIVERY_TRANSFORM = "f_auto,q_auto"
# Use explicit f_mp4 (not f_auto): Cloudinary negotiates WebM for Chromium User-Agents,
# which conflicts with vc_h264 ("Unsupported codec h264 for format webm", HTTP 400).
HERO_VIDEO_DELIVERY_TRANSFORM = "f_mp4,q_auto,vc_h264,ac_none"


@dataclass(frozen=True)
class SignedHeroUploadAuthorization:
    cloud_name: str
    api_key: str
    timestamp: int
    signature: str
    upload_url: str
    folder: str
    public_id: str
    expected_public_id: str
    resource_type: str
    allowed_formats: tuple[str, ...]
    max_file_size: int
    delivery_transform: str
    expires_in: int


def create_hero_upload_authorization(
    *,
    media_type: str,
    settings: Settings,
) -> SignedHeroUploadAuthorization:
    """Create a Cloudinary SHA-256 signed upload payload for an Admin seasonal hero asset."""
    cloud_name, api_key, api_secret = require_cloudinary_config(settings)
    allowed_formats: tuple[str, ...]
    if media_type == "video":
        resource_type = "video"
        allowed_formats = ALLOWED_HERO_VIDEO_FORMATS
        max_file_size = MAX_HERO_VIDEO_BYTES
        delivery_transform = HERO_VIDEO_DELIVERY_TRANSFORM
    elif media_type == "image":
        resource_type = "image"
        allowed_formats = ALLOWED_HERO_IMAGE_FORMATS
        max_file_size = MAX_HERO_IMAGE_BYTES
        delivery_transform = HERO_IMAGE_DELIVERY_TRANSFORM
    else:
        raise AppError(
            code="INVALID_MEDIA_TYPE",
            message="Media type must be 'image' or 'video'.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )

    now_ts = int(time.time())
    ttl = settings.cloudinary_sign_ttl_seconds
    leaf_public_id = uuid4().hex
    expected_public_id = f"{HERO_UPLOAD_FOLDER}/{leaf_public_id}"
    sign_params: dict[str, str | int] = {
        "allowed_formats": ",".join(allowed_formats),
        "folder": HERO_UPLOAD_FOLDER,
        "overwrite": "false",
        "public_id": leaf_public_id,
        "timestamp": now_ts,
        "unique_filename": "false",
        "use_filename": "false",
    }
    signature = generate_cloudinary_signature(sign_params, api_secret)
    return SignedHeroUploadAuthorization(
        cloud_name=cloud_name,
        api_key=api_key,
        timestamp=now_ts,
        signature=signature,
        upload_url=f"https://api.cloudinary.com/v1_1/{cloud_name}/{resource_type}/upload",
        folder=HERO_UPLOAD_FOLDER,
        public_id=leaf_public_id,
        expected_public_id=expected_public_id,
        resource_type=resource_type,
        allowed_formats=allowed_formats,
        max_file_size=max_file_size,
        delivery_transform=delivery_transform,
        expires_in=ttl,
    )


def validate_hero_media_url(
    url: str,
    *,
    settings: Settings,
    expected_resource_type: str,
    field_name: str,
) -> str:
    """Validate that a hero media URL is an HTTPS Cloudinary asset in the hero folder."""
    cloud_name = (settings.cloudinary_cloud_name or "").strip()
    if not cloud_name or not _CLOUD_NAME_RE.fullmatch(cloud_name):
        raise AppError(
            code="CLOUDINARY_UNAVAILABLE",
            message="Hero media storage is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    if expected_resource_type not in {"image", "video"}:
        raise AppError(
            code="INVALID_MEDIA_TYPE",
            message="Media type must be 'image' or 'video'.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    cleaned = url.strip()
    if ".." in cleaned:
        raise AppError(
            code="INVALID_HERO_MEDIA_URL",
            message="Media URL must not contain path traversal segments.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={field_name: "Must not contain '..'."},
        )
    exts = _HERO_VIDEO_EXTS if expected_resource_type == "video" else _HERO_IMAGE_EXTS
    ext_pattern = "|".join(sorted(exts))
    prefix = f"https://res.cloudinary.com/{cloud_name}/{expected_resource_type}/upload/"
    # Allow an optional single delivery transformation segment and optional version segment,
    # strictly confined to the dormiostay/home-hero/ folder with no traversal or query/fragment.
    pattern = (
        re.escape(prefix)
        + r"(?:[a-zA-Z0-9_,.-]+/)?"
        + r"(?:v[0-9]+/)?"
        + re.escape(HERO_UPLOAD_FOLDER + "/")
        + r"[A-Za-z0-9_-]+\.(?:"
        + ext_pattern
        + r")"
    )
    if not re.fullmatch(pattern, cleaned, flags=re.IGNORECASE):
        raise AppError(
            code="INVALID_HERO_MEDIA_URL",
            message=(
                f"{field_name} must be an HTTPS Cloudinary {expected_resource_type} URL "
                f"under {HERO_UPLOAD_FOLDER}/."
            ),
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={
                field_name: (
                    f"Must be an HTTPS {expected_resource_type} URL on res.cloudinary.com/"
                    f"{cloud_name} under {HERO_UPLOAD_FOLDER}/."
                )
            },
        )
    return cleaned


def build_hero_delivery_url(url: str, *, cloud_name: str, resource_type: str) -> str:
    """Apply canonical optimization/muted-video transforms to a validated hero Cloudinary URL."""
    prefix = f"https://res.cloudinary.com/{cloud_name}/{resource_type}/upload/"
    if not url.startswith(prefix):
        return url
    transform = (
        HERO_VIDEO_DELIVERY_TRANSFORM if resource_type == "video" else HERO_IMAGE_DELIVERY_TRANSFORM
    )
    remainder = url[len(prefix) :]
    if remainder.startswith(f"{transform}/"):
        return url
    # Replace an existing leading transformation segment before version or folder if present.
    match = re.fullmatch(
        r"(?:([a-zA-Z0-9_,.-]+)/)?((?:v[0-9]+/)?" + re.escape(HERO_UPLOAD_FOLDER + "/") + r".+)",
        remainder,
    )
    if not match:
        return url
    return f"{prefix}{transform}/{match.group(2)}"
