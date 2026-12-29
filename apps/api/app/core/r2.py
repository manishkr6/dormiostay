"""Private document storage (Cloudflare R2 or Backblaze B2): SigV4 URLs and upload tokens (T-16)."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import json
import time
from contextlib import aclosing
from dataclasses import dataclass
from datetime import UTC, datetime
from urllib.parse import quote
from uuid import UUID

import httpx
from fastapi import status

from app.core.config import B2_ENDPOINT_HOST_RE, Settings
from app.core.errors import AppError


@dataclass(frozen=True)
class PresignedPutResult:
    upload_url: str
    storage_key: str
    expires_in: int
    upload_token: str


@dataclass(frozen=True)
class PresignedGetResult:
    url: str
    expires_in: int


@dataclass(frozen=True)
class VerifiedUploadToken:
    owner_id: UUID
    storage_key: str
    doc_type: str
    content_type: str
    size_bytes: int
    expires_at: int


def _hmac_sha256(key: bytes, msg: str) -> bytes:
    return hmac.new(key, msg.encode("utf-8"), hashlib.sha256).digest()


def _signing_key(secret_key: str, date_stamp: str, region: str, service: str = "s3") -> bytes:
    k_date = _hmac_sha256(f"AWS4{secret_key}".encode(), date_stamp)
    k_region = _hmac_sha256(k_date, region)
    k_service = _hmac_sha256(k_region, service)
    return _hmac_sha256(k_service, "aws4_request")


@dataclass(frozen=True)
class _StorageTarget:
    host: str
    region: str
    access_key_id: str
    secret_access_key: str
    bucket: str
    conditional_put: bool


def _storage_target(settings: Settings) -> _StorageTarget:
    """Resolve Cloudflare R2 (default) or Backblaze B2 (`R2_ENDPOINT_HOST`)."""
    b2 = B2_ENDPOINT_HOST_RE.fullmatch(settings.r2_endpoint_host or "")
    if (
        not (b2 or settings.r2_account_id)
        or not settings.r2_access_key_id
        or not settings.r2_secret_access_key
        or not settings.r2_bucket_private
    ):
        raise AppError(
            code="STORAGE_UNAVAILABLE",
            message="Private document storage is not configured on this server.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return _StorageTarget(
        host=b2.group(0) if b2 else f"{settings.r2_account_id}.r2.cloudflarestorage.com",
        region=b2.group(1) if b2 else "auto",
        access_key_id=settings.r2_access_key_id,
        secret_access_key=settings.r2_secret_access_key,
        bucket=settings.r2_bucket_private,
        # B2 answers a conditional PutObject with 501 NotImplemented.
        conditional_put=b2 is None,
    )


def _token_secret(settings: Settings) -> bytes:
    raw = settings.csrf_secret_key or settings.r2_secret_access_key
    if not raw:
        raise AppError(
            code="STORAGE_UNAVAILABLE",
            message="Document upload signing is not configured.",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return hmac.new(
        raw.encode("utf-8"), b"dormiostay:t16:create-only-upload-token", hashlib.sha256
    ).digest()


def create_presigned_put(
    settings: Settings,
    *,
    owner_id: UUID,
    storage_key: str,
    doc_type: str,
    content_type: str,
    size_bytes: int,
    now: datetime | None = None,
) -> PresignedPutResult:
    """Generate a short-lived SigV4 presigned PUT URL for private document storage."""
    target = _storage_target(settings)

    current_dt = now or datetime.now(UTC)
    expires_in = settings.r2_presign_expiry_seconds
    host = target.host
    canonical_uri = f"/{quote(target.bucket, safe='')}/{quote(storage_key, safe='/')}"
    amz_date = current_dt.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = current_dt.strftime("%Y%m%d")
    credential_scope = f"{date_stamp}/{target.region}/s3/aws4_request"

    headers = {"content-length": str(size_bytes), "content-type": content_type, "host": host}
    if target.conditional_put:
        headers["if-none-match"] = "*"
    signed_headers = ";".join(sorted(headers))
    canonical_headers = "".join(f"{name}:{headers[name]}\n" for name in sorted(headers))
    query_params = [
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256"),
        ("X-Amz-Credential", f"{target.access_key_id}/{credential_scope}"),
        ("X-Amz-Date", amz_date),
        ("X-Amz-Expires", str(expires_in)),
        ("X-Amz-SignedHeaders", signed_headers),
    ]
    canonical_query = "&".join(
        f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(query_params)
    )
    canonical_request = "\n".join(
        [
            "PUT",
            canonical_uri,
            canonical_query,
            canonical_headers,
            signed_headers,
            "UNSIGNED-PAYLOAD",
        ]
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    sig_key = _signing_key(target.secret_access_key, date_stamp, target.region)
    signature = hmac.new(sig_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    upload_url = f"https://{host}{canonical_uri}?{canonical_query}&X-Amz-Signature={signature}"

    expires_at = int(current_dt.timestamp()) + expires_in
    payload_bytes = json.dumps(
        {
            "owner_id": str(owner_id),
            "storage_key": storage_key,
            "doc_type": doc_type,
            "content_type": content_type,
            "size_bytes": size_bytes,
            "expires_at": expires_at,
        },
        separators=(",", ":"),
        sort_keys=True,
    ).encode("utf-8")
    encoded_payload = base64.urlsafe_b64encode(payload_bytes).decode("ascii").rstrip("=")
    token_sig = hmac.new(
        _token_secret(settings), encoded_payload.encode("ascii"), hashlib.sha256
    ).hexdigest()
    upload_token = f"{encoded_payload}.{token_sig}"

    return PresignedPutResult(
        upload_url=upload_url,
        storage_key=storage_key,
        expires_in=expires_in,
        upload_token=upload_token,
    )


def create_presigned_get(
    settings: Settings,
    *,
    storage_key: str,
    content_type: str,
    now: datetime | None = None,
) -> PresignedGetResult:
    """Generate a short-lived SigV4 presigned GET URL for authorized Admin document viewing."""
    target = _storage_target(settings)

    current_dt = now or datetime.now(UTC)
    expires_in = settings.r2_presign_expiry_seconds
    host = target.host
    canonical_uri = f"/{quote(target.bucket, safe='')}/{quote(storage_key, safe='/')}"
    amz_date = current_dt.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = current_dt.strftime("%Y%m%d")
    credential_scope = f"{date_stamp}/{target.region}/s3/aws4_request"

    query_params = [
        ("X-Amz-Algorithm", "AWS4-HMAC-SHA256"),
        ("X-Amz-Credential", f"{target.access_key_id}/{credential_scope}"),
        ("X-Amz-Date", amz_date),
        ("X-Amz-Expires", str(expires_in)),
        ("X-Amz-SignedHeaders", "host"),
        ("response-cache-control", "private, no-store, max-age=0"),
        ("response-content-disposition", "attachment"),
        ("response-content-type", content_type),
    ]
    canonical_query = "&".join(
        f"{quote(k, safe='')}={quote(v, safe='')}" for k, v in sorted(query_params)
    )
    canonical_headers = f"host:{host}\n"
    canonical_request = "\n".join(
        [
            "GET",
            canonical_uri,
            canonical_query,
            canonical_headers,
            "host",
            "UNSIGNED-PAYLOAD",
        ]
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    sig_key = _signing_key(target.secret_access_key, date_stamp, target.region)
    signature = hmac.new(sig_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    url = f"https://{host}{canonical_uri}?{canonical_query}&X-Amz-Signature={signature}"
    return PresignedGetResult(url=url, expires_in=expires_in)


def verify_upload_token(
    settings: Settings,
    *,
    upload_token: str,
    owner_id: UUID,
    storage_key: str,
    doc_type: str,
    now_ts: int | None = None,
) -> VerifiedUploadToken:
    """Verify HMAC signature, expiry, owner binding, storage_key, and doc_type."""
    parts = upload_token.split(".")
    if not upload_token.isascii() or len(parts) != 2 or not parts[0] or not parts[1]:
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid document upload confirmation token.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    encoded_payload, provided_sig = parts
    expected_sig = hmac.new(
        _token_secret(settings), encoded_payload.encode("ascii"), hashlib.sha256
    ).hexdigest()
    if not hmac.compare_digest(provided_sig, expected_sig):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Invalid document upload confirmation token.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    padding = "=" * (-len(encoded_payload) % 4)
    try:
        raw = base64.urlsafe_b64decode(encoded_payload + padding)
        data = json.loads(raw.decode("utf-8"))
        parsed = VerifiedUploadToken(
            owner_id=UUID(data["owner_id"]),
            storage_key=str(data["storage_key"]),
            doc_type=str(data["doc_type"]),
            content_type=str(data["content_type"]),
            size_bytes=int(data["size_bytes"]),
            expires_at=int(data["expires_at"]),
        )
    except Exception as exc:
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Malformed document upload confirmation token.",
            status_code=status.HTTP_400_BAD_REQUEST,
        ) from exc

    current_ts = int(time.time()) if now_ts is None else now_ts
    if parsed.expires_at <= current_ts:
        raise AppError(
            code="UPLOAD_TOKEN_EXPIRED",
            message="Upload authorization has expired. Please request a new upload link.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )
    if (
        parsed.owner_id != owner_id
        or parsed.storage_key != storage_key
        or parsed.doc_type != doc_type
    ):
        raise AppError(
            code="INVALID_UPLOAD_TOKEN",
            message="Upload confirmation does not match the authorized upload.",
            status_code=status.HTTP_403_FORBIDDEN,
        )
    return parsed


_MAGIC_PREFIXES: dict[str, bytes] = {
    "application/pdf": b"%PDF-",
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
}


async def verify_r2_object(
    settings: Settings,
    *,
    storage_key: str,
    expected_content_type: str,
    expected_size: int,
    transport: httpx.AsyncBaseTransport | None = None,
    now: datetime | None = None,
) -> None:
    """Verify uploaded object exists in private storage and matches size, MIME, and magic bytes."""
    target = _storage_target(settings)

    current_dt = now or datetime.now(UTC)
    host = target.host
    canonical_uri = f"/{quote(target.bucket, safe='')}/{quote(storage_key, safe='/')}"
    amz_date = current_dt.strftime("%Y%m%dT%H%M%SZ")
    date_stamp = current_dt.strftime("%Y%m%d")
    credential_scope = f"{date_stamp}/{target.region}/s3/aws4_request"

    payload_hash = hashlib.sha256(b"").hexdigest()
    headers = {
        "host": host,
        "range": "bytes=0-15",
        "x-amz-content-sha256": payload_hash,
        "x-amz-date": amz_date,
    }
    signed_headers = ";".join(sorted(headers))
    canonical_headers = "".join(f"{name}:{headers[name]}\n" for name in sorted(headers))
    canonical_request = "\n".join(
        ["GET", canonical_uri, "", canonical_headers, signed_headers, payload_hash]
    )
    string_to_sign = "\n".join(
        [
            "AWS4-HMAC-SHA256",
            amz_date,
            credential_scope,
            hashlib.sha256(canonical_request.encode("utf-8")).hexdigest(),
        ]
    )
    sig_key = _signing_key(target.secret_access_key, date_stamp, target.region)
    signature = hmac.new(sig_key, string_to_sign.encode("utf-8"), hashlib.sha256).hexdigest()
    headers["Authorization"] = (
        f"AWS4-HMAC-SHA256 Credential={target.access_key_id}/{credential_scope}, "
        f"SignedHeaders={signed_headers}, Signature={signature}"
    )
    prefix_size = min(expected_size, 16)
    expected_range = f"bytes 0-{prefix_size - 1}/{expected_size}"
    invalid = AppError(
        code="INVALID_DOCUMENT_CONTENT",
        message="Uploaded document does not match the authorized size or format.",
        status_code=422,
    )
    try:
        # The client-level request logger includes object paths. Use the transport
        # directly so the private object identifier never enters an HTTP request log.
        async with asyncio.timeout(10), transport or httpx.AsyncHTTPTransport() as storage:
            request = httpx.Request("GET", f"https://{host}{canonical_uri}", headers=headers)
            async with aclosing(await storage.handle_async_request(request)) as resp:
                if resp.status_code == 404:
                    raise AppError(
                        code="DOCUMENT_NOT_UPLOADED",
                        message="Uploaded file was not found in private storage.",
                        status_code=400,
                    )
                if resp.status_code != 206:
                    raise AppError(
                        code="STORAGE_UNAVAILABLE",
                        message="Private storage could not return the requested document range.",
                        status_code=503,
                    )
                if (
                    not 0 < expected_size <= 5 * 1024 * 1024
                    or resp.headers.get("content-range") != expected_range
                    or resp.headers.get("content-type", "").split(";")[0].strip().lower()
                    != expected_content_type
                    or resp.headers.get("content-encoding", "identity") != "identity"
                    or resp.headers.get("content-length", str(prefix_size)) != str(prefix_size)
                ):
                    raise invalid
                prefix = bytearray()
                async for chunk in resp.aiter_bytes(chunk_size=16):
                    if len(prefix) + len(chunk) > prefix_size:
                        raise invalid
                    prefix.extend(chunk)
                magic = _MAGIC_PREFIXES.get(expected_content_type)
                if len(prefix) != prefix_size or not magic or not prefix.startswith(magic):
                    raise invalid
    except (TimeoutError, httpx.HTTPError):
        raise AppError(
            code="STORAGE_UNAVAILABLE",
            message="Could not verify uploaded document in private storage.",
            status_code=503,
        ) from None
