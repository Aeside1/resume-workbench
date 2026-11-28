"""对话与 Agent SSE 路由：严格归属隔离、短生命周期 DB 轮询断线续传。"""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from .auth import decode_token
from .conversation_repository import ConversationRepository
from .conversation_schemas import (
    ConversationCreate,
    ConversationDetailView,
    ConversationRename,
    ConversationSummaryView,
    FetchModelsRequest,
    FetchModelsResponse,
    SendMessageRequest,
    SendMessageResponse,
    SystemModelDefaultsView,
    TurnDecisionsRequest,
    TurnDecisionsResponse,
)
from .conversation_service import ConversationService, fetch_provider_models, get_system_model_defaults
from .database import SessionLocal, get_db
from .dependencies import bearer_token, current_user
from .models import User

router = APIRouter(tags=["conversations"])


def _service(user: User, db: Session) -> ConversationService:
    return ConversationService(db, user)


def _authenticate_owned_conversation(authorization: str | None, conversation_id: int) -> int:
    """使用短生命周期 DB 会话校验 Bearer Token 与对话归属，离开后立即释放连接。"""
    token = bearer_token(authorization)
    user_id = decode_token(token)
    with SessionLocal() as db:
        user = db.get(User, user_id) if user_id else None
        if user is None:
            raise HTTPException(status_code=401, detail="登录状态无效或已过期")
        conv = ConversationRepository(db).get_for_owner(conversation_id, user.id)
        if conv is None:
            raise HTTPException(status_code=404, detail="对话不存在")
        return user.id


def _parse_cursor(after_seq: int, last_event_id: str | None) -> int:
    if not last_event_id:
        return after_seq
    try:
        parsed = int(last_event_id.strip())
    except ValueError:
        return after_seq
    return max(after_seq, max(0, parsed))


def _format_sse_frame(seq: int, event_type: str, payload: dict) -> str:
    data = json.dumps({"seq": seq, **payload}, ensure_ascii=False)
    return f"id: {seq}\nevent: {event_type}\ndata: {data}\n\n"


@router.get("/api/conversations", response_model=list[ConversationSummaryView])
def list_conversations(
    q: str | None = Query(default=None),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """列出当前用户的全部对话，支持关键词搜索。"""
    return _service(user, db).list_conversations(query=q)


@router.post("/api/conversations", response_model=ConversationDetailView, status_code=201)
def create_conversation(
    payload: ConversationCreate | None = None,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """创建一个新的永久保留对话。"""
    return _service(user, db).create_conversation(title=payload.title if payload else None)


@router.get("/api/conversations/model-defaults", response_model=SystemModelDefaultsView)
def get_model_defaults(user: User = Depends(current_user)):
    """查询系统默认模型配置状态（绝不返回密钥或服务端接口地址）。"""
    return get_system_model_defaults()


@router.post("/api/conversations/models", response_model=FetchModelsResponse)
async def list_provider_models(
    payload: FetchModelsRequest,
    user: User = Depends(current_user),
):
    """使用当次请求传入的接口地址与密钥拉取可用模型列表，不做任何持久化或日志记录。"""
    models = await fetch_provider_models(payload.base_url, payload.api_key)
    return FetchModelsResponse(models=models)


@router.get("/api/conversations/{conversation_id}", response_model=ConversationDetailView)
def get_conversation(
    conversation_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """获取指定对话的完整事件流、各轮确认卡片状态与运行态。"""
    return _service(user, db).get_conversation_detail(conversation_id)


@router.patch("/api/conversations/{conversation_id}", response_model=ConversationSummaryView)
def rename_conversation(
    conversation_id: int,
    payload: ConversationRename,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """重命名对话并锁定标题不被自动覆盖。"""
    return _service(user, db).rename_conversation(conversation_id, payload.title)


@router.delete("/api/conversations/{conversation_id}", status_code=204)
def delete_conversation(
    conversation_id: int,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """删除对话及其全部事件记录；若正在运行则先中止后台任务。"""
    _service(user, db).delete_conversation(conversation_id)


@router.post("/api/conversations/{conversation_id}/messages", response_model=SendMessageResponse, status_code=202)
async def send_message(
    conversation_id: int,
    payload: SendMessageRequest,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """发送用户消息并在进程内启动流式 Agent 后台任务；存在未提交卡片时返回 409。"""
    return _service(user, db).send_message(conversation_id, payload)


@router.get("/api/conversations/{conversation_id}/events")
async def stream_conversation_events(
    conversation_id: int,
    after_seq: int = Query(default=0, ge=0),
    authorization: str | None = Header(default=None),
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
) -> StreamingResponse:
    """SSE 推送与断线续传接口：先补发大于游标的已落库事件，若仍在运行则续推至轮次结束。"""
    _authenticate_owned_conversation(authorization, conversation_id)
    initial_cursor = _parse_cursor(after_seq, last_event_id)

    async def event_stream() -> AsyncIterator[str]:
        cursor = initial_cursor
        while True:
            with SessionLocal() as db:
                repo = ConversationRepository(db)
                conv = repo.get_by_id(conversation_id)
                if conv is None:
                    return
                events = repo.list_events(conversation_id, after_seq=cursor)
                batch = [(ev.seq, ev.event_type, dict(ev.payload)) for ev in events]
                status = conv.status

            for seq, event_type, payload in batch:
                cursor = seq
                yield _format_sse_frame(seq, event_type, payload)

            if status != "running":
                return

            await asyncio.sleep(0.03)

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.post("/api/conversations/{conversation_id}/turns/{turn_id}/decisions", response_model=TurnDecisionsResponse)
async def submit_turn_decisions(
    conversation_id: int,
    turn_id: str,
    payload: TurnDecisionsRequest,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    """整轮一次性提交确认卡片决定；原子写库并在有反馈或下层待继续时自动续跑。"""
    return _service(user, db).submit_turn_decisions(conversation_id, turn_id, payload)
