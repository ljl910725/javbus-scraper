from __future__ import annotations

from fastapi import APIRouter, HTTPException

from app.config import settings
from app.deps import OptionalUser
from app.integrations import cd2
from app.integrations.cd2 import CD2Error, CD2NotConfiguredError
from app.models import (
    CD2ConnectRequest,
    CD2FoldersRequest,
    CD2FoldersResponse,
    CD2StatusResponse,
)
from app.routes.system import user_settings_async

router = APIRouter()


@router.get("/cd2/status", response_model=CD2StatusResponse)
async def cd2_status(user: OptionalUser) -> CD2StatusResponse:
    try:
        data = await cd2.check_cd2_status(await user_settings_async(user))
        return CD2StatusResponse(**data)
    except Exception as exc:
        return CD2StatusResponse(
            configured=settings.cd2_configured,
            connected=False,
            host=settings.cd2_host,
            auth_mode=settings.cd2_auth_mode,
            offline_folder=settings.cd2_offline_folder,
            message=str(exc),
        )


@router.post("/cd2/test", response_model=CD2StatusResponse)
async def cd2_test(body: CD2ConnectRequest, user: OptionalUser) -> CD2StatusResponse:
    cfg = cd2.build_cd2_config(await user_settings_async(user), body.model_dump(exclude_none=True))
    data = await cd2.check_cd2_status(cfg)
    return CD2StatusResponse(**data)


@router.post("/cd2/folders", response_model=CD2FoldersResponse)
async def cd2_folders(body: CD2FoldersRequest, user: OptionalUser) -> CD2FoldersResponse:
    cfg = cd2.build_cd2_config(await user_settings_async(user), body.model_dump(exclude_none=True))
    try:
        data = await cd2.list_cd2_folders(body.path, cfg)
        return CD2FoldersResponse(**data)
    except CD2NotConfiguredError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except CD2Error as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
