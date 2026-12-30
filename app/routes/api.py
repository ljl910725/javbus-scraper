from fastapi import APIRouter

from app.routes.cd2 import router as cd2_router
from app.routes.movies import router as movies_router
from app.routes.p115 import router as p115_router
from app.routes.push import router as push_router
from app.routes.system import _cover_url_allowed, router as system_router

router = APIRouter(prefix="/api")
router.include_router(system_router)
router.include_router(movies_router)
router.include_router(push_router)
router.include_router(cd2_router)
router.include_router(p115_router)

__all__ = ["router", "_cover_url_allowed"]
