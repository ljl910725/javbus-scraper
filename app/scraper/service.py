import asyncio
from collections.abc import AsyncIterator
from concurrent.futures import ThreadPoolExecutor
import re
from pathlib import Path

import aiofiles
import httpx

from app.config import settings
from app.core.cache import fuzzy_cache, movie_cache
from app.models import MovieInfo
from app.user_settings import effective_proxies, merge_settings
from app.scraper.article_torrents import (
    fetch_article_quality_map,
    fetch_article_torrents_with_status,
    magnets_matching_code,
    merge_quality_flags,
    quality_flags_from_magnets,
)
from app.scraper.client import JavBusClient, get_client
from app.scraper.magnets import fetch_magnets, merge_magnets, sort_magnets
from app.scraper.parser import (
    ParsedMovie,
    build_detail_url,
    build_fuzzy_search_url,
    build_search_url,
    find_search_results,
    is_valid_detail,
    lookup_codes,
    normalize_code,
    parse_detail_page,
    parse_fuzzy_search_page,
    search_result_url,
)


BATCH_CONCURRENCY = max(1, settings.batch_concurrency)
_PARSE_POOL = ThreadPoolExecutor(
    max_workers=max(4, BATCH_CONCURRENCY),
    thread_name_prefix="javbus-parse",
)


async def _run_in_parse_thread(func, *args, **kwargs):
    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(_PARSE_POOL, lambda: func(*args, **kwargs))


class ScrapeError(Exception):
    pass


def _source_error_text(exc: Exception) -> str:
    if isinstance(exc, ScrapeError):
        text = str(exc).strip()
        return text or "未知错误"
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        return f"HTTP {exc.response.status_code}"
    if isinstance(exc, (httpx.TimeoutException, TimeoutError)):
        return "请求超时"
    if isinstance(exc, httpx.ConnectError):
        return f"连接失败: {exc}"
    return str(exc).strip() or type(exc).__name__


def _combine_source_errors(*parts: str) -> str:
    return "；".join(item for item in parts if item)


def _is_not_found(exc: Exception) -> bool:
    return (
        isinstance(exc, httpx.HTTPStatusError)
        and exc.response is not None
        and exc.response.status_code in {404, 410}
    )


async def _fetch_detail(
    client: JavBusClient,
    url: str,
    code: str,
) -> ParsedMovie:
    html = await client.get_text(url)
    return await _run_in_parse_thread(parse_detail_page, html, source_url=url, expected_code=code)


async def _try_detail(
    client: JavBusClient,
    url: str,
    code: str,
) -> ParsedMovie | None:
    try:
        movie = await _fetch_detail(client, url, code)
    except httpx.HTTPStatusError as exc:
        if _is_not_found(exc):
            return None
        raise
    return movie if is_valid_detail(movie) else None


async def _search_detail(
    client: JavBusClient,
    code: str,
) -> ParsedMovie | None:
    search_url = build_search_url(code)
    try:
        search_html = await client.get_text(search_url)
    except httpx.HTTPStatusError as exc:
        if _is_not_found(exc):
            return None
        raise

    slugs = await _run_in_parse_thread(find_search_results, search_html, code)
    for slug in slugs:
        movie = await _try_detail(client, search_result_url(slug), code)
        if movie:
            return movie

    wanted = {item.upper() for item in lookup_codes(code)}
    previews = await _run_in_parse_thread(parse_fuzzy_search_page, search_html, source_url=search_url)
    matches = [item for item in previews if item.code.upper() in wanted]
    if not matches and len(previews) == 1:
        matches = previews
    for preview in matches:
        movie = await _try_detail(client, preview.source_url, preview.code or code)
        if movie:
            return movie
    return None


