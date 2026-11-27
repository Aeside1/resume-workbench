"""Pydantic AI Agent 引擎封装：无分支多协议构造、UsageLimits 保护与后台流式运行。"""

from __future__ import annotations

import logging
import os
from collections.abc import Callable
from dataclasses import dataclass, field

from pydantic_ai import (
    Agent,
    AgentRunResultEvent,
    FunctionToolCallEvent,
    FunctionToolResultEvent,
    ModelMessage,
    ModelMessagesTypeAdapter,
    PartDeltaEvent,
    PartStartEvent,
    TextPart,
    TextPartDelta,
    UsageLimits,
)
from pydantic_ai.exceptions import UsageLimitExceeded
from pydantic_ai.models import Model
from pydantic_ai.models.anthropic import AnthropicModel
from pydantic_ai.models.google import GoogleModel
from pydantic_ai.models.openai import OpenAIChatModel
from pydantic_ai.providers.anthropic import AnthropicProvider
from pydantic_ai.providers.deepseek import DeepSeekProvider
from pydantic_ai.providers.google import GoogleProvider
from pydantic_ai.providers.openai import OpenAIProvider

from .agent_contracts import (
    DEFAULT_REQUEST_LIMIT,
    DEFAULT_TOOL_CALLS_LIMIT,
    ModelConfigurationError,
    RuntimeModelConfig,
)
from .agent_history import HistoryCompactor, default_history_compactor
from .agent_tools import AgentTurnDeps, register_agent_tools
from .conversation_repository import ConversationRepository
from .database import SessionLocal

os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")
logger = logging.getLogger(__name__)

WORKBENCH_INSTRUCTIONS = (
    "你是简历工作台的通用职业经历助手。"
    "你的职责是通过自然语言对话帮助用户整理、编写和提炼经历分组、具体工作内容与简历亮点。"
    "规则如下：\n"
    "1. 防重查重与先读后改：提议新建经历分组前，必须先调用读取工具查看已有经历避免重复建组；"
    "在提出修改、归档或删除前，先读取目标对象详情与被简历方案引用情况。\n"
    "2. 提炼与改写简历亮点：收到「为已有工作内容提炼亮点」请求时，先读取定位对应的经历分组与工作内容，"
    "对同一工作内容提供多种角度候选时通过 propose_resume_highlight(operation='create') 各自生成独立确认卡片（清晰可辨的 label 与正文）；"
    "收到「改写已有简历亮点」请求时，先读取原亮点并通过 propose_resume_highlight(operation='update') 直接提议替换原亮点正文。\n"
    "3. 整理具体工作内容与面试讲述：整理具体工作内容结构时沿用用户已有格式与语气，不强加固定模板；"
    "同时支持辅助整理某项工作的面试讲述。\n"
    "4. 严格分层分轮：按「经历分组 -> 具体工作内容 -> 简历亮点」逐层分轮产出，同轮卡片绝不相互依赖；"
    "有下一层待继续时设 has_next_layer=true；上一轮未确认写入的父项，下一轮绝不出现依赖它的子层卡片。\n"
    "5. 先初稿再追问与真实性红线：先给出可用初稿卡片，再在回复正文提 1 到 3 个具体、可回忆的问题；"
    "遇到用户跳过或回答记不清时直接省略，严禁编造事实、指标或数字，严禁在卡片正文写入「[待补充]」等占位符，"
    "只在对话回复中提示可补充方向。\n"
    "6. 单卡反馈重写与上下文兼容：收到本轮卡片执行结果与 feedback 修改意见时，结合原提议、反馈意见与已确认/已拒绝结果，"
    "针对反馈卡片产出更新版确认卡片；将 @ 上下文引用与 / 快捷任务说明视为本轮上下文提示，不切换工具面。\n"
    "7. 仅操作经历分组、具体工作内容与简历亮点，绝不操作简历方案。"
)


