"""T-45 route permission matrix: every registered route, every kind of account, both transports.

`_ACCESS` is written by hand from the specifications. A route that is registered without an entry
here fails the suite, so a new endpoint cannot ship unclassified. Requests go through the real
application and its real dependencies. Only stored sessions and the owner-approval lookup are
replaced, and the endpoint itself is stubbed to prove that a permitted caller reaches it. The
T-45 PostgreSQL suite covers the same boundaries with real sessions and RLS.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Iterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Final, Literal
from unittest.mock import AsyncMock, MagicMock
from uuid import UUID, uuid4

import httpx
import pytest
from fastapi import FastAPI
from fastapi.routing import APIRoute, RouteContext, iter_route_contexts
from fastapi.testclient import TestClient

from app.core import permissions
from app.core.config import Settings, get_settings
from app.core.csrf import SAFE_METHODS, generate_session_csrf_token, get_csrf_signing_key
from app.core.errors import AppError
from app.core.security import generate_session_token, hash_session_token
from app.db.models import User, UserSession
from app.db.repositories import session_repo
from app.db.session import get_public_search_session, get_session, get_session_factory
from app.main import create_app

_ORIGIN = "https://app.example.test"
_UNKNOWN_FIELD = "t45_unexpected"
_API = "/api/v1"

Access = Literal[
    "public",  # no session needed
    "public_write",  # no session needed, but CSRF and Origin are
    "webhook",  # its own shared secret
    "admin_sign_in",  # Web-only steps before an Admin session exists
    "any_user",
    "account",  # Tenant or Owner
    "tenant",
    "tenant_verified",
    "owner",
    "owner_verified",
    "owner_approved",
    "owner_approved_verified",
    "admin",
]

_ADMIN_CATALOGUE = {
    "amenities": "amenity_id",
    "institutions": "institution_id",
    "locations": "location_id",
    "property-categories": "category_id",
}
_PROPERTY = "/owner/properties/{property_id}"
_TABLE: Final[dict[Access, tuple[str, ...]]] = {
    "public": (
        "GET /amenities",
        "GET /institutions",
        "GET /locations",
        "GET /property-categories",
        "GET /homepage",
        "GET /public/home-hero",
        "GET /properties",
        "GET /properties/{slug}",
        "GET /properties/{property_id_or_slug}/reviews",
        "GET /healthz",
        "GET /readyz",
        "GET /auth/csrf",
    ),
    "public_write": (
        "POST /properties/{slug}/views",
        "POST /auth/signup",
        "POST /auth/login",
        "POST /auth/verify-email",
        "POST /auth/resend-verification",
        "POST /auth/forgot-password",
        "POST /auth/reset-password",
    ),
    "webhook": ("POST /webhooks/brevo",),
    "admin_sign_in": (
        "POST /auth/admin/login",
        "POST /auth/admin/mfa/setup",
        "POST /auth/admin/mfa/enable",
        "POST /auth/admin/mfa/verify",
        "POST /auth/admin/mfa/recovery-codes/regenerate",
    ),
    "any_user": ("GET /auth/me", "POST /auth/logout", "GET /geo/autocomplete", "GET /geo/reverse"),
    "account": (
        "GET /users/me/profile",
        "PATCH /users/me/profile",
        "GET /notifications",
        "GET /notifications/unread-count",
        "POST /notifications/read-all",
        "POST /notifications/{notification_id}/read",
        "GET /reports",
        "POST /reports",
        "GET /visits",
        "PATCH /visits/{visit_id}",
    ),
    "tenant": (
        "GET /saved",
        "POST /saved/{property_id}",
        "DELETE /saved/{property_id}",
        # Email verification and confirmed-visit gating run in review_service; deletion stays open.
        "POST /properties/{property_id_or_slug}/reviews",
        "PATCH /reviews/{review_id}",
        "DELETE /reviews/{review_id}",
    ),
    "tenant_verified": ("POST /visits",),
    "owner": ("GET /owner/application", "DELETE /reviews/{review_id}/reply"),
    "owner_verified": (
        "POST /owner/application",
        "POST /owner/documents",
        "POST /owner/documents/presign",
        "GET /owner/analytics",
        "GET /owner/dashboard",
        # Approval is checked in the service; the T-45 PostgreSQL suite covers it.
        "PATCH /owner/rooms/{room_id}/availability",
    ),
    "owner_approved": (
        "GET /owner/properties",
        f"GET {_PROPERTY}",
        # Email verification is checked in review_service.upsert_owner_reply.
        "POST /reviews/{review_id}/reply",
        "PUT /reviews/{review_id}/reply",
    ),
    "owner_approved_verified": (
        "POST /owner/properties",
        f"PATCH {_PROPERTY}",
        f"PUT {_PROPERTY}/amenities",
        f"PUT {_PROPERTY}/location",
        f"PUT {_PROPERTY}/rules",
        f"POST {_PROPERTY}/submit",
        f"POST {_PROPERTY}/rooms",
        f"PATCH {_PROPERTY}/rooms/{{room_id}}",
        f"DELETE {_PROPERTY}/rooms/{{room_id}}",
        f"POST {_PROPERTY}/images",
        f"POST {_PROPERTY}/images/sign",
        f"PUT {_PROPERTY}/images/order",
        f"PATCH {_PROPERTY}/images/{{image_id}}",
        f"DELETE {_PROPERTY}/images/{{image_id}}",
    ),
    "admin": (
        *(f"GET /admin/{name}" for name in _ADMIN_CATALOGUE),
        *(f"POST /admin/{name}" for name in _ADMIN_CATALOGUE),
        *(f"PATCH /admin/{name}/{{{key}}}" for name, key in _ADMIN_CATALOGUE.items()),
        "GET /admin/audit",
        "GET /admin/audit/summary",
        "GET /admin/home-hero-themes",
        "POST /admin/home-hero-themes",
        "POST /admin/home-hero-themes/upload-params",
        "PATCH /admin/home-hero-themes/{theme_id}",
        "DELETE /admin/home-hero-themes/{theme_id}",
        "GET /admin/overview",
        "GET /admin/email-status",
        "GET /admin/documents/{document_id}/link",
        "GET /admin/hosts",
        "GET /admin/hosts/{application_id}",
        "PATCH /admin/hosts/{application_id}",
        "PATCH /admin/hosts/owners/{owner_id}/status",
        "GET /admin/properties",
        "GET /admin/properties/{property_id}",
        "PATCH /admin/properties/{property_id}/moderation",
        "PATCH /admin/properties/{property_id}/verification",
        "GET /admin/reports",
        "GET /admin/reports/{report_id}",
        "PATCH /admin/reports/{report_id}",
        "PATCH /admin/reviews/{review_id}/status",
        "PATCH /admin/users/{user_id}/status",
        "GET /auth/admin/session",
    ),
}
_ACCESS: Final[dict[str, Access]] = {
    f"{method} {_API}{path}": access
    for access, entries in _TABLE.items()
    for method, path in (entry.split(" ", 1) for entry in entries)
} | {"GET /healthz": "public", "GET /readyz": "public"}


@dataclass(frozen=True)
class _Actor:
    role: str
    verified: bool = True
    approved: bool = False
    mfa: bool = False
    status: str = "active"


_ACTORS: Final = {
    "student unverified": _Actor("tenant", verified=False),
    "student verified": _Actor("tenant"),
    "student suspended": _Actor("tenant", status="suspended"),
    "student banned": _Actor("tenant", status="banned"),
    "owner unverified": _Actor("owner", verified=False),
    "owner pending": _Actor("owner"),
    "owner approved": _Actor("owner", approved=True),
    "owner approved unverified": _Actor("owner", approved=True, verified=False),
    "owner suspended": _Actor("owner", approved=True, status="suspended"),
    "owner banned": _Actor("owner", approved=True, status="banned"),
    "admin without MFA": _Actor("admin"),
    "admin": _Actor("admin", mfa=True),
    "admin suspended": _Actor("admin", mfa=True, status="suspended"),
}


def _refusals(access: Access, actor: _Actor, transport: str) -> set[str]:
    """The codes of every rule this caller breaks. An empty set means the route must admit them."""
    if actor.status != "active":
        return {"ACCOUNT_DISABLED"}
    if actor.role == "admin" and transport == "native":
        return {"ADMIN_NATIVE_ACCESS_DISALLOWED"}
    if access == "any_user":
        return set()
    if access == "admin":
        if transport == "native":
            return {"ADMIN_NATIVE_ACCESS_DISALLOWED"}
        if actor.role != "admin":
            return {"FORBIDDEN_ROLE"}
        return set() if actor.mfa else {"MFA_REQUIRED"}
    broken = set()
    roles = {"account": {"tenant", "owner"}, "tenant": {"tenant"}, "tenant_verified": {"tenant"}}
    if actor.role not in roles.get(access, {"owner"}):
        broken.add("FORBIDDEN_ROLE")
    if access.endswith("verified") and not actor.verified:
        broken.add("EMAIL_NOT_VERIFIED")
    if access.startswith("owner_approved") and actor.role == "owner" and not actor.approved:
        broken.add("OWNER_NOT_APPROVED")
    return broken


@dataclass
class _Matrix:
    app: FastAPI
    client: TestClient
    settings: Settings
    sessions: dict[str, tuple[UserSession, User]]
    approved: set[UUID]
    routes: dict[str, RouteContext]

    def sign_in(self, actor: _Actor) -> str:
        token, now = generate_session_token(), datetime.now(UTC)
        user = User(
            id=uuid4(),
            email=f"{uuid4().hex}@example.test",
            password_hash="unused",
            role=actor.role,
            status=actor.status,
            email_verified_at=now if actor.verified else None,
        )
        session = UserSession(
            id=uuid4(),
            user_id=user.id,
            token_hash=hash_session_token(token),
            last_activity_at=now,
            expires_at=now + timedelta(minutes=20),
            absolute_expires_at=now + timedelta(days=1),
            mfa_verified_at=now if actor.mfa else None,
        )
        self.sessions[session.token_hash] = (session, user)
        if actor.approved:
            self.approved.add(user.id)
        return token

    def web(self, token: str) -> dict[str, str]:
        return {
            "Origin": _ORIGIN,
            "Cookie": f"{self.settings.session_cookie_name}={token}",
            "X-CSRF-Token": generate_session_csrf_token(
                hash_session_token(token), get_csrf_signing_key(self.settings)
            ),
        }

    def send(
        self, key: str, headers: dict[str, str], query: dict[str, Any] | None = None
    ) -> httpx.Response:
        """Call one route with well-formed path values and, for writes, one unknown body field."""
        method, template = key.split(" ", 1)
        names = self.routes[key].param_convertors
        path = template.format(**{n: "a-pg" if n == "slug" else str(uuid4()) for n in names})
        body = {_UNKNOWN_FIELD: 1} if self.routes[key].body_field is not None else None
        params: dict[str, Any] = {}
        if path.endswith("/geo/autocomplete"):
            params = {"text": "tadong"}
        elif path.endswith("/geo/reverse"):
            params = {"lat": 27.3, "lon": 88.6}
        elif path.endswith("/public/home-hero"):
            params = {"platform": "web"}
        self.client.cookies.clear()
        response: httpx.Response = self.client.request(
            method, path, json=body, headers=headers, params={**params, **(query or {})}
        )
        return response

    def admitted(self, key: str, response: httpx.Response) -> bool:
        """Body validation and the endpoint both run only after every permission dependency."""
        error = response.json()["error"]
        if self.routes[key].body_field is None:
            return bool(error["code"] == "T45_REACHED")
        return response.status_code == 422 and any(
            name.split(".")[-1] == _UNKNOWN_FIELD for name in error["fields"]
        )


def _code(response: httpx.Response) -> str:
    return str(response.json()["error"]["code"])


@pytest.fixture
def matrix(monkeypatch: pytest.MonkeyPatch) -> Iterator[_Matrix]:
    settings = Settings.model_validate(
        {
            "app_env": "development",
            "database_url": "postgresql+asyncpg://dormiostay_app:pw@localhost/unused",
            "frontend_origin": _ORIGIN,
            "auth_endpoints_enabled": True,
            "csrf_secret_key": "k9vP2mX7qL4nR8wZ1cB5tY3hJ6fN0dG8",
            "rate_limit_enabled": False,
        }
    )
    app = create_app(settings)
    sessions: dict[str, tuple[UserSession, User]] = {}
    approved: set[UUID] = set()
    database = AsyncMock()

    @asynccontextmanager
    async def opened() -> AsyncIterator[Any]:
        yield database

    database.begin = opened
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_session_factory] = lambda: MagicMock(side_effect=opened)
    app.dependency_overrides[get_session] = lambda: database
    app.dependency_overrides[get_public_search_session] = lambda: database

    async def find(_: Any, token_hash: str) -> tuple[UserSession, User] | None:
        return sessions.get(token_hash)

    async def is_approved(_: Any, user_id: UUID) -> bool:
        return user_id in approved

    monkeypatch.setattr("app.db.session.verify_runtime_role", AsyncMock())
    monkeypatch.setattr(session_repo, "get_session_with_user_by_token_hash", find)
    monkeypatch.setattr(session_repo, "update_session_activity", AsyncMock(return_value=True))
    monkeypatch.setattr(permissions, "is_owner_approved", is_approved)
    monkeypatch.setattr(permissions, "require_live_admin_session", AsyncMock())

    async def reached(**_: Any) -> None:
        raise AppError(code="T45_REACHED", message="The endpoint ran.", status_code=418)

    routes: dict[str, RouteContext] = {}
    for route in iter_route_contexts(app.routes):
        if isinstance(route.original_route, APIRoute):
            for method in route.methods or ():
                key = f"{method} {route.path}"
                assert key not in routes, f"Registered twice: {key}"
                routes[key] = route
            # The dependencies stay real. These contexts belong to this application only.
            route.dependant.call = reached
    with TestClient(app, base_url="https://api.example.test") as client:
        yield _Matrix(app, client, settings, sessions, approved, routes)


def _keys(*access: Access) -> list[str]:
    return [key for key, value in _ACCESS.items() if value in access]


_NO_SESSION: Final = {"public", "public_write", "webhook", "admin_sign_in"}
_PROTECTED = [key for key, access in _ACCESS.items() if access not in _NO_SESSION]
_CSRF_WRITES = [
    key
    for key, access in _ACCESS.items()
    if key.split()[0] not in SAFE_METHODS and access != "webhook"
]


def test_every_registered_route_is_classified(matrix: _Matrix) -> None:
    registered = set(matrix.routes)
    assert registered - set(_ACCESS) == set(), "Classify each new route in _TABLE."
    assert set(_ACCESS) - registered == set(), "These routes no longer exist."
    assert sum(len(entries) for entries in _TABLE.values()) + 2 == len(_ACCESS)
    # Nothing else is mounted except the schema and the development-only docs.
    others = {
        route.path
        for route in iter_route_contexts(matrix.app.routes)
        if not isinstance(route.original_route, APIRoute)
    }
    assert others == {"/openapi.json", "/docs", "/docs/oauth2-redirect", "/redoc"}


@pytest.mark.parametrize("transport", ["web", "native"])
@pytest.mark.parametrize("name", _ACTORS)
def test_each_account_reaches_only_its_own_routes(
    matrix: _Matrix, name: str, transport: str
) -> None:
    actor = _ACTORS[name]
    token = matrix.sign_in(actor)
    headers = matrix.web(token) if transport == "web" else {"Authorization": f"Bearer {token}"}
    failures = []
    for key in _PROTECTED:
        response = matrix.send(key, headers)
        refusals = _refusals(_ACCESS[key], actor, transport)
        if refusals:
            correct = response.status_code == 403 and _code(response) in refusals
        else:
            correct = matrix.admitted(key, response)
        if not correct:
            failures.append((key, response.status_code, _code(response), refusals or "admit"))
    assert failures == []


def test_an_anonymous_caller_reaches_no_protected_route(matrix: _Matrix) -> None:
    for key in _PROTECTED:
        response = matrix.send(key, {"Authorization": "Bearer not-a-real-session"})
        assert (response.status_code, _code(response)) == (401, "SESSION_INVALID"), key
        response = matrix.send(key, {})
        if key in _CSRF_WRITES:
            assert (response.status_code, _code(response)) == (403, "FORBIDDEN_ORIGIN"), key
        else:
            assert (response.status_code, _code(response)) == (401, "UNAUTHORIZED"), key


def test_public_routes_need_no_session(matrix: _Matrix) -> None:
    for key in _keys("public"):
        response = matrix.send(key, {})
        assert response.status_code in {200, 418}, (key, response.text)


def test_the_webhook_refuses_a_caller_without_its_secret(matrix: _Matrix) -> None:
    for headers in ({}, {"Authorization": "Bearer guess"}, matrix.web(matrix.sign_in(_ADMIN))):
        response = matrix.send(f"POST {_API}/webhooks/brevo", headers)
        assert response.status_code in {401, 403, 404, 503}, response.text


_ADMIN = _ACTORS["admin"]


def test_admin_sign_in_steps_are_web_only(matrix: _Matrix) -> None:
    for key in _keys("admin_sign_in"):
        for headers in (
            {"Authorization": f"Bearer {matrix.sign_in(_ADMIN)}"},
            {"X-Client-Type": "native"},
        ):
            response = matrix.send(key, headers)
            assert (response.status_code, _code(response)) == (
                403,
                "ADMIN_NATIVE_ACCESS_DISALLOWED",
            ), key


def test_every_browser_write_needs_the_exact_origin_and_its_own_csrf_token(
    matrix: _Matrix,
) -> None:
    other = matrix.web(matrix.sign_in(_ACTORS["student verified"]))["X-CSRF-Token"]
    for key in _CSRF_WRITES:
        signed_in = _ACCESS[key] not in {"public_write", "admin_sign_in"}
        actor = _ADMIN if _ACCESS[key] == "admin" else _ACTORS["owner approved"]
        valid = matrix.web(matrix.sign_in(actor))
        if not signed_in:
            valid.pop("Cookie")
        for changes, code in (
            ({"Origin": None}, "FORBIDDEN_ORIGIN"),
            ({"Origin": "https://evil.example.test"}, "FORBIDDEN_ORIGIN"),
            ({"Origin": f"{_ORIGIN}.evil.test"}, "FORBIDDEN_ORIGIN"),
            ({"X-CSRF-Token": None}, "CSRF_"),
            ({"X-CSRF-Token": "sess.1.x.y"}, "CSRF_"),
            ({"X-CSRF-Token": other}, "CSRF_"),
        ):
            headers = {k: v for k, v in {**valid, **changes}.items() if v is not None}
            response = matrix.send(key, headers)
            assert response.status_code == 403, (key, changes, response.text)
            assert _code(response).startswith(code), (key, changes, response.text)


def test_mixed_credentials_are_refused_everywhere(matrix: _Matrix) -> None:
    for key in _PROTECTED:
        actor = _ADMIN if _ACCESS[key] == "admin" else _ACTORS["owner approved"]
        token = matrix.sign_in(actor)
        headers = {**matrix.web(token), "Authorization": f"Bearer {token}"}
        response = matrix.send(key, headers)
        assert (response.status_code, _code(response)) == (400, "AMBIGUOUS_CREDENTIALS"), key


def _request_schemas(schema: dict[str, Any], node: Any, seen: set[str]) -> None:
    if isinstance(node, dict):
        ref = node.get("$ref")
        if isinstance(ref, str) and ref not in seen:
            seen.add(ref)
            _request_schemas(schema, schema["components"]["schemas"][ref.rsplit("/", 1)[1]], seen)
        for value in node.values():
            _request_schemas(schema, value, seen)
    elif isinstance(node, list):
        for value in node:
            _request_schemas(schema, value, seen)


def test_every_write_body_rejects_unknown_fields(matrix: _Matrix) -> None:
    """The account sweep proves this per protected route; this covers nested and public bodies."""
    schema = matrix.app.openapi()
    used: set[str] = set()
    for operations in schema["paths"].values():
        for operation in operations.values():
            _request_schemas(schema, operation.get("requestBody"), used)
    assert len(used) >= 30
    loose = [
        name
        for name in sorted(ref.rsplit("/", 1)[1] for ref in used)
        if schema["components"]["schemas"][name].get("type") == "object"
        and schema["components"]["schemas"][name].get("additionalProperties") is not False
    ]
    assert loose == []


_MOST: Final = {"limit": 100, "offset": 10_000, "page": 500, "page_size": 50}
# Lists without a page parameter, and what bounds each one instead.
_UNPAGED: Final = {
    "/amenities": "Admin-managed catalogue",
    "/institutions": "Admin-managed catalogue",
    "/locations": "Admin-managed catalogue",
    "/property-categories": "Admin-managed catalogue",
    "/admin/amenities": "Admin-managed catalogue",
    "/admin/institutions": "Admin-managed catalogue",
    "/admin/locations": "Admin-managed catalogue",
    "/admin/property-categories": "Admin-managed catalogue",
    "/admin/home-hero-themes": "Admin-managed seasonal themes",
    "/admin/overview": "Newest 10 entries",
    "/saved": "SAVED_PROPERTY_LIMIT per Tenant",
    "/geo/autocomplete": "Provider limit",
    "/owner/properties": "The caller's own listings",
}


def test_every_paging_value_is_bounded(matrix: _Matrix) -> None:
    schema = matrix.app.openapi()
    paged: dict[str, set[str]] = {}
    unpaged = set()
    for key, access in _ACCESS.items():
        method, path = key.split(" ", 1)
        if method != "GET":
            continue
        operation, short = schema["paths"][path]["get"], path.removeprefix(_API)
        body = operation["responses"]["200"]["content"]["application/json"]["schema"]
        body = schema["components"]["schemas"].get(body.get("$ref", "").rsplit("/", 1)[-1], body)
        fields = body.get("properties", {})
        actor = _ADMIN if access == "admin" else _ACTORS["owner approved"]
        headers = matrix.web(matrix.sign_in(actor))
        for parameter in operation.get("parameters", []):
            name, rule = parameter["name"], parameter["schema"]
            if name not in _MOST:
                continue
            paged.setdefault(short, set()).add(name)
            assert rule["maximum"] <= _MOST[name], (key, name)
            for value in (rule["minimum"] - 1, rule["maximum"] + 1, 10**30, "1 OR 1=1"):
                response = matrix.send(key, headers, {name: value})
                assert response.status_code == 422, (key, name, value, response.text)
                fields_named = {f.split(".")[-1] for f in response.json()["error"]["fields"]}
                assert name in fields_named, (key, response.text)
        lists = {"items", "suggestions", "recent_activity"} & set(fields)
        if (lists or body.get("type") == "array") and short not in paged:
            unpaged.add(short)
    assert unpaged == set(_UNPAGED)
    by_page = {"/admin/hosts", "/admin/properties", "/admin/reports", "/properties"}
    by_offset = {
        "/admin/audit",
        "/admin/email-status",
        "/owner/dashboard",
        "/visits",
        "/notifications",
        "/properties/{property_id_or_slug}/reviews",
        "/reports",
    }
    assert paged == {path: {"page", "page_size"} for path in by_page} | {
        path: {"limit", "offset"} for path in by_offset
    }
