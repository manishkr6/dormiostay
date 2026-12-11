"""Geoapify geocoding, Redis caching, and straight-line Haversine distance service (T-19)."""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import math
from contextlib import AsyncExitStack
from typing import Any

import httpx
from fastapi import status

from app.core.config import Settings
from app.core.errors import AppError
from app.core.rate_limit import acquire_redis_client
from app.schemas.geo import GeoAutocompleteResponse, GeoGeocodeResult, GeoSuggestion

logger = logging.getLogger(__name__)
_MAX_RESULT_BYTES = 256 * 1024
GEOAPIFY_BASE_URL = "https://api.geoapify.com/v1/geocode"
EARTH_RADIUS_KM = 6371.0088  # IUGG mean Earth radius for straight-line Haversine distance.
_MANUAL_PIN_MESSAGE = "Address lookup is temporarily unavailable. Please place the pin manually."


def validate_coordinates(latitude: float, longitude: float) -> tuple[float, float]:
    """Validate that latitude and longitude are finite numbers within WGS84 bounds."""
    if (
        isinstance(latitude, bool)
        or isinstance(longitude, bool)
        or not isinstance(latitude, (int, float))
        or not isinstance(longitude, (int, float))
    ):
        raise AppError(
            code="INVALID_COORDINATES",
            message="Latitude and longitude must be finite numbers.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
        )
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise AppError("INVALID_COORDINATES", "Coordinates are outside WGS84 bounds.", 422)
    lat = float(latitude)
    lon = float(longitude)
    return lat, lon


