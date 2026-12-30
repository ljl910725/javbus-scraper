from __future__ import annotations

import asyncio
from urllib.parse import urlsplit

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from app import db
from app.config import settings
from app.deps import CurrentUser, OptionalUser
from app.integrations import push as push_service
from app.models import ConfigResponse, DashboardSummaryResponse
from app.scraper.client import get_client
from app.user_settings import merge_settings, proxy_active

router = APIRouter()

_COVER_IMAGE_DOMAINS = ("dmm.co.jp",)


def _cover_url_allowed(url: str) -> bool:
    parts = urlsplit(url)
    host = (parts.hostname or "").lower()
    if parts.scheme not in {"http", "https"} or not host:
        return False
    javbus_host = (urlsplit(settings.base_url).hostname or "").lower()
    javbus_domain = javbus_host.removeprefix("www.")
    for domain in (javbus_domain, *_COVER_IMAGE_DOMAINS):
        if domain and (host == domain or host.endswith(f".{domain}")):
            return True
    return False


def _guess_media_type(url: str) -> str:
    lower = url.lower().split("?")[0]
    if lower.endswith(".png"):
        return "image/png"
    if lower.endswith(".webp"):
        return "image/webp"
    return "image/jpeg"


async def user_settings_async(user: dict | None) -> dict | None:
    if not user:
        return None
    return await asyncio.to_thread(db.get_user_settings, user["id"])


@router.get("/cover/proxy")
async def proxy_cover(
    url: str = Query(..., description="封面图片 URL"),
    referer: str = Query("", description="来源页 Referer"),
    user: OptionalUser = None,
) -> Response:
    if not user:
        raise HTTPException(status_code=401, detail="未登录")
    if not _cover_url_allowed(url):
        raise HTTPException(status_code=400, detail="只能加载 JavBus 和 DMM 的图片")

    try:
        user_cfg = await user_settings_async(user)
        client = get_client(user_cfg)
        content = await client.download(
            url,
            referer=referer or settings.base_url.rstrip("/"),
        )
        return Response(
            content=content,
            media_type=_guess_media_type(url),
            headers={"Cache-Control": "public, max-age=86400"},
        )
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"封面加载失败: {exc}") from exc


@router.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@router.get("/config", response_model=ConfigResponse)
async def get_config(user: OptionalUser = None) -> ConfigResponse:
    user_cfg = await user_settings_async(user)
    cfg = merge_settings(user_cfg)
    return ConfigResponse(
        base_url=settings.base_url,
        proxy_enabled=proxy_active(cfg),
        cover_dir=settings.cover_dir,
        p115_configured=bool(cfg.get("p115_cookie")),
        cd2_configured=settings.cd2_configured,
        push_backend=push_service.active_backend(user_cfg),
        results_page_size=int(cfg.get("results_page_size") or 10),
    )


def _load_dashboard_summary(user_id: int) -> DashboardSummaryResponse:
    lib = db.local_library_stats(user_id)
    push_stats = db.push_history_stats(user_id)
    ignored = db.count_pending_ignored_missing_subs(user_id)
    jobs = db.list_nosub_replace_jobs(user_id, limit=10)
    return DashboardSummaryResponse(
        library_videos=lib["total_videos"],
        library_codes=lib["unique_codes"],
        library_bytes=lib["total_bytes"],
        library_duplicates=lib["duplicate_groups"],
        push_total=push_stats["total"],
        push_success=push_stats["success"],
        push_failed=push_stats["failed"],
        ignored_pending=ignored,
        recent_jobs=len(jobs),
    )


@router.get("/dashboard/summary", response_model=DashboardSummaryResponse)
async def dashboard_summary(user: CurrentUser) -> DashboardSummaryResponse:
    return await asyncio.to_thread(_load_dashboard_summary, user["id"])
