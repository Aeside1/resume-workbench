"""框架无关的 Agent 契约定义：提案卡片、事件信封、模型能力表与临时运行时配置。

本模块不依赖任何 Pydantic AI 内部类型，保证引擎可替换性（ADR 009 §5）。
"""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from typing import Any, Callable, Literal

from pydantic import BaseModel, Field

ProposalOperation = Literal["create", "update", "archive", "delete"]
ProposalTargetLevel = Literal["experience_group", "work_content", "resume_highlight"]
ProposalStatus = Literal["pending", "applied", "feedback", "rejected", "stale"]
DecisionChoice = Literal["confirm", "feedback", "reject"]
ConversationStatus = Literal["idle", "running", "awaiting_decision", "error"]
ConversationEventType = Literal[
    "user_message",
    "text_delta",
    "step",
    "proposal",
    "turn_decisions",
    "turn_end",
    "error",
]

DEFAULT_SYSTEM_PROVIDER = "deepseek"
DEFAULT_SYSTEM_MODEL = "deepseek-v4.1-flash"
DEFAULT_REQUEST_LIMIT = 20
DEFAULT_TOOL_CALLS_LIMIT = 40


class ConfirmationCardPayload(BaseModel):
    """只读确认卡片契约，存活于对话事件流中，绝不直接写入资产表。"""

    card_id: str
    turn_id: str
    operation: ProposalOperation
    target_level: ProposalTargetLevel
    group_type: Literal["internship", "project"] | None = None
    target_id: int | None = None
    parent_id: int | None = None
    path_names: list[str] = Field(default_factory=list)
    target_version: str | None = None
    before_snapshot: dict[str, Any] | None = None
    proposed_payload: dict[str, Any] = Field(default_factory=dict)
    reference_plan_names: list[str] = Field(default_factory=list)
    has_next_layer: bool = False
    status: ProposalStatus = "pending"
    decision: DecisionChoice | None = None
    feedback: str | None = None
    error_detail: str | None = None
    applied_entity_id: int | None = None


@dataclass(frozen=True)
class ModelCapability:
    """最小模型能力表条目：运行时按能力而非供应商名决策。"""

    model_spec: str
    streaming: bool
    tool_call: bool
    strict_schema: bool
    context_window: int


MODEL_CAPABILITIES: dict[str, ModelCapability] = {
    "deepseek:deepseek-v4.1-flash": ModelCapability(
        model_spec="deepseek:deepseek-v4.1-flash",
        streaming=True,
        tool_call=True,
        strict_schema=False,
        context_window=64_000,
    ),
    "deepseek:deepseek-chat": ModelCapability(
        model_spec="deepseek:deepseek-chat",
        streaming=True,
        tool_call=True,
        strict_schema=False,
        context_window=64_000,
    ),
    "deepseek:deepseek-reasoner": ModelCapability(
        model_spec="deepseek:deepseek-reasoner",
        streaming=True,
        tool_call=True,
        strict_schema=False,
        context_window=64_000,
    ),
    "openai:gpt-4o": ModelCapability(
        model_spec="openai:gpt-4o",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=128_000,
    ),
    "anthropic:claude-sonnet-4-5": ModelCapability(
        model_spec="anthropic:claude-sonnet-4-5",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=200_000,
    ),
    "google:gemini-2.5-flash": ModelCapability(
        model_spec="google:gemini-2.5-flash",
        streaming=True,
        tool_call=True,
        strict_schema=True,
        context_window=1_048_576,
    ),
}

_DEFAULT_CAPABILITY = ModelCapability(
    model_spec="default",
    streaming=True,
    tool_call=True,
    strict_schema=False,
    context_window=64_000,
)


def get_model_capability(model_spec: str) -> ModelCapability:
    """查询指定模型的声明能力；未显式登记时返回保守默认能力。"""
    cap = MODEL_CAPABILITIES.get(model_spec)
    if cap is not None:
        return cap
    return ModelCapability(
        model_spec=model_spec,
        streaming=_DEFAULT_CAPABILITY.streaming,
        tool_call=_DEFAULT_CAPABILITY.tool_call,
        strict_schema=_DEFAULT_CAPABILITY.strict_schema,
        context_window=_DEFAULT_CAPABILITY.context_window,
    )


_PROVIDER_ENV_KEYS: dict[str, tuple[str, str]] = {
    "deepseek": ("DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL"),
    "openai": ("OPENAI_API_KEY", "OPENAI_BASE_URL"),
    "openai-compatible": ("OPENAI_API_KEY", "OPENAI_BASE_URL"),
    "anthropic": ("ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL"),
    "google": ("GOOGLE_API_KEY", "GOOGLE_BASE_URL"),
}


@dataclass(frozen=True)
class RuntimeModelConfig:
    """单次运行或自动续跑的内存临时模型配置；api_key 禁止落盘或入日志。"""

    provider: str
    model: str
    api_key: str | None = field(default=None, repr=False)
    base_url: str | None = None
    context_window: int | None = None

    @property
    def model_spec(self) -> str:
        """返回标准 provider:model 标识。"""
        return f"{self.provider}:{self.model}"

    def safe_summary(self) -> dict[str, str | int | None]:
        """返回不含任何密钥的脱敏摘要，仅用于诊断或测试校验。"""
        return {
            "provider": self.provider,
            "model": self.model,
            "base_url": self.base_url,
            "context_window": self.context_window,
        }


class ModelConfigurationError(Exception):
    """模型协议或默认服务端密钥不可用时抛出的配置异常。"""