async def _resolve_detail(
    client: JavBusClient,
    code: str,
) -> ParsedMovie:
    candidates = lookup_codes(code)
    if not candidates:
        raise ScrapeError("番号不能为空")

    for candidate in candidates:
        movie = await _try_detail(client, build_detail_url(candidate), candidate)
        if movie:
            return movie

        uncensored_url = build_detail_url(candidate, uncensored=True)
        if uncensored_url != build_detail_url(candidate):
            movie = await _try_detail(client, uncensored_url, candidate)
            if movie:
                return movie

        movie = await _search_detail(client, candidate)
        if movie:
            return movie

    raise ScrapeError(f"未找到番号 {code} 的匹配结果")


def _to_movie_info(movie: ParsedMovie) -> MovieInfo:
    return MovieInfo(
        code=movie.code or "",
        title=movie.title,
        actresses=movie.actresses,
        cover_url=movie.cover_url,
        release_date=movie.release_date,
        runtime=movie.runtime,
        director=movie.director,
        studio=movie.studio,
        label=movie.label,
        genres=movie.genres,
        preview_images=movie.preview_images,
        source_url=movie.source_url,
    )


async def _download_cover(
    client: JavBusClient,
    *,
    cover_url: str,
    code: str,
    referer: str,
) -> str | None:
    if not cover_url:
        return None

    cover_dir = settings.cover_path
    cover_dir.mkdir(parents=True, exist_ok=True)

    suffix = Path(cover_url.split("?")[0]).suffix or ".jpg"
    safe_code = re.sub(r"[^\w\-]", "_", code)
    file_path = cover_dir / f"{safe_code}{suffix}"

    content = await client.download(cover_url, referer=referer)
    async with aiofiles.open(file_path, "wb") as file:
        await file.write(content)

    return str(file_path)


async def _scrape_javbus_movie(
    code: str,
    *,
    download_cover: bool = False,
    client: JavBusClient,
) -> MovieInfo:
    parsed = await _resolve_detail(client, code)
    info = _to_movie_info(parsed)
    info.magnets = await fetch_magnets(
        client,
        gid=parsed.gid,
        uc=parsed.uc,
        referer=parsed.source_url,
    )

    if download_cover and info.cover_url:
        try:
            info.cover_path = await _download_cover(
                client,
                cover_url=info.cover_url,
                code=info.code or code,
                referer=info.source_url,
            )
        except Exception:
            info.cover_path = None

    return info


def _scrape_cache_key(prefix: str, key: str, user_settings: dict | None) -> str:
    cfg = merge_settings(user_settings)
    http_proxy, https_proxy = effective_proxies(cfg)
    return f"{prefix}|{settings.base_url}|{http_proxy or ''}|{https_proxy or ''}|{key}"


async def scrape_movie(
    code: str,
    *,
    download_cover: bool = False,
    client: JavBusClient | None = None,
    user_settings: dict | None = None,
    bypass_cache: bool = False,
) -> MovieInfo:
    normalized = normalize_code(code)
    if not normalized:
        raise ScrapeError("番号不能为空")

    cache_key = _scrape_cache_key("movie", normalized, user_settings)
    if not download_cover and not bypass_cache and client is None:
        cached = movie_cache.get(cache_key)
        if isinstance(cached, MovieInfo):
            return cached.model_copy(deep=True)

    http_client = client or get_client(user_settings)
    javbus_result, torrents_result = await asyncio.gather(
        _scrape_javbus_movie(
            normalized,
            download_cover=download_cover,
            client=http_client,
        ),
        fetch_article_torrents_with_status(normalized),
        return_exceptions=True,
    )

    torrents: list = []
    torrents_error = ""
    if isinstance(torrents_result, Exception):
        torrents_error = f"磁力接口：{_source_error_text(torrents_result)}"
    else:
        torrents, status_error = torrents_result
        if status_error:
            torrents_error = f"磁力接口：{status_error}"
        elif not torrents:
            torrents_error = "磁力接口：未找到匹配磁力"

    if isinstance(javbus_result, MovieInfo):
        javbus_result.magnets = merge_magnets(javbus_result.magnets, torrents)
        if not download_cover and client is None:
            movie_cache.set(cache_key, javbus_result.model_copy(deep=True))
        return javbus_result

    if torrents:
        fallback = MovieInfo(
            code=normalized,
            title=torrents[0].title,
            magnets=sort_magnets(torrents),
        )
        if not download_cover and client is None:
            movie_cache.set(cache_key, fallback.model_copy(deep=True))
        return fallback

    javbus_error = (
        f"JavBus：{_source_error_text(javbus_result)}"
        if isinstance(javbus_result, Exception)
        else f"JavBus：未找到番号 {normalized} 的匹配结果"
    )
    raise ScrapeError(_combine_source_errors(javbus_error, torrents_error))


