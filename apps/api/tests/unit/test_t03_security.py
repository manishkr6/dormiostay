import asyncio
import json
import logging
import os
import shutil
import ssl
import subprocess
import sys
from pathlib import Path
from typing import Any
from unittest.mock import AsyncMock

import asyncpg  # type: ignore[import-untyped]
import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.logging import JsonFormatter
from app.core.sentry import sanitize_event
from app.db.session import (
    _engine_url_and_connect_args,
    async_url,
    check_runtime_database,
    create_engine,
)
from app.db.test_target import validate_test_url, verify_test_connection
from app.main import create_app

NAME = "dormiostay_t03_test_guard"


@pytest.mark.parametrize(
    "query",
    [
        "database=dormiostay",
        "dbname=dormiostay",
        "host=other",
        "port=5432",
        "user=admin",
        "password=secret",
        "dsn=postgresql://other",
        "server_settings=x",
        "ssl=disable&ssl=require",
        "sslmode=require&ssl=require",
        "%64atabase=dormiostay",
    ],
)
def test_reject_target_overrides(query: str) -> None:
    with pytest.raises(ValueError):
        validate_test_url(f"postgresql://test@127.0.0.1/{NAME}?{query}", NAME)


@pytest.mark.parametrize(
    "database,host,approval",
    [
        ("dormiostay", "127.0.0.1", NAME),
        ("postgres", "127.0.0.1", NAME),
        (NAME, "example.com", NAME),
        (NAME, "127.0.0.1", None),
        (NAME, "127.0.0.1", "dormiostay_t03_test_other"),
    ],
)
def test_reject_nonapproved_targets(database: str, host: str, approval: str | None) -> None:
    with pytest.raises(ValueError):
        validate_test_url(f"postgresql://test@{host}/{database}", approval)


def test_effective_database_must_match() -> None:
    import asyncio

    connection = AsyncMock()
    connection.scalar.return_value = "dormiostay"
    with pytest.raises(RuntimeError):
        asyncio.run(verify_test_connection(connection, NAME))


def test_tls_option_is_preserved() -> None:
    url = async_url("postgresql://test@localhost/db?sslmode=require")
    assert url.query == {"ssl": "require"}


def test_sensitive_exception_and_record_are_not_logged() -> None:
    secret = "synthetic-sensitive-value"
    try:
        raise IntegrityError(secret, {"password": secret}, Exception(secret))
    except IntegrityError:
        record = logging.LogRecord(secret, logging.ERROR, secret, 1, secret, (), sys.exc_info())
    record.request_id = "12345678-1234-1234-1234-123456789012"
    output = JsonFormatter().format(record)
    assert secret not in output
    assert json.loads(output)["code"] == "INTERNAL_SERVER_ERROR"
    assert json.loads(output)["request_id"] == "12345678-1234-1234-1234-123456789012"


def test_sentry_discards_sensitive_event_fields() -> None:
    secret = "synthetic-sensitive-value"
    event = sanitize_event(
        {
            "message": secret,
            "extra": {"sql": secret},
            "request": {"data": secret, "headers": {"Authorization": secret}},
            "exception": {"values": [{"value": secret}]},
            "tags": {"request_id": "12345678-1234-1234-1234-123456789012", "password": secret},
        },
        {},
    )
    assert secret not in json.dumps(event)
    assert event["tags"]["code"] == "INTERNAL_SERVER_ERROR"


def test_startup_fails_safely(monkeypatch: pytest.MonkeyPatch) -> None:
    async def unsafe(_: str) -> None:
        raise RuntimeError("synthetic-sensitive-value")

    monkeypatch.setattr("app.main.check_runtime_database", unsafe)
    with pytest.raises(RuntimeError, match="^DATABASE_STARTUP_CHECK_FAILED$"):
        with TestClient(create_app()):
            pass


_ISOLATED_PG_TLS_VARS: tuple[str, ...] = (
    "PGHOST",
    "PGPORT",
    "PGDATABASE",
    "PGUSER",
    "PGSSLMODE",
    "PGSSLROOTCERT",
    "PGSSLCRL",
    "PGSSLCERT",
    "PGSSLKEY",
    "PGSSLNEGOTIATION",
    "PGSSLMINPROTOCOLVERSION",
    "PGSSLMAXPROTOCOLVERSION",
)


def _isolate_pg_tls_env(monkeypatch: pytest.MonkeyPatch, tmp_home: Path) -> None:
    """Isolate HOME and all PostgreSQL TLS env vars so host defaults cannot leak."""
    monkeypatch.setenv("HOME", str(tmp_home))
    for var in _ISOLATED_PG_TLS_VARS:
        monkeypatch.delenv(var, raising=False)


