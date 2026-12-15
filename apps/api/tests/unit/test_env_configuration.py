"""Environment configuration: the backend template and local-file isolation of the test suite."""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from app.core.config import Settings

API_DIR = Path(__file__).resolve().parents[2]
REPO = API_DIR.parents[1]
ASSIGN = re.compile(r"^([A-Z_][A-Z0-9_]*)=(.*)$")
DOCUMENTED = re.compile(r"^#?\s*([A-Z_][A-Z0-9_]*)=")


def _settings_env_names() -> set[str]:
    names: set[str] = set()
    for name, field in Settings.model_fields.items():
        names.add(name.upper())
        alias = field.validation_alias
        choices = getattr(alias, "choices", None)
        if choices:
            names.update(str(c).upper() for c in choices)
        elif isinstance(alias, str):
            names.add(alias.upper())
    return names


def test_backend_template_documents_every_setting_and_copies_safely(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    template = (API_DIR / ".env.example").read_text(encoding="utf-8").splitlines()
    documented = {m.group(1) for line in template if (m := DOCUMENTED.match(line.strip()))}
    # Every Settings field is documented under its primary environment name.
    for name, field in Settings.model_fields.items():
        choices = getattr(field.validation_alias, "choices", None)
        candidates = {name.upper(), *(str(c).upper() for c in choices or [])}
        assert candidates & documented, name

    # Active assignments are only known settings and carry no credential.
    assigned = {m.group(1): m.group(2) for line in template if (m := ASSIGN.match(line))}
    assert set(assigned) <= _settings_env_names()
    for name, value in assigned.items():
        assert not re.search(r"KEY|SECRET|TOKEN|PASSWORD", name) or value == "", name

    # A verbatim copy plus the one required database URL starts with built-in defaults and with
    # every hosted provider disabled.
    env_file = tmp_path / ".env"
    env_file.write_text(
        "\n".join(template).replace(
            "DATABASE_URL=\n", "DATABASE_URL=postgresql+asyncpg://u:p@localhost:5432/db\n", 1
        ),
        encoding="utf-8",
    )
    for name in _settings_env_names() | {"DATABASE_URL", "APP_ENV", "FRONTEND_ORIGIN"}:
        monkeypatch.delenv(name, raising=False)
    settings = Settings(_env_file=env_file)  # type: ignore[call-arg]
    defaults = Settings(  # type: ignore[call-arg]
        _env_file=None,
        app_env="development",
        database_url="postgresql+asyncpg://u:p@localhost:5432/db",
        frontend_origin="http://localhost:5173",  # type: ignore[arg-type]
    )
    assert settings.model_dump() == defaults.model_dump()
    assert settings.auth_endpoints_enabled is False
    for provider in (
        "geoapify_api_key",
        "brevo_api_key",
        "cloudinary_api_secret",
        "r2_secret_access_key",
        "sentry_dsn",
        "redis_url",
    ):
        assert getattr(settings, provider) is None, provider


def test_test_suite_never_reads_local_env_files(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    (tmp_path / ".env").write_text("GEOAPIFY_API_KEY=local-developer-key\n", encoding="utf-8")
    (tmp_path / "apps" / "api").mkdir(parents=True)
    (tmp_path / "apps" / "api" / ".env").write_text(
        "BREVO_API_KEY=local-developer-key\n", encoding="utf-8"
    )
    monkeypatch.chdir(tmp_path)
    monkeypatch.delenv("GEOAPIFY_API_KEY", raising=False)
    monkeypatch.delenv("BREVO_API_KEY", raising=False)
    assert Settings.model_config["env_file"] is None
    settings = Settings()  # type: ignore[call-arg]
    assert settings.geoapify_api_key is None
    assert settings.brevo_api_key is None


def test_root_template_is_compose_only() -> None:
    root = (REPO / ".env.example").read_text(encoding="utf-8").splitlines()
    names = {m.group(1) for line in root if (m := DOCUMENTED.match(line.strip()))}
    assert names == {"POSTGRES_PASSWORD", "POSTGRES_DB", "POSTGRES_USER"}
    compose = (REPO / "docker-compose.yml").read_text(encoding="utf-8")
    assert set(re.findall(r"\$\{([A-Z_]+)", compose)) <= names
