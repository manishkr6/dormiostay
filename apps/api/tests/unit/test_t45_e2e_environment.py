"""The browser-test harness must be unable to reach a real service (T-45)."""

import subprocess
import sys
from pathlib import Path

import pytest

from tests.e2e import __main__ as launcher
from tests.e2e.environment import (
    DATABASE_NAME,
    UnsafeEnvironment,
    _refuse_remote_sockets,
    closed_environment,
)

_API = Path(__file__).resolve().parents[2]
_LOCAL = f"postgresql+asyncpg://dormiostay_app:x@127.0.0.1:5433/{DATABASE_NAME}"


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("DATABASE_URL", "postgresql://app:hidden@ep-x.neon.tech:5433/dormiostay_t03_test_e2e"),
        ("DATABASE_URL", _LOCAL.replace("5433", "5432")),
        ("DATABASE_URL", _LOCAL.replace(":5433", "")),
        ("DATABASE_URL", _LOCAL.replace(DATABASE_NAME, "dormiostay")),
        ("DATABASE_URL", f"{_LOCAL}?host=ep-x.neon.tech"),
        ("database_url", _LOCAL.replace("127.0.0.1", "10.0.0.5")),
        ("DATABASE_URL_DIRECT", _LOCAL.replace("127.0.0.1", "db.example.com")),
        ("DATABASE_URL_POOLED", _LOCAL.replace("127.0.0.1", "db.example.com")),
        ("REDIS_URL", "rediss://default:hidden@x.upstash.io:6379/15"),
        ("REDIS_URL", "redis://127.0.0.1:5432/15"),
        ("REDIS_URL", "redis://127.0.0.1:6379/0"),
        ("BREVO_API_URL", "https://api.brevo.com/v3/smtp/email"),
    ],
)
def test_unsafe_targets_are_rejected_without_repeating_them(name: str, value: str) -> None:
    with pytest.raises(UnsafeEnvironment) as caught:
        closed_environment({name: value})
    assert "hidden" not in str(caught.value) and "example.com" not in str(caught.value)


def test_provider_credentials_and_unknown_names_are_not_inherited() -> None:
    shell = {
        "PATH": "/usr/bin",
        "BREVO_API_KEY": "real",
        "CLOUDINARY_API_SECRET": "real",
        "CLOUDINARY_CLOUD_NAME": "real",
        "R2_SECRET_ACCESS_KEY": "real",
        "GEOAPIFY_API_KEY": "real",
        "SENTRY_DSN": "https://real@sentry.example/1",
        "MIGRATION_MODE": "staging",
        "HTTPS_PROXY": "http://proxy.example:3128",
    }
    closed = closed_environment(shell)
    assert "real" not in " ".join(closed.values())
    assert not {"SENTRY_DSN", "MIGRATION_MODE", "HTTPS_PROXY"} & set(closed)
    assert closed["PATH"] == "/usr/bin"


@pytest.mark.parametrize(
    ("name", "value"),
    [
        ("DATABASE_URL", _LOCAL.replace("dormiostay_app:x", "caller:hidden")),
        ("DATABASE_URL_DIRECT", _LOCAL.replace("dormiostay_app:x", "caller:hidden")),
        ("REDIS_URL", "redis://caller:hidden@127.0.0.1:6379/15"),
        ("database_url", _LOCAL.replace("dormiostay_app:x@127.0.0.1", "caller:hidden@localhost")),
    ],
)
def test_credentials_in_an_accepted_target_are_replaced(name: str, value: str) -> None:
    closed = closed_environment({name: value})
    assert closed == closed_environment({})
    assert not any("caller" in kept or "hidden" in kept for kept in closed.values())


@pytest.mark.parametrize("keyspace", [{}, {"db0": {"keys": 1}}, {"db15": {"keys": 3}}])
def test_prepare_never_clears_redis_and_refuses_one_that_holds_keys(
    monkeypatch: pytest.MonkeyPatch, keyspace: dict[str, object]
) -> None:
    calls: list[str] = []

    class Server:
        """Records every command; only `info` and `aclose` are expected."""

        async def info(self, section: str) -> dict[str, object]:
            calls.append(f"info {section}")
            return keyspace

        async def aclose(self) -> None:
            calls.append("aclose")

    class ReachedDatabase(Exception):
        pass

    async def database(_url: str) -> None:
        raise ReachedDatabase

    monkeypatch.setattr("redis.asyncio.Redis.from_url", lambda _url: Server())
    monkeypatch.setattr(launcher, "_create_runtime_role", database)
    for name, value in closed_environment({}).items():
        monkeypatch.setenv(name, value)

    # Only an empty server lets `prepare` go on to the database. Any other command would raise.
    with pytest.raises(UnsafeEnvironment if keyspace else ReachedDatabase):
        launcher._prepare()
    assert calls == ["info keyspace", "aclose"]


@pytest.mark.parametrize(
    ("event", "args", "refused"),
    [
        ("socket.connect", (None, ("127.0.0.1", 5433)), False),
        ("socket.connect", (None, ("::1", 6379, 0, 0)), False),
        ("socket.connect", (None, "/tmp/local.sock"), False),
        ("socket.connect", (None, ("203.0.113.9", 443)), True),
        ("socket.getaddrinfo", ("localhost", 80, 0, 0, 0), False),
        ("socket.getaddrinfo", ("api.brevo.com", 443, 0, 0, 0), True),
        ("socket.getaddrinfo", (b"api.brevo.com", 443, 0, 0, 0), True),
    ],
)
def test_remote_sockets_are_refused(event: str, args: tuple[object, ...], refused: bool) -> None:
    if not refused:
        _refuse_remote_sockets(event, args)
        return
    with pytest.raises(UnsafeEnvironment):
        _refuse_remote_sockets(event, args)


@pytest.mark.parametrize("command", ["prepare", "serve", "worker"])
def test_every_command_stops_before_it_starts_on_an_unsafe_target(command: str) -> None:
    result = subprocess.run(
        [sys.executable, "-m", "tests.e2e", command],
        cwd=_API,
        env={"DATABASE_URL": _LOCAL.replace("5433", "5432")},
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert result.returncode == 1
    assert result.stderr.strip() == (
        "E2E_TARGET_REJECTED: DATABASE_URL must name a port, and never 5432"
    )
