import asyncio
import re
import weakref

import httpx

from app.config import settings
from app.models import MagnetLink
from app.scraper.magnets import clean_magnet_link, format_size_mb, size_suggests_uhd, sort_magnets

_UHD_RE = re.compile(r"4k|uhd|超清|2160p", re.IGNORECASE)
_UHD_FLAG_TRUE = {"1", "true", "yes", "y", "uhd", "4k", "ultra", "超清"}
_SUB_RE = re.compile(
    r"字幕|中字|中文|chs|cht|zh-?cn|chinese|自提征用|(?:^|[-_\s])c(?:$|[-_\s])",
    re.IGNORECASE,
)


def _flag_true(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    text = str(value or "").strip().lower()
    return text in {"1", "true", "yes", "y", "cn", "chinese", "zh", "中文"}


def _uhd_flag(value) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    text = str(value or "").strip().lower()
    return text in _UHD_FLAG_TRUE


def title_has_subtitle(title: str) -> bool:
    return bool(_SUB_RE.search(title or ""))


def _item_to_magnet(item: dict) -> MagnetLink | None:
    link = clean_magnet_link(str(item.get("download_url") or "").strip())
    if not link.startswith("magnet:"):
        return None

    title = str(item.get("title") or "").strip() or link
    is_uhd = (
        _uhd_flag(item.get("uhd"))
        or bool(_UHD_RE.search(title))
        or size_suggests_uhd(size_mb=item.get("size_mb"))
    )
    has_subtitle = (
        _flag_true(item.get("chinese"))
        or _flag_true(item.get("subtitle"))
        or _flag_true(item.get("has_subtitle"))
        or title_has_subtitle(title)
    )
    return MagnetLink(
        title=title,
        link=link,
        size=format_size_mb(item.get("size_mb")),
        is_hd=True,
        is_uhd=is_uhd,
        has_subtitle=has_subtitle,
        site=str(item.get("site") or "").strip(),
    )


def _http_error_text(exc: Exception) -> str:
    if isinstance(exc, httpx.HTTPStatusError) and exc.response is not None:
        status = exc.response.status_code
        body = ""
        try:
            payload = exc.response.json()
            if isinstance(payload, dict):
                body = str(payload.get("message") or payload.get("msg") or payload.get("detail") or "").strip()
            elif isinstance(payload, str):
                body = payload.strip()
        except Exception:
            body = (exc.response.text or "").strip()
        body = re.sub(r"\s+", " ", body)[:200]
        return f"HTTP {status}" + (f"：{body}" if body else "")
    if isinstance(exc, httpx.TimeoutException):
        return "请求超时"
    return str(exc) or type(exc).__name__


_torrents_clients: weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, httpx.AsyncClient] = (
    weakref.WeakKeyDictionary()
)


def _get_torrents_client() -> httpx.AsyncClient:
    loop = asyncio.get_running_loop()
    client = _torrents_clients.get(loop)
    if client is None or client.is_closed:
        client = httpx.AsyncClient(
            timeout=settings.request_timeout,
            follow_redirects=True,
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=16),
        )
        _torrents_clients[loop] = client
    return client


async def close_torrents_client() -> None:
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    client = _torrents_clients.pop(loop, None)
    if client is not None and not client.is_closed:
        await client.aclose()


