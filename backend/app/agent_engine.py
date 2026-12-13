"""Pydantic AI Agent 引擎封装：无分支多协议构造、UsageLimits 保护、自动重试与结构化错误诊断。"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Callable
from dataclasses import dataclass, field

from pydantic_ai import (
    Agent,
    AgentRunResultEvent,
    FunctionToolCallEvent,
    FunctionToolResultEvent,
    ModelMessage,
    ModelMessagesTypeAdapter,
    ModelRequest,
    ModelResponse,
    ModelSettings,
    PartDeltaEvent,
    PartStartEvent,
    TextPart,
    TextPartDelta,
    UsageLimits,
)
from pydantic_ai.direct import model_request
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
from .agent_errors import (
    UpstreamMaskedError,
    classify_agent_error,
    detect_masked_upstream_error,
    is_potential_masked_error_prefix,
    sanitize_error_text,
)
from .agent_history import HistoryCompactor, default_history_compactor
from .agent_tools import AgentTurnDeps, register_agent_tools
from .conversation_repository import ConversationRepository
from .database import SessionLocal
from .prompt_loader import load_workbench_system_prompt

os.environ.setdefault("PYDANTIC_AI_NO_BANNER", "1")
logger = logging.getLogger(__name__)

# 系统提示词统一维护在 backend/app/prompts/workbench_system_prompt.md 中，启动时从此配置文件导入
WORKBENCH_INSTRUCTIONS = load_workbench_system_prompt()

DEFAULT_MAX_RETRIES = 2
DEFAULT_RETRY_BACKOFF_SECONDS = 1.0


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


async def probe_model_connection(runtime_cfg: RuntimeModelConfig) -> tuple[int, str]:
    """发起一次极简真实对话连通性探测（不落库、不入日志），返回 (耗时 ms, 回复摘要)。"""
    cfg = get_engine_config()
    model = cfg.model_factory(runtime_cfg)
    started = time.perf_counter()
    response = await asyncio.wait_for(
        model_request(
            model,
            [ModelRequest.user_text_prompt("Reply with OK only.")],
            model_settings=ModelSettings(max_tokens=16, timeout=20.0),
        ),
        timeout=25.0,
    )
    latency_ms = max(1, int((time.perf_counter() - started) * 1000))
    text_parts = [part.content.strip() for part in response.parts if isinstance(part, TextPart) and part.content.strip()]
    reply_text = " ".join(text_parts).strip()
    masked_err = detect_masked_upstream_error(reply_text)
    if masked_err is not None:
        raise UpstreamMaskedError(masked_err)
    return latency_ms, reply_text[:80]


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


def _extract_last_response_meta(messages: list[ModelMessage]) -> tuple[str | None, int | None]:
    for msg in reversed(messages):
        if isinstance(msg, ModelResponse):
            req_id = getattr(msg, "provider_response_id", None)
            usage = getattr(msg, "usage", None)
            in_tokens = getattr(usage, "input_tokens", None) if usage is not None else None
            return (
                req_id if isinstance(req_id, str) and req_id.strip() else None,
                in_tokens if isinstance(in_tokens, int) else None,
            )
    return None, None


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
    max_retries: int = DEFAULT_MAX_RETRIES
    retry_backoff_seconds: float = DEFAULT_RETRY_BACKOFF_SECONDS


_engine_config = AgentEngineConfig()


def get_engine_config() -> AgentEngineConfig:
    """获取当前进程内 Agent 引擎配置。"""
    return _engine_config


def configure_engine(
    *,
    model_factory: Callable[[RuntimeModelConfig], Model] | None = None,
    compactor_factory: Callable[[], HistoryCompactor] | None = None,
    usage_limits: UsageLimits | None = None,
    max_retries: int | None = None,
    retry_backoff_seconds: float | None = None,
) -> None:
    """更新引擎工厂与阈值（主要用于集成测试注入 TestModel / FunctionModel）。"""
    global _engine_config
    is_custom_model = model_factory is not None and model_factory is not build_protocol_model
    effective_retries = (
        max_retries
        if max_retries is not None
        else (0 if is_custom_model else DEFAULT_MAX_RETRIES)
    )
    effective_backoff = (
        retry_backoff_seconds
        if retry_backoff_seconds is not None
        else (0.0 if is_custom_model else DEFAULT_RETRY_BACKOFF_SECONDS)
    )
    _engine_config = AgentEngineConfig(
        model_factory=model_factory or build_protocol_model,
        compactor_factory=compactor_factory or default_history_compactor,
        usage_limits=usage_limits
        or UsageLimits(request_limit=DEFAULT_REQUEST_LIMIT, tool_calls_limit=DEFAULT_TOOL_CALLS_LIMIT),
        max_retries=effective_retries,
        retry_backoff_seconds=effective_backoff,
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
    """在后台任务中执行单轮 Agent 流式对话，支持瞬时异常有限重试、防历史污染与结构化错误诊断。"""
    cfg = get_engine_config()
    history = _load_turn_history(conversation_id)
    max_attempts = max(1, cfg.max_retries + 1)

    for attempt in range(1, max_attempts + 1):
        deps = AgentTurnDeps(user_id=user_id, turn_id=turn_id)
        emitted_cards = 0
        emitted_any_step = False
        emitted_any_text = False
        prefix_flushed = False
        buffered_prefix: list[str] = []

        def _flush_text(chunk: str) -> None:
            nonlocal emitted_any_text
            if not chunk:
                return
            emitted_any_text = True
            _append_event(
                conversation_id,
                turn_id,
                "text_delta",
                {"turn_id": turn_id, "delta": chunk},
            )

        def _handle_text_chunk(chunk: str) -> None:
            nonlocal prefix_flushed
            if not chunk:
                return
            if prefix_flushed:
                _flush_text(chunk)
                return
            buffered_prefix.append(chunk)
            joined = "".join(buffered_prefix)
            if not is_potential_masked_error_prefix(joined):
                prefix_flushed = True
                buffered_prefix.clear()
                _flush_text(joined)

        try:
            model = cfg.model_factory(runtime_cfg)
            compactor = (
                default_history_compactor(context_window=runtime_cfg.context_window)
                if cfg.compactor_factory is default_history_compactor and runtime_cfg.context_window is not None
                else cfg.compactor_factory()
            )
            agent = build_workbench_agent(compactor=compactor)
            async with agent.run_stream_events(
                prompt,
                deps=deps,
                message_history=history,
                model=model,
                usage_limits=cfg.usage_limits,
            ) as events:
                async for event in events:
                    if isinstance(event, PartStartEvent) and isinstance(event.part, TextPart) and event.part.content:
                        _handle_text_chunk(event.part.content)
                    elif isinstance(event, PartDeltaEvent) and isinstance(event.delta, TextPartDelta):
                        _handle_text_chunk(event.delta.content_delta)
                    elif isinstance(event, FunctionToolCallEvent):
                        emitted_any_step = True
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
                        emitted_any_step = True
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
                        all_messages = list(event.result.conversation.messages)
                        usage = event.result.usage
                        final_output = event.result.output or ""
                        masked_err = detect_masked_upstream_error(final_output)
                        if masked_err is not None:
                            req_id, in_tokens = _extract_last_response_meta(all_messages)
                            # 若本轮已产出待确认卡片，仅持久化剥离脏错误响应前的健康前缀以保护已发卡片
                            if deps.pending_proposals:
                                clean_messages = (
                                    all_messages[:-1]
                                    if all_messages and isinstance(all_messages[-1], ModelResponse)
                                    else all_messages
                                )
                                clean_json = ModelMessagesTypeAdapter.dump_json(clean_messages).decode("utf-8")
                                with SessionLocal() as db:
                                    repo = ConversationRepository(db)
                                    fallback_title = None
                                    if deps.pending_proposals[0].path_names:
                                        fallback_title = f"梳理「{deps.pending_proposals[0].path_names[0]}」"
                                    repo.complete_turn(
                                        conversation_id=conversation_id,
                                        messages_json=clean_json,
                                        status="awaiting_decision",
                                        active_turn_id=turn_id,
                                        requests_delta=usage.requests,
                                        tool_calls_delta=usage.tool_calls,
                                        input_tokens_delta=usage.input_tokens,
                                        output_tokens_delta=usage.output_tokens,
                                        fallback_title=fallback_title,
                                    )
                            raise UpstreamMaskedError(
                                masked_err,
                                provider_response_id=req_id,
                                input_tokens=in_tokens if in_tokens is not None else usage.input_tokens,
                            )

                        if buffered_prefix:
                            prefix_flushed = True
                            pending_text = "".join(buffered_prefix)
                            buffered_prefix.clear()
                            _flush_text(pending_text)

                        full_json = ModelMessagesTypeAdapter.dump_json(all_messages).decode("utf-8")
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
                                    "output": final_output,
                                    "usage": {
                                        "requests": usage.requests,
                                        "tool_calls": usage.tool_calls,
                                        "input_tokens": usage.input_tokens,
                                        "output_tokens": usage.output_tokens,
                                    },
                                },
                            )
            return
        except Exception as exc:
            has_cards = bool(deps.pending_proposals)
            classified = classify_agent_error(
                exc,
                runtime_cfg,
                attempts=attempt,
                has_pending_cards=has_cards,
            )
            can_retry = (
                classified.retryable
                and attempt < max_attempts
                and not emitted_any_text
                and emitted_cards == 0
                and not emitted_any_step
            )
            if can_retry:
                delay = cfg.retry_backoff_seconds * (2 ** (attempt - 1))
                logger.warning(
                    "Conversation %s turn %s attempt %s/%s failed (%s: %s), retrying in %.1fs",
                    conversation_id,
                    turn_id,
                    attempt,
                    max_attempts,
                    classified.code,
                    classified.detail,
                    delay,
                )
                if delay > 0:
                    await asyncio.sleep(delay)
                continue

            logger.error(
                "Conversation %s turn %s failed after %s attempt(s) (%s): %s",
                conversation_id,
                turn_id,
                attempt,
                classified.code,
                classified.detail,
            )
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
                    payload=classified.to_event_payload(turn_id),
                )
            return
