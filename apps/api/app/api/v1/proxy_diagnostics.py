"""Temporary staging-only view of the proxy chain, used to choose TRUSTED_PROXIES (NET-02).

`create_app` registers this router only when `Settings.proxy_diagnostics_active` is true. Every
refusal is the same 404 as an unknown path. Nothing here is logged. Delete this module, its two
settings and `received_scheme` in `TrustedProxyMiddleware` once NET-02 is configured.
"""

import hmac
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from app.core.config import Settings

SECRET_HEADER = "X-Proxy-Diagnostics-Secret"
# Other methods and the trailing slash are routed too: a 405 or a redirect would reveal the route.
_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "TRACE"]

proxy_diagnostics_router = APIRouter(include_in_schema=False)


def _is_authorized(request: Request) -> bool:
    settings: Settings = request.app.state.settings
    expected = settings.proxy_diagnostics_secret.strip()
    supplied = request.headers.getlist(SECRET_HEADER)
    return (
        bool(expected)
        and len(supplied) == 1
        and hmac.compare_digest(supplied[0].encode("utf-8"), expected.encode("utf-8"))
    )


@proxy_diagnostics_router.api_route("/_diagnostics/proxy", methods=_METHODS)
@proxy_diagnostics_router.api_route("/_diagnostics/proxy/", methods=_METHODS)
async def proxy_diagnostics(request: Request) -> JSONResponse:
    if not _is_authorized(request) or request.method != "GET":
        raise HTTPException(status_code=404)

    # Forwarding headers are lists: the middleware rejects duplicates, so they must stay visible.
    headers = request.headers
    body: dict[str, Any] = {
        "client_host": request.client.host if request.client else None,
        "x_forwarded_for": headers.getlist("x-forwarded-for"),
        "cf_connecting_ip": headers.getlist("cf-connecting-ip"),
        "true_client_ip": headers.getlist("true-client-ip"),
        "cf_ray": headers.getlist("cf-ray"),
        "x_forwarded_proto": headers.getlist("x-forwarded-proto"),
        "request_scheme": getattr(request.state, "received_scheme", None),
        "resolved_client_ip": getattr(request.state, "resolved_client_ip", None),
        "resolved_proto": request.scope["scheme"],
    }
    return JSONResponse(body, headers={"Cache-Control": "no-store"})