async def iter_scrape_movies_batch(
    codes: list[str],
    *,
    download_cover: bool = False,
    user_settings: dict | None = None,
    bypass_cache: bool = False,
) -> AsyncIterator[dict]:
    """Stream batch lookup results as each code completes while limiting concurrency."""
    client = get_client(user_settings)
    pending = [(code.strip(), normalize_code(code)) for code in codes]
    pending = [(raw, normalized) for raw, normalized in pending if normalized]
    total = len(pending)
    yield {"type": "start", "total": total}
    if not pending:
        yield {"type": "done", "total": 0, "succeeded": 0, "failed": 0}
        return

    limit = max(1, int(BATCH_CONCURRENCY))
    semaphore = asyncio.Semaphore(limit)
    queue: asyncio.Queue[dict] = asyncio.Queue()

    async def _worker(index: int, raw: str, normalized: str) -> None:
        async with semaphore:
            try:
                cache_key = _scrape_cache_key("movie", normalized, user_settings)
                cached = None if (download_cover or bypass_cache) else movie_cache.get(cache_key)
                if isinstance(cached, MovieInfo):
                    movie = cached.model_copy(deep=True)
                else:
                    movie = await scrape_movie(
                        normalized,
                        download_cover=download_cover,
                        client=client,
                        user_settings=user_settings,
                        bypass_cache=bypass_cache,
                    )
                    if not download_cover:
                        movie_cache.set(cache_key, movie.model_copy(deep=True))
                await queue.put(
                    {
                        "type": "item",
                        "index": index,
                        "code": raw,
                        "movie": movie.model_dump(),
                    }
                )
            except ScrapeError as exc:
                await queue.put(
                    {
                        "type": "error_item",
                        "index": index,
                        "code": raw,
                        "message": str(exc),
                    }
                )
            except Exception as exc:
                await queue.put(
                    {
                        "type": "error_item",
                        "index": index,
                        "code": raw,
                        "message": f"请求失败: {exc}",
                    }
                )

    tasks = [
        asyncio.create_task(_worker(idx, raw, normalized))
        for idx, (raw, normalized) in enumerate(pending)
    ]
    completed = 0
    succeeded = 0
    failed = 0
    try:
        while completed < total:
            event = await queue.get()
            completed += 1
            if event["type"] == "item":
                succeeded += 1
            else:
                failed += 1
            event["completed"] = completed
            event["total"] = total
            yield event
        yield {"type": "done", "total": total, "succeeded": succeeded, "failed": failed}
    finally:
        for task in tasks:
            if not task.done():
                task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)


async def scrape_movies_batch(
    codes: list[str],
    *,
    download_cover: bool = False,
    user_settings: dict | None = None,
) -> tuple[list[MovieInfo], list[tuple[str, str]]]:
    client = get_client(user_settings)
    pending = [(code, normalize_code(code)) for code in codes]
    pending = [(code, normalized) for code, normalized in pending if normalized]
    if not pending:
        return [], []

    # 滑动窗口并发抓取 + 线程池解析 HTML，任一番号完成后立刻补位，结果仍按输入顺序返回
    limit = max(1, int(BATCH_CONCURRENCY))
    semaphore = asyncio.Semaphore(limit)

    async def _scrape_one(normalized: str) -> MovieInfo:
        async with semaphore:
            return await scrape_movie(
                normalized,
                download_cover=download_cover,
                client=client,
                user_settings=user_settings,
            )

    outcomes = await asyncio.gather(
        *(_scrape_one(normalized) for _, normalized in pending),
        return_exceptions=True,
    )

    results: list[MovieInfo] = []
    errors: list[tuple[str, str]] = []
    for (code, _), outcome in zip(pending, outcomes):
        if isinstance(outcome, MovieInfo):
            results.append(outcome)
        elif isinstance(outcome, ScrapeError):
            errors.append((code.strip(), str(outcome)))
        else:
            errors.append((code.strip(), f"请求失败: {outcome}"))

    return results, errors


