from contextlib import asynccontextmanager
import asyncio
from pathlib import Path

from fastapi import FastAPI
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.core.errors import register_exception_handlers
from app.db import init_db
from app.library import run_due_daily_scans
from app.routes.api import router as api_router
from app.routes.auth import router as auth_router
from app.routes.cleanup import router as cleanup_router
from app.routes.duplicates import router as duplicates_router
from app.routes.library import router as library_router
from app.routes.missing_subs import router as missing_subs_router
from app.routes.settings import router as settings_router
from app.routes.subtitles import router as subtitles_router
from app.routes.translate import router as translate_router
from app.scraper.article_torrents import close_torrents_client
from app.scraper.client import close_client


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    daily_task = asyncio.create_task(_daily_library_loop())
    try:
        yield
    finally:
        daily_task.cancel()
        await close_client()
        await close_torrents_client()


async def _daily_library_loop() -> None:
    while True:
        try:
            await asyncio.to_thread(run_due_daily_scans)
        except Exception:
            pass
        await asyncio.sleep(3600)


app = FastAPI(
    title="JavBus Scraper",
    description="输入番号抓取 JavBus 元数据与磁力链接",
    version="3.0.0",
    lifespan=lifespan,
)
register_exception_handlers(app)

app.include_router(api_router)
app.include_router(auth_router)
app.include_router(settings_router)
app.include_router(subtitles_router)
app.include_router(translate_router)
app.include_router(duplicates_router)
app.include_router(missing_subs_router)
app.include_router(cleanup_router)
app.include_router(library_router)

root_dir = Path(__file__).resolve().parent.parent
frontend_dist_dir = root_dir / "frontend" / "dist"
frontend_assets_dir = frontend_dist_dir / "assets"
static_dir = root_dir / "static"

if frontend_assets_dir.is_dir():
    app.mount("/assets", StaticFiles(directory=str(frontend_assets_dir)), name="assets")
if static_dir.is_dir():
    app.mount("/static", StaticFiles(directory=str(static_dir)), name="static")

cover_dir = root_dir / "downloads" / "covers"
cover_dir.mkdir(parents=True, exist_ok=True)
app.mount("/covers", StaticFiles(directory=str(cover_dir)), name="covers")


def _spa_entry(fallback_page: str = "index.html") -> FileResponse:
    spa_index = frontend_dist_dir / "index.html"
    if spa_index.is_file():
        return FileResponse(spa_index, headers={"Cache-Control": "no-store, max-age=0"})
    return FileResponse(static_dir / fallback_page, headers={"Cache-Control": "no-store, max-age=0"})


@app.get("/")
async def index() -> FileResponse:
    return _spa_entry("index.html")


@app.get("/history")
async def history_page() -> FileResponse:
    return _spa_entry("history.html")


@app.get("/settings")
async def settings_page() -> FileResponse:
    return _spa_entry("settings.html")


@app.get("/{spa_path:path}")
async def spa_fallback(spa_path: str) -> FileResponse:
    if spa_path.startswith(("api/", "assets/", "covers/", "static/")):
        from fastapi import HTTPException

        raise HTTPException(status_code=404, detail="Not Found")
    candidate = frontend_dist_dir / spa_path
    if candidate.is_file() and candidate.resolve().is_relative_to(frontend_dist_dir.resolve()):
        return FileResponse(candidate)
    return _spa_entry("index.html")
