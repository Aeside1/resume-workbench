"""Agent 运行时错误识别、脱敏与结构化诊断封装。"""

from __future__ import annotations

import re
from dataclasses import dataclass, replace
from typing import Any

import httpx
from pydantic_ai.exceptions import ModelHTTPError, UsageLimitExceeded

from .agent_contracts import ModelConfigurationError, RuntimeModelConfig

# 识别聚合中转站将上游异常伪装成 HTTP 200 正常正文返回的短错误哨兵
_MASKED_UPSTREAM_PATTERNS = (
    re.compile(r"^\[上游错误\]"),
    re.compile(r"^\[Upstream\s*Error\]", re.IGNORECASE),
    re.compile(r"^\[系统错误\]\s*AI服务异常"),
    re.compile(r"^\[Provider\s*Error\]", re.IGNORECASE),
)

_MASKED_PREFIX_CANDIDATES = (
    "[上游错误]",
    "[upstream",
    "[系统错误]",
    "[provider",
)


class UpstreamMaskedError(RuntimeError):
    """上游模型网关以 HTTP 200 正常文本包裹返回的异常响应。"""

    def __init__(
        self,
        raw_text: str,
        *,
        provider_response_id: str | None = None,
        input_tokens: int | None = None,
        http_status: int | None = 200,
    ) -> None:
        super().__init__(raw_text.strip() or "上游模型服务返回异常")
        self.raw_text = raw_text.strip()
        self.provider_response_id = provider_response_id
        self.input_tokens = input_tokens
        self.http_status = http_status


def sanitize_error_text(raw: str, api_key: str | None) -> str:
    """脱敏异常文本，确保临时 API Key 与 Bearer 凭证永不泄露至事件表、响应或日志。"""
    cleaned = raw
    if api_key and api_key in cleaned:
        cleaned = cleaned.replace(api_key, "[REDACTED]")
    cleaned = re.sub(r"\bsk-[A-Za-z0-9_-]{8,}\b", "[REDACTED]", cleaned)
    cleaned = re.sub(r"\b(Bearer\s+)[A-Za-z0-9._-]{8,}", r"\1[REDACTED]", cleaned, flags=re.IGNORECASE)
    return cleaned


def is_potential_masked_error_prefix(text: str) -> bool:
    """判断流式首段文本是否可能正在吐出代理伪装错误前缀，用于短暂缓冲避免刷脏文本。"""
    stripped = text.lstrip()
    if not stripped:
        return True
    if not stripped.startswith("["):
        return False
    lower = stripped.lower()
    if len(stripped) > 40:
        return any(pattern.search(stripped) for pattern in _MASKED_UPSTREAM_PATTERNS)
    return any(
        candidate.startswith(lower) or lower.startswith(candidate)
        for candidate in _MASKED_PREFIX_CANDIDATES
    )


def detect_masked_upstream_error(text: str) -> str | None:
    """检测整段模型输出是否属于上游中转站伪装成正常文本的短错误报文。"""
    stripped = text.strip()
    if not stripped or len(stripped) > 300:
        return None
    if any(pattern.search(stripped) for pattern in _MASKED_UPSTREAM_PATTERNS):
        return stripped
    return None


@dataclass(frozen=True)
class ClassifiedAgentError:
    """面向前端与事件流的结构化 Agent 错误诊断对象。"""

    code: str
    title: str
    message: str
    hint: str
    detail: str
    retryable: bool
    provider: str
    model: str
    attempts: int
    has_pending_cards: bool
    http_status: int | None = None
    request_id: str | None = None
    input_tokens: int | None = None
    replace_assistant_text: bool = False

    def to_event_payload(self, turn_id: str) -> dict[str, Any]:
        return {
            "turn_id": turn_id,
            "code": self.code,
            "title": self.title,
            "message": self.message,
            "hint": self.hint,
            "detail": self.detail,
            "retryable": self.retryable,
            "replace_assistant_text": self.replace_assistant_text,
            "has_pending_cards": self.has_pending_cards,
            "meta": {
                "provider": self.provider,
                "model": self.model,
                "http_status": self.http_status,
                "request_id": self.request_id,
                "input_tokens": self.input_tokens,
                "attempts": self.attempts,
            },
        }


