"""FastAPI application factory and T-02 runtime wiring."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from starlette.middleware.cors import CORSMiddleware

from app.api.v1.admin_hosts import admin_hosts_router
from app.api.v1.admin_overview import admin_overview_router
from app.api.v1.admin_properties import admin_properties_router
from app.api.v1.admin_reports import admin_reports_router
from app.api.v1.auth import router as auth_router
from app.api.v1.geo import geo_router
from app.api.v1.health import router as health_router
from app.api.v1.home_hero import admin_home_hero_router
from app.api.v1.homepage import public_homepage_router
from app.api.v1.master_data import admin_router as admin_master_data_router
from app.api.v1.notifications import admin_email_status_router, notifications_router
from app.api.v1.owner import owner_router
from app.api.v1.owner_dashboard import owner_dashboard_router
from app.api.v1.owner_properties import owner_properties_router
from app.api.v1.owner_property_images import owner_property_images_router
from app.api.v1.public_properties import public_properties_router
from app.api.v1.reports import reports_router
from app.api.v1.reviews import admin_reviews_router, reviews_router
from app.api.v1.router import router as api_router
from app.api.v1.saved import saved_router
from app.api.v1.users import router as users_router
from app.api.v1.visits import visits_router
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.rate_limit import TrustedProxyMiddleware, close_redis_client
from app.core.request_id import RequestIdMiddleware
from app.core.security_headers import SecurityHeadersMiddleware
from app.core.sentry import initialise_sentry
from app.db.session import application_session_factory, check_runtime_database
from app.services.email_worker_loop import in_process_email_worker


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    try:
        await asyncio.wait_for(
            check_runtime_database(application.state.settings.database_url),
            timeout=application.state.settings.database_connect_timeout_seconds,
        )
    except Exception:
        raise RuntimeError("DATABASE_STARTUP_CHECK_FAILED") from None
    if application.state.settings.email_worker_in_process_enabled:
        # It shares the request engine: its database role lasts for one transaction only.
        async with in_process_email_worker(
            application_session_factory(application), application.state.settings
        ):
            yield
    else:
        yield
    if hasattr(application.state, "database_engine"):
        await application.state.database_engine.dispose()
    await close_redis_client()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create the configured API application."""

    configure_logging()
    resolved_settings = settings or get_settings()
    initialise_sentry(resolved_settings)

    is_development = resolved_settings.app_env == "development"
    # The interactive docs are for local work only. `/openapi.json` stays: release checks read it to
    # prove that disabled routes are absent.
    application = FastAPI(
        title="DormioStay API",
        version="0.1.0",
        lifespan=lifespan,
        docs_url="/docs" if is_development else None,
        redoc_url="/redoc" if is_development else None,
    )
    application.state.settings = resolved_settings
    application.add_middleware(RequestIdMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=[str(resolved_settings.frontend_origin).rstrip("/")],
        allow_credentials=True,
        allow_methods=["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=[
            "Accept",
            "Authorization",
            "Content-Type",
            "Origin",
            "X-Request-ID",
            "X-CSRF-Token",
            "X-Client-Type",
        ],
    )
    application.add_middleware(TrustedProxyMiddleware, settings=resolved_settings)
    # Last added is outermost, so these headers also reach preflight and error responses.
    application.add_middleware(SecurityHeadersMiddleware, strict_transport=not is_development)
    register_exception_handlers(application)
    application.include_router(health_router)
    application.include_router(api_router, prefix="/api/v1")
    if resolved_settings.auth_endpoints_enabled:
        application.include_router(auth_router, prefix="/api/v1/auth", tags=["auth"])
        application.include_router(users_router, prefix="/api/v1/users", tags=["users"])
        application.include_router(admin_master_data_router, prefix="/api/v1/admin")
        application.include_router(admin_overview_router, prefix="/api/v1/admin")
        application.include_router(admin_hosts_router, prefix="/api/v1/admin")
        application.include_router(admin_properties_router, prefix="/api/v1/admin")
        application.include_router(admin_email_status_router, prefix="/api/v1/admin")
        application.include_router(admin_reports_router, prefix="/api/v1/admin")
        application.include_router(admin_reviews_router, prefix="/api/v1/admin")
        application.include_router(admin_home_hero_router, prefix="/api/v1/admin")
        application.include_router(owner_router, prefix="/api/v1/owner")
        application.include_router(owner_dashboard_router, prefix="/api/v1/owner")
        application.include_router(owner_properties_router, prefix="/api/v1/owner")
        application.include_router(owner_property_images_router, prefix="/api/v1/owner")
        application.include_router(public_properties_router, prefix="/api/v1")
        application.include_router(public_homepage_router, prefix="/api/v1")
        application.include_router(geo_router, prefix="/api/v1")
        application.include_router(saved_router, prefix="/api/v1")
        application.include_router(visits_router, prefix="/api/v1")
        application.include_router(notifications_router, prefix="/api/v1")
        application.include_router(reports_router, prefix="/api/v1")
        application.include_router(reviews_router, prefix="/api/v1")
    return application


app = create_app()
