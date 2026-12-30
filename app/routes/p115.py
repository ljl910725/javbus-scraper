from __future__ import annotations

from fastapi import APIRouter, HTTPException, Query

from app.config import settings
from app.deps import CurrentUser, OptionalUser
from app.integrations import p115
from app.integrations.p115 import P115Error, P115NotConfiguredError
from app.models import (
    P115FoldersResponse,
    P115MagnetBatchPushRequest,
    P115MagnetFile,
    P115MagnetParseRequest,
    P115MagnetParseResponse,
    P115MagnetPushRequest,
    P115StatusResponse,
    Push115ItemResult,
    Push115Response,
)
from app.routes.push import folder_meta_for, record_push_history_async
from app.routes.system import user_settings_async

router = APIRouter()


@router.get("/p115/status", response_model=P115StatusResponse)
async def p115_status(user: OptionalUser) -> P115StatusResponse:
    try:
        data = await p115.check_p115_status(await user_settings_async(user))
        return P115StatusResponse(**data)
    except Exception as exc:
        return P115StatusResponse(
            configured=settings.p115_configured,
            logged_in=False,
            message=str(exc),
        )


@router.get("/p115/folders", response_model=P115FoldersResponse)
async def p115_folders(user: CurrentUser, cid: str = Query("0")) -> P115FoldersResponse:
    try:
        data = await p115.list_folders(cid, await user_settings_async(user))
        return P115FoldersResponse(**data)
    except P115NotConfiguredError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except P115Error as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"读取 115 目录失败: {exc}") from exc


@router.post("/p115/magnet/parse", response_model=P115MagnetParseResponse)
async def p115_magnet_parse(
    body: P115MagnetParseRequest,
    user: CurrentUser,
) -> P115MagnetParseResponse:
    try:
        data = await p115.parse_magnet(body.magnet, await user_settings_async(user))
        return P115MagnetParseResponse(
            magnet=data["magnet"],
            info_hash=data.get("info_hash") or "",
            name=data.get("name") or "",
            files=[P115MagnetFile(**item) for item in data.get("files") or []],
            parsed=bool(data.get("parsed")),
            selectable=data.get("selectable", True) is not False,
            message=data.get("message") or "",
            folder_cid=data.get("folder_cid") or "",
            folder_path=data.get("folder_path") or "",
        )
    except P115NotConfiguredError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except P115Error as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"解析磁力失败: {exc}") from exc


@router.post("/p115/magnet/push", response_model=Push115Response)
async def p115_magnet_push(body: P115MagnetPushRequest, user: CurrentUser) -> Push115Response:
    user_cfg = await user_settings_async(user)
    folder_meta = folder_meta_for(user_cfg, None, "p115")
    try:
        result = await p115.push_magnet_files(
            body.magnet,
            info_hash=body.info_hash,
            wanted=body.wanted,
            user_settings=user_cfg,
        )
        await record_push_history_async(
            user,
            code=body.code or "",
            magnet_link=body.magnet,
            magnet_title=result.task_name or "",
            backend="p115",
            success=result.success,
            message=result.message,
            **folder_meta,
        )
        return Push115Response(
            success=result.success,
            message=result.message,
            backend="p115",
            results=[
                Push115ItemResult(
                    link=result.link,
                    success=result.success,
                    message=result.message,
                    task_name=result.task_name,
                    backend="p115",
                )
            ],
        )
    except P115NotConfiguredError as exc:
        await record_push_history_async(
            user,
            code=body.code or "",
            magnet_link=body.magnet,
            backend="p115",
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except P115Error as exc:
        await record_push_history_async(
            user,
            code=body.code or "",
            magnet_link=body.magnet,
            backend="p115",
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    except Exception as exc:
        await record_push_history_async(
            user,
            code=body.code or "",
            magnet_link=body.magnet,
            backend="p115",
            success=False,
            message=str(exc),
            **folder_meta,
        )
        raise HTTPException(status_code=502, detail=f"推送 115 失败: {exc}") from exc


@router.post("/p115/magnet/push-batch", response_model=Push115Response)
async def p115_magnet_push_batch(
    body: P115MagnetBatchPushRequest,
    user: CurrentUser,
) -> Push115Response:
    magnets = [link.strip() for link in body.magnets if link and link.strip()]
    if not magnets:
        raise HTTPException(status_code=400, detail="magnets 不能为空")
    user_cfg = await user_settings_async(user)
    folder_meta = folder_meta_for(user_cfg, None, "p115")

    items: list[Push115ItemResult] = []
    for idx, link in enumerate(magnets):
        code = body.codes[idx] if idx < len(body.codes) else ""
        try:
            result = await p115.push_magnet_files(
                link,
                info_hash="",
                wanted=[],
                user_settings=user_cfg,
            )
            item = Push115ItemResult(
                link=result.link or link,
                success=result.success,
                message=result.message,
                task_name=result.task_name,
                backend="p115",
            )
        except Exception as exc:
            item = Push115ItemResult(
                link=link,
                success=False,
                message=str(exc),
                task_name="",
                backend="p115",
            )
        items.append(item)
        await record_push_history_async(
            user,
            code=code,
            magnet_link=link,
            magnet_title=item.task_name or "",
            backend="p115",
            success=item.success,
            message=item.message,
            **folder_meta,
        )

    ok_count = sum(1 for item in items if item.success)
    fail_count = len(items) - ok_count
    if fail_count == 0:
        message = f"成功 {ok_count}/{len(items)}"
    elif ok_count == 0:
        message = f"全部失败 {fail_count}/{len(items)}"
    else:
        message = f"成功 {ok_count}/{len(items)}，失败 {fail_count} 条"
    return Push115Response(
        success=ok_count > 0,
        message=message,
        backend="p115",
        results=items,
    )
