"""Send the API's provider calls to the local stand-ins of `apps/web/e2e/support/servers.ts`.

Only the transport changes. The application still builds, signs and checks every request itself.
"""

from __future__ import annotations

import httpx

from tests.e2e.environment import SUPPORT_ORIGIN, UnsafeEnvironment, is_loopback

_PROVIDERS = {
    "api.cloudinary.com",
    "api.geoapify.com",
    "dormiostay-e2e.r2.cloudflarestorage.com",
}


def route_providers_to_stand_ins() -> None:
    real = httpx.AsyncHTTPTransport.handle_async_request

    async def handle(self: httpx.AsyncHTTPTransport, request: httpx.Request) -> httpx.Response:
        host = request.url.host
        if is_loopback(host):
            return await real(self, request)
        if request.url.scheme != "https" or host not in _PROVIDERS:
            raise UnsafeEnvironment("The API called a provider that has no stand-in")
        path = request.url.raw_path.decode("ascii")
        headers = [(k, v) for k, v in request.headers.raw if k.lower() != b"host"]
        local = httpx.Request(
            request.method,
            f"{SUPPORT_ORIGIN}/providers/{host}{path}",
            headers=[(b"Host", SUPPORT_ORIGIN.removeprefix("http://").encode()), *headers],
            stream=request.stream,
            extensions=request.extensions,
        )
        return await real(self, local)

    httpx.AsyncHTTPTransport.handle_async_request = handle  # type: ignore[method-assign]