def test_verify_full_builds_verified_ssl_context_and_strips_query(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    url, connect_args = _engine_url_and_connect_args(
        "postgresql+asyncpg://dormiostay_app:synthetic-pw@ep-staging.neon.tech/neondb?sslmode=verify-full"
    )
    assert url.drivername == "postgresql+asyncpg"
    assert "ssl" not in url.query
    assert "sslmode" not in url.query
    assert connect_args["server_settings"] == {"timezone": "UTC"}
    ctx = connect_args["ssl"]
    assert isinstance(ctx, ssl.SSLContext)
    assert ctx.verify_mode == ssl.CERT_REQUIRED
    assert ctx.check_hostname is True


def test_explicit_pg_tls_policy_preserved_and_invalid_rejected_before_transport(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    invalid_ca = tmp_path / "missing-ca.pem"
    monkeypatch.setenv("PGSSLROOTCERT", str(invalid_ca))

    # Preserves ssl=verify-full on URL so asyncpg enforces PGSSLROOTCERT rather than
    # falling back to system CA trust.
    url, connect_args = _engine_url_and_connect_args(
        "postgresql+asyncpg://dormiostay_app:synthetic-pw@staging.invalid/neondb?sslmode=verify-full"
    )
    assert url.query == {"ssl": "verify-full"}
    assert "ssl" not in connect_args

    transport_reached = False

    class _SentinelTransportError(RuntimeError):
        pass

    async def run() -> None:
        nonlocal transport_reached
        loop = asyncio.get_running_loop()

        async def fail_on_transport(*args: Any, **kwargs: Any) -> Any:
            nonlocal transport_reached
            transport_reached = True
            raise _SentinelTransportError("transport-intercepted")

        monkeypatch.setattr(loop, "create_connection", fail_on_transport)
        with pytest.raises(FileNotFoundError):
            await check_runtime_database(
                "postgresql+asyncpg://dormiostay_app:synthetic-pw"
                "@127.0.0.1/neondb?sslmode=verify-full"
            )

    asyncio.run(run())
    assert transport_reached is False

    # Empty PGSSLROOTCERT fails closed before transport with a sanitized ValueError.
    monkeypatch.setenv("PGSSLROOTCERT", "")
    with pytest.raises(ValueError, match="Invalid PostgreSQL TLS environment configuration"):
        _engine_url_and_connect_args(
            "postgresql+asyncpg://dormiostay_app:synthetic-pw@127.0.0.1:5432/neondb?sslmode=verify-full"
        )


@pytest.mark.parametrize(
    "filename",
    ["root.crt"],
)
def test_default_pg_root_crt_preserves_explicit_ca_policy(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, filename: str
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    pg_dir = tmp_path / ".postgresql"
    pg_dir.mkdir()
    (pg_dir / filename).write_text("placeholder", encoding="utf-8")

    url, connect_args = _engine_url_and_connect_args(
        "postgresql+asyncpg://dormiostay_app:synthetic-pw"
        "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
    )
    assert url.query == {"ssl": "verify-full"}
    assert "ssl" not in connect_args


@pytest.mark.parametrize(
    "filename",
    ["root.crl", "postgresql.crt", "postgresql.key"],
)
def test_unsupported_default_pg_tls_files_rejected_before_transport(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, filename: str
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    pg_dir = tmp_path / ".postgresql"
    pg_dir.mkdir()
    (pg_dir / filename).write_text("placeholder", encoding="utf-8")

    with pytest.raises(ValueError, match="Unsupported PostgreSQL TLS policy file"):
        _engine_url_and_connect_args(
            "postgresql+asyncpg://dormiostay_app:synthetic-pw"
            "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
        )


@pytest.mark.parametrize(
    "filename",
    ["root.crt", "root.crl", "postgresql.crt", "postgresql.key"],
)
def test_dangling_default_pg_tls_symlink_fails_closed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, filename: str
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    pg_dir = tmp_path / ".postgresql"
    pg_dir.mkdir()
    (pg_dir / filename).symlink_to(tmp_path / "missing-target.pem")

    with pytest.raises(ValueError, match=r"PostgreSQL TLS policy (?:path|file)"):
        _engine_url_and_connect_args(
            "postgresql+asyncpg://dormiostay_app:synthetic-pw"
            "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
        )


@pytest.mark.parametrize(
    ("env_overrides", "expect_error_match", "expect_system_ctx"),
    [
        ({"PGSSLROOTCERT": "/tmp/ca.pem", "PGSSLCRL": ""}, "Unsupported PostgreSQL TLS", False),
        ({"PGSSLROOTCERT": "", "PGSSLCRL": "/tmp/crl.pem"}, "Invalid PostgreSQL TLS", False),
        ({"PGSSLKEY": "/tmp/orphan.key"}, "Unsupported PostgreSQL TLS", False),
        ({"PGSSLCERT": "/tmp/client.crt"}, "Unsupported PostgreSQL TLS", False),
        (
            {"PGSSLCERT": "/tmp/client.crt", "PGSSLKEY": "/tmp/client.key"},
            "Unsupported PostgreSQL TLS",
            False,
        ),
        (
            {"PGSSLROOTCERT": "/tmp/ca.pem", "PGSSLMINPROTOCOLVERSION": "TLSv1.3"},
            "Unsupported PostgreSQL TLS",
            False,
        ),
        ({"PGSSLROOTCERT": "/tmp/ca.pem"}, None, False),
        ({}, None, True),
    ],
)
def test_pg_tls_env_validation_covers_all_settings(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
    env_overrides: dict[str, str],
    expect_error_match: str | None,
    expect_system_ctx: bool,
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    for key, val in env_overrides.items():
        monkeypatch.setenv(key, val)

    target_url = (
        "postgresql+asyncpg://dormiostay_app:synthetic-pw"
        "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
    )
    if expect_error_match is not None:
        with pytest.raises(ValueError, match=expect_error_match):
            _engine_url_and_connect_args(target_url)
        return

    url, connect_args = _engine_url_and_connect_args(target_url)
    if expect_system_ctx:
        assert "ssl" not in url.query
        assert isinstance(connect_args["ssl"], ssl.SSLContext)
        assert connect_args["ssl"].verify_mode == ssl.CERT_REQUIRED
        assert connect_args["ssl"].check_hostname is True
    else:
        assert url.query == {"ssl": "verify-full"}
        assert "ssl" not in connect_args


def test_invalid_home_and_pg_dir_fail_closed(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    target_url = (
        "postgresql+asyncpg://dormiostay_app:synthetic-pw"
        "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
    )

    # Regular file at ~/.postgresql
    pg_file = tmp_path / ".postgresql"
    pg_file.write_text("not-a-directory", encoding="utf-8")
    with pytest.raises(ValueError, match="Invalid PostgreSQL TLS configuration directory"):
        _engine_url_and_connect_args(target_url)
    pg_file.unlink()

    # Dangling symlink at ~/.postgresql
    pg_file.symlink_to(tmp_path / "missing-pg-dir")
    with pytest.raises(ValueError, match="Invalid PostgreSQL TLS configuration directory"):
        _engine_url_and_connect_args(target_url)
    pg_file.unlink()

    # Non-directory HOME
    home_file = tmp_path / "not-a-home-dir"
    home_file.write_text("file", encoding="utf-8")
    monkeypatch.setenv("HOME", str(home_file))
    with pytest.raises(ValueError, match="Invalid HOME directory"):
        _engine_url_and_connect_args(target_url)


def test_inaccessible_pg_dir_fails_closed(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    if os.geteuid() == 0:
        pytest.skip("Root user bypasses directory permission checks")
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    pg_dir = tmp_path / ".postgresql"
    pg_dir.mkdir(mode=0o000)
    try:
        with pytest.raises(ValueError, match="Inaccessible PostgreSQL TLS configuration directory"):
            _engine_url_and_connect_args(
                "postgresql+asyncpg://dormiostay_app:synthetic-pw"
                "@ep-staging.neon.tech:5432/neondb?sslmode=verify-full"
            )
    finally:
        pg_dir.chmod(0o700)


def test_create_engine_preserves_local_and_require_modes(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    local_engine = create_engine("postgresql://dormiostay_app:synthetic-pw@127.0.0.1:5433/neondb")
    try:
        assert "ssl" not in local_engine.url.query
        assert local_engine.pool._pre_ping is True
        assert local_engine.sync_engine.hide_parameters is True
    finally:
        local_engine.sync_engine.dispose()

    require_url, require_args = _engine_url_and_connect_args(
        "postgresql://dormiostay_app:synthetic-pw@localhost/neondb?sslmode=require"
    )
    assert require_url.query == {"ssl": "require"}
    assert "ssl" not in require_args
    assert require_args["server_settings"] == {"timezone": "UTC"}


@pytest.mark.parametrize(
    "bad_query",
    [
        "sslmode=verify-full&ssl=verify-full",
        "sslmode=verify-full&ssl=disable",
        "sslmode=verify-full&sslrootcert=/tmp/ca.pem",
    ],
)
def test_conflicting_or_unsupported_tls_params_fail_closed(bad_query: str) -> None:
    with pytest.raises(ValueError):
        create_engine(
            f"postgresql+asyncpg://dormiostay_app:synthetic-pw@ep-staging.neon.tech/neondb?{bad_query}"
        )


def test_sqlalchemy_passes_verified_ssl_context_to_asyncpg_connect(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """Mocked driver boundary: verify SQLAlchemy forwards SSLContext and stripped URL to asyncpg."""
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    captured: dict[str, Any] = {}

    class _AbortAfterInspectError(RuntimeError):
        pass

    async def fake_connect(*args: Any, **kwargs: Any) -> Any:
        captured["args"] = args
        captured["kwargs"] = kwargs
        raise _AbortAfterInspectError("inspected")

    monkeypatch.setattr(asyncpg, "connect", fake_connect)

    async def run() -> None:
        with pytest.raises(_AbortAfterInspectError):
            await check_runtime_database(
                "postgresql+asyncpg://dormiostay_app:synthetic-pw"
                "@ep-staging.neon.tech/neondb?sslmode=verify-full"
            )

    asyncio.run(run())
    kwargs = captured["kwargs"]
    assert isinstance(kwargs["ssl"], ssl.SSLContext)
    assert kwargs["ssl"].verify_mode == ssl.CERT_REQUIRED
    assert kwargs["ssl"].check_hostname is True
    assert kwargs["server_settings"] == {"timezone": "UTC"}


def test_deterministic_actual_driver_reproduction_before_and_after(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """Actual asyncpg config execution with isolated HOME/PGSSL*/PGPORT and mock transport."""
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    synthetic_url = (
        "postgresql+asyncpg://dormiostay_app:synthetic-pw@127.0.0.1:5432/neondb?sslmode=verify-full"
    )

    class _InterceptedTransportError(RuntimeError):
        pass

    transport_calls: list[tuple[str, int]] = []

    async def run_before_and_after() -> None:
        loop = asyncio.get_running_loop()

        async def intercept_create_connection(
            protocol_factory: Any, host: str, port: int, *args: Any, **kwargs: Any
        ) -> Any:
            transport_calls.append((host, port))
            raise _InterceptedTransportError("intercepted-before-socket")

        monkeypatch.setattr(loop, "create_connection", intercept_create_connection)

        # 1. Original string-mode path (ssl="verify-full" without SSLContext) fails before
        #    transport with ClientConfigurationError when $HOME/.postgresql/root.crt is absent.
        legacy_engine = create_async_engine(async_url(synthetic_url), pool_pre_ping=True)
        try:
            with pytest.raises(
                asyncpg.exceptions.ClientConfigurationError,
                match=r"root certificate file .*root\.crt",
            ):
                async with legacy_engine.connect():
                    pass
        finally:
            await legacy_engine.dispose()
        assert transport_calls == []

        # 2. Corrected create_engine / check_runtime_database path parses config cleanly and
        #    reaches the intercepted transport boundary without touching network or ~/.postgresql.
        with pytest.raises(_InterceptedTransportError, match="intercepted-before-socket"):
            await check_runtime_database(synthetic_url)
        assert transport_calls == [("127.0.0.1", 5432)]

    asyncio.run(run_before_and_after())


def test_verify_full_ssl_context_rejects_untrusted_certificate(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    """In-memory TLS handshake using the exact SSLContext rejects an untrusted self-signed cert."""
    _isolate_pg_tls_env(monkeypatch, tmp_path)
    openssl = shutil.which("openssl")
    if openssl is None:
        pytest.skip("openssl binary not available")

    cert_file = tmp_path / "server.crt"
    key_file = tmp_path / "server.key"
    subprocess.run(
        [
            openssl,
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-keyout",
            str(key_file),
            "-out",
            str(cert_file),
            "-days",
            "1",
            "-nodes",
            "-subj",
            "/CN=ep-staging.neon.tech",
        ],
        check=True,
        capture_output=True,
    )

    _, connect_args = _engine_url_and_connect_args(
        "postgresql+asyncpg://dormiostay_app:synthetic-pw"
        "@ep-staging.neon.tech/neondb?sslmode=verify-full"
    )
    client_ctx = connect_args["ssl"]
    server_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    server_ctx.load_cert_chain(certfile=str(cert_file), keyfile=str(key_file))

    c_in, c_out = ssl.MemoryBIO(), ssl.MemoryBIO()
    s_in, s_out = ssl.MemoryBIO(), ssl.MemoryBIO()
    client_obj = client_ctx.wrap_bio(c_in, c_out, server_hostname="ep-staging.neon.tech")
    server_obj = server_ctx.wrap_bio(s_in, s_out, server_side=True)

    with pytest.raises(ssl.SSLCertVerificationError):
        for _ in range(10):
            for obj, out_bio, peer_in in (
                (client_obj, c_out, s_in),
                (server_obj, s_out, c_in),
            ):
                try:
                    obj.do_handshake()
                except (ssl.SSLWantReadError, ssl.SSLWantWriteError):
                    pass
                data = out_bio.read()
                if data:
                    peer_in.write(data)
