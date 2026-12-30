from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Query

from app import db
from app.core.cache import push_status_cache
from app.deps import CurrentUser, OptionalUser
from app.integrations import cd2, push as push_service
from app.integrations.cd2 import CD2Error, CD2NotConfiguredError
from app.integrations.p115 import P115Error, P115NotConfiguredError
from app.models import (
    Push115ItemResult,
    Push115Request,
    Push115Response,
    PushHistoryItem,
    PushHistoryResponse,
    PushStatusResponse,
)
from app.routes.system import user_settings_async
from app.scraper.service import ScrapeError, scrape_movie
from app.user_settings import merge_settings

router = APIRouter()


def folder_meta_for(user_cfg: dict | None, folder_id: str | None, backend: str) -> dict:
    if not user_cfg:
        return {"folder_id": folder_id or "", "folder_name": "", "folder_path": ""}
    cfg = merge_settings(user_cfg)
    if backend == "p115":
        path = cfg.get("p115_folder_path") or ""
        return {
            "folder_id": cfg.get("p115_folder_cid") or folder_id or "",
            "folder_name": path.rstrip("/").split("/")[-1] if path else "",
            "folder_path": path,
        }
    if backend != "cd2":
        return {"folder_id": folder_id or "", "folder_name": "", "folder_path": ""}
    try:
        _, folder = cd2.resolve_push_folder(cfg, folder_id)
        return {
            "folder_id": folder.get("id", folder_id or ""),
            "folder_name": folder.get("name", ""),
            "folder_path": folder.get("path", ""),
        }
    except CD2Error:
        return {"folder_id": folder_id or "", "folder_name": "", "folder_path": ""}


async def record_push_history_async(
    user: dict | None,
    *,
    code: str = "",
    magnet_link: str = "",
    magnet_title: str = "",
    backend: str = "",
    folder_id: str = "",
    folder_name: str = "",
    folder_path: str = "",
    success: bool = False,
    message: str = "",
) -> None:
    if not user:
        return
    await asyncio.to_thread(
        db.add_push_history,
        user["id"],
        code=code,
        magnet_link=magnet_link,
        magnet_title=magnet_title,
        backend=backend,
        folder_id=folder_id,
        folder_name=folder_name,
        folder_path=folder_path,
        success=success,
        message=message,
    )


def _magnet_title_for_link(movie, link: str) -> str:
    if not movie:
        return ""
    for magnet in movie.magnets:
        if magnet.link == link:
            return magnet.title
    return ""


@router.get("/push/status", response_model=PushStatusResponse)
async def push_status(
    user: OptionalUser,
    refresh: bool = Query(False, description="强制重新探测推送后端连通状态"),
) -> PushStatusResponse:
    cache_key = f"user:{user['id']}" if user else "anon"
    if not refresh:
        cached = push_status_cache.get(cache_key)
        if isinstance(cached, dict):
            return PushStatusResponse(**cached)

    user_cfg = await user_settings_async(user)
    data = await push_service.check_push_status(user_cfg)
    push_status_cache.set(cache_key, data)
    return PushStatusResponse(**data)


@router.get("/push/history", response_model=PushHistoryResponse)
async def push_history(
    user: CurrentUser,
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    q: str = Query("", description="按番号、标题、链接或错误信息搜索"),
    status: str = Query("", description="success / failed"),
    backend: str = Query("", description="cd2 / p115"),
) -> PushHistoryResponse:
    items, total = await asyncio.to_thread(
        db.query_push_history,
        user["id"],
        limit=limit,
        offset=offset,
        q=q,
        status=status,
        backend=backend,
    )
    return PushHistoryResponse(
        items=[PushHistoryItem(**item) for item in items],
        total=total,
    )


async def _handle_push(body: Push115Request, user: dict | None = None) -> Push115Response:
    user_cfg = await user_settings_async(user)
    backend = push_service.active_backend(user_cfg)
    folder_meta = folder_meta_for(user_cfg, body.push_folder_id, backend)
    magnets = list(body.magnets)
    code = body.code or ""
    movie = None

    if body.code and (body.push_best or not magnets):
        movie = await scrape_movie(body.code, user_settings=user_cfg)
        code = body.code
        if body.push_best:
            if not movie.magnets:
                raise CD2Error(f"番号 {body.code} 没有可用磁力链接")
            magnets = [movie.magnets[0].link]
        elif not magnets:
            magnets = [m.link for m in movie.magnets]

    if not magnets:
        raise HTTPException(status_code=400, detail="请提供 magnets 或 code")

    if len(magnets) == 1:
        results = [await push_service.push_magnet(magnets[0], user_cfg, body.push_folder_id)]
    else:
        results = await push_service.push_magnets(magnets, user_cfg, body.push_folder_id)

    items = []
    for result in results:
        item = Push115ItemResult(
            link=result.link,
            success=result.success,
            message=result.message,
            task_name=result.task_name,
            backend=result.backend,
        )
        items.append(item)
        await record_push_history_async(
            user,
            code=code,
            magnet_link=result.link,
            magnet_title=_magnet_title_for_link(movie, result.link) or result.task_name,
            backend=result.backend or backend,
            success=result.success,
            message=result.message,
            **folder_meta,
        )

    success_count = sum(1 for item in items if item.success)
    fail_count = len(items) - success_count
    if fail_count == 0:
        message = f"成功 {success_count}/{len(items)}"
    elif success_count == 0:
        message = f"全部失败 {fail_count}/{len(items)}"
    else:
        message = f"成功 {success_count}/{len(items)}，失败 {fail_count} 条"
    return Push115Response(
        success=success_count > 0,
        message=message,
        backend=backend,
        results=items,
    )


@router.post("/push", response_model=Push115Response)
async def offline_push(body: Push115Request, user: OptionalUser) -> Push115Response:
    user_cfg = await user_settings_async(user)
    backend = push_service.active_backend(user_cfg)
    folder_meta = folder_meta_for(user_cfg, body.push_folder_id, backend)
    code = body.code or ""
    magnet_link = body.magnets[0] if body.magnets else ""

    try:
        return await _handle_push(body, user)
    except HTTPException as exc:
        detail = exc.detail if isinstance(exc.detail, str) else str(exc.detail)
        await record_push_history_async(
            user,
            code=code,
            magnet_link=magnet_link,
            backend=backend,
            success=False,
            message=detail,
            **folder_meta,
        )
        raise
    except (CD2NotConfiguredError, P115NotConfiguredError) as exc:
        await record_push_history_async(
            user,
            code=code,
            magnet_link=magnet_link,
            backend=backend,
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except ScrapeError as exc:
        await record_push_history_async(
            user,
            code=code,
            magnet_link=magnet_link,
            backend=backend,
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except (CD2Error, P115Error) as exc:
        await record_push_history_async(
            user,
            code=code,
            magnet_link=magnet_link,
            backend=backend,
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        await record_push_history_async(
            user,
            code=code,
            magnet_link=magnet_link,
            backend=backend,
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=502, detail=f"推送失败: {exc}") from exc


@router.post("/cd2/push", response_model=Push115Response)
async def cd2_push(body: Push115Request, user: OptionalUser) -> Push115Response:
    return await offline_push(body, user)


@router.post("/p115/push", response_model=Push115Response)
async def p115_push(body: Push115Request, user: OptionalUser) -> Push115Response:
    return await offline_push(body, user)
