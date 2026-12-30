from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse

from app.deps import OptionalUser
from app.models import (
    BatchError,
    BatchRequest,
    BatchResponse,
    FuzzySearchResponse,
    MovieInfo,
    SearchPreviewItem,
)
from app.routes.system import user_settings_async
from app.scraper.service import (
    ScrapeError,
    fuzzy_search_movies,
    iter_scrape_movies_batch,
    scrape_movie,
    scrape_movies_batch,
)

router = APIRouter()


@router.get("/search/fuzzy", response_model=FuzzySearchResponse)
async def fuzzy_search(
    q: str = Query(..., min_length=1, description="搜索关键词，空格分隔"),
    refresh: bool = Query(False, description="忽略缓存强制重新搜索"),
    user: OptionalUser = None,
) -> FuzzySearchResponse:
    try:
        items = await fuzzy_search_movies(
            q,
            user_settings=await user_settings_async(user),
            bypass_cache=refresh,
        )
        return FuzzySearchResponse(
            query=q.strip(),
            results=[SearchPreviewItem(**item) for item in items],
        )
    except ScrapeError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"搜索失败: {exc}") from exc


@router.get("/movie/{code}", response_model=MovieInfo)
async def get_movie(
    code: str,
    download_cover: bool = False,
    refresh: bool = False,
    user: OptionalUser = None,
) -> MovieInfo:
    try:
        return await scrape_movie(
            code,
            download_cover=download_cover,
            user_settings=await user_settings_async(user),
            bypass_cache=refresh,
        )
    except ScrapeError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"抓取失败: {exc}") from exc


@router.post("/movies/batch", response_model=BatchResponse)
async def batch_movies(body: BatchRequest, user: OptionalUser = None) -> BatchResponse:
    if not body.codes:
        raise HTTPException(status_code=400, detail="codes 不能为空")

    results, errors = await scrape_movies_batch(
        body.codes,
        download_cover=body.download_cover,
        user_settings=await user_settings_async(user),
    )
    return BatchResponse(
        results=results,
        errors=[BatchError(code=code, message=msg) for code, msg in errors],
    )


@router.post("/movies/batch/stream")
async def batch_movies_stream(
    body: BatchRequest,
    request: Request,
    refresh: bool = Query(False, description="忽略缓存强制重新抓取"),
    user: OptionalUser = None,
) -> StreamingResponse:
    if not body.codes:
        raise HTTPException(status_code=400, detail="codes 不能为空")

    user_cfg = await user_settings_async(user)

    async def event_gen():
        async for event in iter_scrape_movies_batch(
            body.codes,
            download_cover=body.download_cover,
            user_settings=user_cfg,
            bypass_cache=refresh,
        ):
            if await request.is_disconnected():
                break
            yield f"data: {json.dumps(event, ensure_ascii=False)}\n\n"

    return StreamingResponse(
        event_gen(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