def _extract_http_status(exc: Exception) -> int | None:
    if isinstance(exc, UpstreamMaskedError):
        return exc.http_status
    if isinstance(exc, ModelHTTPError):
        return exc.status_code
    status_code = getattr(exc, "status_code", None)
    if isinstance(status_code, int):
        return status_code
    response = getattr(exc, "response", None)
    resp_status = getattr(response, "status_code", None)
    return resp_status if isinstance(resp_status, int) else None


def _extract_request_id(exc: Exception) -> str | None:
    if isinstance(exc, UpstreamMaskedError):
        return exc.provider_response_id
    req_id = getattr(exc, "request_id", None)
    if isinstance(req_id, str) and req_id.strip():
        return req_id.strip()
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        for key in ("request_id", "id", "trace_id"):
            val = body.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return None


_PENDING_CARDS_HINT = (
    "出错前已生成待确认卡片，请先在下方处理卡片；如希望放弃这些卡片重来，可全部拒绝后再发起新对话或切换模型。"
)


def classify_agent_error(
    exc: Exception,
    runtime_cfg: RuntimeModelConfig,
    *,
    attempts: int,
    has_pending_cards: bool,
    request_id: str | None = None,
    input_tokens: int | None = None,
) -> ClassifiedAgentError:
    """将底层模型/网络/网关异常映射为规范的结构化错误诊断对象。"""
    classified = _classify_agent_error_core(
        exc,
        runtime_cfg,
        attempts=attempts,
        has_pending_cards=has_pending_cards,
        request_id=request_id,
        input_tokens=input_tokens,
    )
    # 若本轮出错前已产出待确认卡片，前端无法直接重试本轮，避免输出误导性的「点击重试」提示
    if has_pending_cards:
        return replace(classified, hint=_PENDING_CARDS_HINT, retryable=False)
    return classified


