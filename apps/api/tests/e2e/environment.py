"""The closed environment of the T-45 browser tests.

The harness runs the real API with accounts, uploads and email, so it must never reach a real
service. Nothing is inherited from the shell except a few harmless names, no `.env` file is read,
and the database and Redis must be the disposable local ones.
"""

from __future__ import annotations

import base64
import hashlib
import ipaddress
import sys
from collections.abc import Mapping, MutableMapping
from typing import Any, Final
from urllib.parse import urlsplit

DATABASE_NAME: Final = "dormiostay_t03_test_e2e"
DATABASE_PORT: Final = 5433  # 5432 is the developer's own PostgreSQL server
API_PORT: Final = 8010
WEB_ORIGIN: Final = "http://127.0.0.1:4173"
SUPPORT_ORIGIN: Final = "http://127.0.0.1:4174"
CLOUD_NAME: Final = "dormiostay-e2e"

_INHERITED = ("PATH", "HOME", "LANG", "LC_ALL", "TMPDIR", "TZ")
_DATABASE = f"127.0.0.1:{DATABASE_PORT}/{DATABASE_NAME}"
# The only targets ever used: the values of scripts/e2e/start.sh and of the CI job.
_TARGETS: Final = {
    "DATABASE_URL": f"postgresql+asyncpg://dormiostay_app:test_app_password@{_DATABASE}",
    "DATABASE_URL_DIRECT": f"postgresql+asyncpg://neondb_owner:test_owner_password@{_DATABASE}",
    "REDIS_URL": "redis://127.0.0.1:6379/15",
    "BREVO_API_URL": f"{SUPPORT_ORIGIN}/v3/smtp/email",
}
_LOOPBACK_NAMES = {"localhost", "127.0.0.1", "::1"}


class UnsafeEnvironment(RuntimeError):
    """The harness would reach something other than its disposable services."""


def is_loopback(host: str | None) -> bool:
    return (host or "").strip("[]").lower() in _LOOPBACK_NAMES


def _synthetic(purpose: str) -> bytes:
    """A stable value that protects nothing: every account and file here is synthetic."""
    return hashlib.sha256(f"dormiostay-e2e:{purpose}".encode()).digest()


def _check(name: str, value: str) -> None:
    """Reject a target without repeating its value, which may hold a credential."""
    try:
        url = urlsplit(value)
        host, port = url.hostname, url.port
    except ValueError:
        raise UnsafeEnvironment(f"{name} is not a valid URL") from None
    if not is_loopback(host):
        raise UnsafeEnvironment(f"{name} must point to this computer")
    if port is None or port == 5432:
        raise UnsafeEnvironment(f"{name} must name a port, and never 5432")
    if name == "BREVO_API_URL":
        if value != _TARGETS[name]:
            raise UnsafeEnvironment(f"{name} must be the local capture server")
        return
    # A query could redirect the driver, for example `?host=`.
    if url.query or url.fragment:
        raise UnsafeEnvironment(f"{name} may not carry options")
    if name == "REDIS_URL":
        if (url.scheme, port, url.path) != ("redis", 6379, "/15"):
            raise UnsafeEnvironment(f"{name} must be the disposable database 15 on port 6379")
    elif port != DATABASE_PORT or url.path != f"/{DATABASE_NAME}":
        raise UnsafeEnvironment(f"{name} must be {DATABASE_NAME} on port {DATABASE_PORT}")


def closed_environment(environ: Mapping[str, str]) -> dict[str, str]:
    """Return the complete environment, or raise if the caller's targets are not disposable.

    A caller's target is only checked, never used, so no credential in it can be passed on.
    """
    for name, value in environ.items():
        if name.upper() in _TARGETS or name.upper().startswith("DATABASE_URL"):
            _check(name.upper(), value)
    return {
        **{name: environ[name] for name in _INHERITED if name in environ},
        **_TARGETS,
        # Deployed behaviour, such as Secure cookies. Browsers accept those from 127.0.0.1.
        "APP_ENV": "staging",
        "FRONTEND_ORIGIN": WEB_ORIGIN,
        "AUTH_ENDPOINTS_ENABLED": "true",
        "CSRF_SECRET": _synthetic("csrf").hex(),
        "TOTP_ENCRYPTION_KEY": base64.urlsafe_b64encode(_synthetic("totp")).decode(),
        "BREVO_API_KEY": "synthetic-e2e",
        "EMAIL_FROM_ADDRESS": "stays@example.com",
        "R2_ACCOUNT_ID": "dormiostay-e2e",
        "R2_ACCESS_KEY_ID": "synthetic-e2e",
        "R2_SECRET_ACCESS_KEY": "synthetic-e2e",
        "R2_BUCKET_PRIVATE": "e2e-private",
        "CLOUDINARY_CLOUD_NAME": CLOUD_NAME,
        "CLOUDINARY_API_KEY": "synthetic-e2e",
        "CLOUDINARY_API_SECRET": "synthetic-e2e",
        "GEOAPIFY_API_KEY": "synthetic-e2e",
        "TEST_DATABASE_NAME": DATABASE_NAME,
        # python-dotenv honours this, so Alembic cannot load `apps/api/.env` either.
        "PYTHON_DOTENV_DISABLED": "1",
    }


def _refuse_remote_sockets(event: str, args: tuple[Any, ...]) -> None:
    if event in {"socket.connect", "socket.sendto"}:
        address = args[1]
        host = address[0] if isinstance(address, tuple) else None
    elif event in {"socket.getaddrinfo", "socket.gethostbyname"}:
        host = args[0]
    else:
        return
    if isinstance(host, bytes):
        host = host.decode("ascii", "replace")
    if host is None or is_loopback(host):  # None: a Unix socket or a wildcard listener
        return
    try:
        if ipaddress.ip_address(host).is_loopback:
            return
    except ValueError:
        pass
    raise UnsafeEnvironment("The browser-test API tried to leave this computer")


def enter(environ: MutableMapping[str, str]) -> None:
    """Close the process: replace its environment, ignore env files and block remote sockets.

    Call this before importing `app.main`, which reads the settings while it is imported.
    """
    closed = closed_environment(environ)
    environ.clear()
    environ.update(closed)
    from app.core.config import Settings, get_settings

    Settings.model_config["env_file"] = None
    get_settings.cache_clear()
    sys.addaudithook(_refuse_remote_sockets)