def _build_openai_chat(model_name: str, provider_cls: type, cfg: RuntimeModelConfig) -> Model:
    provider = provider_cls(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return OpenAIChatModel(model_name, provider=provider)


def _build_anthropic(model_name: str, cfg: RuntimeModelConfig) -> Model:
    provider = AnthropicProvider(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return AnthropicModel(model_name, provider=provider)


def _build_google(model_name: str, cfg: RuntimeModelConfig) -> Model:
    provider = GoogleProvider(api_key=cfg.api_key or "unused-placeholder", base_url=cfg.base_url)
    return GoogleModel(model_name, provider=provider)


_PROTOCOL_BUILDERS: dict[str, Callable[[str, RuntimeModelConfig], Model]] = {
    "deepseek": lambda name, cfg: _build_openai_chat(name, DeepSeekProvider, cfg),
    "openai": lambda name, cfg: _build_openai_chat(name, OpenAIProvider, cfg),
    "openai-compatible": lambda name, cfg: _build_openai_chat(name, OpenAIProvider, cfg),
    "anthropic": lambda name, cfg: _build_anthropic(name, cfg),
    "google": lambda name, cfg: _build_google(name, cfg),
}


def build_protocol_model(cfg: RuntimeModelConfig) -> Model:
    """按协议映射表构造模型实例；业务与工具代码零 provider 分支。"""
    builder = _PROTOCOL_BUILDERS.get(cfg.provider)
    if builder is None:
        raise ModelConfigurationError(f"不支持的模型协议: {cfg.provider}")
    return builder(cfg.model, cfg)


def build_workbench_agent(compactor: HistoryCompactor | None = None) -> Agent[AgentTurnDeps, str]:
    """构建挂载官方压缩边界与工作台工具集的 Agent 实例。"""
    active_compactor = compactor or default_history_compactor()
    agent: Agent[AgentTurnDeps, str] = Agent(
        instructions=WORKBENCH_INSTRUCTIONS,
        deps_type=AgentTurnDeps,
        defer_model_check=True,
        capabilities=active_compactor.build_capabilities(),
    )
    register_agent_tools(agent)
    return agent


def sanitize_error_text(raw: str, api_key: str | None) -> str:
    """脱敏异常文本，确保临时 API Key 永不泄露至事件表、响应或日志。"""
    if api_key and api_key in raw:
        return raw.replace(api_key, "[REDACTED]")
    return raw


def _load_turn_history(conversation_id: int) -> list[ModelMessage]:
    with SessionLocal() as db:
        repo = ConversationRepository(db)
        conv = repo.get_by_id(conversation_id)
        if conv is None or not conv.messages_json or conv.messages_json == "[]":
            return []
        return ModelMessagesTypeAdapter.validate_json(conv.messages_json)


def _append_event(conversation_id: int, turn_id: str, event_type: str, payload: dict) -> int | None:
    with SessionLocal() as db:
        repo = ConversationRepository(db)
        event = repo.append_event(conversation_id, turn_id=turn_id, event_type=event_type, payload=payload)
        if event is None:
            return None
        return event.seq


@dataclass
class AgentEngineConfig:
    """Agent 运行时配置及测试注入钩子（不持久化，不影响非 Agent 接口）。"""

    model_factory: Callable[[RuntimeModelConfig], Model] = build_protocol_model
    compactor_factory: Callable[[], HistoryCompactor] = default_history_compactor
    usage_limits: UsageLimits = field(
        default_factory=lambda: UsageLimits(
            request_limit=DEFAULT_REQUEST_LIMIT,
            tool_calls_limit=DEFAULT_TOOL_CALLS_LIMIT,
        )
    )


_engine_config = AgentEngineConfig()


def get_engine_config() -> AgentEngineConfig:
    """获取当前进程内 Agent 引擎配置。"""
    return _engine_config


def configure_engine(
    *,
    model_factory: Callable[[RuntimeModelConfig], Model] | None = None,
    compactor_factory: Callable[[], HistoryCompactor] | None = None,
    usage_limits: UsageLimits | None = None,
) -> None:
    """更新引擎工厂与阈值（主要用于集成测试注入 TestModel / FunctionModel）。"""
    global _engine_config
    _engine_config = AgentEngineConfig(
        model_factory=model_factory or build_protocol_model,
        compactor_factory=compactor_factory or default_history_compactor,
        usage_limits=usage_limits
        or UsageLimits(request_limit=DEFAULT_REQUEST_LIMIT, tool_calls_limit=DEFAULT_TOOL_CALLS_LIMIT),
    )


def reset_engine_config() -> None:
    """恢复默认生产 Agent 引擎配置。"""
    configure_engine()


async def execute_agent_turn(
    *,
    conversation_id: int,
    user_id: int,
    turn_id: str,
    prompt: str,
    runtime_cfg: RuntimeModelConfig,
) -> None:
    """在后台任务中执行单轮 Agent 流式对话，使用短生命周期 DB 写入事件并保障异常安全中止。"""
    cfg = get_engine_config()
    model = cfg.model_factory(runtime_cfg)
    agent = build_workbench_agent(compactor=cfg.compactor_factory())
    history = _load_turn_history(conversation_id)
    deps = AgentTurnDeps(user_id=user_id, turn_id=turn_id)
    emitted_cards = 0

    try:
        async with agent.run_stream_events(
            prompt,
            deps=deps,
            message_history=history,
            model=model,
            usage_limits=cfg.usage_limits,
        ) as events:
            async for event in events:
                if isinstance(event, PartStartEvent) and isinstance(event.part, TextPart) and event.part.content:
                    _append_event(
                        conversation_id,
                        turn_id,
                        "text_delta",
                        {"turn_id": turn_id, "delta": event.part.content},
                    )
                elif isinstance(event, PartDeltaEvent) and isinstance(event.delta, TextPartDelta):
                    _append_event(
                        conversation_id,
                        turn_id,
                        "text_delta",
                        {"turn_id": turn_id, "delta": event.delta.content_delta},
                    )
                elif isinstance(event, FunctionToolCallEvent):
                    _append_event(
                        conversation_id,
                        turn_id,
                        "step",
                        {
                            "turn_id": turn_id,
                            "phase": "tool_call",
                            "tool_name": event.part.tool_name,
                            "tool_call_id": event.part.tool_call_id,
                        },
                    )
                elif isinstance(event, FunctionToolResultEvent):
                    _append_event(
                        conversation_id,
                        turn_id,
                        "step",
                        {
                            "turn_id": turn_id,
                            "phase": "tool_result",
                            "tool_name": event.part.tool_name,
                            "tool_call_id": event.part.tool_call_id,
                        },
                    )
                    while emitted_cards < len(deps.pending_proposals):
                        card = deps.pending_proposals[emitted_cards]
                        emitted_cards += 1
                        _append_event(conversation_id, turn_id, "proposal", card.model_dump())
                elif isinstance(event, AgentRunResultEvent):
                    full_json = ModelMessagesTypeAdapter.dump_json(event.result.conversation.messages).decode("utf-8")
                    usage = event.result.usage
                    has_cards = bool(deps.pending_proposals)
                    next_status = "awaiting_decision" if has_cards else "idle"
                    next_active_turn = turn_id if has_cards else None

                    with SessionLocal() as db:
                        repo = ConversationRepository(db)
                        fallback_title = None
                        if deps.pending_proposals and deps.pending_proposals[0].path_names:
                            fallback_title = f"梳理「{deps.pending_proposals[0].path_names[0]}」"
                        repo.complete_turn(
                            conversation_id=conversation_id,
                            messages_json=full_json,
                            status=next_status,
                            active_turn_id=next_active_turn,
                            requests_delta=usage.requests,
                            tool_calls_delta=usage.tool_calls,
                            input_tokens_delta=usage.input_tokens,
                            output_tokens_delta=usage.output_tokens,
                            fallback_title=fallback_title,
                        )
                        repo.append_event(
                            conversation_id,
                            turn_id=turn_id,
                            event_type="turn_end",
                            payload={
                                "turn_id": turn_id,
                                "has_pending_cards": has_cards,
                                "card_count": len(deps.pending_proposals),
                                "output": event.result.output,
                                "usage": {
                                    "requests": usage.requests,
                                    "tool_calls": usage.tool_calls,
                                    "input_tokens": usage.input_tokens,
                                    "output_tokens": usage.output_tokens,
                                },
                            },
                        )
    except UsageLimitExceeded as exc:
        safe_msg = sanitize_error_text(str(exc), runtime_cfg.api_key)
        logger.warning("Conversation %s turn %s stopped by UsageLimits: %s", conversation_id, turn_id, safe_msg)
        has_cards = bool(deps.pending_proposals)
        with SessionLocal() as db:
            repo = ConversationRepository(db)
            repo.update_status(
                conversation_id,
                status="awaiting_decision" if has_cards else "error",
                active_turn_id=turn_id if has_cards else None,
            )
            repo.append_event(
                conversation_id,
                turn_id=turn_id,
                event_type="error",
                payload={
                    "turn_id": turn_id,
                    "code": "usage_limit_exceeded",
                    "message": "本轮模型或工具调用达到安全保护上限，已安全中止当前轮次并保留已生成内容，可继续后续对话。",
                    "has_pending_cards": has_cards,
                },
            )
    except Exception as exc:
        safe_msg = sanitize_error_text(str(exc), runtime_cfg.api_key)
        logger.error("Conversation %s turn %s failed (%s): %s", conversation_id, turn_id, type(exc).__name__, safe_msg)
        has_cards = bool(deps.pending_proposals)
        with SessionLocal() as db:
            repo = ConversationRepository(db)
            repo.update_status(
                conversation_id,
                status="awaiting_decision" if has_cards else "error",
                active_turn_id=turn_id if has_cards else None,
            )
            repo.append_event(
                conversation_id,
                turn_id=turn_id,
                event_type="error",
                payload={
                    "turn_id": turn_id,
                    "code": "agent_runtime_error",
                    "message": f"模型执行异常，已安全中止本轮：{safe_msg}",
                    "has_pending_cards": has_cards,
                },
            )