async def fetch_article_torrents_with_status(keyword: str) -> tuple[list[MagnetLink], str | None]:
    url = (settings.torrents_api_url or "").strip()
    api_key = (settings.torrents_api_key or "").strip()
    if not url or not api_key:
        return [], "未配置磁力接口地址或密钥"
    if not keyword:
        return [], "关键词为空"

    try:
        client = _get_torrents_client()
        response = await client.get(
            url,
            params={"keyword": keyword},
            headers={"X-API-Key": api_key},
        )
        response.raise_for_status()
        payload = response.json()
    except Exception as exc:
        return [], _http_error_text(exc)

    if not isinstance(payload, dict):
        return [], "返回格式无效"
    code = payload.get("code")
    if code not in {0, "0", None}:
        api_msg = str(payload.get("message") or payload.get("msg") or payload.get("error") or "").strip()
        return [], api_msg or f"接口返回 code={code}"

    items = payload.get("data") or []
    if not isinstance(items, list):
        return [], "返回 data 不是列表"

    magnets: list[MagnetLink] = []
    seen: set[str] = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        magnet = _item_to_magnet(item)
        if not magnet or magnet.link in seen:
            continue
        seen.add(magnet.link)
        magnets.append(magnet)
    if not magnets:
        return [], f"未找到「{keyword}」的匹配磁力"
    return sort_magnets(magnets), None


async def fetch_article_torrents(keyword: str) -> list[MagnetLink]:
    magnets, _error = await fetch_article_torrents_with_status(keyword)
    return magnets


def quality_flags_from_magnets(magnets: list[MagnetLink]) -> dict[str, bool]:
    return {
        "has_ultra": any(m.is_uhd for m in magnets),
        "has_hd": any(m.is_hd or m.is_uhd for m in magnets),
        "has_subtitle": any(m.has_subtitle or title_has_subtitle(m.title) for m in magnets),
    }


def magnets_matching_code(code: str, magnets: list[MagnetLink]) -> list[MagnetLink]:
    from app.scraper.parser import normalize_code

    normalized = normalize_code(code or "") or (code or "").strip().upper()
    compact = re.sub(r"[^A-Z0-9]", "", normalized)
    if not compact:
        return []
    matched: list[MagnetLink] = []
    for magnet in magnets:
        blob = re.sub(r"[^A-Z0-9]", "", (magnet.title or "").upper())
        if compact in blob:
            matched.append(magnet)
    return matched


def merge_quality_flags(*groups: dict[str, bool]) -> dict[str, bool]:
    merged = {"has_ultra": False, "has_hd": False, "has_subtitle": False}
    for group in groups:
        if not group:
            continue
        merged["has_ultra"] = merged["has_ultra"] or bool(group.get("has_ultra"))
        merged["has_hd"] = merged["has_hd"] or bool(group.get("has_hd"))
        merged["has_subtitle"] = merged["has_subtitle"] or bool(group.get("has_subtitle"))
    if merged["has_ultra"]:
        merged["has_hd"] = True
    return merged


async def fetch_article_quality_map(codes: list[str]) -> dict[str, dict[str, bool]]:
    from app.scraper.parser import normalize_code

    unique: list[str] = []
    seen: set[str] = set()
    for raw in codes:
        code = normalize_code(raw or "") or (raw or "").strip().upper()
        if not code or code in seen:
            continue
        seen.add(code)
        unique.append(code)
    if not unique:
        return {}

    url = (settings.torrents_api_url or "").strip()
    api_key = (settings.torrents_api_key or "").strip()
    if not url or not api_key:
        return {}

    flags: dict[str, dict[str, bool]] = {}
    sem = asyncio.Semaphore(8)
    client = _get_torrents_client()

    async def one(code: str) -> None:
        async with sem:
            try:
                response = await client.get(
                    url,
                    params={"keyword": code},
                    headers={"X-API-Key": api_key},
                )
                response.raise_for_status()
                payload = response.json()
            except Exception:
                return
            if not isinstance(payload, dict) or payload.get("code") not in {0, "0", None}:
                return
            items = payload.get("data") or []
            if not isinstance(items, list):
                return
            magnets: list[MagnetLink] = []
            for item in items:
                if not isinstance(item, dict):
                    continue
                magnet = _item_to_magnet(item)
                if magnet:
                    magnets.append(magnet)
            flags[code] = quality_flags_from_magnets(magnets)
            compact = re.sub(r"[^A-Z0-9]", "", code)
            if compact and compact not in flags:
                flags[compact] = flags[code]

    await asyncio.gather(*(one(code) for code in unique))
    return flags