def haversine_distance_km(
    lat1: float,
    lon1: float,
    lat2: float,
    lon2: float,
) -> float:
    """Compute straight-line (great-circle) distance in kilometres between two points.

    Uses the Haversine formula with IUGG mean Earth radius (6371.0088 km).
    This is strictly straight-line distance — NOT walking distance, road distance,
    or travel time. Consumers must label it 'straight-line' wherever displayed.
    """
    p1_lat, p1_lon = validate_coordinates(lat1, lon1)
    p2_lat, p2_lon = validate_coordinates(lat2, lon2)

    if p1_lat == p2_lat and p1_lon == p2_lon:
        return 0.0

    phi1 = math.radians(p1_lat)
    phi2 = math.radians(p2_lat)
    d_phi = math.radians(p2_lat - p1_lat)
    d_lambda = math.radians(p2_lon - p1_lon)

    a = math.sin(d_phi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * (
        math.sin(d_lambda / 2.0) ** 2
    )
    a_clamped = max(0.0, min(1.0, a))
    c = 2.0 * math.atan2(math.sqrt(a_clamped), math.sqrt(max(0.0, 1.0 - a_clamped)))
    return EARTH_RADIUS_KM * c


def _normalize_query_text(raw_text: str) -> str:
    cleaned = " ".join(raw_text.strip().split())
    if len(raw_text) > 200 or sum(not ch.isspace() for ch in cleaned) < 3:
        raise AppError(
            code="INVALID_GEO_QUERY",
            message="Search text must be between 3 and 200 characters.",
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            fields={"text": "Must contain between 3 and 200 non-whitespace characters."},
        )
    return cleaned


def _build_cache_key(operation: str, *parts: object) -> str:
    joined = json.dumps(parts, separators=(",", ":"), ensure_ascii=False)
    digest = hashlib.sha256(joined.encode("utf-8")).hexdigest()
    return f"geo:v1:{operation}:{digest}"


def _require_api_key(settings: Settings) -> str:
    key = (settings.geoapify_api_key or "").strip()
    if not key:
        raise AppError(
            code="GEO_UNAVAILABLE",
            message=_MANUAL_PIN_MESSAGE,
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )
    return key


def _optional_str(value: Any) -> str | None:
    if isinstance(value, str):
        stripped = value.strip()
        return stripped if stripped else None
    return None


def _reject_credential_field(fields: dict[str, Any]) -> dict[str, Any]:
    if any(name.lower() == "apikey" for name in fields):
        raise AppError("GEO_INVALID_RESPONSE", _MANUAL_PIN_MESSAGE, 502)
    return fields


def _parse_geojson_features(raw_payload: Any) -> list[GeoSuggestion]:
    if not isinstance(raw_payload, dict) or raw_payload.get("type") != "FeatureCollection":
        raise AppError(
            code="GEO_INVALID_RESPONSE",
            message=_MANUAL_PIN_MESSAGE,
            status_code=status.HTTP_502_BAD_GATEWAY,
        )
    features = raw_payload.get("features")
    if not isinstance(features, list):
        raise AppError(
            code="GEO_INVALID_RESPONSE",
            message=_MANUAL_PIN_MESSAGE,
            status_code=status.HTTP_502_BAD_GATEWAY,
        )

    parsed: list[GeoSuggestion] = []
    for feature in features:
        if not isinstance(feature, dict) or feature.get("type") != "Feature":
            raise AppError(
                code="GEO_INVALID_RESPONSE",
                message=_MANUAL_PIN_MESSAGE,
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        geometry = feature.get("geometry")
        props = feature.get("properties")
        if not isinstance(geometry, dict) or not isinstance(props, dict):
            raise AppError(
                code="GEO_INVALID_RESPONSE",
                message=_MANUAL_PIN_MESSAGE,
                status_code=status.HTTP_502_BAD_GATEWAY,
            )
        coords = geometry.get("coordinates")
        if geometry.get("type") != "Point" or not isinstance(coords, list) or len(coords) < 2:
            raise AppError(
                code="GEO_INVALID_RESPONSE",
                message=_MANUAL_PIN_MESSAGE,
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        # GeoJSON geometry.coordinates are ordered [longitude, latitude].
        raw_lon, raw_lat = coords[0], coords[1]
        try:
            lat, lon = validate_coordinates(raw_lat, raw_lon)
        except AppError:
            raise AppError(
                code="GEO_INVALID_RESPONSE",
                message=_MANUAL_PIN_MESSAGE,
                status_code=status.HTTP_502_BAD_GATEWAY,
            ) from None

        formatted = _optional_str(props.get("formatted"))
        if formatted is None:
            raise AppError(
                code="GEO_INVALID_RESPONSE",
                message=_MANUAL_PIN_MESSAGE,
                status_code=status.HTTP_502_BAD_GATEWAY,
            )

        datasource = props.get("datasource")
        parsed.append(
            GeoSuggestion(
                formatted=formatted,
                attribution=_optional_str(
                    datasource.get("attribution") or datasource.get("sourcename")
                )
                if isinstance(datasource, dict)
                else None,
                address_line1=_optional_str(props.get("address_line1")),
                suburb=_optional_str(props.get("suburb")),
                city=_optional_str(props.get("city")),
                lat=lat,
                lon=lon,
                place_id=_optional_str(props.get("place_id")),
                country_code=_optional_str(props.get("country_code")),
            )
        )
    return parsed


async def _read_cached_suggestions(
    settings: Settings, cache_key: str, limit: int
) -> list[GeoSuggestion] | None:
    try:
        async with (
            asyncio.timeout(settings.rate_limit_connect_timeout_seconds),
            acquire_redis_client(settings) as redis_client,
        ):
            if redis_client is None:
                return None
            raw = await redis_client.get(cache_key)
    except Exception:
        logger.warning(
            "Geo cache read failed; falling back to provider.",
            extra={"event_code": "GEO_CACHE_READ_FAILED"},
        )
        return None

    if raw is None:
        return None
    try:
        if not isinstance(raw, (str, bytes)) or len(raw) > _MAX_RESULT_BYTES:
            return None
        decoded = json.loads(raw)
        if not isinstance(decoded, list) or len(decoded) > limit:
            return None
        return [GeoSuggestion.model_validate(item) for item in decoded]
    except (ValueError, RecursionError):
        logger.warning(
            "Malformed geo cache entry ignored as cache miss.",
            extra={"event_code": "GEO_CACHE_ENTRY_MALFORMED"},
        )
        return None


async def _write_cached_suggestions(
    settings: Settings, cache_key: str, suggestions: list[GeoSuggestion]
) -> None:
    payload = json.dumps([item.model_dump() for item in suggestions], ensure_ascii=False)
    try:
        async with (
            asyncio.timeout(settings.rate_limit_connect_timeout_seconds),
            acquire_redis_client(settings) as redis_client,
        ):
            if redis_client is None:
                return
            await redis_client.set(cache_key, payload, ex=settings.geoapify_cache_ttl_seconds)
    except Exception:
        logger.warning(
            "Geo cache write failed.",
            extra={"event_code": "GEO_CACHE_WRITE_FAILED"},
        )


async def _call_geoapify(
    endpoint: str,
    params: dict[str, str | int | float],
    settings: Settings,
    *,
    http_client: httpx.AsyncClient | None = None,
) -> list[GeoSuggestion]:
    api_key = _require_api_key(settings)
    url = f"{GEOAPIFY_BASE_URL}/{endpoint}"
    request_params: dict[str, str | int | float] = {**params, "apiKey": api_key}
    timeout = httpx.Timeout(settings.geoapify_timeout_seconds)

    try:
        async with asyncio.timeout(settings.geoapify_timeout_seconds), AsyncExitStack() as stack:
            client = http_client
            if client is None:
                client = await stack.enter_async_context(httpx.AsyncClient(trust_env=False))
            response = await stack.enter_async_context(
                client.stream(
                    "GET",
                    url,
                    params=request_params,
                    headers={"Accept-Encoding": "identity"},
                    timeout=timeout,
                    follow_redirects=False,
                )
            )
            if response.status_code in {401, 403}:
                raise AppError("GEO_PROVIDER_AUTH_FAILED", _MANUAL_PIN_MESSAGE, 503)
            if response.status_code == 429:
                logger.warning(
                    "Geoapify quota exceeded.", extra={"event_code": "GEO_QUOTA_EXCEEDED"}
                )
                raise AppError("GEO_QUOTA_EXCEEDED", _MANUAL_PIN_MESSAGE, 503)
            if not response.is_success:
                raise AppError("GEO_PROVIDER_ERROR", _MANUAL_PIN_MESSAGE, 502)
            # Enforce the size limit before HTTPX can expand an encoded chunk.
            if response.headers.get("Content-Encoding", "identity").lower() != "identity":
                raise AppError("GEO_INVALID_RESPONSE", _MANUAL_PIN_MESSAGE, 502)

            body = bytearray()
            async for chunk in response.aiter_bytes():
                if len(body) + len(chunk) > _MAX_RESULT_BYTES:
                    raise AppError("GEO_INVALID_RESPONSE", _MANUAL_PIN_MESSAGE, 502)
                body.extend(chunk)
            results = _parse_geojson_features(
                json.loads(body, object_hook=_reject_credential_field)
            )
            if len(results) > int(params["limit"]) or any(
                api_key in value
                for item in results
                for value in item.model_dump().values()
                if isinstance(value, str)
            ):
                raise AppError("GEO_INVALID_RESPONSE", _MANUAL_PIN_MESSAGE, 502)
            return results
    except (TimeoutError, httpx.TimeoutException):
        code, http_status = "GEO_TIMEOUT", 504
    except httpx.HTTPError:
        code, http_status = "GEO_NETWORK_ERROR", 502
    except (ValueError, RecursionError):
        code, http_status = "GEO_INVALID_RESPONSE", 502
    # Raise outside the handler so diagnostics cannot follow a credential-bearing cause.
    raise AppError(code, _MANUAL_PIN_MESSAGE, http_status)


async def autocomplete(
    query_text: str,
    *,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> GeoAutocompleteResponse:
    """Search Geoapify autocomplete with 24-hour Redis caching, India filter, and Gangtok bias."""
    normalized = _normalize_query_text(query_text)
    cache_key = _build_cache_key(
        "autocomplete",
        normalized.lower(),
        settings.geoapify_country_filter,
        settings.geoapify_proximity_bias,
        settings.geoapify_lang,
        settings.geoapify_autocomplete_limit,
    )
    cached = await _read_cached_suggestions(
        settings, cache_key, settings.geoapify_autocomplete_limit
    )
    if cached is not None:
        return GeoAutocompleteResponse(suggestions=cached, cached=True)

    suggestions = await _call_geoapify(
        "autocomplete",
        {
            "text": normalized,
            "filter": settings.geoapify_country_filter,
            "bias": settings.geoapify_proximity_bias,
            "limit": settings.geoapify_autocomplete_limit,
            "lang": settings.geoapify_lang,
        },
        settings,
        http_client=http_client,
    )
    await _write_cached_suggestions(settings, cache_key, suggestions)
    return GeoAutocompleteResponse(suggestions=suggestions, cached=False)


async def forward_geocode(
    query_text: str,
    *,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> GeoGeocodeResult | None:
    """Forward-geocode an address/location string with 24-hour Redis caching."""
    normalized = _normalize_query_text(query_text)
    cache_key = _build_cache_key(
        "forward",
        normalized.lower(),
        settings.geoapify_country_filter,
        settings.geoapify_proximity_bias,
        settings.geoapify_lang,
        1,
    )
    cached = await _read_cached_suggestions(settings, cache_key, 1)
    if cached is not None:
        return GeoGeocodeResult(**cached[0].model_dump()) if cached else None

    suggestions = await _call_geoapify(
        "search",
        {
            "text": normalized,
            "filter": settings.geoapify_country_filter,
            "bias": settings.geoapify_proximity_bias,
            "limit": 1,
            "lang": settings.geoapify_lang,
        },
        settings,
        http_client=http_client,
    )
    await _write_cached_suggestions(settings, cache_key, suggestions)
    return GeoGeocodeResult(**suggestions[0].model_dump()) if suggestions else None


async def reverse_geocode(
    latitude: float,
    longitude: float,
    *,
    settings: Settings,
    http_client: httpx.AsyncClient | None = None,
) -> GeoGeocodeResult | None:
    """Reverse-geocode WGS84 coordinates to the nearest address with 24-hour Redis caching."""
    lat, lon = validate_coordinates(latitude, longitude)
    cache_key = _build_cache_key(
        "reverse",
        lat,
        lon,
        settings.geoapify_lang,
        1,
    )
    cached = await _read_cached_suggestions(settings, cache_key, 1)
    if cached is not None:
        return GeoGeocodeResult(**cached[0].model_dump()) if cached else None

    suggestions = await _call_geoapify(
        "reverse",
        {
            "lat": lat,
            "lon": lon,
            "limit": 1,
            "lang": settings.geoapify_lang,
        },
        settings,
        http_client=http_client,
    )
    await _write_cached_suggestions(settings, cache_key, suggestions)
    return GeoGeocodeResult(**suggestions[0].model_dump()) if suggestions else None
