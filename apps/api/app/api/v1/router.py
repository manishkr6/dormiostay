"""Root router for version-one API endpoints."""

from fastapi import APIRouter

from app.api.v1.health import router as health_router
from app.api.v1.home_hero import public_home_hero_router
from app.api.v1.master_data import public_router as master_data_public_router
from app.api.v1.webhooks import router as webhooks_router

router = APIRouter()
router.include_router(health_router)
router.include_router(master_data_public_router)
router.include_router(public_home_hero_router)
router.include_router(webhooks_router, prefix="/webhooks", tags=["webhooks"])