def _classify_agent_error_core(
    exc: Exception,
    runtime_cfg: RuntimeModelConfig,
    *,
    attempts: int,
    has_pending_cards: bool,
    request_id: str | None = None,
    input_tokens: int | None = None,
) -> ClassifiedAgentError:
    """按异常类型与 HTTP 状态分类错误。"""
    raw_detail = sanitize_error_text(str(exc) or type(exc).__name__, runtime_cfg.api_key).strip()
    lower_detail = raw_detail.lower()
    http_status = _extract_http_status(exc)
    resolved_request_id = request_id or _extract_request_id(exc)
    resolved_input_tokens = input_tokens if input_tokens is not None else getattr(exc, "input_tokens", None)

    if isinstance(exc, UsageLimitExceeded):
        return ClassifiedAgentError(
            code="usage_limit_exceeded",
            title="本轮调用达到安全上限",
            message="本轮模型或工具调用达到安全保护上限，已中止当前轮次并保留已生成内容。",
            hint="可先处理已生成的确认卡片，或将复杂任务拆分为更小的步骤继续对话。",
            detail=raw_detail,
            retryable=False,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if isinstance(exc, UpstreamMaskedError):
        msg = (
            "上游模型服务返回了异常响应；已生成的确认卡片仍可正常处理。"
            if has_pending_cards
            else "上游模型服务返回了异常响应，已中止本轮且未将错误内容写入对话历史。"
        )
        return ClassifiedAgentError(
            code="upstream_masked_error",
            title="上游模型服务返回异常",
            message=msg,
            hint="这通常是上游模型网关或当前模型渠道波动/受限所致。可点击「重试本轮」再次尝试，或在底部切换其他可用模型继续当前对话。",
            detail=raw_detail,
            retryable=True,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
            replace_assistant_text=True,
        )

    if isinstance(exc, ModelConfigurationError):
        return ClassifiedAgentError(
            code="model_config_error",
            title="模型配置不可用",
            message=raw_detail,
            hint="请打开「模型设置」检查 API Key、接口地址与模型名称，或切回系统默认模型。",
            detail=raw_detail,
            retryable=False,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if http_status in (401, 403) or any(
        token in lower_detail for token in ("invalid api key", "incorrect api key", "unauthorized", "authentication failed")
    ):
        return ClassifiedAgentError(
            code="auth_failed",
            title="模型服务鉴权失败",
            message="当前 API Key 无效、已过期或无权访问所选模型。",
            hint="请打开「模型设置」核对 API Key 与模型权限，或切换为系统默认模型后重试。",
            detail=raw_detail,
            retryable=False,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if http_status == 429 or any(
        token in lower_detail for token in ("rate limit", "too many requests", "quota", "insufficient_quota")
    ):
        return ClassifiedAgentError(
            code="upstream_rate_limit",
            title="模型服务触发限流或配额受限",
            message="当前模型渠道请求过于频繁或额度不足，暂无法完成本轮回复。",
            hint="请稍等片刻后点击「重试本轮」，或在底部切换其他可用模型继续当前对话。",
            detail=raw_detail,
            retryable=True,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if http_status in (400, 413) and any(
        token in lower_detail
        for token in ("context length", "maximum context", "token limit", "too many tokens", "prompt is too long")
    ):
        return ClassifiedAgentError(
            code="context_too_long",
            title="对话上下文超出模型窗口上限",
            message="当前对话携带的历史消息与附件长度超过了所选模型的最大上下文限制。",
            hint="可在底部切换上下文窗口更大的模型后点击「重试本轮」，或新建对话分段整理。",
            detail=raw_detail,
            retryable=False,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if isinstance(exc, (httpx.TimeoutException, TimeoutError)) or any(
        token in lower_detail for token in ("timed out", "timeout", "readtimeout")
    ):
        return ClassifiedAgentError(
            code="network_timeout",
            title="模型服务响应超时",
            message="等待模型接口返回超时，本轮已安全中止且未污染历史记录。",
            hint="可点击「重试本轮」再次发起，或切换响应更稳定的模型渠道。",
            detail=raw_detail,
            retryable=True,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if isinstance(exc, httpx.RequestError) or any(
        token in lower_detail for token in ("connection error", "connecterror", "name or service not known", "dns")
    ):
        return ClassifiedAgentError(
            code="network_error",
            title="无法连接到模型服务",
            message="网络连接模型接口失败，未能获取模型响应。",
            hint="请检查网络连通性或「模型设置」中的接口地址后点击「重试本轮」。",
            detail=raw_detail,
            retryable=True,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    if (http_status is not None and http_status >= 500) or any(
        token in lower_detail for token in ("bad gateway", "service unavailable", "internal server error", "overloaded")
    ):
        return ClassifiedAgentError(
            code="upstream_service_error",
            title="上游模型服务暂时不可用",
            message="上游模型接口返回了服务端错误，已安全中止本轮。",
            hint="可稍后点击「重试本轮」，或在底部切换其他可用模型继续当前对话。",
            detail=raw_detail,
            retryable=True,
            provider=runtime_cfg.provider,
            model=runtime_cfg.model,
            attempts=attempts,
            has_pending_cards=has_pending_cards,
            http_status=http_status,
            request_id=resolved_request_id,
            input_tokens=resolved_input_tokens,
        )

    return ClassifiedAgentError(
        code="agent_runtime_error",
        title="模型执行异常",
        message="本轮模型执行发生异常，已安全中止且未损坏当前对话状态。",
        hint="可点击「重试本轮」再次尝试，或展开下方技术详情并尝试切换模型。",
        detail=raw_detail,
        retryable=True,
        provider=runtime_cfg.provider,
        model=runtime_cfg.model,
        attempts=attempts,
        has_pending_cards=has_pending_cards,
        http_status=http_status,
        request_id=resolved_request_id,
        input_tokens=resolved_input_tokens,
    )
