"""RFC 6238 TOTP, AES-256-GCM secret encryption, and recovery code utilities (T-13)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import struct
from datetime import datetime
from urllib.parse import quote
from uuid import UUID

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import Settings, decode_totp_key
from app.core.errors import AppError

_TOTP_PERIOD_SECONDS = 30
_TOTP_DIGITS = 6
_RECOVERY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
_RECOVERY_CODE_GROUPS = 4
_RECOVERY_GROUP_LEN = 4
DEFAULT_RECOVERY_CODE_COUNT = 10


def get_totp_aes_key(settings: Settings) -> bytes:
    """Derive a 32-byte AES-256-GCM key from TOTP_ENCRYPTION_KEY, failing closed if absent."""
    try:
        return decode_totp_key(settings.totp_encryption_key)
    except ValueError:
        raise AppError(
            code="MFA_NOT_CONFIGURED",
            message="Admin MFA encryption key is not configured.",
            status_code=503,
        ) from None


def encrypt_totp_secret(secret_b32: str, user_id: UUID, settings: Settings) -> str:
    """Encrypt a base32 TOTP secret with AES-256-GCM bound to user_id as AAD."""
    key = get_totp_aes_key(settings)
    nonce = secrets.token_bytes(12)
    aad = f"dormiostay-totp-v1:{user_id}".encode()
    ciphertext = AESGCM(key).encrypt(nonce, secret_b32.encode("ascii"), aad)
    return "v1:" + base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")


def decrypt_totp_secret(encrypted: str, user_id: UUID, settings: Settings) -> str:
    """Decrypt and authenticate an AES-256-GCM TOTP secret bound to user_id."""
    if not encrypted.startswith("v1:"):
        raise ValueError("Unsupported encrypted TOTP secret version")
    key = get_totp_aes_key(settings)
    payload = base64.b64decode(encrypted[3:], altchars=b"-_", validate=True)
    if len(payload) < 28:
        raise ValueError("Invalid encrypted TOTP secret payload")
    nonce, ciphertext = payload[:12], payload[12:]
    aad = f"dormiostay-totp-v1:{user_id}".encode()
    try:
        plaintext = AESGCM(key).decrypt(nonce, ciphertext, aad)
    except InvalidTag as exc:
        raise ValueError("Failed to authenticate encrypted TOTP secret") from exc
    return plaintext.decode("ascii")


def generate_totp_secret() -> str:
    """Generate a 160-bit base32 TOTP shared secret (unpadded)."""
    return base64.b32encode(secrets.token_bytes(20)).decode("ascii").rstrip("=")


def build_totp_uri(secret_b32: str, email: str, issuer: str = "DormioStay") -> str:
    """Build an otpauth://totp URI for authenticator app QR enrollment."""
    label = quote(f"{issuer}:{email}", safe=":")
    return (
        f"otpauth://totp/{label}"
        f"?secret={quote(secret_b32, safe='')}"
        f"&issuer={quote(issuer, safe='')}"
        f"&algorithm=SHA1&digits={_TOTP_DIGITS}&period={_TOTP_PERIOD_SECONDS}"
    )


def _decode_b32_secret(secret_b32: str) -> bytes:
    normalized = secret_b32.strip().replace(" ", "").upper()
    padding = (-len(normalized)) % 8
    return base64.b32decode(normalized + ("=" * padding), casefold=True)


def compute_totp_code(secret_b32: str, step: int) -> str:
    """Compute a 6-digit RFC 6238 TOTP code for the given 30-second time step."""
    key = _decode_b32_secret(secret_b32)
    msg = struct.pack(">Q", step)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    binary = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return f"{binary % (10**_TOTP_DIGITS):0{_TOTP_DIGITS}d}"


def verify_totp_code(
    secret_b32: str,
    code: str,
    *,
    now: datetime,
    last_used_step: int | None = None,
    window: int = 1,
) -> int | None:
    """Verify a 6-digit TOTP code with +/-window steps and strict replay protection.

    Returns the matched time step if valid and strictly newer than last_used_step,
    otherwise None.
    """
    cleaned = code.strip()
    if len(cleaned) != _TOTP_DIGITS or not cleaned.isascii() or not cleaned.isdigit():
        return None

    current_step = int(now.timestamp()) // _TOTP_PERIOD_SECONDS
    for offset in range(-window, window + 1):
        candidate_step = current_step + offset
        if candidate_step < 0:
            continue
        if last_used_step is not None and candidate_step <= last_used_step:
            continue
        expected = compute_totp_code(secret_b32, candidate_step)
        if hmac.compare_digest(cleaned, expected):
            return candidate_step
    return None


def generate_recovery_codes(count: int = DEFAULT_RECOVERY_CODE_COUNT) -> list[str]:
    """Generate `count` single-use high-entropy recovery codes (XXXX-XXXX-XXXX-XXXX)."""
    codes: list[str] = []
    while len(codes) < count:
        groups = [
            "".join(secrets.choice(_RECOVERY_ALPHABET) for _ in range(_RECOVERY_GROUP_LEN))
            for _ in range(_RECOVERY_CODE_GROUPS)
        ]
        code = "-".join(groups)
        if code not in codes:
            codes.append(code)
    return codes


def normalize_recovery_code(raw: str) -> str:
    """Normalize recovery code by removing whitespace/hyphens and uppercasing."""
    return "".join(ch.upper() for ch in raw if ch != "-" and not ch.isspace())


def hash_recovery_code(raw: str) -> str:
    """Compute SHA-256 hex digest of a normalized recovery code."""
    normalized = normalize_recovery_code(raw)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()