def normalize_provider_base_url(base_url: str) -> str:
    """规范化用户填写的模型服务 Base URL：去首尾空白与多余尾斜杠，剥离误贴的接口路径尾缀。"""
    normalized = base_url.strip().rstrip("/")
    lower = normalized.lower()
    for suffix in ("/chat/completions", "/completions", "/messages", "/models"):
        if lower.endswith(suffix):
            normalized = normalized[: -len(suffix)].rstrip("/")
            break
    return normalized


def resolve_runtime_model_config(
    *,
    provider: str | None = None,
    model: str | None = None,
    api_key: str | None = None,
    base_url: str | None = None,
    context_window: int | None = None,
    require_api_key: bool = True,
) -> RuntimeModelConfig:
    """解析并合并请求级自备模型配置与系统默认模型配置。"""
    env_model_raw = os.getenv("AGENT_DEFAULT_MODEL", DEFAULT_SYSTEM_MODEL).strip()
    env_provider = os.getenv("AGENT_DEFAULT_PROVIDER", DEFAULT_SYSTEM_PROVIDER).strip()
    if ":" in env_model_raw and not provider:
        env_provider, env_model = env_model_raw.split(":", 1)
    else:
        env_model = env_model_raw

    resolved_provider = (provider or env_provider).strip()
    resolved_model = (model or env_model).strip()
    if ":" in resolved_model and not provider:
        resolved_provider, resolved_model = resolved_model.split(":", 1)

    if resolved_provider not in _PROVIDER_ENV_KEYS:
        raise ModelConfigurationError(f"不支持的模型协议: {resolved_provider}")

    key_env, base_url_env = _PROVIDER_ENV_KEYS[resolved_provider]
    resolved_key = (api_key or "").strip() or os.getenv(key_env, "").strip() or None
    raw_base_url = (base_url or "").strip() or os.getenv(base_url_env, "").strip() or None
    resolved_base_url = normalize_provider_base_url(raw_base_url) if raw_base_url else None
    resolved_context_window = (
        context_window if isinstance(context_window, int) and context_window >= 4096 else None
    )

    if require_api_key and not resolved_key:
        raise ModelConfigurationError(
            f"默认模型 {resolved_provider}:{resolved_model} 尚未配置服务端密钥，请在环境变量设置 {key_env} 或在设置中提供个人模型配置。"
        )

    return RuntimeModelConfig(
        provider=resolved_provider,
        model=resolved_model,
        api_key=resolved_key,
        base_url=resolved_base_url,
        context_window=resolved_context_window,
    )


@dataclass(frozen=True)
class ModelListAdapter:
    """按模型协议封装的模型列表探测适配器（下沉协议差异，避免业务层出现 provider 分支，ADR 009 §2.2）。"""

    default_base_url: str
    fallback_v1: bool
    build_headers: Callable[[str], dict[str, str]]
    build_models_url: Callable[[str], str]
    parse_models: Callable[[Any], list[str]]


def _parse_openai_models_payload(body: Any) -> list[str]:
    items = body.get("data") if isinstance(body, dict) else body if isinstance(body, list) else None
    if not isinstance(items, list):
        raise ValueError("模型服务返回了非预期格式的模型列表")
    return sorted(
        {
            item["id"].strip()
            for item in items
            if isinstance(item, dict) and isinstance(item.get("id"), str) and item["id"].strip()
        }
    )


def _parse_google_models_payload(body: Any) -> list[str]:
    raw_models = body.get("models") if isinstance(body, dict) else None
    if not isinstance(raw_models, list):
        raise ValueError("Google 模型服务返回了非预期格式的模型列表")
    model_ids: set[str] = set()
    for item in raw_models:
        if not isinstance(item, dict):
            continue
        methods = item.get("supportedGenerationMethods")
        if isinstance(methods, list) and methods and "generateContent" not in methods:
            continue
        raw_name = item.get("name")
        if isinstance(raw_name, str) and raw_name.strip():
            cleaned_id = raw_name.strip().removeprefix("models/").strip()
            if cleaned_id:
                model_ids.add(cleaned_id)
    return sorted(model_ids)


def _openai_list_adapter(default_base_url: str) -> ModelListAdapter:
    return ModelListAdapter(
        default_base_url=default_base_url,
        fallback_v1=True,
        build_headers=lambda api_key: {"Authorization": f"Bearer {api_key}"},
        build_models_url=lambda base: f"{base}/models",
        parse_models=_parse_openai_models_payload,
    )


_MODEL_LIST_ADAPTERS: dict[str, ModelListAdapter] = {
    "openai-compatible": _openai_list_adapter(""),
    "openai": _openai_list_adapter("https://api.openai.com/v1"),
    "deepseek": _openai_list_adapter("https://api.deepseek.com/v1"),
    "anthropic": ModelListAdapter(
        default_base_url="https://api.anthropic.com",
        fallback_v1=False,
        build_headers=lambda api_key: {
            "x-api-key": api_key,
            "anthropic-version": "2023-06-01",
        },
        build_models_url=lambda base: f"{base}/models" if base.endswith("/v1") else f"{base}/v1/models",
        parse_models=_parse_openai_models_payload,
    ),
    "google": ModelListAdapter(
        default_base_url="https://generativelanguage.googleapis.com",
        fallback_v1=False,
        build_headers=lambda api_key: {"x-goog-api-key": api_key},
        build_models_url=lambda base: (
            f"{base}/models" if base.endswith("/v1beta") or base.endswith("/v1") else f"{base}/v1beta/models"
        ),
        parse_models=_parse_google_models_payload,
    ),
}


def get_model_list_adapter(provider: str) -> ModelListAdapter:
    """按协议名查表获取模型列表适配器。"""
    adapter = _MODEL_LIST_ADAPTERS.get(provider)
    if adapter is None:
        raise ModelConfigurationError(f"不支持的模型协议: {provider}")
    return adapter
