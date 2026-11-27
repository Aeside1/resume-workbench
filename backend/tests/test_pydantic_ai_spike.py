"""ADR 009 §7 Spike 验证测试：Pydantic AI 进程内循环、SSE、提案确认、持久化恢复与官方压缩。

本文件不修改生产 `app.main` 路由，仅在测试进程内组合生产路由与临时 Spike SSE 路由，
以隔离 PostgreSQL + `FunctionModel` / `TestModel` 验证全部技术选型与防腐边界。
"""

from __future__ import annotations

import json
import os
from collections.abc import AsyncIterator, Callable
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from fastapi.testclient import TestClient
from pydantic import BaseModel, Field
from pydantic_ai import (
    Agent,
    AgentRunResultEvent,
    FunctionToolCallEvent,
    FunctionToolResultEvent,
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    PartDeltaEvent,
    PartStartEvent,
    RunContext,
    TextPart,
    TextPartDelta,
    ToolCallPart,
    ToolReturnPart,
    UsageLimits,
    UserPromptPart,
)
from pydantic_ai.capabilities import ProcessHistory
from pydantic_ai.models import Model
from pydantic_ai.models.anthropic import AnthropicModel
from pydantic_ai.models.function import AgentInfo, DeltaToolCall, DeltaToolCalls, FunctionModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.models.test import TestModel
from pydantic_ai.providers.anthropic import AnthropicProvider
from pydantic_ai.providers.deepseek import DeepSeekProvider
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.openai import OpenAIProvider
from pydantic_ai_harness.compaction import ClearToolResults, SlidingWindowCompaction, resolve_context_window

from app.auth import decode_token
from app.auth_routes import router as auth_router
from app.database import SessionLocal
from app.dependencies import bearer_token
from app.experience_routes import router as experience_router
from app.experience_service import ExperienceGroupService
from app.models import User
from app.resume_description_routes import router as resume_description_router

os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")


# ---------------------------------------------------------------------------
# 1. 框架无关契约（提案 Schema、SSE 事件格式、最小模型能力表、无分支多协议工厂）
# ---------------------------------------------------------------------------


class HighlightProposalItem(BaseModel):
    """Agent 提案工具接收的单条简历亮点输入。"""

    label: str = Field(min_length=1, max_length=200)
    content: str = Field(min_length=1, max_length=2000)


class ConfirmationCardPayload(BaseModel):
    """框架无关的只读确认卡片契约，仅存活于对话与事件流，不直接入资产表。"""

    card_id: str
    action: Literal["create_highlight"]
    work_content_id: int
    label: str
    content: str
    status: Literal["pending"] = "pending"


class SSEEventEnvelope(BaseModel):
    """框架无关的 SSE 事件信封。"""

    event: Literal["step", "text_delta", "proposal", "done"]
    data: dict[str, Any]


@dataclass(frozen=True)
class ModelCapability:
    """最小模型能力表条目：运行时按能力而非供应商名决策。"""

    model_spec: str
    streaming: bool
    tool_call: bool
    strict_schema: bool
    context_window: int


MODEL_CAPABILITIES: dict[str, ModelCapability] = {
    "deepseek:deepseek-chat": ModelCapability(
        model_spec="deepseek:deepseek-chat",
        streaming=True,
        tool_call=True,
        strict_schema=False,
        context_window=resolve_context_window("deepseek:deepseek-chat") or 64_000,
    ),
    "openai:gpt-4o": ModelCapability(
        model_spec="openai:gpt-4o",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=resolve_context_window("openai:gpt-4o") or 128_000,
    ),
    "anthropic:claude-sonnet-4-5": ModelCapability(
        model_spec="anthropic:claude-sonnet-4-5",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=resolve_context_window("anthropic:claude-sonnet-4-5") or 200_000,
    ),
    "google:gemini-2.5-flash": ModelCapability(
        model_spec="google:gemini-2.5-flash",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=resolve_context_window("google:gemini-2.5-flash") or 1_048_576,
    ),
}


@dataclass(frozen=True)
class ModelRuntimeConfig:
    """单次运行时的模型配置；api_key 仅当次请求内存使用，不落库不入日志。"""

    model_spec: str
    api_key: str | None = field(default=None, repr=False)
    base_url: str | None = None