async def fuzzy_search_movies(
    query: str,
    *,
    user_settings: dict | None = None,
    bypass_cache: bool = False,
) -> list[dict]:
    keywords = " ".join(query.split())
    if not keywords:
        raise ScrapeError("请输入搜索关键词")

    cache_key = _scrape_cache_key("fuzzy", keywords.lower(), user_settings)
    if not bypass_cache:
        cached = fuzzy_cache.get(cache_key)
        if isinstance(cached, list):
            return [dict(item) for item in cached]

    client = get_client(user_settings)
    search_url = build_fuzzy_search_url(keywords)
    html_or_err, torrents_result = await asyncio.gather(
        client.get_text(search_url),
        fetch_article_torrents_with_status(keywords),
        return_exceptions=True,
    )
    query_magnets = []
    torrents_error = ""
    if isinstance(torrents_result, Exception):
        torrents_error = f"磁力接口：{_source_error_text(torrents_result)}"
    else:
        query_magnets, status_error = torrents_result
        if status_error:
            torrents_error = f"磁力接口：{status_error}"
        elif not query_magnets:
            torrents_error = "磁力接口：未找到匹配磁力"
    html = html_or_err if isinstance(html_or_err, str) else ""
    previews = (
        await _run_in_parse_thread(parse_fuzzy_search_page, html, source_url=search_url)
        if html
        else []
    )
    query_code = normalize_code(keywords) or keywords.strip().upper()
    query_compact = re.sub(r"[^A-Z0-9]", "", query_code)
    query_flags = quality_flags_from_magnets(query_magnets)

    if not previews:
        if query_magnets and query_code:
            return [
                {
                    "code": query_code,
                    "title": query_magnets[0].title,
                    "cover_url": "",
                    "source_url": "",
                    "release_date": "",
                    "has_hd": bool(query_flags.get("has_hd")),
                    "has_ultra": bool(query_flags.get("has_ultra")),
                    "has_subtitle": bool(query_flags.get("has_subtitle")),
                }
            ]
        javbus_error = (
            f"JavBus：{_source_error_text(html_or_err)}"
            if isinstance(html_or_err, Exception)
            else f"JavBus：未找到与「{keywords}」相关的影片"
        )
        raise ScrapeError(_combine_source_errors(javbus_error, torrents_error))

    quality_map = await fetch_article_quality_map([item.code for item in previews])
    results = []
    for item in previews:
        code_key = normalize_code(item.code) or (item.code or "").upper()
        compact = re.sub(r"[^A-Z0-9]", "", code_key)
        matched = magnets_matching_code(item.code, query_magnets)
        extra_groups = [
            quality_map.get(code_key) or {},
            quality_map.get(compact) or {},
            quality_flags_from_magnets(matched),
        ]
        if compact and compact == query_compact:
            extra_groups.append(query_flags)
        extra = merge_quality_flags(*extra_groups)
        results.append(
            {
                "code": item.code,
                "title": item.title,
                "cover_url": item.cover_url,
                "source_url": item.source_url,
                "release_date": item.release_date,
                "has_hd": bool(item.has_hd or extra.get("has_hd")),
                "has_ultra": bool(item.has_ultra or extra.get("has_ultra")),
                "has_subtitle": bool(item.has_subtitle or extra.get("has_subtitle")),
            }
        )
    fuzzy_cache.set(cache_key, [dict(item) for item in results])
    return results