def _build_openai_chat(model_name: str, provider_cls: type[Any], cfg: ModelRuntimeConfig) -> Model:
    provider = provider_cls(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return OpenAIChatModel(model_name, provider=provider)


def _build_anthropic(model_name: str, cfg: ModelRuntimeConfig) -> Model:
    provider = AnthropicProvider(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return AnthropicModel(model_name, provider=provider)


def _build_google(model_name: str, cfg: ModelRuntimeConfig) -> Model:
    provider = GoogleProvider(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return GoogleModel(model_name, provider=provider)


_PROTOCOL_BUILDERS: dict[str, Callable[[str, ModelRuntimeConfig], Model]] = {
    "deepseek": lambda name, cfg: _build_openai_chat(name, DeepSeekProvider, cfg),
    "openai": lambda name, cfg: _build_openai_chat(name, OpenAIProvider, cfg),
    "openai-compatible": lambda name, cfg: _build_openai_chat(name, OpenAIProvider, cfg),
    "anthropic": lambda name, cfg: _build_anthropic(name, cfg),
    "google": lambda name, cfg: _build_google(name, cfg),
}


def resolve_protocol_model(
    cfg: ModelRuntimeConfig,
    override_models: dict[str, Model] | None = None,
) -> Model:
    """按配置映射表构造模型实例，业务与工具代码零 provider 分支。"""
    if override_models and cfg.model_spec in override_models:
        return override_models[cfg.model_spec]
    provider_name, model_name = cfg.model_spec.split(":", 1)
    builder = _PROTOCOL_BUILDERS.get(provider_name)
    if builder is None:
        raise ValueError(f"不支持的模型协议: {provider_name}")
    return builder(model_name, cfg)


# ---------------------------------------------------------------------------
# 2. Agent 定义（读取工具 + 提案工具，无任何写库工具）
# ---------------------------------------------------------------------------


@dataclass
class SpikeAgentDeps:
    """Agent 单轮运行依赖：仅携带 user_id，绝不跨流式响应持有 DB Session。"""

    user_id: int
    pending_proposals: list[ConfirmationCardPayload] = field(default_factory=list)


def build_spike_agent(capabilities: list[Any] | None = None) -> Agent[SpikeAgentDeps, str]:
    """构建无状态 Spike Agent 实例，支持进程重启后重建与跨协议切换。"""
    agent: Agent[SpikeAgentDeps, str] = Agent(
        instructions="你是简历工作台助手。先读取已有经历定位目标工作内容，再通过提案工具输出亮点提案。",
        deps_type=SpikeAgentDeps,
        defer_model_check=True,
        capabilities=capabilities or [],
    )

    @agent.tool
    def find_experience_assets(ctx: RunContext[SpikeAgentDeps], keyword: str) -> list[dict[str, Any]]:
        """根据关键词读取当前用户的经历分组与具体工作内容，使用短生命周期 DB 会话且不修改任何资产。"""
        with SessionLocal() as db:
            user = db.get(User, ctx.deps.user_id)
            if user is None:
                return []
            service = ExperienceGroupService(db, user)
            matched: list[dict[str, Any]] = []
            for group in service.list_groups(include_archived=False):
                contents = service.list_contents(group.id, include_archived=False)
                for content in contents:
                    haystack = f"{group.name} {group.organization or ''} {content.title} {content.detailed_record or ''}"
                    if keyword in haystack:
                        matched.append(
                            {
                                "experience_group_id": group.id,
                                "experience_group_name": group.name,
                                "work_content_id": content.id,
                                "work_content_title": content.title,
                            }
                        )
            return matched

    @agent.tool
    def propose_resume_highlights(
        ctx: RunContext[SpikeAgentDeps],
        work_content_id: int,
        proposals: list[HighlightProposalItem],
    ) -> dict[str, Any]:
        """为指定具体工作内容生成待确认简历亮点卡片，永不直接写库。"""
        cards: list[ConfirmationCardPayload] = []
        for idx, item in enumerate(proposals):
            card = ConfirmationCardPayload(
                card_id=f"card_{work_content_id}_{len(ctx.deps.pending_proposals) + idx + 1}",
                action="create_highlight",
                work_content_id=work_content_id,
                label=item.label,
                content=item.content,
            )
            cards.append(card)
        ctx.deps.pending_proposals.extend(cards)
        return {
            "queued_count": len(cards),
            "card_ids": [c.card_id for c in cards],
            "note": "提案已生成为待确认卡片，等待用户确认后写入。",
        }

    return agent


# ---------------------------------------------------------------------------
# 3. 测试用流式模型工厂与 Spike FastAPI 测试应用（不修改生产 app.main）
# ---------------------------------------------------------------------------


def make_streaming_mock_model(model_name: str, style_tag: str) -> FunctionModel:
    """构造支持工具循环与分块文本流式输出的 FunctionModel，模拟不同协议模型。"""

    async def stream_turn(messages: list[ModelMessage], info: AgentInfo) -> AsyncIterator[str | DeltaToolCalls]:
        last_request = next(m for m in reversed(messages) if isinstance(m, ModelRequest))
        tool_returns = [part for part in last_request.parts if isinstance(part, ToolReturnPart)]

        if not tool_returns:
            user_text = "".join(
                part.content for part in last_request.parts if isinstance(part, UserPromptPart) and isinstance(part.content, str)
            )
            if "继续" in user_text or "第二轮" in user_text:
                prior_turns = sum(1 for m in messages if isinstance(m, ModelRequest))
                for chunk in [f"[{style_tag}] 已恢复第 ", f"{prior_turns} 轮前上下文，", "继续为您优化亮点。"]:
                    yield chunk
                return

            yield {0: DeltaToolCall(name="find_experience_assets", json_args='{"keyword": "支付对账"}', tool_call_id="call_find_1")}
            return

        last_tool = tool_returns[-1]
        if last_tool.tool_name == "find_experience_assets":
            assets = last_tool.content
            if isinstance(assets, str):
                assets = json.loads(assets)
            content_id = assets[0]["work_content_id"]
            args_payload = {
                "work_content_id": content_id,
                "proposals": [
                    {
                        "label": f"{style_tag}-技术深度版",
                        "content": f"[{style_tag}] 主导支付对账链路异步化重构，核对耗时从 40 分钟降至 3 分钟。",
                    },
                    {
                        "label": f"{style_tag}-业务结果版",
                        "content": f"[{style_tag}] 落地自动化对账与差异告警体系，日均 50 万笔交易实现 T+0 零漏账。",
                    },
                    {
                        "label": f"{style_tag}-精简版",
                        "content": f"[{style_tag}] 重构支付对账平台，核对效率提升 90% 以上。",
                    },
                ],
            }
            args_json = json.dumps(args_payload, ensure_ascii=False)
            midpoint = len(args_json) // 2
            yield {0: DeltaToolCall(name="propose_resume_highlights", json_args=args_json[:midpoint], tool_call_id="call_prop_1")}
            yield {0: DeltaToolCall(json_args=args_json[midpoint:])}
            return

        for chunk in ["已定位「支付对账自动化」", "并生成 3 条简历亮点提案，", "请审阅确认。"]:
            yield chunk

    return FunctionModel(stream_function=stream_turn, model_name=model_name)


class InMemorySessionStore:
    """模拟会话表持久化，按 session_id 存 `ModelMessagesTypeAdapter` JSON。"""

    def __init__(self) -> None:
        self._records: dict[str, bytes] = {}

    def load(self, session_id: str) -> list[ModelMessage]:
        raw = self._records.get(session_id)
        if raw is None:
            return []
        return ModelMessagesTypeAdapter.validate_json(raw)

    def save(self, session_id: str, messages: list[ModelMessage]) -> bytes:
        raw = ModelMessagesTypeAdapter.dump_json(messages)
        self._records[session_id] = raw
        return raw


def format_sse(envelope: SSEEventEnvelope) -> str:
    """将框架无关事件信封编码为标准 SSE 帧。"""
    payload = json.dumps(envelope.data, ensure_ascii=False)
    return f"event: {envelope.event}\ndata: {payload}\n\n"


def parse_sse_stream(raw_body: str) -> list[SSEEventEnvelope]:
    """解析 SSE 文本流为结构化事件列表。"""
    events: list[SSEEventEnvelope] = []
    for block in raw_body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = ""
        data_line = ""
        for line in block.splitlines():
            if line.startswith("event: "):
                event_name = line.removeprefix("event: ").strip()
            elif line.startswith("data: "):
                data_line = line.removeprefix("data: ").strip()
        if event_name and data_line:
            events.append(SSEEventEnvelope(event=event_name, data=json.loads(data_line)))  # type: ignore[arg-type]
    return events


class SpikeStreamRequest(BaseModel):
    """Spike 测试流式对话请求体。"""

    prompt: str
    model_spec: str
    base_url: str | None = None


def _authenticate_user_id(authorization: str | None) -> int:
    """使用短生命周期 DB 会话校验 Bearer Token，离开函数即归还连接。"""
    token = bearer_token(authorization)
    user_id = decode_token(token)
    with SessionLocal() as db:
        user = db.get(User, user_id) if user_id else None
        if user is None:
            raise HTTPException(status_code=401, detail="登录状态无效或已过期")
        return user.id


def create_spike_app(
    session_store: InMemorySessionStore,
    override_models: dict[str, Model],
    capabilities: list[Any] | None = None,
) -> FastAPI:
    """创建包含生产路由 + 临时 Spike SSE 路由的测试专用 FastAPI 应用。"""
    spike_app = FastAPI()
    spike_app.include_router(auth_router)
    spike_app.include_router(experience_router)
    spike_app.include_router(resume_description_router)

    spike_router = APIRouter()

    @spike_router.post("/_spike/sessions/{session_id}/stream")
    async def stream_session(
        session_id: str,
        payload: SpikeStreamRequest,
        authorization: str | None = Header(default=None),
        x_model_api_key: str | None = Header(default=None),
    ) -> StreamingResponse:
        user_id = _authenticate_user_id(authorization)
        # 用户自备 API Key 仅当次请求内存构造 Model 使用，不落库不写入事件载荷
        runtime_cfg = ModelRuntimeConfig(
            model_spec=payload.model_spec,
            api_key=x_model_api_key,
            base_url=payload.base_url,
        )
        model = resolve_protocol_model(runtime_cfg, override_models=override_models)
        agent = build_spike_agent(capabilities=capabilities)
        history = session_store.load(session_id)
        deps = SpikeAgentDeps(user_id=user_id)

        async def event_generator() -> AsyncIterator[str]:
            emitted_cards = 0
            async with agent.run_stream_events(
                payload.prompt,
                deps=deps,
                message_history=history,
                model=model,
                usage_limits=UsageLimits(request_limit=6, tool_calls_limit=6),
            ) as events:
                async for event in events:
                    if isinstance(event, PartStartEvent) and isinstance(event.part, TextPart) and event.part.content:
                        yield format_sse(SSEEventEnvelope(event="text_delta", data={"delta": event.part.content}))
                    elif isinstance(event, PartDeltaEvent) and isinstance(event.delta, TextPartDelta):
                        yield format_sse(SSEEventEnvelope(event="text_delta", data={"delta": event.delta.content_delta}))
                    elif isinstance(event, FunctionToolCallEvent):
                        yield format_sse(
                            SSEEventEnvelope(
                                event="step",
                                data={"phase": "tool_call", "tool_name": event.part.tool_name, "tool_call_id": event.part.tool_call_id},
                            )
                        )
                    elif isinstance(event, FunctionToolResultEvent):
                        yield format_sse(
                            SSEEventEnvelope(
                                event="step",
                                data={"phase": "tool_result", "tool_name": event.part.tool_name, "tool_call_id": event.part.tool_call_id},
                            )
                        )
                        while emitted_cards < len(deps.pending_proposals):
                            card = deps.pending_proposals[emitted_cards]
                            emitted_cards += 1
                            yield format_sse(SSEEventEnvelope(event="proposal", data=card.model_dump()))
                    elif isinstance(event, AgentRunResultEvent):
                        full_messages = event.result.conversation.messages
                        session_store.save(session_id, full_messages)
                        yield format_sse(
                            SSEEventEnvelope(
                                event="done",
                                data={
                                    "session_id": session_id,
                                    "output": event.result.output,
                                    "message_count": len(full_messages),
                                },
                            )
                        )

        return StreamingResponse(event_generator(), media_type="text/event-stream")

    spike_app.include_router(spike_router)
    return spike_app


def _seed_experience(client: TestClient, auth_headers: dict[str, str]) -> dict[str, Any]:
    group_resp = client.post(
        "/api/experience-groups",
        headers=auth_headers,
        json={"name": "核心交易实习", "type": "internship", "organization": "星河科技"},
    )
    assert group_resp.status_code == 201
    group = group_resp.json()

    content_resp = client.post(
        f"/api/experience-groups/{group['id']}/work-contents",
        headers=auth_headers,
        json={
            "title": "支付对账自动化",
            "detailed_record": "原对账脚本单线程跑批耗时 40 分钟，我改造成分片异步任务并补充异常告警。",
        },
    )
    assert content_resp.status_code == 201
    return content_resp.json()


# ---------------------------------------------------------------------------
# 4. ADR 009 §7 五条验收实测 + 官方压缩能力验证
# ---------------------------------------------------------------------------


def test_adr009_spike_end_to_end_sse_confirm_restart_and_multi_provider():
    """验证 ADR 009 §7 全部五条验收项：读取+提案、SSE、REST 写入、重启按轮恢复、多协议零分支切换。"""
    store = InMemorySessionStore()
    override_models: dict[str, Model] = {
        "deepseek:deepseek-chat": make_streaming_mock_model("deepseek-chat", "DeepSeek"),
        "anthropic:claude-sonnet-4-5": make_streaming_mock_model("claude-sonnet-4-5", "Anthropic"),
    }

    # 验证前置：能力表与配置式协议构造（含内存临时 api_key 不泄露）
    secret_user_key = "sk-ephemeral-user-secret-12345"
    real_deepseek = resolve_protocol_model(
        ModelRuntimeConfig(
            model_spec="openai-compatible:qwen-plus",
            api_key=secret_user_key,
            base_url="https://dashscope.aliyuncs.com/compatible-mode/v1",
        )
    )
    assert isinstance(real_deepseek, OpenAIChatModel)
    assert real_deepseek.model_name == "qwen-plus"
    assert isinstance(resolve_protocol_model(ModelRuntimeConfig(model_spec="anthropic:claude-sonnet-4-5")), AnthropicModel)
    assert isinstance(resolve_protocol_model(ModelRuntimeConfig(model_spec="google:gemini-2.5-flash")), GoogleModel)
    assert MODEL_CAPABILITIES["deepseek:deepseek-chat"].tool_call is True

    app_instance_1 = create_spike_app(store, override_models)
    with TestClient(app_instance_1) as client_1:
        register_resp = client_1.post(
            "/api/auth/register",
            json={"email": "spike@example.com", "password": "correct horse battery staple"},
        )
        assert register_resp.status_code == 201
        auth_headers = {"Authorization": f"Bearer {register_resp.json()['token']}"}
        work_content = _seed_experience(client_1, auth_headers)

        # 1 & 2. 口述材料触发读取工具 + 提案工具输出 3 条 schema 卡片，经 SSE 推送
        session_id = "conv-spike-001"
        with client_1.stream(
            "POST",
            f"/_spike/sessions/{session_id}/stream",
            headers={**auth_headers, "X-Model-Api-Key": secret_user_key},
            json={
                "prompt": "我之前在星河科技做过支付对账自动化，把跑批从 40 分钟压到了 3 分钟，帮我整理 3 条亮点。",
                "model_spec": "deepseek:deepseek-chat",
            },
        ) as stream_resp:
            assert stream_resp.status_code == 200
            assert stream_resp.headers["content-type"].startswith("text/event-stream")
            raw_sse = stream_resp.read().decode("utf-8")

        # 确认临时 API Key 绝不出现在 SSE 响应或持久化消息 JSON 中
        assert secret_user_key not in raw_sse
        events = parse_sse_stream(raw_sse)
        steps = [e for e in events if e.event == "step"]
        text_deltas = [e for e in events if e.event == "text_delta"]
        proposals = [e for e in events if e.event == "proposal"]
        done_events = [e for e in events if e.event == "done"]

        assert [s.data["tool_name"] for s in steps if s.data["phase"] == "tool_call"] == [
            "find_experience_assets",
            "propose_resume_highlights",
        ]
        assert len(text_deltas) >= 2
        assert "".join(t.data["delta"] for t in text_deltas) == "已定位「支付对账自动化」并生成 3 条简历亮点提案，请审阅确认。"
        assert len(proposals) == 3
        cards = [ConfirmationCardPayload.model_validate(p.data) for p in proposals]
        assert all(c.work_content_id == work_content["id"] and c.status == "pending" for c in cards)
        assert len(done_events) == 1

        # 提案工具绝不直接写库：确认前高亮列表必须为空
        before_confirm = client_1.get(f"/api/work-contents/{work_content['id']}/resume-descriptions", headers=auth_headers)
        assert before_confirm.status_code == 200
        assert before_confirm.json() == []

        # 3. 确认第 1 条提案，走既有生产 REST 写入 resume_descriptions
        chosen = cards[0]
        confirm_resp = client_1.post(
            f"/api/work-contents/{chosen.work_content_id}/resume-descriptions",
            headers=auth_headers,
            json={"label": chosen.label, "content": chosen.content},
        )
        assert confirm_resp.status_code == 201
        listed = client_1.get(f"/api/work-contents/{chosen.work_content_id}/resume-descriptions", headers=auth_headers)
        assert listed.status_code == 200
        assert [item["label"] for item in listed.json()] == [chosen.label]
        assert listed.json()[0]["content"] == chosen.content

    # 验证数据库会话存储文本无临时 API Key，且 ModelMessagesTypeAdapter 往返无损
    persisted_bytes = store._records[session_id]
    assert secret_user_key.encode("utf-8") not in persisted_bytes
    restored_messages = ModelMessagesTypeAdapter.validate_json(persisted_bytes)
    assert ModelMessagesTypeAdapter.dump_json(restored_messages) == persisted_bytes
    assert any(isinstance(part, ToolCallPart) for msg in restored_messages for part in msg.parts)
    assert any(isinstance(part, ToolReturnPart) for msg in restored_messages for part in msg.parts)

    # 4. 模拟终止并重启 API 进程：全新 FastAPI 应用与 Agent，以同一 session_id 按轮次边界继续对话
    app_instance_restarted = create_spike_app(store, override_models)
    with TestClient(app_instance_restarted) as client_restarted:
        with client_restarted.stream(
            "POST",
            f"/_spike/sessions/{session_id}/stream",
            headers=auth_headers,
            json={"prompt": "继续第二轮，针对第一条再细化一下。", "model_spec": "deepseek:deepseek-chat"},
        ) as resume_resp:
            assert resume_resp.status_code == 200
            resume_events = parse_sse_stream(resume_resp.read().decode("utf-8"))

        resume_text = "".join(e.data["delta"] for e in resume_events if e.event == "text_delta")
        assert "已恢复第" in resume_text
        assert resume_events[-1].event == "done"
        assert resume_events[-1].data["message_count"] > done_events[0].data["message_count"]

        # 5. 仅切换 provider:model 为另一协议配置（anthropic:claude-sonnet-4-5），业务与工具代码零改动跑通同一链路
        other_session_id = "conv-spike-002"
        with client_restarted.stream(
            "POST",
            f"/_spike/sessions/{other_session_id}/stream",
            headers=auth_headers,
            json={
                "prompt": "帮我针对支付对账自动化再出 3 条候选亮点。",
                "model_spec": "anthropic:claude-sonnet-4-5",
            },
        ) as switched_resp:
            assert switched_resp.status_code == 200
            switched_events = parse_sse_stream(switched_resp.read().decode("utf-8"))

        switched_proposals = [ConfirmationCardPayload.model_validate(e.data) for e in switched_events if e.event == "proposal"]
        assert len(switched_proposals) == 3
        assert switched_proposals[0].label.startswith("Anthropic-")

        # 确认切换模型产出的提案同样可通过既有 REST 落库
        confirm_switched = client_restarted.post(
            f"/api/work-contents/{work_content['id']}/resume-descriptions",
            headers=auth_headers,
            json={"label": switched_proposals[0].label, "content": switched_proposals[0].content},
        )
        assert confirm_switched.status_code == 201
        listed_after = client_restarted.get(
            f"/api/work-contents/{work_content['id']}/resume-descriptions", headers=auth_headers
        ).json()
        assert len(listed_after) == 2


def test_process_history_and_official_compaction_preserve_tool_pairs_and_full_history():
    """验证 ProcessHistory 钩子与 pydantic-ai-harness 官方默认压缩不切断工具配对且保留完整持久化历史。"""
    # 构造包含 4 轮完整工具调用/返回的对话历史（共 16 条消息）；真实运行产出的 ModelRequest 均带 timestamp
    base_ts = datetime(2026, 11, 27, 12, 0, tzinfo=timezone.utc)
    full_history: list[ModelMessage] = []
    for idx in range(4):
        call_id = f"tool_call_{idx}"
        full_history.append(ModelRequest(parts=[UserPromptPart(content=f"整理第 {idx} 段经历")], timestamp=base_ts))
        full_history.append(
            ModelResponse(
                parts=[ToolCallPart(tool_name="find_experience_assets", args={"keyword": f"k{idx}"}, tool_call_id=call_id)],
                timestamp=base_ts,
            )
        )
        full_history.append(
            ModelRequest(
                parts=[ToolReturnPart(tool_name="find_experience_assets", content=f"资产内容-{idx}-" + "A" * 300, tool_call_id=call_id)],
                timestamp=base_ts,
            )
        )
        full_history.append(ModelResponse(parts=[TextPart(content=f"第 {idx} 轮建议")], timestamp=base_ts))

    observed_requests: list[list[ModelMessage]] = []

    def inspect_model(messages: list[ModelMessage], info: AgentInfo) -> ModelResponse:
        observed_requests.append(list(messages))
        return ModelResponse(parts=[TextPart(content="基于压缩后上下文继续回复")])

    # Case A: ProcessHistory 包装函数在 before_model_request 中生效
    hook_called = False

    def trim_via_hook(messages: list[ModelMessage]) -> list[ModelMessage]:
        nonlocal hook_called
        hook_called = True
        return messages

    agent_hook = Agent(TestModel(custom_output_text="ok"), capabilities=[ProcessHistory(trim_via_hook)])
    hook_result = agent_hook.run_sync("你好", message_history=full_history[:4])
    assert hook_called is True
    assert hook_result.output == "ok"

    # Case B: ClearToolResults 仅清空早期工具返回体，保留最近 keep_pairs=1，tool_call_id 配对完整且全量历史不丢失原始内容
    agent_clear = Agent(
        FunctionModel(inspect_model),
        capabilities=[ClearToolResults(max_messages=6, keep_pairs=1)],
    )
    clear_res = agent_clear.run_sync("继续第 5 轮", message_history=full_history)
    sent_to_model = observed_requests[-1]
    return_parts = [p for m in sent_to_model for p in m.parts if isinstance(p, ToolReturnPart)]
    assert [p.content for p in return_parts[:3]] == ["[tool result cleared]"] * 3
    assert return_parts[3].content.startswith("资产内容-3-")
    assert len(clear_res.conversation.messages) == len(full_history) + 2
    conv_returns = [p for m in clear_res.conversation.messages for p in m.parts if isinstance(p, ToolReturnPart)]
    assert all(isinstance(p.content, str) and p.content.startswith("资产内容-") for p in conv_returns)

    # Case C: SlidingWindowCompaction 丢弃早期消息时，绝对不切断 tool_call / tool_return 配对，且 conversation 保留全量历史
    observed_requests.clear()
    agent_window = Agent(
        FunctionModel(inspect_model),
        capabilities=[SlidingWindowCompaction(max_messages=8, keep_messages=3, preserve_first_user_message=True)],
    )
    window_res = agent_window.run_sync("继续第 5 轮", message_history=full_history)
    windowed_sent = observed_requests[-1]
    assert len(windowed_sent) < len(full_history)
    # 首条用户消息保留
    assert any(isinstance(p, UserPromptPart) and p.content == "整理第 0 段经历" for p in windowed_sent[0].parts)
    # 验证压缩窗口内每个 ToolReturnPart 都有同在窗口内的前置 ToolCallPart 配对
    seen_call_ids: set[str] = set()
    for msg in windowed_sent:
        for part in msg.parts:
            if isinstance(part, ToolCallPart):
                seen_call_ids.add(part.tool_call_id)
            elif isinstance(part, ToolReturnPart):
                assert part.tool_call_id in seen_call_ids, f"检测到孤立 ToolReturnPart: {part.tool_call_id}"
    # 关键验证：conversation.messages 保留了压缩前后的完整全量历史（16 + 2 = 18 条）
    assert len(window_res.conversation.messages) == len(full_history) + 2
    assert len(window_res.all_messages()) < len(window_res.conversation.messages)
